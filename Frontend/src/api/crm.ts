import { apiClient } from './client';

export type OpportunityStage = 'LEAD' | 'QUALIFIED' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST';
export type ContactStage = 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'CONVERTED' | 'DISQUALIFIED';
export type RelationshipType = 'CUSTOMER' | 'SUPPLIER' | 'BOTH' | 'LEAD';
export type LostReasonCode =
  | 'PRICE'
  | 'COMPETITOR'
  | 'NO_BUDGET'
  | 'TIMING'
  | 'SCOPE'
  | 'NO_RESPONSE'
  | 'OTHER';

export interface CrmLineInput {
  productCode: string;
  description: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number | null;
  taxRate: number;
  taxExemptionCode?: string | null;
  isService?: boolean | null;
}

export type RoleInAccount =
  | 'DECISION_MAKER'
  | 'FINANCE'
  | 'PROCUREMENT'
  | 'TECHNICAL'
  | 'OPERATIONS'
  | 'OTHER';
export type ConsentLegalBasis =
  | 'CONSENT'
  | 'CONTRACT'
  | 'LEGAL_OBLIGATION'
  | 'LEGITIMATE_INTEREST';

export interface CrmSalesperson {
  id: string;
  name: string;
  user_id?: string | null;
  email?: string | null;
  phone?: string | null;
  commission_rate_pct: string | number;
  monthly_target: string | number;
  is_active: boolean;
  won_deals_count: number;
  won_value_total: string | number;
  commission_earned_total: string | number;
  open_pipeline_value: string | number;
  created_at: string;
}

