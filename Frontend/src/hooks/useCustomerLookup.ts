import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  FiscalCustomerSuggestion,
  Invoice,
  invoicingApi,
  Proforma,
} from '../api/invoicing';
import { CommercialEntity } from '../api/inventory';

export interface CustomerLookupOption {
  nif: string;
  name: string;
  address?: string;
  city?: string;
  country?: string;
  invoicesCount: number;
  lastInvoiceAt?: string | null;
  source: 'INVOICING' | 'CATALOG' | 'BOTH';
}

export function normalizeLookupText(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeLookupNif(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned || cleaned === '999999999' || cleaned === 'CONSUMIDOR FINAL') {
    return null;
  }
  return cleaned;
}

export function isGenericCustomerInput(name?: string | null, nif?: string | null): boolean {
  const normName = normalizeLookupText(name);
  const cleanedNif = (nif || '').trim().toUpperCase();
  return (
    normName === 'consumidor final' ||
    cleanedNif === '999999999' ||
    cleanedNif === 'CONSUMIDOR FINAL'
  );
}

interface UseCustomerLookupParams {
  tenantId?: string;
  searchText: string;
  entities?: CommercialEntity[];
  invoices?: Invoice[];
  proformas?: Proforma[];
  enabled?: boolean;
  limit?: number;
}

