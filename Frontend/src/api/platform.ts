import { apiClient } from './client';

export interface ScheduledJob {
  id: string;
  job_code: string;
  name: string;
  job_type:
    | 'CONTRACT_BILLING'
    | 'OVERDUE_INVOICE_ALERTS'
    | 'ASSET_DEPRECIATION_REMINDER'
    | 'SAFT_IVA_REMINDER'
    | 'EXECUTIVE_DIGEST';
  schedule_preset: string;
  channel: string;
  recipients?: string | null;
  config: Record<string, unknown>;
  is_enabled: boolean;
  last_run_at?: string | null;
  last_status?: string | null;
  last_summary?: string | null;
  next_run_at: string;
  created_by?: string | null;
  created_at: string;
}

export interface ScheduledJobRun {
  id: string;
  job_id: string;
  job_code: string;
  job_name: string;
  job_type: string;
  trigger_source: string;
  status: string;
  duration_ms: number;
  items_processed: number;
  summary: string;
  details: Record<string, unknown>;
  executed_by?: string | null;
  started_at: string;
  finished_at: string;
}

export interface WithholdingMap {
  fiscal_year: number;
  fiscal_month?: number | null;
  period_start: string;
  period_end: string;
  documents_count: number;
  total_taxable_base: string | number;
  total_withholding: string | number;
  lines: Array<{
    invoice_id: string;
    document_number: string;
    document_type: string;
    issued_at: string;
    customer_name: string;
    customer_nif: string;
    net_total: string | number;
    withholding_total: string | number;
    gross_total: string | number;
  }>;
}

export interface StampDutyMap {
  fiscal_year: number;
  fiscal_month?: number | null;
  period_start: string;
  period_end: string;
  documents_count: number;
  total_base_amount: string | number;
  total_stamp_duty: string | number;
  lines: Array<{
    invoice_id: string;
    document_number: string;
    document_type: string;
    issued_at: string;
    customer_name: string;
    customer_nif: string;
    gross_total: string | number;
    stamp_duty_total: string | number;
  }>;
}

export interface VatCustomersAnnex {
  fiscal_year: number;
  fiscal_month?: number | null;
  period_start: string;
  period_end: string;
  customers_count: number;
  total_taxable_base: string | number;
  total_vat_liquidated: string | number;
  total_gross: string | number;
  lines: Array<{
    customer_nif: string;
    customer_name: string;
    documents_count: number;
    taxable_base: string | number;
    vat_liquidated: string | number;
    withholding_total: string | number;
    gross_total: string | number;
  }>;
}

export interface VatSuppliersAnnex {
  fiscal_year: number;
  fiscal_month?: number | null;
  period_start: string;
  period_end: string;
  suppliers_count: number;
  total_taxable_base: string | number;
  total_vat_deductible: string | number;
  total_withholding: string | number;
  total_gross: string | number;
  lines: Array<{
    supplier_nif: string;
    supplier_name: string;
    invoices_count: number;
    taxable_base: string | number;
    vat_deductible: string | number;
    withholding_amount: string | number;
    gross_total: string | number;
    net_payable: string | number;
  }>;
}

export interface DepreciationMap {
  fiscal_year: number;
  legal_ref: string;
  assets_count: number;
  total_acquisition_value: string | number;
  total_prior_accumulated: string | number;
  total_year_depreciation: string | number;
  total_accumulated_end: string | number;
  total_net_book_value: string | number;
  lines: Array<{
    asset_id: string;
    asset_code: string;
    name: string;
    category_name: string;
    acquisition_date: string;
    acquisition_value: string | number;
    residual_value: string | number;
    annual_rate_pct: string | number;
    useful_life_months: number;
    prior_accumulated: string | number;
    year_depreciation: string | number;
    accumulated_end: string | number;
    net_book_value: string | number;
    status: string;
  }>;
}

export const schedulerApi = {
  listJobs: async (): Promise<ScheduledJob[]> =>
    (await apiClient.get<ScheduledJob[]>('/api/v1/fiscal/scheduler/jobs')).data,

  createJob: async (payload: {
    name: string;
    job_type: ScheduledJob['job_type'];
    schedule_preset?: string;
    channel?: string;
    recipients?: string | null;
    is_enabled?: boolean;
  }): Promise<ScheduledJob> =>
    (await apiClient.post<ScheduledJob>('/api/v1/fiscal/scheduler/jobs', payload)).data,

  updateJob: async (
    id: string,
    payload: {
      name?: string;
      schedule_preset?: string;
      channel?: string;
      recipients?: string | null;
      is_enabled?: boolean;
    }
  ): Promise<void> => {
    await apiClient.put(`/api/v1/fiscal/scheduler/jobs/${id}`, payload);
  },

  runJobNow: async (id: string): Promise<ScheduledJobRun> =>
    (await apiClient.post<ScheduledJobRun>(`/api/v1/fiscal/scheduler/jobs/${id}/run`)).data,

  listRuns: async (jobId?: string): Promise<ScheduledJobRun[]> =>
    (
      await apiClient.get<ScheduledJobRun[]>('/api/v1/fiscal/scheduler/runs', {
        params: jobId ? { job_id: jobId } : undefined,
      })
    ).data,
};

export const fiscalMapsApi = {
  getWithholdingMap: async (fiscalYear: number, fiscalMonth?: number): Promise<WithholdingMap> =>
    (
      await apiClient.get<WithholdingMap>('/api/v1/fiscal/reports/withholding', {
        params: { fiscal_year: fiscalYear, fiscal_month: fiscalMonth || undefined },
      })
    ).data,

  getStampDutyMap: async (fiscalYear: number, fiscalMonth?: number): Promise<StampDutyMap> =>
    (
      await apiClient.get<StampDutyMap>('/api/v1/fiscal/reports/stamp-duty', {
        params: { fiscal_year: fiscalYear, fiscal_month: fiscalMonth || undefined },
      })
    ).data,

  getVatCustomersAnnex: async (
    fiscalYear: number,
    fiscalMonth?: number
  ): Promise<VatCustomersAnnex> =>
    (
      await apiClient.get<VatCustomersAnnex>('/api/v1/fiscal/reports/vat-customers-annex', {
        params: { fiscal_year: fiscalYear, fiscal_month: fiscalMonth || undefined },
      })
    ).data,

  getVatSuppliersAnnex: async (
    fiscalYear: number,
    fiscalMonth?: number
  ): Promise<VatSuppliersAnnex> =>
    (
      await apiClient.get<VatSuppliersAnnex>(
        '/api/v1/inventory/purchases/reports/vat-suppliers-annex',
        {
          params: { fiscal_year: fiscalYear, fiscal_month: fiscalMonth || undefined },
        }
      )
    ).data,

  getDepreciationMap: async (fiscalYear: number): Promise<DepreciationMap> =>
    (
      await apiClient.get<DepreciationMap>('/api/v1/accounting/fixed-assets/depreciation-map', {
        params: { fiscal_year: fiscalYear },
      })
    ).data,
};
