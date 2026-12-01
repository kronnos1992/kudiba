import { apiClient } from './client';

export type ContractType = 'CUSTOMER' | 'SUPPLIER';
export type BillingCycle = 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUAL' | 'ANNUAL' | 'ONE_TIME';
export type ContractStatus = 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'EXPIRED' | 'CANCELLED';

export interface CommercialContract {
  id: string;
  contract_number: string;
  title: string;
  contract_type: ContractType;
  category: string;
  counterparty_name: string;
  counterparty_nif?: string | null;
  counterparty_email?: string | null;
  counterparty_phone?: string | null;
  counterparty_address?: string | null;
  billing_cycle: BillingCycle;
  currency: string;
  amount_net: string | number;
  tax_rate: string | number;
  tax_exemption_code?: string | null;
  is_service: boolean;
  apply_withholding: boolean;
  withholding_rate: string | number;
  apply_stamp_duty: boolean;
  stamp_duty_rate?: string | number | null;
  series_code: string;
  document_type: string;
  auto_bill: boolean;
  auto_renew: boolean;
  renewal_notice_days: number;
  start_date: string;
  end_date?: string | null;
  next_billing_date: string;
  last_billed_at?: string | null;
  status: ContractStatus;
  description?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
  days_until_expiry?: number | null;
  is_due_for_billing: boolean;
}

export interface CommercialContractBilling {
  id: string;
  contract_id: string;
  contract_number: string;
  contract_title: string;
  counterparty_name: string;
  period_key: string;
  billing_date: string;
  invoice_id?: string | null;
  invoice_number?: string | null;
  gross_total: string | number;
  status: string;
  error_message?: string | null;
  billed_by?: string | null;
  created_at: string;
}

export interface ContractAlert {
  contract_id: string;
  contract_number: string;
  title: string;
  counterparty_name: string;
  contract_type: string;
  alert_type: 'BILLING_DUE' | 'RENEWAL_DUE' | 'EXPIRED';
  end_date?: string | null;
  next_billing_date: string;
  days_remaining: number;
  auto_renew: boolean;
}

export interface ContractsDashboard {
  total_contracts: number;
  active_customer_contracts: number;
  active_supplier_contracts: number;
  monthly_recurring_revenue: string | number;
  monthly_supplier_commitment: string | number;
  expiring_soon_count: number;
  due_for_billing_count: number;
  billed_this_month_total: string | number;
  alerts: ContractAlert[];
}

export interface RunDueBillingsResult {
  reference_date: string;
  contracts_checked: number;
  invoices_issued: number;
  failed_count: number;
  auto_renewed_count: number;
  expired_count: number;
  total_billed_amount: string | number;
  items: CommercialContractBilling[];
}

export const contractsApi = {
  getDashboard: async (): Promise<ContractsDashboard> =>
    (await apiClient.get<ContractsDashboard>('/api/v1/fiscal/contracts/dashboard')).data,

  listContracts: async (params?: {
    contract_type?: string;
    status?: string;
  }): Promise<CommercialContract[]> =>
    (
      await apiClient.get<CommercialContract[]>('/api/v1/fiscal/contracts', {
        params: {
          contract_type:
            params?.contract_type && params.contract_type !== 'ALL'
              ? params.contract_type
              : undefined,
          status: params?.status && params.status !== 'ALL' ? params.status : undefined,
        },
      })
    ).data,

  createContract: async (payload: {
    title: string;
    contract_type?: ContractType;
    category?: string;
    counterparty_name: string;
    counterparty_nif?: string | null;
    counterparty_email?: string | null;
    counterparty_phone?: string | null;
    counterparty_address?: string | null;
    billing_cycle?: BillingCycle;
    currency?: string;
    amount_net: string;
    tax_rate?: string;
    tax_exemption_code?: string | null;
    is_service?: boolean;
    apply_withholding?: boolean;
    withholding_rate?: string;
    series_code?: string;
    document_type?: string;
    auto_bill?: boolean;
    auto_renew?: boolean;
    renewal_notice_days?: number;
    start_date?: string | null;
    end_date?: string | null;
    next_billing_date?: string | null;
    status?: string;
    description?: string | null;
    notes?: string | null;
  }): Promise<CommercialContract> =>
    (await apiClient.post<CommercialContract>('/api/v1/fiscal/contracts', payload)).data,

  updateStatus: async (id: string, status: ContractStatus): Promise<void> => {
    await apiClient.post(`/api/v1/fiscal/contracts/${id}/status`, { status });
  },

  renewContract: async (
    id: string,
    payload: { extend_months?: number; new_end_date?: string | null; new_amount_net?: string }
  ): Promise<CommercialContract> =>
    (await apiClient.post<CommercialContract>(`/api/v1/fiscal/contracts/${id}/renew`, payload))
      .data,

  billContract: async (
    id: string,
    payload?: { billing_date?: string | null; series_code?: string; document_type?: string }
  ): Promise<CommercialContractBilling> =>
    (
      await apiClient.post<CommercialContractBilling>(
        `/api/v1/fiscal/contracts/${id}/bill`,
        payload || {}
      )
    ).data,

  runDueBillings: async (referenceDate?: string): Promise<RunDueBillingsResult> =>
    (
      await apiClient.post<RunDueBillingsResult>('/api/v1/fiscal/contracts/run-due', {
        reference_date: referenceDate || null,
      })
    ).data,

  listBillings: async (contractId?: string): Promise<CommercialContractBilling[]> =>
    (
      await apiClient.get<CommercialContractBilling[]>('/api/v1/fiscal/contracts/billings', {
        params: contractId ? { contract_id: contractId } : undefined,
      })
    ).data,
};
