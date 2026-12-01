import { apiClient } from './client';

export type OpportunityStage = 'LEAD' | 'QUALIFIED' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST';
export type ContactStage = 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'CONVERTED' | 'DISQUALIFIED';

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

export interface CrmSalesperson {
  id: string;
  name: string;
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
  nif?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  source: string;
  stage: ContactStage;
  salesperson_id?: string | null;
  salesperson_name?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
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
  lost_reason?: string | null;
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
  stages: CrmStageSummary[];
}

export const crmApi = {
  getDashboard: async (): Promise<CrmDashboard> =>
    (await apiClient.get<CrmDashboard>('/api/v1/fiscal/crm/dashboard')).data,

  listSalespeople: async (): Promise<CrmSalesperson[]> =>
    (await apiClient.get<CrmSalesperson[]>('/api/v1/fiscal/crm/salespeople')).data,

  createSalesperson: async (payload: {
    name: string;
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
      email?: string | null;
      phone?: string | null;
      commission_rate_pct?: string;
      monthly_target?: string;
      is_active?: boolean;
    }
  ): Promise<void> => {
    await apiClient.put(`/api/v1/fiscal/crm/salespeople/${id}`, payload);
  },

  listContacts: async (stage?: string): Promise<CrmContact[]> =>
    (
      await apiClient.get<CrmContact[]>('/api/v1/fiscal/crm/contacts', {
        params: stage && stage !== 'ALL' ? { stage } : undefined,
      })
    ).data,

  createContact: async (payload: {
    full_name: string;
    company_name?: string | null;
    nif?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    source?: string;
    stage?: ContactStage;
    salesperson_id?: string | null;
    notes?: string | null;
  }): Promise<CrmContact> =>
    (await apiClient.post<CrmContact>('/api/v1/fiscal/crm/contacts', payload)).data,

  updateContact: async (
    id: string,
    payload: {
      stage?: ContactStage;
      salesperson_id?: string | null;
      notes?: string | null;
    }
  ): Promise<void> => {
    await apiClient.put(`/api/v1/fiscal/crm/contacts/${id}`, payload);
  },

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
    items?: CrmLineInput[];
    notes?: string | null;
  }): Promise<CrmOpportunity> =>
    (await apiClient.post<CrmOpportunity>('/api/v1/fiscal/crm/opportunities', payload)).data,

  updateOpportunityStage: async (
    id: string,
    payload: { stage: OpportunityStage; probability_pct?: number; lost_reason?: string | null }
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
};
