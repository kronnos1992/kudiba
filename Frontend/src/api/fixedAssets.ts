import { apiClient } from './client';

export interface FixedAssetDashboard {
  total_assets: number;
  active_assets: number;
  fully_depreciated_assets: number;
  disposed_assets: number;
  total_acquisition_value: string | number;
  total_accumulated_depreciation: string | number;
  total_net_book_value: string | number;
  estimated_monthly_depreciation: string | number;
}

export interface FixedAssetCategory {
  id: string;
  code: string;
  name: string;
  pgc_asset_account: string;
  pgc_accum_dep_account: string;
  pgc_expense_account: string;
  annual_rate_pct: string | number;
  useful_life_months: number;
  legal_ref: string;
}

export interface FixedAsset {
  id: string;
  asset_code: string;
  name: string;
  description?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  serial_number?: string | null;
  location?: string | null;
  responsible_name?: string | null;
  cost_center_id?: string | null;
  supplier_name?: string | null;
  purchase_invoice_ref?: string | null;
  acquisition_date: string;
  depreciation_start_date: string;
  acquisition_value: string | number;
  residual_value: string | number;
  useful_life_months: number;
  annual_rate_pct: string | number;
  accumulated_depreciation: string | number;
  net_book_value: string | number;
  monthly_quota: string | number;
  pgc_asset_account: string;
  pgc_accum_dep_account: string;
  pgc_expense_account: string;
  status: string;
  disposal_date?: string | null;
  disposal_value?: string | number | null;
  disposal_reason?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface FixedAssetDepreciation {
  id: string;
  asset_id: string;
  asset_code: string;
  asset_name: string;
  fiscal_year: number;
  fiscal_month: number;
  period_key: string;
  depreciation_amount: string | number;
  accumulated_after: string | number;
  net_book_value_after: string | number;
  journal_entry_id?: string | null;
  journal_entry_number?: string | null;
  posted_by?: string | null;
  posted_at: string;
}

export interface DepreciatePeriodResult {
  period_key: string;
  assets_processed: number;
  total_depreciation: string | number;
  journal_entry_id?: string | null;
  journal_entry_number?: string | null;
}

export interface FixedAssetMaintenance {
  id: string;
  asset_id: string;
  maintenance_date: string;
  maintenance_type: string;
  supplier_name?: string | null;
  cost: string | number;
  description: string;
  next_maintenance_date?: string | null;
  invoice_ref?: string | null;
  created_by?: string | null;
  created_at: string;
}

export const fixedAssetsApi = {
  getDashboard: async (): Promise<FixedAssetDashboard> =>
    (await apiClient.get<FixedAssetDashboard>('/api/v1/accounting/fixed-assets/dashboard')).data,

  listCategories: async (): Promise<FixedAssetCategory[]> =>
    (await apiClient.get<FixedAssetCategory[]>('/api/v1/accounting/fixed-assets/categories')).data,

  seedAngolaCategories: async (): Promise<FixedAssetCategory[]> =>
    (
      await apiClient.post<FixedAssetCategory[]>(
        '/api/v1/accounting/fixed-assets/categories/seed-angola'
      )
    ).data,

  createCategory: async (payload: {
    code: string;
    name: string;
    pgc_asset_account?: string;
    pgc_accum_dep_account?: string;
    pgc_expense_account?: string;
    annual_rate_pct: string;
    useful_life_months: number;
    legal_ref?: string;
  }): Promise<FixedAssetCategory> =>
    (await apiClient.post<FixedAssetCategory>('/api/v1/accounting/fixed-assets/categories', payload))
      .data,

  listAssets: async (status?: string): Promise<FixedAsset[]> =>
    (
      await apiClient.get<FixedAsset[]>('/api/v1/accounting/fixed-assets', {
        params: status && status !== 'ALL' ? { status } : undefined,
      })
    ).data,

  createAsset: async (payload: {
    asset_code?: string;
    name: string;
    description?: string | null;
    category_id?: string | null;
    serial_number?: string | null;
    location?: string | null;
    responsible_name?: string | null;
    cost_center_id?: string | null;
    supplier_name?: string | null;
    purchase_invoice_ref?: string | null;
    acquisition_date?: string | null;
    depreciation_start_date?: string | null;
    acquisition_value: string;
    residual_value?: string;
    useful_life_months?: number;
    annual_rate_pct?: string;
    pgc_asset_account?: string;
    pgc_accum_dep_account?: string;
    pgc_expense_account?: string;
    notes?: string | null;
  }): Promise<FixedAsset> =>
    (await apiClient.post<FixedAsset>('/api/v1/accounting/fixed-assets', payload)).data,

  updateAsset: async (
    id: string,
    payload: {
      name?: string;
      location?: string;
      responsible_name?: string;
      status?: string;
      notes?: string;
    }
  ): Promise<void> => {
    await apiClient.put(`/api/v1/accounting/fixed-assets/${id}`, payload);
  },

  depreciatePeriod: async (payload: {
    fiscal_year: number;
    fiscal_month: number;
  }): Promise<DepreciatePeriodResult> =>
    (
      await apiClient.post<DepreciatePeriodResult>(
        '/api/v1/accounting/fixed-assets/depreciate-period',
        payload
      )
    ).data,

  listDepreciations: async (periodKey?: string): Promise<FixedAssetDepreciation[]> =>
    (
      await apiClient.get<FixedAssetDepreciation[]>('/api/v1/accounting/fixed-assets/depreciations', {
        params: periodKey ? { period_key: periodKey } : undefined,
      })
    ).data,

  disposeAsset: async (
    id: string,
    payload: {
      disposal_date?: string | null;
      disposal_type: 'DISPOSED' | 'WRITTEN_OFF';
      disposal_value: string;
      reason: string;
    }
  ): Promise<{ journal_entry_id: string }> =>
    (
      await apiClient.post<{ journal_entry_id: string }>(
        `/api/v1/accounting/fixed-assets/${id}/dispose`,
        payload
      )
    ).data,

  listMaintenances: async (assetId: string): Promise<FixedAssetMaintenance[]> =>
    (
      await apiClient.get<FixedAssetMaintenance[]>(
        `/api/v1/accounting/fixed-assets/${assetId}/maintenances`
      )
    ).data,

  createMaintenance: async (
    assetId: string,
    payload: {
      maintenance_date?: string | null;
      maintenance_type?: string;
      supplier_name?: string | null;
      cost?: string;
      description: string;
      next_maintenance_date?: string | null;
      invoice_ref?: string | null;
    }
  ): Promise<FixedAssetMaintenance> =>
    (
      await apiClient.post<FixedAssetMaintenance>(
        `/api/v1/accounting/fixed-assets/${assetId}/maintenances`,
        payload
      )
    ).data,
};