export function useCustomerLookup({
  tenantId,
  searchText,
  entities = [],
  invoices = [],
  proformas = [],
  enabled = true,
  limit = 15,
}: UseCustomerLookupParams) {
  const trimmedSearch = searchText.trim();
  const isSearchable =
    enabled &&
    Boolean(tenantId) &&
    trimmedSearch.length > 0 &&
    normalizeLookupText(trimmedSearch) !== 'consumidor final';

  const [debouncedQuery, setDebouncedQuery] = useState(trimmedSearch);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmedSearch);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [trimmedSearch]);

  const { data: recentFiscalCustomers = [] } = useQuery<FiscalCustomerSuggestion[]>({
    queryKey: ['fiscal_customers', tenantId, 'recent'],
    queryFn: () => invoicingApi.searchCustomers({ limit: 50 }),
    enabled: Boolean(tenantId) && enabled,
    staleTime: 60_000,
    retry: false,
  });

  const {
    data: remoteMatches = [],
    isFetching: isRemoteFetching,
  } = useQuery<FiscalCustomerSuggestion[]>({
    queryKey: ['fiscal_customers', tenantId, 'search', debouncedQuery, limit],
    queryFn: () => invoicingApi.searchCustomers({ q: debouncedQuery, limit }),
    enabled:
      isSearchable &&
      debouncedQuery.length > 0 &&
      normalizeLookupText(debouncedQuery) !== 'consumidor final',
    staleTime: 30_000,
    retry: false,
  });

  const allCustomers = useMemo(() => {
    const byNif = new Map<string, CustomerLookupOption>();

    const upsert = (item: {
      nif?: string | null;
      name?: string | null;
      address?: string | null;
      city?: string | null;
      country?: string | null;
      invoicesCount?: number;
      lastInvoiceAt?: string | null;
      source: 'INVOICING' | 'CATALOG';
    }) => {
      const nif = normalizeLookupNif(item.nif);
      const name = (item.name || '').trim();
      if (!nif || !name || normalizeLookupText(name) === 'consumidor final') {
        return;
      }
      const existing = byNif.get(nif);
      if (!existing) {
        byNif.set(nif, {
          nif,
          name,
          address: item.address?.trim() || undefined,
          city: item.city?.trim() || undefined,
          country: item.country?.trim() || undefined,
          invoicesCount: item.invoicesCount ?? 0,
          lastInvoiceAt: item.lastInvoiceAt ?? null,
          source: item.source,
        });
        return;
      }

      if (existing.source !== item.source) {
        existing.source = 'BOTH';
      }
      if (!existing.address && item.address?.trim()) {
        existing.address = item.address.trim();
      }
      if (!existing.city && item.city?.trim()) {
        existing.city = item.city.trim();
      }
      if (!existing.country && item.country?.trim()) {
        existing.country = item.country.trim();
      }
      if ((item.invoicesCount ?? 0) > existing.invoicesCount) {
        existing.invoicesCount = item.invoicesCount ?? existing.invoicesCount;
      }
      if (
        item.lastInvoiceAt &&
        (!existing.lastInvoiceAt ||
          new Date(item.lastInvoiceAt).getTime() > new Date(existing.lastInvoiceAt).getTime())
      ) {
        existing.lastInvoiceAt = item.lastInvoiceAt;
        existing.name = name;
      }
    };

    for (const c of remoteMatches) {
      upsert({
        nif: c.customerNif,
        name: c.customerName,
        address: c.customerAddress,
        city: c.customerCity,
        country: c.customerCountry,
        invoicesCount: c.invoicesCount,
        lastInvoiceAt: c.lastInvoiceAt,
        source: 'INVOICING',
      });
    }

    for (const c of recentFiscalCustomers) {
      upsert({
        nif: c.customerNif,
        name: c.customerName,
        address: c.customerAddress,
        city: c.customerCity,
        country: c.customerCountry,
        invoicesCount: c.invoicesCount,
        lastInvoiceAt: c.lastInvoiceAt,
        source: 'INVOICING',
      });
    }

    for (const inv of invoices) {
      upsert({
        nif: inv.customerNif,
        name: inv.customerName,
        address: inv.customerAddress,
        city: inv.customerCity,
        country: inv.customerCountry,
        invoicesCount: 1,
        lastInvoiceAt: inv.issuedAt,
        source: 'INVOICING',
      });
    }

    for (const pf of proformas) {
      upsert({
        nif: pf.customerNif,
        name: pf.customerName,
        address: pf.customerAddress,
        city: pf.customerCity,
        country: pf.customerCountry,
        invoicesCount: 1,
        lastInvoiceAt: pf.createdAt,
        source: 'INVOICING',
      });
    }

    for (const ent of entities) {
      if (ent.entity_type !== 'CUSTOMER' && ent.entity_type !== 'BOTH') {
        continue;
      }
      upsert({
        nif: ent.tax_id,
        name: ent.name,
        address: ent.address_detail,
        city: ent.city || ent.province,
        country: ent.country_code,
        invoicesCount: 0,
        lastInvoiceAt: null,
        source: 'CATALOG',
      });
    }

    return Array.from(byNif.values());
  }, [remoteMatches, recentFiscalCustomers, invoices, proformas, entities]);

  const suggestions = useMemo(() => {
    if (!isSearchable) return [];
    const term = normalizeLookupText(trimmedSearch);
    const nifTerm = trimmedSearch.toUpperCase();

    return allCustomers
      .filter((c) => {
        const normName = normalizeLookupText(c.name);
        return normName.includes(term) || c.nif.includes(nifTerm);
      })
      .sort((a, b) => {
        const aName = normalizeLookupText(a.name);
        const bName = normalizeLookupText(b.name);
        const aRank = aName.startsWith(term) ? 0 : a.nif.startsWith(nifTerm) ? 1 : 2;
        const bRank = bName.startsWith(term) ? 0 : b.nif.startsWith(nifTerm) ? 1 : 2;
        if (aRank !== bRank) return aRank - bRank;
        if (b.invoicesCount !== a.invoicesCount) return b.invoicesCount - a.invoicesCount;
        return a.name.localeCompare(b.name, 'pt');
      })
      .slice(0, limit);
  }, [allCustomers, isSearchable, trimmedSearch, limit]);

  const hasExactNameMatch = useMemo(() => {
    if (!isSearchable) return false;
    const term = normalizeLookupText(trimmedSearch);
    return suggestions.some((c) => normalizeLookupText(c.name) === term);
  }, [isSearchable, suggestions, trimmedSearch]);

  const findByNif = (nif?: string | null): CustomerLookupOption | undefined => {
    const normalized = normalizeLookupNif(nif);
    if (!normalized) return undefined;
    return allCustomers.find((c) => c.nif === normalized);
  };

  const isSearching =
    isSearchable && (isRemoteFetching || debouncedQuery !== trimmedSearch);

  return {
    suggestions,
    allCustomers,
    isSearching,
    isSearchable,
    hasExactNameMatch,
    findByNif,
  };
}