export interface CrmContact {
  id: string;
  contact_code: string;
  full_name: string;
  company_name?: string | null;
  job_title?: string | null;
  nif?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  source: string;
  stage: ContactStage;
  relationship_type: RelationshipType;
  external_entity_id?: string | null;
  account_id?: string | null;
  account_name?: string | null;
  role_in_account?: RoleInAccount | null;
  is_primary?: boolean;
  salesperson_id?: string | null;
  salesperson_name?: string | null;
  tags?: string[];
  lead_score?: number;
  consent_email?: boolean;
  consent_whatsapp?: boolean;
  consent_phone?: boolean;
  consent_legal_basis?: ConsentLegalBasis | null;
  consent_source?: string | null;
  consent_updated_at?: string | null;
  anonymized_at?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface InvoicingCustomerSummary {
  customer_name: string;
  customer_nif?: string | null;
  customer_address?: string | null;
  customer_city?: string | null;
  invoices_count: number;
  total_billed: string | number;
  last_invoice_at?: string | null;
  crm_contact_id?: string | null;
  crm_stage?: ContactStage | null;
  crm_relationship_type?: RelationshipType | null;
}

export interface SyncCrmContactItem {
  full_name: string;
  company_name?: string | null;
  nif?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  relationship_type?: RelationshipType;
  source?: string;
  stage?: ContactStage;
  external_entity_id?: string | null;
  notes?: string | null;
}

export interface SyncCrmContactsResult {
  created_count: number;
  updated_count: number;
  skipped_count: number;
  contacts: CrmContact[];
}

export interface CrmOpportunity {
  id: string;
  opportunity_code: string;
  title: string;
  contact_id?: string | null;
  customer_name: string;
  customer_nif?: string | null;
  customer_address?: string | null;
  customer_city?: string | null;
  salesperson_id?: string | null;
  salesperson_name?: string | null;
  stage: OpportunityStage;
  probability_pct: number;
  expected_value: string | number;
  weighted_value: string | number;
  currency: string;
  expected_close_date?: string | null;
  commission_rate_pct: string | number;
  commission_amount: string | number;
  proforma_id?: string | null;
  proforma_number?: string | null;
  invoice_id?: string | null;
  invoice_number?: string | null;
  lost_reason_code?: LostReasonCode | null;
  lost_reason?: string | null;
  stage_changed_at?: string;
  days_in_stage?: number;
  is_stalled?: boolean;
  tags?: string[];
  items: CrmLineInput[];
  notes?: string | null;
  created_by?: string | null;
  closed_at?: string | null;
  created_at: string;
}

export interface CrmActivity {
  id: string;
  contact_id?: string | null;
  contact_name?: string | null;
  opportunity_id?: string | null;
  opportunity_title?: string | null;
  activity_type: string;
  subject: string;
  description?: string | null;
  due_at?: string | null;
  completed_at?: string | null;
  status: string;
  assigned_to?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface CrmStageSummary {
  stage: OpportunityStage;
  count: number;
  total_value: string | number;
  weighted_value: string | number;
}

export interface LossReasonSummary {
  code: LostReasonCode;
  label: string;
  count: number;
  total_value: string | number;
}

export interface CrmStageHistory {
  id: string;
  opportunity_id: string;
  from_stage?: OpportunityStage | null;
  to_stage: OpportunityStage;
  changed_by?: string | null;
  lost_reason_code?: LostReasonCode | null;
  lost_reason?: string | null;
  changed_at: string;
}

export interface CrmOpportunityTimeline {
  opportunity: CrmOpportunity;
  stage_history: CrmStageHistory[];
  activities: CrmActivity[];
}

export interface CrmContactInvoiceSummary {
  id: string;
  document_number: string;
  document_type: string;
  gross_total: string | number;
  issued_at: string;
}

export interface CrmContactProformaSummary {
  id: string;
  document_number: string;
  status: string;
  gross_total: string | number;
  created_at: string;
}

export interface CrmContactProfile {
  contact: CrmContact;
  computed_lead_score: number;
  invoices_count: number;
  total_billed: string | number;
  last_invoice_at?: string | null;
  invoices: CrmContactInvoiceSummary[];
  proformas: CrmContactProformaSummary[];
  opportunities: CrmOpportunity[];
  activities: CrmActivity[];
}

export interface CrmDashboard {
  total_contacts: number;
  qualified_leads: number;
  open_opportunities_count: number;
  open_pipeline_value: string | number;
  weighted_pipeline_value: string | number;
  won_opportunities_count: number;
  won_value_total: string | number;
  lost_opportunities_count: number;
  conversion_rate_pct: string | number;
  total_commissions_earned: string | number;
  pending_followups_count: number;
  overdue_followups_count: number;
  stalled_opportunities_count?: number;
  avg_sales_cycle_days?: string | number;
  scope_mode?: 'GLOBAL' | 'PORTFOLIO';
  loss_reasons?: LossReasonSummary[];
  stages: CrmStageSummary[];
}

export interface CrmAccount {
  id: string;
  account_code: string;
  name: string;
  trade_name?: string | null;
  nif?: string | null;
  relationship_type: RelationshipType;
  industry?: string | null;
  company_size?: string | null;
  credit_limit: string | number;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  address?: string | null;
  city?: string | null;
  owner_salesperson_id?: string | null;
  owner_salesperson_name?: string | null;
  external_entity_id?: string | null;
  tags?: string[];
  notes?: string | null;
  contacts_count: number;
  open_opportunities_count: number;
  open_pipeline_value: string | number;
  created_by?: string | null;
  created_at: string;
}

export interface CrmAccountProfile360 {
  account: CrmAccount;
  contacts: CrmContact[];
  opportunities: CrmOpportunity[];
  invoices_count: number;
  total_billed: string | number;
  invoices: CrmContactInvoiceSummary[];
  proformas: CrmContactProformaSummary[];
  activities: CrmActivity[];
}

export interface CrmDuplicateGroup {
  match_key: string;
  reason: string;
  contacts: CrmContact[];
}

export interface MergeCrmContactsResult {
  merged_contact: CrmContact;
  moved_opportunities: number;
  moved_activities: number;
}

export interface ForecastBucket {
  period: string;
  commit_value: string | number;
  best_case_value: string | number;
  pipeline_value: string | number;
  weighted_value: string | number;
  won_value: string | number;
  deals_count: number;
}

export interface CrmForecast {
  scope_mode: 'GLOBAL' | 'PORTFOLIO';
  total_commit: string | number;
  total_best_case: string | number;
  total_pipeline: string | number;
  total_weighted: string | number;
  total_won: string | number;
  buckets: ForecastBucket[];
  loss_reasons: LossReasonSummary[];
}

export interface CrmAuditLog {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  actor?: string | null;
  summary?: string | null;
  metadata: Record<string, any>;
  created_at: string;
}

export interface CrmAlertItem {
  id: string;
  category: 'CONTRACT_RENEWAL' | 'LEAD_SLA' | 'OVERDUE_FOLLOWUP' | 'STALLED_DEAL';
  severity: 'HIGH' | 'MEDIUM';
  title: string;
  subtitle: string;
  entity_id: string;
  entity_type: 'CONTRACT' | 'CONTACT' | 'OPPORTUNITY';
  due_at?: string | null;
  amount?: string | number | null;
}

export interface CrmAlertsSummary {
  total_count: number;
  contract_renewals_count: number;
  lead_sla_breaches_count: number;
  overdue_followups_count: number;
  stalled_deals_count: number;
  items: CrmAlertItem[];
}

export interface GenerateRenewalsResult {
  created_count: number;
  skipped_count: number;
  opportunities: CrmOpportunity[];
}

export const crmApi = {
  getDashboard: async (): Promise<CrmDashboard> =>
    (await apiClient.get<CrmDashboard>('/api/v1/fiscal/crm/dashboard')).data,

  listSalespeople: async (): Promise<CrmSalesperson[]> =>
    (await apiClient.get<CrmSalesperson[]>('/api/v1/fiscal/crm/salespeople')).data,

  createSalesperson: async (payload: {
    name: string;
    user_id?: string | null;
    email?: string | null;
    phone?: string | null;
    commission_rate_pct?: string;
    monthly_target?: string;
  }): Promise<CrmSalesperson> =>
    (await apiClient.post<CrmSalesperson>('/api/v1/fiscal/crm/salespeople', payload)).data,

  updateSalesperson: async (
    id: string,
    payload: {
      name?: string;
      user_id?: string | null;
      email?: string | null;
      phone?: string | null;
      commission_rate_pct?: string;
      monthly_target?: string;
      is_active?: boolean;
    }
  ): Promise<void> => {
    await apiClient.put(`/api/v1/fiscal/crm/salespeople/${id}`, payload);
  },

  listContacts: async (
    params?: string | { stage?: string; relationship_type?: string }
  ): Promise<CrmContact[]> => {
    const query =
      typeof params === 'string'
        ? params && params !== 'ALL'
          ? { stage: params }
          : undefined
        : {
            stage: params?.stage && params.stage !== 'ALL' ? params.stage : undefined,
            relationship_type:
              params?.relationship_type && params.relationship_type !== 'ALL'
                ? params.relationship_type
                : undefined,
          };
    return (
      await apiClient.get<CrmContact[]>('/api/v1/fiscal/crm/contacts', {
        params: query,
      })
    ).data;
  },

  listInvoicingCustomers: async (): Promise<InvoicingCustomerSummary[]> =>
    (await apiClient.get<InvoicingCustomerSummary[]>('/api/v1/fiscal/crm/invoicing-customers'))
      .data,

  syncContacts: async (items: SyncCrmContactItem[]): Promise<SyncCrmContactsResult> =>
    (await apiClient.post<SyncCrmContactsResult>('/api/v1/fiscal/crm/contacts/sync', { items }))
      .data,

  createContact: async (payload: {
    full_name: string;
    company_name?: string | null;
    job_title?: string | null;
    nif?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    source?: string;
    stage?: ContactStage;
    relationship_type?: RelationshipType;
    external_entity_id?: string | null;
    account_id?: string | null;
    role_in_account?: RoleInAccount | null;
    is_primary?: boolean;
    salesperson_id?: string | null;
    tags?: string[];
    notes?: string | null;
  }): Promise<CrmContact> =>
    (await apiClient.post<CrmContact>('/api/v1/fiscal/crm/contacts', payload)).data,

  updateContact: async (
    id: string,
    payload: {
      full_name?: string;
      company_name?: string | null;
      job_title?: string | null;
      nif?: string | null;
      email?: string | null;
      phone?: string | null;
      address?: string | null;
      city?: string | null;
      stage?: ContactStage;
      relationship_type?: RelationshipType;
      account_id?: string | null;
      role_in_account?: RoleInAccount | null;
      is_primary?: boolean;
      salesperson_id?: string | null;
      tags?: string[];
      notes?: string | null;
    }
  ): Promise<void> => {
    await apiClient.put(`/api/v1/fiscal/crm/contacts/${id}`, payload);
  },

  getContactProfile: async (id: string): Promise<CrmContactProfile> =>
    (await apiClient.get<CrmContactProfile>(`/api/v1/fiscal/crm/contacts/${id}/profile`)).data,

  convertContactToOpportunity: async (
    id: string,
    payload?: {
      title?: string;
      expected_value?: string;
      expected_close_date?: string | null;
      salesperson_id?: string | null;
      notes?: string | null;
    }
  ): Promise<CrmOpportunity> =>
    (
      await apiClient.post<CrmOpportunity>(
        `/api/v1/fiscal/crm/contacts/${id}/convert`,
        payload || {}
      )
    ).data,

  listOpportunities: async (params?: {
    stage?: string;
    salesperson_id?: string;
  }): Promise<CrmOpportunity[]> =>
    (
      await apiClient.get<CrmOpportunity[]>('/api/v1/fiscal/crm/opportunities', {
        params: {
          stage: params?.stage && params.stage !== 'ALL' ? params.stage : undefined,
          salesperson_id:
            params?.salesperson_id && params.salesperson_id !== 'ALL'
              ? params.salesperson_id
              : undefined,
        },
      })
    ).data,

  createOpportunity: async (payload: {
    title: string;
    contact_id?: string | null;
    customer_name: string;
    customer_nif?: string | null;
    customer_address?: string | null;
    customer_city?: string | null;
    salesperson_id?: string | null;
    stage?: OpportunityStage;
    probability_pct?: number;
    expected_value?: string;
    currency?: string;
    expected_close_date?: string | null;
    commission_rate_pct?: string;
    tags?: string[];
    items?: CrmLineInput[];
    notes?: string | null;
  }): Promise<CrmOpportunity> =>
    (await apiClient.post<CrmOpportunity>('/api/v1/fiscal/crm/opportunities', payload)).data,

  updateOpportunity: async (
    id: string,
    payload: {
      title?: string;
      customer_name?: string;
      customer_nif?: string | null;
      customer_address?: string | null;
      customer_city?: string | null;
      salesperson_id?: string | null;
      probability_pct?: number;
      expected_value?: string;
      expected_close_date?: string | null;
      commission_rate_pct?: string;
      tags?: string[];
      items?: CrmLineInput[];
      notes?: string | null;
    }
  ): Promise<CrmOpportunity> =>
    (await apiClient.put<CrmOpportunity>(`/api/v1/fiscal/crm/opportunities/${id}`, payload)).data,

  getOpportunityTimeline: async (id: string): Promise<CrmOpportunityTimeline> =>
    (await apiClient.get<CrmOpportunityTimeline>(`/api/v1/fiscal/crm/opportunities/${id}/timeline`))
      .data,

  updateOpportunityStage: async (
    id: string,
    payload: {
      stage: OpportunityStage;
      probability_pct?: number;
      lost_reason_code?: LostReasonCode;
      lost_reason?: string | null;
    }
  ): Promise<CrmOpportunity> =>
    (await apiClient.post<CrmOpportunity>(`/api/v1/fiscal/crm/opportunities/${id}/stage`, payload))
      .data,

  convertToProforma: async (
    id: string
  ): Promise<{
    opportunity_id: string;
    proforma_id: string;
    proforma_number: string;
    gross_total: string | number;
  }> =>
    (await apiClient.post(`/api/v1/fiscal/crm/opportunities/${id}/to-proforma`)).data,

  convertToInvoice: async (
    id: string,
    payload?: {
      series_code?: string;
      document_type?: 'FT' | 'FR';
      apply_withholding?: boolean;
      withholding_rate?: string;
      payment_methods?: string[];
    }
  ): Promise<{
    opportunity_id: string;
    invoice_id: string;
    invoice_number: string;
    gross_total: string | number;
    commission_amount: string | number;
  }> =>
    (await apiClient.post(`/api/v1/fiscal/crm/opportunities/${id}/to-invoice`, payload || {})).data,

  listActivities: async (params?: {
    opportunity_id?: string;
    status?: string;
  }): Promise<CrmActivity[]> =>
    (
      await apiClient.get<CrmActivity[]>('/api/v1/fiscal/crm/activities', {
        params: {
          opportunity_id: params?.opportunity_id || undefined,
          status: params?.status && params.status !== 'ALL' ? params.status : undefined,
        },
      })
    ).data,

  createActivity: async (payload: {
    contact_id?: string | null;
    opportunity_id?: string | null;
    activity_type?: string;
    subject: string;
    description?: string | null;
    due_at?: string | null;
    assigned_to?: string | null;
  }): Promise<CrmActivity> =>
    (await apiClient.post<CrmActivity>('/api/v1/fiscal/crm/activities', payload)).data,

  completeActivity: async (id: string): Promise<void> => {
    await apiClient.post(`/api/v1/fiscal/crm/activities/${id}/complete`);
  },

  listAccounts: async (relationship_type?: string): Promise<CrmAccount[]> =>
    (
      await apiClient.get<CrmAccount[]>('/api/v1/fiscal/crm/accounts', {
        params:
          relationship_type && relationship_type !== 'ALL'
            ? { relationship_type }
            : undefined,
      })
    ).data,

  createAccount: async (payload: {
    name: string;
    trade_name?: string | null;
    nif?: string | null;
    relationship_type?: RelationshipType;
    industry?: string | null;
    company_size?: string | null;
    credit_limit?: string;
    email?: string | null;
    phone?: string | null;
    website?: string | null;
    address?: string | null;
    city?: string | null;
    owner_salesperson_id?: string | null;
    tags?: string[];
    notes?: string | null;
  }): Promise<CrmAccount> =>
    (await apiClient.post<CrmAccount>('/api/v1/fiscal/crm/accounts', payload)).data,

  updateAccount: async (
    id: string,
    payload: {
      name?: string;
      trade_name?: string | null;
      nif?: string | null;
      relationship_type?: RelationshipType;
      industry?: string | null;
      company_size?: string | null;
      credit_limit?: string;
      email?: string | null;
      phone?: string | null;
      website?: string | null;
      address?: string | null;
      city?: string | null;
      owner_salesperson_id?: string | null;
      tags?: string[];
      notes?: string | null;
    }
  ): Promise<void> => {
    await apiClient.put(`/api/v1/fiscal/crm/accounts/${id}`, payload);
  },

  getAccount360: async (id: string): Promise<CrmAccountProfile360> =>
    (await apiClient.get<CrmAccountProfile360>(`/api/v1/fiscal/crm/accounts/${id}/360`)).data,

  listDuplicateContacts: async (): Promise<CrmDuplicateGroup[]> =>
    (await apiClient.get<CrmDuplicateGroup[]>('/api/v1/fiscal/crm/contacts/duplicates')).data,

  mergeContacts: async (payload: {
    primary_contact_id: string;
    duplicate_contact_id: string;
  }): Promise<MergeCrmContactsResult> =>
    (await apiClient.post<MergeCrmContactsResult>('/api/v1/fiscal/crm/contacts/merge', payload))
      .data,

  getForecast: async (): Promise<CrmForecast> =>
    (await apiClient.get<CrmForecast>('/api/v1/fiscal/crm/forecast')).data,

  listAuditLogs: async (params?: {
    entity_type?: string;
    limit?: number;
  }): Promise<CrmAuditLog[]> =>
    (
      await apiClient.get<CrmAuditLog[]>('/api/v1/fiscal/crm/audit-logs', {
        params: {
          entity_type:
            params?.entity_type && params.entity_type !== 'ALL'
              ? params.entity_type
              : undefined,
          limit: params?.limit,
        },
      })
    ).data,

  updateContactConsent: async (
    id: string,
    payload: {
      consent_email: boolean;
      consent_whatsapp: boolean;
      consent_phone: boolean;
      consent_legal_basis?: ConsentLegalBasis | null;
      consent_source?: string | null;
    }
  ): Promise<void> => {
    await apiClient.put(`/api/v1/fiscal/crm/contacts/${id}/consent`, payload);
  },

  anonymizeContact: async (id: string): Promise<void> => {
    await apiClient.post(`/api/v1/fiscal/crm/contacts/${id}/anonymize`);
  },

  listAlerts: async (): Promise<CrmAlertsSummary> =>
    (await apiClient.get<CrmAlertsSummary>('/api/v1/fiscal/crm/alerts')).data,

  generateRenewalOpportunities: async (): Promise<GenerateRenewalsResult> =>
    (await apiClient.post<GenerateRenewalsResult>('/api/v1/fiscal/crm/alerts/generate-renewals'))
      .data,
};
