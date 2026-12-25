import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Briefcase,
  PlusCircle,
  Users,
  Award,
  PhoneCall,
  CheckCircle2,
  FileText,
  Receipt,
  ArrowRight,
  X,
  Trash2,
  LayoutGrid,
  List,
  RefreshCw,
  ShieldCheck,
  Search,
  ShoppingCart,
  Truck,
  Building2,
  Clock,
  Eye,
  Upload,
  Download,
  Pencil,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge, StatusType } from '../../components/common/StatusBadge';
import {
  ContactStage,
  CrmCampaign,
  CrmSalesperson,
  CrmLineInput,
  CrmOpportunity,
  LostReasonCode,
  OpportunityStage,
  RelationshipType,
  SyncCrmContactItem,
  crmApi,
} from '../../api/crm';
import { inventoryApi } from '../../api/inventory';
import { purchasesApi } from '../../api/purchases';
import { treasuryApi } from '../../api/treasury';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';
import {
  BillingPartnerRecord,
  PartnerDataSource,
  buildBillingPartners,
  partnerToSyncItem,
} from './billingPartners';
import {
  ContactDrawer360,
  LostReasonModal,
  OpportunityDrawer360,
  productToCrmLine,
} from './CrmDrawers';
import { AccountsB2BTab, ForecastAuditTab } from './CrmEnterpriseTabs';
import { CrmCampaignsTab } from './CrmCampaignsTab';
import { CrmAlertsTab, CsvImportModal, downloadContactsCsv } from './CrmPhase3Tools';

type CrmTab =
  | 'pipeline'
  | 'accounts'
  | 'billing'
  | 'contacts'
  | 'activities'
  | 'alerts'
  | 'forecast'
  | 'salespeople'
  | 'campaigns';
type BillingRelationFilter = 'ALL' | 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
type BillingValidationFilter = 'ALL' | 'UNSYNCED' | 'PENDING' | 'VALIDATED';

const PIPELINE_STAGES: Array<{ key: OpportunityStage; label: string; color: string }> = [
  { key: 'LEAD', label: 'Lead', color: 'border-slate-300 dark:border-slate-700' },
  { key: 'QUALIFIED', label: 'Qualificado', color: 'border-sky-400 dark:border-sky-600' },
  { key: 'PROPOSAL', label: 'Proposta / Proforma', color: 'border-indigo-400 dark:border-indigo-600' },
  { key: 'NEGOTIATION', label: 'Negociação', color: 'border-amber-400 dark:border-amber-600' },
  { key: 'WON', label: 'Ganho', color: 'border-emerald-500 dark:border-emerald-500' },
  { key: 'LOST', label: 'Perdido', color: 'border-rose-400 dark:border-rose-600' },
];

const CONTACT_STAGE_LABELS: Record<ContactStage, { label: string; type: StatusType }> = {
  NEW: { label: 'Novo', type: 'acompanhar' },
  CONTACTED: { label: 'Contactado', type: 'medio' },
  QUALIFIED: { label: 'Qualificado', type: 'ok' },
  CONVERTED: { label: 'Convertido', type: 'ok' },
  DISQUALIFIED: { label: 'Descartado', type: 'critico' },
};

const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  CALL: 'Chamada',
  EMAIL: 'Email',
  MEETING: 'Reunião',
  WHATSAPP: 'WhatsApp',
  PROPOSAL: 'Proposta',
  TASK: 'Tarefa',
  NOTE: 'Nota',
};

const SOURCE_LABELS: Record<string, string> = {
  DIRECT: 'Contacto Direto',
  WEBSITE: 'Website / Landing',
  REFERRAL: 'Recomendação',
  COLD_CALL: 'Prospeção Ativa',
  SOCIAL: 'Redes Sociais',
  EVENT: 'Evento / Feira',
  PARTNER: 'Parceiro',
  INVOICING: 'Faturação',
  PURCHASES: 'Compras',
  TREASURY: 'Tesouraria',
  ENTITIES: 'Entidades',
};

const RELATIONSHIP_META: Record<
  RelationshipType,
  { label: string; badgeClass: string }
