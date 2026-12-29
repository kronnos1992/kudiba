import type { CommercialEntity } from '../../api/inventory';
import type {
  CrmContact,
  InvoicingCustomerSummary,
  RelationshipType,
  SyncCrmContactItem,
} from '../../api/crm';
import type { SupplierInvoice } from '../../api/purchases';
import type { InvoicePayable } from '../../api/treasury';

export type PartnerRelationship = 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
export type PartnerDataSource = 'ENTITIES' | 'INVOICING' | 'PURCHASES' | 'TREASURY';

export interface BillingPartnerRecord {
  key: string;
  entityId: string | null;
  name: string;
  tradeName: string | null;
  nif: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  relationshipType: PartnerRelationship;
  sources: PartnerDataSource[];
  salesInvoicesCount: number;
  salesTotalBilled: number;
  lastSaleAt: string | null;
  purchaseInvoicesCount: number;
  purchaseTotalBilled: number;
  lastPurchaseAt: string | null;
  crmContact: CrmContact | null;
}

export function normalizeNifKey(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned || cleaned === 'CONSUMIDOR FINAL' || cleaned === '999999999') {
    return null;
  }
  return cleaned;
}

export function normalizeNameKey(raw?: string | null): string {
  if (!raw) return '';
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function mergeRelationship(
  current: PartnerRelationship,
  incoming: PartnerRelationship
): PartnerRelationship {
  if (current === 'BOTH' || incoming === 'BOTH') return 'BOTH';
  if (current !== incoming) return 'BOTH';
  return current;
}

function addSource(list: PartnerDataSource[], source: PartnerDataSource): void {
  if (!list.includes(source)) {
    list.push(source);
  }
}

function pickLatestDate(a: string | null, b?: string | null): string | null {
  if (!b) return a;
  if (!a) return b;
  return new Date(b).getTime() > new Date(a).getTime() ? b : a;
}

function normalizeEntityRelationship(raw?: string | null): PartnerRelationship {
  const upper = (raw || '').trim().toUpperCase();
  if (upper === 'SUPPLIER') return 'SUPPLIER';
  if (upper === 'BOTH') return 'BOTH';
  return 'CUSTOMER';
}

export function buildBillingPartners(input: {
  entities: CommercialEntity[];
  invoicingCustomers: InvoicingCustomerSummary[];
  supplierInvoices: SupplierInvoice[];
  payables: InvoicePayable[];
  crmContacts: CrmContact[];
}): BillingPartnerRecord[] {
  const records: BillingPartnerRecord[] = [];
  const byEntityId = new Map<string, BillingPartnerRecord>();
  const byNif = new Map<string, BillingPartnerRecord>();
  const byName = new Map<string, BillingPartnerRecord>();

  const registerIndices = (rec: BillingPartnerRecord) => {
    if (rec.entityId) byEntityId.set(rec.entityId, rec);
    const nifKey = normalizeNifKey(rec.nif);
    if (nifKey) byNif.set(nifKey, rec);
    const nameKey = normalizeNameKey(rec.name);
    if (nameKey) byName.set(nameKey, rec);
    const tradeKey = normalizeNameKey(rec.tradeName);
    if (tradeKey) byName.set(tradeKey, rec);
  };

  const findExisting = (
    entityId?: string | null,
    nif?: string | null,
    name?: string | null,
    tradeName?: string | null
  ): BillingPartnerRecord | undefined => {
    if (entityId && byEntityId.has(entityId)) return byEntityId.get(entityId);
    const nifKey = normalizeNifKey(nif);
    if (nifKey && byNif.has(nifKey)) return byNif.get(nifKey);
    const nameKey = normalizeNameKey(name);
    if (nameKey && byName.has(nameKey)) return byName.get(nameKey);
    const tradeKey = normalizeNameKey(tradeName);
    if (tradeKey && byName.has(tradeKey)) return byName.get(tradeKey);
    return undefined;
  };

  const upsertPartner = (params: {
    entityId?: string | null;
    name: string;
    tradeName?: string | null;
    nif?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    relationship: PartnerRelationship;
    source: PartnerDataSource;
  }): BillingPartnerRecord => {
    const cleanName = params.name.trim();
    const cleanNif = normalizeNifKey(params.nif);
    const existing = findExisting(params.entityId, cleanNif, cleanName, params.tradeName);
    if (existing) {
      existing.relationshipType = mergeRelationship(existing.relationshipType, params.relationship);
      addSource(existing.sources, params.source);
      if (!existing.entityId && params.entityId) existing.entityId = params.entityId;
      if (!existing.nif && cleanNif) existing.nif = cleanNif;
      if (!existing.tradeName && params.tradeName?.trim()) {
        existing.tradeName = params.tradeName.trim();
      }
      if (!existing.email && params.email?.trim()) existing.email = params.email.trim();
      if (!existing.phone && params.phone?.trim()) existing.phone = params.phone.trim();
      if (!existing.address && params.address?.trim()) existing.address = params.address.trim();
      if (!existing.city && params.city?.trim()) existing.city = params.city.trim();
      registerIndices(existing);
      return existing;
    }

    const key =
      (params.entityId && `ent:${params.entityId}`) ||
      (cleanNif && `nif:${cleanNif}`) ||
      `name:${normalizeNameKey(cleanName)}`;

    const created: BillingPartnerRecord = {
      key,
      entityId: params.entityId || null,
      name: cleanName || cleanNif || 'Entidade',
      tradeName: params.tradeName?.trim() || null,
      nif: cleanNif,
      email: params.email?.trim() || null,
      phone: params.phone?.trim() || null,
      address: params.address?.trim() || null,
      city: params.city?.trim() || null,
      relationshipType: params.relationship,
      sources: [params.source],
      salesInvoicesCount: 0,
      salesTotalBilled: 0,
      lastSaleAt: null,
      purchaseInvoicesCount: 0,
      purchaseTotalBilled: 0,
      lastPurchaseAt: null,
      crmContact: null,
    };
    records.push(created);
    registerIndices(created);
    return created;
  };

  for (const entity of input.entities) {
    const nameKey = normalizeNameKey(entity.name);
    const nifKey = normalizeNifKey(entity.tax_id);
    if (!nifKey && (!nameKey || nameKey === 'consumidor final')) continue;
    upsertPartner({
      entityId: entity.id,
      name: entity.name,
      tradeName: entity.trade_name,
      nif: entity.tax_id,
      email: entity.email,
      phone: entity.phone,
      address: entity.address_detail,
      city: entity.city || entity.province,
      relationship: normalizeEntityRelationship(entity.entity_type),
      source: 'ENTITIES',
    });
  }

  for (const inv of input.invoicingCustomers) {
    const rec = upsertPartner({
      name: inv.customer_name,
      nif: inv.customer_nif,
      address: inv.customer_address,
      city: inv.customer_city,
      relationship: 'CUSTOMER',
      source: 'INVOICING',
    });
    rec.salesInvoicesCount += Number(inv.invoices_count || 0);
    rec.salesTotalBilled += Number(inv.total_billed || 0);
    rec.lastSaleAt = pickLatestDate(rec.lastSaleAt, inv.last_invoice_at);
  }

  const seenSupplierDocs = new Set<string>();

  for (const supInv of input.supplierInvoices) {
    if (!supInv.supplier_name?.trim()) continue;
    const rec = upsertPartner({
      entityId: supInv.supplier_id,
      name: supInv.supplier_name,
      nif: supInv.supplier_nif,
      relationship: 'SUPPLIER',
      source: 'PURCHASES',
    });
    rec.purchaseInvoicesCount += 1;
    rec.purchaseTotalBilled += Number(supInv.gross_total || 0);
    rec.lastPurchaseAt = pickLatestDate(rec.lastPurchaseAt, supInv.issue_date || supInv.created_at);
    const docKey = `${rec.key}::${(supInv.supplier_invoice_number || '').trim().toUpperCase()}`;
    seenSupplierDocs.add(docKey);
  }

  for (const payable of input.payables) {
    if (!payable.supplier_name?.trim()) continue;
    const rec = upsertPartner({
      entityId: payable.supplier_id,
      name: payable.supplier_name,
      nif: payable.supplier_nif,
      relationship: 'SUPPLIER',
      source: 'TREASURY',
    });
    const docKey = `${rec.key}::${(payable.invoice_number || '').trim().toUpperCase()}`;
    if (!seenSupplierDocs.has(docKey)) {
      seenSupplierDocs.add(docKey);
      rec.purchaseInvoicesCount += 1;
      rec.purchaseTotalBilled += Number(payable.gross_total || 0);
      rec.lastPurchaseAt = pickLatestDate(
        rec.lastPurchaseAt,
        payable.issue_date || payable.created_at
      );
    }
  }

  for (const rec of records) {
    const recNif = normalizeNifKey(rec.nif);
    const recName = normalizeNameKey(rec.name);
    const recTrade = normalizeNameKey(rec.tradeName);

    const matched = input.crmContacts.find((c) => {
      if (rec.entityId && c.external_entity_id && rec.entityId === c.external_entity_id) {
        return true;
      }
      const cNif = normalizeNifKey(c.nif);
      if (recNif && cNif && recNif === cNif) {
        return true;
      }
      const cFull = normalizeNameKey(c.full_name);
      const cComp = normalizeNameKey(c.company_name);
      return (
        (recName !== '' && (cFull === recName || cComp === recName)) ||
        (recTrade !== '' && (cFull === recTrade || cComp === recTrade))
      );
    });

    rec.crmContact = matched || null;
  }

  records.sort((a, b) => {
    const volA = a.salesTotalBilled + a.purchaseTotalBilled;
    const volB = b.salesTotalBilled + b.purchaseTotalBilled;
    if (volB !== volA) return volB - volA;
    return a.name.localeCompare(b.name, 'pt');
  });

  return records;
}

export function partnerToSyncItem(
  partner: BillingPartnerRecord,
  stage?: 'NEW' | 'QUALIFIED'
): SyncCrmContactItem {
  const source = partner.sources.includes('INVOICING')
    ? 'INVOICING'
    : partner.sources.includes('PURCHASES')
      ? 'PURCHASES'
      : partner.sources.includes('TREASURY')
        ? 'TREASURY'
        : 'ENTITIES';

  return {
    full_name: partner.name,
    company_name: partner.tradeName || partner.name,
    nif: partner.nif,
    email: partner.email,
    phone: partner.phone,
    address: partner.address,
    city: partner.city,
    relationship_type: partner.relationshipType as RelationshipType,
    source,
    stage,
    external_entity_id: partner.entityId,
  };
}