> = {
  CUSTOMER: {
    label: 'Cliente (Compra)',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  },
  SUPPLIER: {
    label: 'Fornecedor (Vende)',
    badgeClass:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  },
  BOTH: {
    label: 'Cliente & Fornecedor',
    badgeClass:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
  },
  LEAD: {
    label: 'Lead / Potencial',
    badgeClass:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
};

const PARTNER_SOURCE_LABELS: Record<PartnerDataSource, string> = {
  ENTITIES: 'Entidades',
  INVOICING: 'Faturação',
  PURCHASES: 'Compras',
  TREASURY: 'Tesouraria',
};

export const CrmView: React.FC = () => {
  const { activeTenant } = useAuthStore();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<CrmTab>('pipeline');
  const [pipelineMode, setPipelineMode] = useState<'kanban' | 'table'>('kanban');
  const [salespersonFilter, setSalespersonFilter] = useState<string>('ALL');
  const [billingRelationFilter, setBillingRelationFilter] = useState<BillingRelationFilter>('ALL');
  const [billingValidationFilter, setBillingValidationFilter] =
    useState<BillingValidationFilter>('ALL');
  const [billingSearch, setBillingSearch] = useState('');
  const [contactRelationFilter, setContactRelationFilter] = useState<string>('ALL');
  const [contactStageFilter, setContactStageFilter] = useState<string>('ALL');
  const [contactSearch, setContactSearch] = useState('');

  const [showOppModal, setShowOppModal] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [showActivityModal, setShowActivityModal] = useState(false);
  const [showSalespersonModal, setShowSalespersonModal] = useState(false);
  const [editingSalesperson, setEditingSalesperson] = useState<CrmSalesperson | null>(null);
  const [selectedOppId, setSelectedOppId] = useState<string | null>(null);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [pendingLostOpp, setPendingLostOpp] = useState<CrmOpportunity | null>(null);
  const [newOppProductId, setNewOppProductId] = useState('');
  const [showCsvImportModal, setShowCsvImportModal] = useState(false);

  const [oppForm, setOppForm] = useState({
    title: '',
    customer_name: '',
    customer_nif: '',
    customer_address: '',
    customer_city: 'Luanda',
    salesperson_id: '',
    campaign_id: '',
    stage: 'LEAD' as OpportunityStage,
    expected_value: '',
    expected_close_date: '',
    notes: '',
    items: [
      {
        productCode: 'SRV-001',
        description: '',
        quantity: 1,
        unitPrice: 0,
        taxRate: 14,
        isService: true,
      },
    ] as CrmLineInput[],
  });

  const [contactForm, setContactForm] = useState({
    full_name: '',
    company_name: '',
    nif: '',
    email: '',
    phone: '',
    city: 'Luanda',
    source: 'DIRECT',
    stage: 'NEW' as ContactStage,
    relationship_type: 'CUSTOMER' as RelationshipType,
    salesperson_id: '',
    campaign_id: '',
    notes: '',
  });

  const [activityForm, setActivityForm] = useState({
    opportunity_id: '',
    contact_id: '',
    activity_type: 'CALL',
    subject: '',
    description: '',
    due_at: '',
    assigned_to: '',
  });

  const [spForm, setSpForm] = useState({
    name: '',
    user_id: '',
    email: '',
    phone: '',
    commission_rate_pct: '5',
    monthly_target: '5000000',
    is_active: true,
  });

  const dashboardQuery = useQuery({
    queryKey: ['crm_dashboard', activeTenant?.id],
    queryFn: crmApi.getDashboard,
    enabled: Boolean(activeTenant?.id),
  });

  const salespeopleQuery = useQuery({
    queryKey: ['crm_salespeople', activeTenant?.id],
    queryFn: crmApi.listSalespeople,
    enabled: Boolean(activeTenant?.id),
  });

  const campaignsQuery = useQuery({
    queryKey: ['crm_campaigns', activeTenant?.id],
    queryFn: crmApi.listCampaigns,
    enabled: Boolean(activeTenant?.id),
  });

  const contactsQuery = useQuery({
    queryKey: ['crm_contacts', activeTenant?.id],
    queryFn: () => crmApi.listContacts(),
    enabled: Boolean(activeTenant?.id),
  });

  const opportunitiesQuery = useQuery({
    queryKey: ['crm_opportunities', activeTenant?.id, salespersonFilter],
    queryFn: () => crmApi.listOpportunities({ salesperson_id: salespersonFilter }),
    enabled: Boolean(activeTenant?.id),
  });

  const activitiesQuery = useQuery({
    queryKey: ['crm_activities', activeTenant?.id],
    queryFn: () => crmApi.listActivities(),
    enabled: Boolean(activeTenant?.id),
  });

  const invoicingCustomersQuery = useQuery({
    queryKey: ['crm_invoicing_customers', activeTenant?.id],
    queryFn: () => crmApi.listInvoicingCustomers(),
    enabled: Boolean(activeTenant?.id),
  });

  const entitiesQuery = useQuery({
    queryKey: ['crm_commercial_entities', activeTenant?.id],
    queryFn: () => inventoryApi.listEntities({ limit: 500 }),
    enabled: Boolean(activeTenant?.id),
  });

  const supplierInvoicesQuery = useQuery({
    queryKey: ['crm_supplier_invoices', activeTenant?.id],
    queryFn: () => purchasesApi.listSupplierInvoices(),
    enabled: Boolean(activeTenant?.id),
  });

  const payablesQuery = useQuery({
    queryKey: ['crm_treasury_payables', activeTenant?.id],
    queryFn: () => treasuryApi.listPayables(),
    enabled: Boolean(activeTenant?.id),
  });

  const productsQuery = useQuery({
    queryKey: ['crm_catalog_products', activeTenant?.id],
    queryFn: () => inventoryApi.listAllProducts(),
    enabled: Boolean(activeTenant?.id),
  });

  const receivablesQuery = useQuery({
    queryKey: ['crm_treasury_receivables', activeTenant?.id],
    queryFn: () => treasuryApi.listReceivables(500),
    enabled: Boolean(activeTenant?.id),
  });

  const alertsQuery = useQuery({
    queryKey: ['crm_alerts', activeTenant?.id],
    queryFn: crmApi.listAlerts,
    enabled: Boolean(activeTenant?.id),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['crm_dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['crm_salespeople'] });
    queryClient.invalidateQueries({ queryKey: ['crm_campaigns'] });
    queryClient.invalidateQueries({ queryKey: ['crm_contacts'] });
    queryClient.invalidateQueries({ queryKey: ['crm_opportunities'] });
    queryClient.invalidateQueries({ queryKey: ['crm_activities'] });
    queryClient.invalidateQueries({ queryKey: ['crm_invoicing_customers'] });
    queryClient.invalidateQueries({ queryKey: ['crm_commercial_entities'] });
    queryClient.invalidateQueries({ queryKey: ['crm_supplier_invoices'] });
    queryClient.invalidateQueries({ queryKey: ['crm_treasury_payables'] });
    queryClient.invalidateQueries({ queryKey: ['crm_opportunity_timeline'] });
    queryClient.invalidateQueries({ queryKey: ['crm_contact_profile'] });
    queryClient.invalidateQueries({ queryKey: ['crm_accounts'] });
    queryClient.invalidateQueries({ queryKey: ['crm_account_360'] });
    queryClient.invalidateQueries({ queryKey: ['crm_forecast'] });
    queryClient.invalidateQueries({ queryKey: ['crm_contact_duplicates'] });
    queryClient.invalidateQueries({ queryKey: ['crm_audit_logs'] });
    queryClient.invalidateQueries({ queryKey: ['crm_alerts'] });
    queryClient.invalidateQueries({ queryKey: ['invoices'] });
    queryClient.invalidateQueries({ queryKey: ['proformas'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard_invoicing_summary'] });
    queryClient.invalidateQueries({ queryKey: ['fiscal_map_withholding'] });
    queryClient.invalidateQueries({ queryKey: ['fiscal_map_stamp_duty'] });
    queryClient.invalidateQueries({ queryKey: ['fiscal_map_vat_customers'] });
    queryClient.invalidateQueries({ queryKey: ['mobile_crm_dash'] });
  };

  const createOppMutation = useMutation({
    mutationFn: () => {
      const validItems = oppForm.items.filter((i) => i.description.trim() && i.unitPrice > 0);
      return crmApi.createOpportunity({
        title: oppForm.title,
        customer_name: oppForm.customer_name,
        customer_nif: oppForm.customer_nif || null,
        customer_address: oppForm.customer_address || null,
        customer_city: oppForm.customer_city || null,
        salesperson_id: oppForm.salesperson_id || null,
        campaign_id: oppForm.campaign_id || null,
        stage: oppForm.stage,
        expected_value: validItems.length > 0 ? undefined : oppForm.expected_value || '0',
        expected_close_date: oppForm.expected_close_date || null,
        items: validItems,
        notes: oppForm.notes || null,
      });
    },
    onSuccess: (created) => {
      invalidateAll();
      setShowOppModal(false);
      setOppForm({
        title: '',
        customer_name: '',
        customer_nif: '',
        customer_address: '',
        customer_city: 'Luanda',
        salesperson_id: '',
        campaign_id: '',
        stage: 'LEAD',
        expected_value: '',
        expected_close_date: '',
        notes: '',
        items: [
          {
            productCode: 'SRV-001',
            description: '',
            quantity: 1,
            unitPrice: 0,
            taxRate: 14,
            isService: true,
          },
        ],
      });
      toast.success(`Oportunidade ${created.opportunity_code} criada no funil!`);
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao criar oportunidade.'),
  });

  const stageMutation = useMutation({
    mutationFn: ({
      id,
      stage,
      lost_reason_code,
      lost_reason,
    }: {
      id: string;
      stage: OpportunityStage;
      lost_reason_code?: LostReasonCode;
      lost_reason?: string | null;
    }) => crmApi.updateOpportunityStage(id, { stage, lost_reason_code, lost_reason }),
    onSuccess: () => {
      invalidateAll();
      setPendingLostOpp(null);
      toast.success('Etapa atualizada no funil comercial.');
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao alterar etapa.'),
  });

  const toProformaMutation = useMutation({
    mutationFn: (id: string) => crmApi.convertToProforma(id),
    onSuccess: (res) => {
      invalidateAll();
      toast.success(`Proforma ${res.proforma_number} gerada em 1 clique!`);
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao gerar proforma.'),
  });

  const toInvoiceMutation = useMutation({
    mutationFn: (id: string) => crmApi.convertToInvoice(id, { document_type: 'FT' }),
    onSuccess: (res) => {
      invalidateAll();
      toast.success(
        `Fatura ${res.invoice_number} emitida! Negócio fechado como Ganho.`
      );
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao converter em fatura.'),
  });

  const createContactMutation = useMutation({
    mutationFn: () =>
      crmApi.createContact({
        full_name: contactForm.full_name,
        company_name: contactForm.company_name || null,
        nif: contactForm.nif || null,
        email: contactForm.email || null,
        phone: contactForm.phone || null,
        city: contactForm.city || null,
        source: contactForm.source,
        stage: contactForm.stage,
        relationship_type: contactForm.relationship_type,
        salesperson_id: contactForm.salesperson_id || null,
        campaign_id: contactForm.campaign_id || null,
        notes: contactForm.notes || null,
      }),
    onSuccess: (created) => {
      invalidateAll();
      setShowContactModal(false);
      setContactForm({
        full_name: '',
        company_name: '',
        nif: '',
        email: '',
        phone: '',
        city: 'Luanda',
        source: 'DIRECT',
        stage: 'NEW',
        relationship_type: 'CUSTOMER',
        salesperson_id: '',
        campaign_id: '',
        notes: '',
      });
      toast.success(`Contacto ${created.contact_code} registado!`);
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao criar contacto.'),
  });

  const updateContactMutation = useMutation({
    mutationFn: ({
      id,
      stage,
      relationship_type,
    }: {
      id: string;
      stage?: ContactStage;
      relationship_type?: RelationshipType;
    }) => crmApi.updateContact(id, { stage, relationship_type }),
    onSuccess: () => {
      invalidateAll();
      toast.success('Contacto atualizado no CRM.');
    },
    onError: (err: any) =>
      toast.error(
        err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao atualizar contacto.'
      ),
  });

  const syncPartnersMutation = useMutation({
    mutationFn: (payload: { items: SyncCrmContactItem[]; validate?: boolean }) =>
      crmApi.syncContacts(payload.items),
    onSuccess: (res, variables) => {
      invalidateAll();
      const action = variables.validate ? 'Validação CRM concluída' : 'Sincronização concluída';
      toast.success(
        `${action}: ${res.created_count} criado(s), ${res.updated_count} atualizado(s), ${res.skipped_count} sem alterações.`
      );
    },
    onError: (err: any) =>
      toast.error(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          'Erro ao sincronizar parceiros com o CRM.'
      ),
  });

  const convertContactMutation = useMutation({
    mutationFn: (id: string) => crmApi.convertContactToOpportunity(id),
    onSuccess: (opp) => {
      invalidateAll();
      setActiveTab('pipeline');
      toast.success(`Lead convertido na oportunidade ${opp.opportunity_code}!`);
    },
    onError: () => toast.error('Erro ao converter lead.'),
  });

  const createActivityMutation = useMutation({
    mutationFn: () =>
      crmApi.createActivity({
        opportunity_id: activityForm.opportunity_id || null,
        contact_id: activityForm.contact_id || null,
        activity_type: activityForm.activity_type,
        subject: activityForm.subject,
        description: activityForm.description || null,
        due_at: activityForm.due_at ? new Date(activityForm.due_at).toISOString() : null,
        assigned_to: activityForm.assigned_to || null,
      }),
    onSuccess: () => {
      invalidateAll();
      setShowActivityModal(false);
      setActivityForm({
        opportunity_id: '',
        contact_id: '',
        activity_type: 'CALL',
        subject: '',
        description: '',
        due_at: '',
        assigned_to: '',
      });
      toast.success('Follow-up registado com sucesso!');
    },
    onError: () => toast.error('Erro ao registar follow-up.'),
  });

  const completeActivityMutation = useMutation({
    mutationFn: (id: string) => crmApi.completeActivity(id),
    onSuccess: () => {
      invalidateAll();
      toast.success('Interação concluída.');
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao concluir interação.'),
  });

  const cancelActivityMutation = useMutation({
    mutationFn: (id: string) => crmApi.cancelActivity(id),
    onSuccess: () => {
      invalidateAll();
      toast.success('Follow-up cancelado.');
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao cancelar follow-up.'),
  });

  const createSalespersonMutation = useMutation({
    mutationFn: () =>
      crmApi.createSalesperson({
        name: spForm.name,
        user_id: spForm.user_id || null,
        email: spForm.email || null,
        phone: spForm.phone || null,
        commission_rate_pct: spForm.commission_rate_pct || '5',
        monthly_target: spForm.monthly_target || '0',
      }),
    onSuccess: () => {
      invalidateAll();
      setShowSalespersonModal(false);
      setSpForm({
        name: '',
        user_id: '',
        email: '',
        phone: '',
        commission_rate_pct: '5',
        monthly_target: '5000000',
        is_active: true,
      });
      setEditingSalesperson(null);
      toast.success('Vendedor adicionado à equipa comercial!');
    },
    onError: () => toast.error('Erro ao criar vendedor.'),
  });

  const updateSalespersonMutation = useMutation({
    mutationFn: () =>
      crmApi.updateSalesperson(editingSalesperson!.id, {
        name: spForm.name,
        user_id: spForm.user_id || null,
        email: spForm.email || null,
        phone: spForm.phone || null,
        commission_rate_pct: spForm.commission_rate_pct || '5',
        monthly_target: spForm.monthly_target || '0',
        is_active: spForm.is_active,
      }),
    onSuccess: () => {
      invalidateAll();
      setShowSalespersonModal(false);
      setEditingSalesperson(null);
      toast.success('Dados do vendedor atualizados.');
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao atualizar vendedor.'),
  });

  const dash = dashboardQuery.data;
  const salespeople = salespeopleQuery.data || [];
  const campaigns: CrmCampaign[] = campaignsQuery.data || [];
  const contacts = contactsQuery.data || [];
  const opportunities = opportunitiesQuery.data || [];
  const activities = activitiesQuery.data || [];

  const billingPartners = useMemo(
    () =>
      buildBillingPartners({
        entities: entitiesQuery.data || [],
        invoicingCustomers: invoicingCustomersQuery.data || [],
        supplierInvoices: supplierInvoicesQuery.data || [],
        payables: payablesQuery.data || [],
        crmContacts: contacts,
      }),
    [
      entitiesQuery.data,
      invoicingCustomersQuery.data,
      supplierInvoicesQuery.data,
      payablesQuery.data,
      contacts,
    ]
  );

  const isPartnerValidated = (p: BillingPartnerRecord) =>
    Boolean(
      p.crmContact && (p.crmContact.stage === 'QUALIFIED' || p.crmContact.stage === 'CONVERTED')
    );

  const billingStats = useMemo(() => {
    let buyersCount = 0;
    let suppliersCount = 0;
    let bothCount = 0;
    let salesTotal = 0;
    let purchasesTotal = 0;
    let unsyncedCount = 0;
    let pendingValidationCount = 0;
    let validatedCount = 0;

    for (const p of billingPartners) {
      if (p.relationshipType === 'CUSTOMER' || p.relationshipType === 'BOTH') buyersCount += 1;
      if (p.relationshipType === 'SUPPLIER' || p.relationshipType === 'BOTH') suppliersCount += 1;
      if (p.relationshipType === 'BOTH') bothCount += 1;
      salesTotal += p.salesTotalBilled;
      purchasesTotal += p.purchaseTotalBilled;

      if (!p.crmContact) {
        unsyncedCount += 1;
        pendingValidationCount += 1;
      } else if (isPartnerValidated(p)) {
        validatedCount += 1;
      } else if (p.crmContact.stage !== 'DISQUALIFIED') {
        pendingValidationCount += 1;
      }
    }

    return {
      total: billingPartners.length,
      buyersCount,
      suppliersCount,
      bothCount,
      salesTotal,
      purchasesTotal,
      unsyncedCount,
      pendingValidationCount,
      validatedCount,
    };
  }, [billingPartners]);

  const filteredBillingPartners = useMemo(() => {
    const q = billingSearch.trim().toLowerCase();
    return billingPartners.filter((p) => {
      if (billingRelationFilter === 'CUSTOMER') {
        if (p.relationshipType !== 'CUSTOMER' && p.relationshipType !== 'BOTH') return false;
      } else if (billingRelationFilter === 'SUPPLIER') {
        if (p.relationshipType !== 'SUPPLIER' && p.relationshipType !== 'BOTH') return false;
      } else if (billingRelationFilter === 'BOTH') {
        if (p.relationshipType !== 'BOTH') return false;
      }

      if (billingValidationFilter === 'UNSYNCED' && p.crmContact) return false;
      if (billingValidationFilter === 'PENDING') {
        if (p.crmContact && (isPartnerValidated(p) || p.crmContact.stage === 'DISQUALIFIED')) {
          return false;
        }
      }
      if (billingValidationFilter === 'VALIDATED' && !isPartnerValidated(p)) return false;

      if (q) {
        const hay = [p.name, p.tradeName, p.nif, p.email, p.phone, p.city]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [billingPartners, billingRelationFilter, billingValidationFilter, billingSearch]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    return contacts.filter((c) => {
      const rel = c.relationship_type || 'CUSTOMER';
      if (contactRelationFilter === 'CUSTOMER' && rel !== 'CUSTOMER' && rel !== 'BOTH') {
        return false;
      }
      if (contactRelationFilter === 'SUPPLIER' && rel !== 'SUPPLIER' && rel !== 'BOTH') {
        return false;
      }
      if (
        contactRelationFilter !== 'ALL' &&
        contactRelationFilter !== 'CUSTOMER' &&
        contactRelationFilter !== 'SUPPLIER' &&
        rel !== contactRelationFilter
      ) {
        return false;
      }
      if (contactStageFilter !== 'ALL' && c.stage !== contactStageFilter) {
        return false;
      }
      if (q) {
        const hay = [c.full_name, c.company_name, c.nif, c.email, c.phone, c.contact_code]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [contacts, contactRelationFilter, contactStageFilter, contactSearch]);

  const billingLoading =
    invoicingCustomersQuery.isLoading ||
    entitiesQuery.isLoading ||
    supplierInvoicesQuery.isLoading ||
    payablesQuery.isLoading;
  const billingError =
    invoicingCustomersQuery.isError ||
    entitiesQuery.isError ||
    supplierInvoicesQuery.isError ||
    payablesQuery.isError ||
    productsQuery.isError ||
    receivablesQuery.isError;

  const handleSyncFilteredPartners = (validate: boolean) => {
    const targets = validate
      ? filteredBillingPartners.filter(
          (p) => !isPartnerValidated(p) && p.crmContact?.stage !== 'DISQUALIFIED'
        )
      : filteredBillingPartners.filter((p) => !p.crmContact);

    if (targets.length === 0) {
      toast.info(
        validate
          ? 'Todos os parceiros filtrados já estão validados no CRM.'
          : 'Todos os parceiros filtrados já estão importados no CRM.'
      );
      return;
    }

    syncPartnersMutation.mutate({
      items: targets.map((p) => partnerToSyncItem(p, validate ? 'QUALIFIED' : undefined)),
      validate,
    });
  };

  const renderOpportunityActions = (opp: CrmOpportunity) => (
    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
      {!opp.proforma_id && opp.stage !== 'LOST' && !opp.invoice_id && (
        <button
          onClick={() => toProformaMutation.mutate(opp.id)}
          disabled={toProformaMutation.isPending}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold"
          title="Gerar Proforma oficial em 1 clique"
        >
          <FileText className="w-3 h-3" />
          Proforma
        </button>
      )}
      {!opp.invoice_id && opp.stage !== 'LOST' && (
        <button
          onClick={() => toInvoiceMutation.mutate(opp.id)}
          disabled={toInvoiceMutation.isPending}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
          title="Converter em Fatura fiscal AGT em 1 clique"
        >
          <Receipt className="w-3 h-3" />
          Faturar
        </button>
      )}
      {opp.stage !== 'WON' && opp.stage !== 'LOST' && (
        <select
          value={opp.stage}
          onChange={(e) => {
            const nextStage = e.target.value as OpportunityStage;
            if (nextStage === 'LOST') {
              setPendingLostOpp(opp);
              return;
            }
            stageMutation.mutate({ id: opp.id, stage: nextStage });
          }}
          className="ml-auto px-1.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
        >
          {PIPELINE_STAGES.map((st) => (
            <option key={st.key} value={st.key}>
              {st.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Briefcase className="w-7 h-7 text-emerald-600" />
            CRM — Contactos, Funil &amp; Oportunidades
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Gestão de leads, funil comercial, follow-ups, equipa de vendas/comissões e conversão em 1 clique Oportunidade → Proforma → Fatura.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setActiveTab('billing')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-sm font-semibold hover:bg-emerald-100/80"
          >
            <Building2 className="w-4 h-4" />
            Faturação ({billingStats.total})
            {billingStats.pendingValidationCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[11px] bg-amber-500 text-white font-bold">
                {billingStats.pendingValidationCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setShowContactModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold hover:bg-slate-50"
          >
            <Users className="w-4 h-4 text-sky-600" />
            Novo Lead
          </button>
          <button
            onClick={() => setShowActivityModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold hover:bg-slate-50"
          >
            <PhoneCall className="w-4 h-4 text-amber-600" />
            Follow-up
          </button>
          <button
            onClick={() => setShowOppModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm"
          >
            <PlusCircle className="w-4 h-4" />
            Nova Oportunidade
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Pipeline Comercial Aberto
          </p>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            <KzAmount value={Number(dash?.open_pipeline_value || 0)} />
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Ponderado: <KzAmount value={Number(dash?.weighted_pipeline_value || 0)} /> ·{' '}
            {dash?.open_opportunities_count || 0} negócio(s)
            {(dash?.stalled_opportunities_count || 0) > 0 && (
              <span className="ml-1 text-amber-600 font-semibold">
                · {dash?.stalled_opportunities_count} parado(s)
              </span>
            )}
          </p>
        </GlassCard>

        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Negócios Ganhos
          </p>
          <div className="mt-2 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            <KzAmount value={Number(dash?.won_value_total || 0)} />
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {dash?.won_opportunities_count || 0} ganho(s) · Conversão: {dash?.conversion_rate_pct || 0}%
            {Number(dash?.avg_sales_cycle_days || 0) > 0
              ? ` · Ciclo médio: ${dash?.avg_sales_cycle_days}d`
              : ''}
          </p>
        </GlassCard>

        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Comissões Apuradas
          </p>
          <div className="mt-2 text-2xl font-bold text-indigo-600 dark:text-indigo-400">
            <KzAmount value={Number(dash?.total_commissions_earned || 0)} />
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {salespeople.length} vendedor(es) na equipa comercial
          </p>
        </GlassCard>

        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Follow-ups Pendentes
          </p>
          <div className="mt-2 text-2xl font-bold text-amber-600 dark:text-amber-400">
            {dash?.pending_followups_count || 0}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {dash?.overdue_followups_count || 0} em atraso · {dash?.total_contacts || 0} contacto(s)
          </p>
        </GlassCard>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 overflow-x-auto">
          {[
            { key: 'pipeline', label: `Funil & Oportunidades (${opportunities.length})` },
            { key: 'accounts', label: 'Contas B2B' },
            {
              key: 'billing',
              label: `Clientes & Fornecedores (${billingStats.total})`,
              badge: billingStats.pendingValidationCount,
            },
            { key: 'contacts', label: `Leads & Contactos (${contacts.length})` },
            { key: 'activities', label: `Interações (${activities.length})` },
            {
              key: 'alerts',
              label: 'Alertas & SLA',
              badge: alertsQuery.data?.total_count || 0,
            },
            { key: 'forecast', label: 'Forecast & Auditoria' },
            { key: 'salespeople', label: `Equipa (${salespeople.length})` },
            { key: 'campaigns', label: 'Campanhas & Resultados' },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key as CrmTab)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                activeTab === tab.key
                  ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              {tab.label}
              {tab.badge ? (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                  {tab.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {activeTab === 'pipeline' && (
          <div className="flex items-center gap-2 pb-2">
            <select
              value={salespersonFilter}
              onChange={(e) => setSalespersonFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            >
              <option value="ALL">Todos os Vendedores</option>
              {salespeople.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.name}
                </option>
              ))}
            </select>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
              <button
                onClick={() => setPipelineMode('kanban')}
                className={`p-1.5 ${
                  pipelineMode === 'kanban'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-500'
                }`}
                title="Vista Kanban"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPipelineMode('table')}
                className={`p-1.5 ${
                  pipelineMode === 'table'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-500'
                }`}
                title="Vista Tabela"
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Tab 1: Pipeline */}
      {activeTab === 'pipeline' && pipelineMode === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3">
          {PIPELINE_STAGES.map((stage) => {
            const stageOpps = opportunities.filter((o) => o.stage === stage.key);
            const stageTotal = stageOpps.reduce((acc, o) => acc + Number(o.expected_value || 0), 0);
            return (
              <div
                key={stage.key}
                className={`rounded-2xl border-t-4 ${stage.color} bg-slate-50/80 dark:bg-slate-900/50 p-3 space-y-3 min-h-[260px]`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    {stage.label}
                  </h3>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {stageOpps.length}
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-500">
                  <KzAmount value={stageTotal} />
                </div>

                <div className="space-y-2.5">
                  {stageOpps.map((opp) => (
                    <div
                      key={opp.id}
                      className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 shadow-sm space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          onClick={() => setSelectedOppId(opp.id)}
                          className="text-left text-xs font-bold text-slate-900 dark:text-white hover:text-emerald-600 leading-snug"
                        >
                          {opp.title}
                        </button>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {opp.probability_pct}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1">
                        <span>
                          {opp.customer_name}
                          {opp.salesperson_name ? ` · ${opp.salesperson_name}` : ''}
                        </span>
                        {opp.is_stalled && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200 text-[10px] font-semibold">
                            <Clock className="w-2.5 h-2.5" />
                            {opp.days_in_stage}d
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                        <KzAmount value={Number(opp.expected_value)} />
                      </div>
                      {(opp.proforma_number || opp.invoice_number) && (
                        <div className="flex flex-wrap gap-1 text-[10px] font-mono">
                          {opp.proforma_number && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300">
                              {opp.proforma_number}
                            </span>
                          )}
                          {opp.invoice_number && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300">
                              {opp.invoice_number}
                            </span>
                          )}
                        </div>
                      )}
                      {renderOpportunityActions(opp)}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {activeTab === 'pipeline' && pipelineMode === 'table' && (
        <GlassCard className="p-5 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 pr-4">Oportunidade</th>
                <th className="py-3 pr-4">Cliente</th>
                <th className="py-3 pr-4">Vendedor</th>
                <th className="py-3 pr-4">Etapa</th>
                <th className="py-3 pr-4 text-right">Valor</th>
                <th className="py-3 pr-4">Documentos</th>
                <th className="py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {opportunities.map((opp) => (
                <tr key={opp.id}>
                  <td className="py-3 pr-4">
                    <button
                      onClick={() => setSelectedOppId(opp.id)}
                      className="text-left font-semibold text-slate-900 dark:text-white hover:text-emerald-600"
                    >
                      {opp.opportunity_code} — {opp.title}
                    </button>
                    <div className="text-xs text-slate-500 flex items-center gap-2">
                      <span>Prob.: {opp.probability_pct}%</span>
                      {opp.is_stalled && (
                        <span className="inline-flex items-center gap-0.5 text-amber-600 font-semibold">
                          <Clock className="w-3 h-3" />
                          Parado {opp.days_in_stage}d
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 pr-4">{opp.customer_name}</td>
                  <td className="py-3 pr-4 text-xs text-slate-600">{opp.salesperson_name || '—'}</td>
                  <td className="py-3 pr-4">
                    <StatusBadge
                      status={
                        opp.stage === 'WON' ? 'ok' : opp.stage === 'LOST' ? 'critico' : 'acompanhar'
                      }
                      label={PIPELINE_STAGES.find((s) => s.key === opp.stage)?.label || opp.stage}
                    />
                  </td>
                  <td className="py-3 pr-4 text-right font-semibold">
                    <KzAmount value={Number(opp.expected_value)} />
                  </td>
                  <td className="py-3 pr-4 text-xs font-mono">
                    {opp.proforma_number && <div>PF: {opp.proforma_number}</div>}
                    {opp.invoice_number && (
                      <div className="text-emerald-600 font-semibold">FT: {opp.invoice_number}</div>
                    )}
                    {!opp.proforma_number && !opp.invoice_number && '—'}
                  </td>
                  <td className="py-3 text-right">{renderOpportunityActions(opp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </GlassCard>
      )}

      {activeTab === 'accounts' && (
        <AccountsB2BTab
          tenantId={activeTenant?.id}
          salespeople={salespeople}
          onUpdated={invalidateAll}
          onOpenContact={(cid) => setSelectedContactId(cid)}
          onOpenOpportunity={(oid) => setSelectedOppId(oid)}
        />
      )}

      {activeTab === 'alerts' && (
        <CrmAlertsTab
          alerts={alertsQuery.data}
          isLoading={alertsQuery.isLoading}
          onRefresh={invalidateAll}
          onOpenContact={(cid) => setSelectedContactId(cid)}
          onOpenOpportunity={(oid) => setSelectedOppId(oid)}
        />
      )}

      {activeTab === 'forecast' && (
        <ForecastAuditTab tenantId={activeTenant?.id} onUpdated={invalidateAll} />
      )}

      {activeTab === 'campaigns' && (
        <CrmCampaignsTab tenantId={activeTenant?.id} onUpdated={invalidateAll} />
      )}

      {activeTab === 'billing' && (
        <div className="space-y-4">
          {billingError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
              <span>
                Não foi possível carregar dados de faturação, compras, tesouraria ou inventário. Os totais e formulários podem estar incompletos.
              </span>
              <button
                onClick={() => {
                  invoicingCustomersQuery.refetch();
                  entitiesQuery.refetch();
                  supplierInvoicesQuery.refetch();
                  payablesQuery.refetch();
                  productsQuery.refetch();
                  receivablesQuery.refetch();
                }}
                className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold hover:bg-rose-100 dark:border-rose-800 dark:hover:bg-rose-900/40"
              >
                Tentar novamente
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <GlassCard className="p-4">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                <span>Clientes (Compram)</span>
                <ShoppingCart className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                {billingStats.buyersCount}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Vendas faturadas: <KzAmount value={billingStats.salesTotal} />
              </p>
            </GlassCard>

            <GlassCard className="p-4">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                <span>Fornecedores (Vendem)</span>
                <Truck className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-amber-600 dark:text-amber-400">
                {billingStats.suppliersCount}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Compras faturadas: <KzAmount value={billingStats.purchasesTotal} />
              </p>
            </GlassCard>

            <GlassCard className="p-4">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                <span>Parceiros Duplos</span>
                <Building2 className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-indigo-600 dark:text-indigo-400">
                {billingStats.bothCount}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Compram e fornecem à empresa
              </p>
            </GlassCard>

            <GlassCard className="p-4">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                <span>Validação CRM</span>
                <ShieldCheck className="w-4 h-4 text-sky-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                {billingStats.validatedCount}{' '}
                <span className="text-sm font-normal text-slate-500">/ {billingStats.total}</span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {billingStats.unsyncedCount} por importar · {billingStats.pendingValidationCount} por validar
              </p>
            </GlassCard>
          </div>

          <GlassCard className="p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { key: 'ALL', label: `Todos (${billingStats.total})` },
                  { key: 'CUSTOMER', label: `Compram à empresa (${billingStats.buyersCount})` },
                  { key: 'SUPPLIER', label: `Fornecem à empresa (${billingStats.suppliersCount})` },
                  { key: 'BOTH', label: `Ambos (${billingStats.bothCount})` },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    onClick={() => setBillingRelationFilter(opt.key as BillingRelationFilter)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      billingRelationFilter === opt.key
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={billingSearch}
                    onChange={(e) => setBillingSearch(e.target.value)}
                    placeholder="Pesquisar nome, NIF..."
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-48"
                  />
                </div>

                <select
                  value={billingValidationFilter}
                  onChange={(e) =>
                    setBillingValidationFilter(e.target.value as BillingValidationFilter)
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="ALL">Todos os estados CRM</option>
                  <option value="UNSYNCED">Por importar</option>
                  <option value="PENDING">Por validar</option>
                  <option value="VALIDATED">Validados</option>
                </select>

                <button
                  onClick={() => handleSyncFilteredPartners(false)}
                  disabled={syncPartnersMutation.isPending || billingLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-xs font-semibold disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${syncPartnersMutation.isPending ? 'animate-spin' : ''}`}
                  />
                  Importar p/ CRM
                </button>

                <button
                  onClick={() => handleSyncFilteredPartners(true)}
                  disabled={syncPartnersMutation.isPending || billingLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Validar Filtrados
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 pr-4">Entidade &amp; NIF</th>
                    <th className="py-3 pr-4">Relação</th>
                    <th className="py-3 pr-4">Origem</th>
                    <th className="py-3 pr-4 text-right">Vendas (Compra-nos)</th>
                    <th className="py-3 pr-4 text-right">Compras (Fornece-nos)</th>
                    <th className="py-3 pr-4">Estado CRM</th>
                    <th className="py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {billingLoading ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        A carregar entidades de faturação, compras e tesouraria...
                      </td>
                    </tr>
                  ) : filteredBillingPartners.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        Nenhuma entidade encontrada para os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    filteredBillingPartners.map((p) => {
                      const relMeta = RELATIONSHIP_META[p.relationshipType];
                      const contactStageMeta = p.crmContact
                        ? CONTACT_STAGE_LABELS[p.crmContact.stage] || {
                            label: p.crmContact.stage,
                            type: 'acompanhar' as StatusType,
                          }
                        : null;
                      const validated = isPartnerValidated(p);
                      const isBuyer =
                        p.relationshipType === 'CUSTOMER' || p.relationshipType === 'BOTH';

                      return (
                        <tr key={p.key}>
                          <td className="py-3 pr-4">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {p.name}
                            </div>
                            <div className="text-xs text-slate-500 flex flex-wrap gap-x-2">
                              {p.tradeName && p.tradeName !== p.name && (
                                <span>{p.tradeName}</span>
                              )}
                              {p.nif && <span className="font-mono">NIF: {p.nif}</span>}
                              {p.city && <span>· {p.city}</span>}
                            </div>
                            {(p.phone || p.email) && (
                              <div className="text-[11px] text-slate-400">
                                {[p.phone, p.email].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${relMeta.badgeClass}`}
                            >
                              {relMeta.label}
                            </span>
                          </td>
                          <td className="py-3 pr-4">
                            <div className="flex flex-wrap gap-1">
                              {p.sources.map((src) => (
                                <span
                                  key={src}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                                >
                                  {PARTNER_SOURCE_LABELS[src]}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-3 pr-4 text-right">
                            {p.salesInvoicesCount > 0 ? (
                              <div>
                                <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  <KzAmount value={p.salesTotalBilled} />
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {p.salesInvoicesCount} doc(s)
                                  {p.lastSaleAt
                                    ? ` · ${new Date(p.lastSaleAt).toLocaleDateString('pt-AO')}`
                                    : ''}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 pr-4 text-right">
                            {p.purchaseInvoicesCount > 0 ? (
                              <div>
                                <div className="font-semibold text-amber-700 dark:text-amber-400">
                                  <KzAmount value={p.purchaseTotalBilled} />
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {p.purchaseInvoicesCount} doc(s)
                                  {p.lastPurchaseAt
                                    ? ` · ${new Date(p.lastPurchaseAt).toLocaleDateString('pt-AO')}`
                                    : ''}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            {contactStageMeta && p.crmContact ? (
                              <div className="space-y-0.5">
                                <StatusBadge
                                  status={contactStageMeta.type}
                                  label={contactStageMeta.label}
                                />
                                <div className="text-[10px] font-mono text-slate-400">
                                  {p.crmContact.contact_code}
                                </div>
                              </div>
                            ) : (
                              <StatusBadge status="medio" label="Por importar" />
                            )}
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {!p.crmContact ? (
                                <>
                                  <button
                                    onClick={() =>
                                      syncPartnersMutation.mutate({
                                        items: [partnerToSyncItem(p, 'QUALIFIED')],
                                        validate: true,
                                      })
                                    }
                                    disabled={syncPartnersMutation.isPending}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    Validar no CRM
                                  </button>
                                  <button
                                    onClick={() =>
                                      syncPartnersMutation.mutate({
                                        items: [partnerToSyncItem(p)],
                                        validate: false,
                                      })
                                    }
                                    disabled={syncPartnersMutation.isPending}
                                    className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                                  >
                                    Importar
                                  </button>
                                </>
                              ) : (
                                <>
                                  {!validated && (
                                    <button
                                      onClick={() =>
                                        updateContactMutation.mutate({
                                          id: p.crmContact!.id,
                                          stage: 'QUALIFIED',
                                          relationship_type: p.relationshipType,
                                        })
                                      }
                                      disabled={updateContactMutation.isPending}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                                    >
                                      <ShieldCheck className="w-3.5 h-3.5" />
                                      Validar
                                    </button>
                                  )}
                                  {isBuyer && p.crmContact.stage !== 'CONVERTED' && (
                                    <button
                                      onClick={() =>
                                        convertContactMutation.mutate(p.crmContact!.id)
                                      }
                                      disabled={convertContactMutation.isPending}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-semibold"
                                    >
                                      Oportunidade
                                      <ArrowRight className="w-3 h-3" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      )}

      {/* Tab 2: Contacts / Leads */}
      {activeTab === 'contacts' && (
        <GlassCard className="p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  placeholder="Pesquisar contacto, NIF..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-52"
                />
              </div>
              <select
                value={contactRelationFilter}
                onChange={(e) => setContactRelationFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="ALL">Todas as relações</option>
                <option value="CUSTOMER">Clientes (Compram)</option>
                <option value="SUPPLIER">Fornecedores (Vendem)</option>
                <option value="BOTH">Cliente &amp; Fornecedor</option>
                <option value="LEAD">Leads / Potenciais</option>
              </select>
              <select
                value={contactStageFilter}
                onChange={(e) => setContactStageFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="ALL">Todos os estados</option>
                {Object.entries(CONTACT_STAGE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setShowCsvImportModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-600" />
                Importar CSV
              </button>
              <button
                onClick={() => downloadContactsCsv(filteredContacts)}
                disabled={filteredContacts.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-sky-600" />
                Exportar CSV
              </button>
              {billingStats.unsyncedCount > 0 && (
                <button
                  onClick={() => setActiveTab('billing')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 text-xs font-semibold hover:bg-amber-100/80"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {billingStats.unsyncedCount} da faturação por importar
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 pr-4">Lead / Contacto</th>
                  <th className="py-3 pr-4">Empresa &amp; NIF</th>
                  <th className="py-3 pr-4">Relação</th>
                  <th className="py-3 pr-4">Contactos</th>
                  <th className="py-3 pr-4">Origem</th>
                  <th className="py-3 pr-4">Vendedor</th>
                  <th className="py-3 pr-4">Estado</th>
                  <th className="py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredContacts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      Nenhum contacto/lead encontrado. Clique em <strong>Novo Lead</strong> ou importe a partir de <strong>Clientes &amp; Fornecedores</strong>.
                    </td>
                  </tr>
                ) : (
                  filteredContacts.map((c) => {
                    const meta = CONTACT_STAGE_LABELS[c.stage] || {
                      label: c.stage,
                      type: 'acompanhar' as StatusType,
                    };
                    const relKey = (c.relationship_type || 'CUSTOMER') as RelationshipType;
                    const relMeta = RELATIONSHIP_META[relKey] || RELATIONSHIP_META.CUSTOMER;
                    const needsValidation = c.stage === 'NEW' || c.stage === 'CONTACTED';
                    return (
                      <tr key={c.id}>
                        <td className="py-3 pr-4">
                          <button
                            onClick={() => setSelectedContactId(c.id)}
                            className="text-left font-semibold text-slate-900 dark:text-white hover:text-emerald-600"
                          >
                            {c.full_name}
                          </button>
                          <div className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
                            <span>{c.contact_code}</span>
                            {typeof c.lead_score === 'number' && c.lead_score > 0 && (
                              <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-sans font-semibold">
                                Score {c.lead_score}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <div>{c.company_name || '—'}</div>
                          {c.nif && <div className="text-xs text-slate-500">NIF: {c.nif}</div>}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${relMeta.badgeClass}`}
                          >
                            {relMeta.label}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300">
                          {c.phone && <div>{c.phone}</div>}
                          {c.email && <div>{c.email}</div>}
                        </td>
                        <td className="py-3 pr-4 text-xs">{SOURCE_LABELS[c.source] || c.source}</td>
                        <td className="py-3 pr-4 text-xs">{c.salesperson_name || '—'}</td>
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-1.5">
                            <StatusBadge status={meta.type} label={meta.label} />
                            <select
                              value={c.stage}
                              onChange={(e) =>
                                updateContactMutation.mutate({
                                  id: c.id,
                                  stage: e.target.value as ContactStage,
                                })
                              }
                              disabled={updateContactMutation.isPending}
                              aria-label={`Estado de ${c.full_name}`}
                              className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                            >
                              {Object.entries(CONTACT_STAGE_LABELS).map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              onClick={() => setSelectedContactId(c.id)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                              title="Abrir Ficha 360º"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              360º
                            </button>
                            {needsValidation && (
                              <button
                                onClick={() =>
                                  updateContactMutation.mutate({
                                    id: c.id,
                                    stage: 'QUALIFIED',
                                  })
                                }
                                disabled={updateContactMutation.isPending}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                Validar
                              </button>
                            )}
                            {c.stage !== 'CONVERTED' && relKey !== 'SUPPLIER' && (
                              <button
                                onClick={() => convertContactMutation.mutate(c.id)}
                                disabled={convertContactMutation.isPending}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                              >
                                Criar Oportunidade
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {/* Tab 3: Activities / Follow-ups */}
      {activeTab === 'activities' && (
        <GlassCard className="p-5 space-y-3">
          {activities.length === 0 ? (
            <div className="py-10 text-center text-slate-500">
              Sem interações ou follow-ups agendados.
            </div>
          ) : (
            activities.map((act) => (
              <div
                key={act.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
                      {ACTIVITY_TYPE_LABELS[act.activity_type] || act.activity_type}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {act.subject}
                    </span>
                  </div>
                  {act.description && (
                    <p className="text-xs text-slate-500 mt-1">{act.description}</p>
                  )}
                  <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap gap-3">
                    {act.opportunity_title && <span>Negócio: {act.opportunity_title}</span>}
                    {act.contact_name && <span>Contacto: {act.contact_name}</span>}
                    {act.due_at && (
                      <span>Prazo: {new Date(act.due_at).toLocaleString('pt-AO')}</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge
                    status={
                      act.status === 'DONE'
                        ? 'ok'
                        : act.status === 'CANCELLED'
                          ? 'critico'
                          : 'medio'
                    }
                    label={
                      act.status === 'DONE'
                        ? 'Concluído'
                        : act.status === 'CANCELLED'
                          ? 'Cancelado'
                          : 'Pendente'
                    }
                  />
                  {act.status === 'OPEN' && (
                    <>
                      <button
                        onClick={() => completeActivityMutation.mutate(act.id)}
                        disabled={completeActivityMutation.isPending || cancelActivityMutation.isPending}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Concluir
                      </button>
                      <button
                        onClick={() => cancelActivityMutation.mutate(act.id)}
                        disabled={completeActivityMutation.isPending || cancelActivityMutation.isPending}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/30 disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancelar
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </GlassCard>
      )}

      {/* Tab 4: Salespeople & Commissions */}
      {activeTab === 'salespeople' && (
        <GlassCard className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-500" />
              Equipa Comercial, Metas &amp; Comissões
            </h2>
            <button
              onClick={() => {
                setEditingSalesperson(null);
                setSpForm({
                  name: '',
                  user_id: '',
                  email: '',
                  phone: '',
                  commission_rate_pct: '5',
                  monthly_target: '5000000',
                  is_active: true,
                });
                setShowSalespersonModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <PlusCircle className="w-4 h-4" />
              Adicionar Vendedor
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 pr-4">Vendedor</th>
                  <th className="py-3 pr-4 text-right">Comissão (%)</th>
                  <th className="py-3 pr-4 text-right">Meta Mensal</th>
                  <th className="py-3 pr-4 text-right">Vendas Ganhas</th>
                  <th className="py-3 pr-4 text-right">Pipeline Aberto</th>
                  <th className="py-3 text-right">Comissões Apuradas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {salespeople.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      Nenhum vendedor registado. Adicione membros da sua equipa comercial.
                    </td>
                  </tr>
                ) : (
                  salespeople.map((sp) => {
                    const target = Number(sp.monthly_target || 0);
                    const won = Number(sp.won_value_total || 0);
                    const pct = target > 0 ? Math.min(100, Math.round((won / target) * 100)) : 0;
                    return (
                      <tr key={sp.id}>
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">{sp.name}</span>
                            <button
                              onClick={() => {
                                setEditingSalesperson(sp);
                                setSpForm({
                                  name: sp.name,
                                  user_id: sp.user_id || '',
                                  email: sp.email || '',
                                  phone: sp.phone || '',
                                  commission_rate_pct: String(sp.commission_rate_pct),
                                  monthly_target: String(sp.monthly_target),
                                  is_active: sp.is_active,
                                });
                                setShowSalespersonModal(true);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                              aria-label={`Editar ${sp.name}`}
                            >
                              <Pencil className="w-3 h-3" />
                              Editar
                            </button>
                          </div>
                          <div className="text-xs text-slate-500">
                            {sp.email || sp.phone || '—'} · {sp.won_deals_count} fecho(s)
                            {!sp.is_active && <span className="ml-2 text-rose-600">Inactivo</span>}
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-right font-semibold">
                          {sp.commission_rate_pct}%
                        </td>
                        <td className="py-3 pr-4 text-right">
                          <KzAmount value={target} />
                          {target > 0 && (
                            <div className="w-24 ml-auto mt-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full bg-emerald-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-right font-bold text-emerald-600">
                          <KzAmount value={won} />
                        </td>
                        <td className="py-3 pr-4 text-right">
                          <KzAmount value={Number(sp.open_pipeline_value || 0)} />
                        </td>
                        <td className="py-3 text-right font-bold text-indigo-600">
                          <KzAmount value={Number(sp.commission_earned_total || 0)} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {/* Create Opportunity Modal */}
      {showOppModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Nova Oportunidade Comercial
              </h2>
              <button onClick={() => setShowOppModal(false)} className="p-1.5 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Título da Oportunidade *
                </label>
                <input
                  value={oppForm.title}
                  onChange={(e) => setOppForm({ ...oppForm, title: e.target.value })}
                  placeholder="Ex.: Implementação ERP Kudiba — 20 Utilizadores"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Cliente / Empresa *
                </label>
                <input
                  value={oppForm.customer_name}
                  onChange={(e) => setOppForm({ ...oppForm, customer_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">NIF</label>
                <input
                  value={oppForm.customer_nif}
                  onChange={(e) => setOppForm({ ...oppForm, customer_nif: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Vendedor</label>
                <select
                  value={oppForm.salesperson_id}
                  onChange={(e) => setOppForm({ ...oppForm, salesperson_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="">Sem vendedor associado</option>
                  {salespeople.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name} ({sp.commission_rate_pct}%)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Campanha</label>
                <select
                  value={oppForm.campaign_id}
                  onChange={(e) => setOppForm({ ...oppForm, campaign_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="">Sem campanha</option>
                  {campaigns.map((campaign) => (
                    <option key={campaign.id} value={campaign.id}>{campaign.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Valor Estimado (Kz) (se sem linhas)
                </label>
                <input
                  type="number"
                  value={oppForm.expected_value}
                  onChange={(e) => setOppForm({ ...oppForm, expected_value: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase text-slate-500">
                  Linhas da Proposta (prontas para Proforma / Fatura)
                </span>
                <div className="flex items-center gap-2">
                  {(productsQuery.data || []).length > 0 && (
                    <div className="flex items-center gap-1">
                      <select
                        value={newOppProductId}
                        onChange={(e) => setNewOppProductId(e.target.value)}
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs max-w-[200px]"
                      >
                        <option value="">Artigo do catálogo...</option>
                        {(productsQuery.data || [])
                          .filter((p) => p.is_active !== false)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.code} — {p.name}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!newOppProductId}
                        onClick={() => {
                          const prod = (productsQuery.data || []).find(
                            (p) => p.id === newOppProductId
                          );
                          if (!prod) return;
                          setOppForm((prev) => ({
                            ...prev,
                            items: [
                              ...prev.items.filter((i) => i.description.trim() || i.unitPrice > 0),
                              productToCrmLine(prod),
                            ],
                          }));
                          setNewOppProductId('');
                        }}
                        className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-40"
                      >
                        + Catálogo
                      </button>
                    </div>
                  )}
                  <button
                    onClick={() =>
                      setOppForm((prev) => ({
                        ...prev,
                        items: [
                          ...prev.items,
                          {
                            productCode: `SRV-00${prev.items.length + 1}`,
                            description: '',
                            quantity: 1,
                            unitPrice: 0,
                            taxRate: 14,
                            isService: true,
                          },
                        ],
                      }))
                    }
                    className="text-xs font-semibold text-emerald-600 hover:underline"
                  >
                    + Adicionar Linha
                  </button>
                </div>
              </div>
              {oppForm.items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <input
                    value={item.description}
                    onChange={(e) => {
                      const next = [...oppForm.items];
                      next[idx] = { ...next[idx], description: e.target.value };
                      setOppForm({ ...oppForm, items: next });
                    }}
                    placeholder="Descrição do produto/serviço"
                    className="col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    type="number"
                    min={1}
                    value={item.quantity}
                    onChange={(e) => {
                      const next = [...oppForm.items];
                      next[idx] = { ...next[idx], quantity: Number(e.target.value) || 1 };
                      setOppForm({ ...oppForm, items: next });
                    }}
                    placeholder="Qtd"
                    className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    type="number"
                    value={item.unitPrice}
                    onChange={(e) => {
                      const next = [...oppForm.items];
                      next[idx] = { ...next[idx], unitPrice: Number(e.target.value) || 0 };
                      setOppForm({ ...oppForm, items: next });
                    }}
                    placeholder="Preço Kz"
                    className="col-span-3 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    type="number"
                    value={item.taxRate}
                    onChange={(e) => {
                      const next = [...oppForm.items];
                      next[idx] = { ...next[idx], taxRate: Number(e.target.value) || 0 };
                      setOppForm({ ...oppForm, items: next });
                    }}
                    placeholder="IVA%"
                    className="col-span-1 px-1.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <button
                    onClick={() =>
                      setOppForm((prev) => ({
                        ...prev,
                        items: prev.items.filter((_, i) => i !== idx),
                      }))
                    }
                    className="col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                onClick={() => setShowOppModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={() => createOppMutation.mutate()}
                disabled={createOppMutation.isPending || !oppForm.title || !oppForm.customer_name}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                Criar Oportunidade
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Contact Modal */}
      {showContactModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Novo Lead / Contacto Comercial
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <input
                value={contactForm.full_name}
                onChange={(e) => setContactForm({ ...contactForm, full_name: e.target.value })}
                placeholder="Nome completo *"
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={contactForm.company_name}
                onChange={(e) => setContactForm({ ...contactForm, company_name: e.target.value })}
                placeholder="Empresa"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={contactForm.nif}
                onChange={(e) => setContactForm({ ...contactForm, nif: e.target.value })}
                placeholder="NIF"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={contactForm.phone}
                onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                placeholder="Telefone / WhatsApp"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={contactForm.email}
                onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                placeholder="Email"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <select
                value={contactForm.relationship_type}
                onChange={(e) =>
                  setContactForm({
                    ...contactForm,
                    relationship_type: e.target.value as RelationshipType,
                  })
                }
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {Object.entries(RELATIONSHIP_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    Relação: {v.label}
                  </option>
                ))}
              </select>
              <select
                value={contactForm.source}
                onChange={(e) => setContactForm({ ...contactForm, source: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {Object.entries(SOURCE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select
                value={contactForm.salesperson_id}
                onChange={(e) => setContactForm({ ...contactForm, salesperson_id: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="">Vendedor (opcional)</option>
                {salespeople.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </select>
              <select
                value={contactForm.campaign_id}
                onChange={(e) => setContactForm({ ...contactForm, campaign_id: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="">Campanha (opcional)</option>
                {campaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>{campaign.name}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowContactModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={() => createContactMutation.mutate()}
                disabled={!contactForm.full_name || createContactMutation.isPending}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
              >
                Guardar Lead
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Activity Modal */}
      {showActivityModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Registar Interação / Follow-up
            </h3>
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={activityForm.activity_type}
                  onChange={(e) =>
                    setActivityForm({ ...activityForm, activity_type: e.target.value })
                  }
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {Object.entries(ACTIVITY_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  type="datetime-local"
                  value={activityForm.due_at}
                  onChange={(e) => setActivityForm({ ...activityForm, due_at: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <select
                value={activityForm.opportunity_id}
                onChange={(e) =>
                  setActivityForm({ ...activityForm, opportunity_id: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="">Oportunidade associada (opcional)</option>
                {opportunities.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.opportunity_code} — {o.title}
                  </option>
                ))}
              </select>
              <input
                value={activityForm.subject}
                onChange={(e) => setActivityForm({ ...activityForm, subject: e.target.value })}
                placeholder="Assunto do follow-up *"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <textarea
                rows={3}
                value={activityForm.description}
                onChange={(e) => setActivityForm({ ...activityForm, description: e.target.value })}
                placeholder="Notas da chamada / próximos passos"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowActivityModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={() => createActivityMutation.mutate()}
                disabled={!activityForm.subject || createActivityMutation.isPending}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
              >
                Agendar Follow-up
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Salesperson Modal */}
      {showSalespersonModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              {editingSalesperson ? 'Editar Vendedor' : 'Adicionar Vendedor'}
            </h3>
            <div className="space-y-3 text-sm">
              <input
                value={spForm.name}
                onChange={(e) => setSpForm({ ...spForm, name: e.target.value })}
                placeholder="Nome do vendedor *"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={spForm.user_id}
                onChange={(e) => setSpForm({ ...spForm, user_id: e.target.value })}
                placeholder="Utilizador / ID de Login (para escopo RBAC de carteira)"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={spForm.email}
                onChange={(e) => setSpForm({ ...spForm, email: e.target.value })}
                placeholder="Email"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={spForm.phone}
                onChange={(e) => setSpForm({ ...spForm, phone: e.target.value })}
                placeholder="Telefone"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Comissão (%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={spForm.commission_rate_pct}
                    onChange={(e) => setSpForm({ ...spForm, commission_rate_pct: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Meta Mensal (Kz)
                  </label>
                  <input
                    type="number"
                    value={spForm.monthly_target}
                    onChange={(e) => setSpForm({ ...spForm, monthly_target: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                </div>
              </div>
              {editingSalesperson && (
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={spForm.is_active}
                    onChange={(e) => setSpForm({ ...spForm, is_active: e.target.checked })}
                  />
                  Vendedor activo
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  setShowSalespersonModal(false);
                  setEditingSalesperson(null);
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={() =>
                  editingSalesperson
                    ? updateSalespersonMutation.mutate()
                    : createSalespersonMutation.mutate()
                }
                disabled={
                  !spForm.name.trim() ||
                  createSalespersonMutation.isPending ||
                  updateSalespersonMutation.isPending
                }
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
              >
                {editingSalesperson ? 'Guardar Alterações' : 'Guardar Vendedor'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingLostOpp && (
        <LostReasonModal
          opportunity={pendingLostOpp}
          isPending={stageMutation.isPending}
          onClose={() => setPendingLostOpp(null)}
          onConfirm={(code, details) =>
            stageMutation.mutate({
              id: pendingLostOpp.id,
              stage: 'LOST',
              lost_reason_code: code,
              lost_reason: details.trim() || null,
            })
          }
        />
      )}

      {selectedOppId && (
        <OpportunityDrawer360
          opportunityId={selectedOppId}
          tenantId={activeTenant?.id}
          salespeople={salespeople}
          products={productsQuery.data || []}
          onClose={() => setSelectedOppId(null)}
          onUpdated={invalidateAll}
          onRequestLost={(opp) => setPendingLostOpp(opp)}
        />
      )}

      {selectedContactId && (
        <ContactDrawer360
          contactId={selectedContactId}
          tenantId={activeTenant?.id}
          salespeople={salespeople}
          receivables={receivablesQuery.data || []}
          onClose={() => setSelectedContactId(null)}
          onUpdated={invalidateAll}
          onOpenOpportunity={(oppId) => {
            setSelectedContactId(null);
            setSelectedOppId(oppId);
          }}
        />
      )}
      {showCsvImportModal && (
        <CsvImportModal
          onClose={() => setShowCsvImportModal(false)}
          onImported={invalidateAll}
        />
      )}
    </div>
  );
};
