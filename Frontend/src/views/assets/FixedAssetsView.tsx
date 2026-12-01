import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import {
  HardDrive,
  PlusCircle,
  Calculator,
  Wrench,
  ArchiveX,
  QrCode,
  Sparkles,
  Layers,
  X,
  Printer,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge, StatusType } from '../../components/common/StatusBadge';
import { FixedAsset, fixedAssetsApi } from '../../api/fixedAssets';
import { accountingApi } from '../../api/accounting';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';

type AssetTab = 'assets' | 'depreciations' | 'categories';

function assetStatusMeta(status: string): { type: StatusType; label: string } {
  switch (status) {
    case 'ACTIVE':
      return { type: 'ok', label: 'Ativo' };
    case 'UNDER_MAINTENANCE':
      return { type: 'medio', label: 'Em Manutenção' };
    case 'FULLY_DEPRECIATED':
      return { type: 'acompanhar', label: 'Totalmente Amortizado' };
    case 'DISPOSED':
      return { type: 'critico', label: 'Alienado' };
    case 'WRITTEN_OFF':
      return { type: 'critico', label: 'Abatido' };
    default:
      return { type: 'acompanhar', label: status };
  }
}

export const FixedAssetsView: React.FC = () => {
  const { activeTenant } = useAuthStore();
  const queryClient = useQueryClient();
  const now = new Date();

  const [activeTab, setActiveTab] = useState<AssetTab>('assets');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [depYear, setDepYear] = useState(now.getFullYear());
  const [depMonth, setDepMonth] = useState(now.getMonth() + 1);

  const [showCreateAsset, setShowCreateAsset] = useState(false);
  const [showCreateCategory, setShowCreateCategory] = useState(false);
  const [qrAsset, setQrAsset] = useState<{ asset: FixedAsset; dataUrl: string } | null>(null);
  const [maintAsset, setMaintAsset] = useState<FixedAsset | null>(null);
  const [disposeAssetTarget, setDisposeAssetTarget] = useState<FixedAsset | null>(null);

  const [assetForm, setAssetForm] = useState({
    asset_code: '',
    name: '',
    category_id: '',
    serial_number: '',
    location: 'Sede - Luanda',
    responsible_name: '',
    cost_center_id: '',
    supplier_name: '',
    purchase_invoice_ref: '',
    acquisition_date: now.toISOString().slice(0, 10),
    acquisition_value: '',
    residual_value: '0',
    useful_life_months: '48',
    annual_rate_pct: '25',
    pgc_asset_account: '11.5',
    pgc_accum_dep_account: '18.1',
    pgc_expense_account: '73.1',
    notes: '',
  });

  const [catForm, setCatForm] = useState({
    code: '',
    name: '',
    pgc_asset_account: '11.5',
    pgc_accum_dep_account: '18.1',
    pgc_expense_account: '73.1',
    annual_rate_pct: '25',
    useful_life_months: '48',
    legal_ref: 'Decreto Presidencial n.º 207/15',
  });

  const [maintForm, setMaintForm] = useState({
    maintenance_date: now.toISOString().slice(0, 10),
    maintenance_type: 'PREVENTIVE',
    supplier_name: '',
    cost: '0',
    description: '',
    next_maintenance_date: '',
    invoice_ref: '',
  });

  const [disposeForm, setDisposeForm] = useState({
    disposal_date: now.toISOString().slice(0, 10),
    disposal_type: 'WRITTEN_OFF' as 'DISPOSED' | 'WRITTEN_OFF',
    disposal_value: '0',
    reason: '',
  });

  const dashboardQuery = useQuery({
    queryKey: ['fixed_assets_dashboard', activeTenant?.id],
    queryFn: fixedAssetsApi.getDashboard,
    enabled: Boolean(activeTenant?.id),
  });

  const categoriesQuery = useQuery({
    queryKey: ['fixed_assets_categories', activeTenant?.id],
    queryFn: fixedAssetsApi.listCategories,
    enabled: Boolean(activeTenant?.id),
  });

  const assetsQuery = useQuery({
    queryKey: ['fixed_assets_list', activeTenant?.id, statusFilter],
    queryFn: () => fixedAssetsApi.listAssets(statusFilter),
    enabled: Boolean(activeTenant?.id),
  });

  const depreciationsQuery = useQuery({
    queryKey: ['fixed_assets_depreciations', activeTenant?.id],
    queryFn: () => fixedAssetsApi.listDepreciations(),
    enabled: Boolean(activeTenant?.id),
  });

  const costCentersQuery = useQuery({
    queryKey: ['accounting_cost_centers_list', activeTenant?.id],
    queryFn: accountingApi.listCostCenters,
    enabled: Boolean(activeTenant?.id),
    retry: false,
  });

  const maintenancesQuery = useQuery({
    queryKey: ['fixed_asset_maintenances', maintAsset?.id],
    queryFn: () => fixedAssetsApi.listMaintenances(maintAsset!.id),
    enabled: Boolean(maintAsset?.id),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['fixed_assets_dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['fixed_assets_categories'] });
    queryClient.invalidateQueries({ queryKey: ['fixed_assets_list'] });
    queryClient.invalidateQueries({ queryKey: ['fixed_assets_depreciations'] });
    queryClient.invalidateQueries({ queryKey: ['accounting_entries'] });
    queryClient.invalidateQueries({ queryKey: ['accounting_trial_balance'] });
    queryClient.invalidateQueries({ queryKey: ['fiscal_map_depreciations'] });
  };

  const seedMutation = useMutation({
    mutationFn: fixedAssetsApi.seedAngolaCategories,
    onSuccess: (cats) => {
      invalidateAll();
      toast.success(`Tabela oficial de amortizações (DP 207/15) carregada (${cats.length} categorias).`);
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao carregar categorias.'),
  });

  const createCatMutation = useMutation({
    mutationFn: () =>
      fixedAssetsApi.createCategory({
        code: catForm.code,
        name: catForm.name,
        pgc_asset_account: catForm.pgc_asset_account,
        pgc_accum_dep_account: catForm.pgc_accum_dep_account,
        pgc_expense_account: catForm.pgc_expense_account,
        annual_rate_pct: catForm.annual_rate_pct,
        useful_life_months: Number(catForm.useful_life_months) || 48,
        legal_ref: catForm.legal_ref,
      }),
    onSuccess: () => {
      invalidateAll();
      setShowCreateCategory(false);
      toast.success('Categoria de imobilizado criada.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao criar categoria.'),
  });

  const createAssetMutation = useMutation({
    mutationFn: () =>
      fixedAssetsApi.createAsset({
        asset_code: assetForm.asset_code || undefined,
        name: assetForm.name,
        category_id: assetForm.category_id || null,
        serial_number: assetForm.serial_number || null,
        location: assetForm.location || null,
        responsible_name: assetForm.responsible_name || null,
        cost_center_id: assetForm.cost_center_id || null,
        supplier_name: assetForm.supplier_name || null,
        purchase_invoice_ref: assetForm.purchase_invoice_ref || null,
        acquisition_date: assetForm.acquisition_date || null,
        acquisition_value: assetForm.acquisition_value,
        residual_value: assetForm.residual_value || '0',
        useful_life_months: Number(assetForm.useful_life_months) || 48,
        annual_rate_pct: assetForm.annual_rate_pct || '25',
        pgc_asset_account: assetForm.pgc_asset_account,
        pgc_accum_dep_account: assetForm.pgc_accum_dep_account,
        pgc_expense_account: assetForm.pgc_expense_account,
        notes: assetForm.notes || null,
      }),
    onSuccess: () => {
      invalidateAll();
      setShowCreateAsset(false);
      toast.success('Ativo fixo registado no património.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao registar ativo.'),
  });

  const depreciateMutation = useMutation({
    mutationFn: () =>
      fixedAssetsApi.depreciatePeriod({ fiscal_year: depYear, fiscal_month: depMonth }),
    onSuccess: (res) => {
      invalidateAll();
      if (res.assets_processed === 0) {
        toast.info(`Nenhum ativo pendente de amortização em ${res.period_key}.`);
      } else {
        toast.success(
          `Amortizações de ${res.period_key} contabilizadas (${res.assets_processed} ativo(s), lançamento ${res.journal_entry_number || 'OD'})!`
        );
      }
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || 'Erro ao processar amortizações.'),
  });

  const disposeMutation = useMutation({
    mutationFn: () =>
      fixedAssetsApi.disposeAsset(disposeAssetTarget!.id, {
        disposal_date: disposeForm.disposal_date || null,
        disposal_type: disposeForm.disposal_type,
        disposal_value: disposeForm.disposal_value || '0',
        reason: disposeForm.reason,
      }),
    onSuccess: () => {
      invalidateAll();
      setDisposeAssetTarget(null);
      toast.success('Baixa / alienação contabilizada automaticamente no diário OD.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao registar baixa.'),
  });

  const createMaintMutation = useMutation({
    mutationFn: () =>
      fixedAssetsApi.createMaintenance(maintAsset!.id, {
        maintenance_date: maintForm.maintenance_date || null,
        maintenance_type: maintForm.maintenance_type,
        supplier_name: maintForm.supplier_name || null,
        cost: maintForm.cost || '0',
        description: maintForm.description,
        next_maintenance_date: maintForm.next_maintenance_date || null,
        invoice_ref: maintForm.invoice_ref || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fixed_asset_maintenances', maintAsset?.id] });
      setMaintForm({
        maintenance_date: now.toISOString().slice(0, 10),
        maintenance_type: 'PREVENTIVE',
        supplier_name: '',
        cost: '0',
        description: '',
        next_maintenance_date: '',
        invoice_ref: '',
      });
      toast.success('Manutenção registada no histórico do equipamento.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao registar manutenção.'),
  });

  const openQrLabel = async (asset: FixedAsset) => {
    const payload = JSON.stringify({
      code: asset.asset_code,
      name: asset.name,
      serial: asset.serial_number || '',
      location: asset.location || '',
      pgc: asset.pgc_asset_account,
    });
    const dataUrl = await QRCode.toDataURL(payload, { width: 220, margin: 1 });
    setQrAsset({ asset, dataUrl });
  };

  const dash = dashboardQuery.data;
  const categories = categoriesQuery.data || [];

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <HardDrive className="w-6 h-6 text-blue-600 shrink-0" />
            Ativos Fixos &amp; Imobilizado (Classe 1 PGC)
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Cadastro patrimonial com QR, amortizações automáticas (DP n.º 207/15), lançamentos no diário OD, manutenções e baixas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {categories.length === 0 && (
            <button
              type="button"
              onClick={() => seedMutation.mutate()}
              disabled={seedMutation.isPending}
              className="btn-secondary text-xs"
            >
              <Sparkles className="w-4 h-4 text-emerald-600" />
              Carregar Tabela Fiscal Angola (DP 207/15)
            </button>
          )}
          <button type="button" onClick={() => setShowCreateAsset(true)} className="btn-primary text-xs">
            <PlusCircle className="w-4 h-4" />
            Novo Ativo Fixo
          </button>
        </div>
      </div>

      <div className="no-print grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <GlassCard className="p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Valor Bruto de Aquisição</span>
          <div className="mt-2 text-xl font-extrabold text-slate-900 dark:text-white">
            <KzAmount value={dash?.total_acquisition_value ?? 0} />
          </div>
          <span className="text-xs text-slate-400">
            {dash?.active_assets ?? 0} ativo(s) em operação / {dash?.total_assets ?? 0} total
          </span>
        </GlassCard>

        <GlassCard className="p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Amortizações Acumuladas</span>
          <div className="mt-2 text-xl font-extrabold text-amber-600 dark:text-amber-400">
            <KzAmount value={dash?.total_accumulated_depreciation ?? 0} />
          </div>
          <span className="text-xs text-slate-400">Contas 18.1 / 18.2 PGC</span>
        </GlassCard>

        <GlassCard className="p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Valor Líquido Contabilístico</span>
          <div className="mt-2 text-xl font-extrabold text-emerald-700 dark:text-emerald-400">
            <KzAmount value={dash?.total_net_book_value ?? 0} />
          </div>
          <span className="text-xs text-slate-400">Património líquido atual</span>
        </GlassCard>

        <GlassCard className="p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Quota Mensal Prevista</span>
          <div className="mt-2 text-xl font-extrabold text-blue-600 dark:text-blue-400">
            <KzAmount value={dash?.estimated_monthly_depreciation ?? 0} />
          </div>
          <span className="text-xs text-slate-400">Débito 73.1 / Crédito 18.1</span>
        </GlassCard>
      </div>

      <div className="no-print border-b border-slate-200 dark:border-slate-800">
        <nav className="flex space-x-4 overflow-x-auto no-scrollbar">
          {(
            [
              ['assets', 'Parque de Ativos', HardDrive],
              ['depreciations', 'Amortizações Mensais & Mapa Fiscal', Calculator],
              ['categories', 'Categorias & Taxas (DP 207/15)', Layers],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-3 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors ${
                activeTab === key
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>

      {activeTab === 'assets' && (
        <div className="no-print space-y-4">
          <div className="flex items-center justify-between gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="input-field w-auto text-xs py-2"
            >
              <option value="ALL">Todos os Estados</option>
              <option value="ACTIVE">Ativos</option>
              <option value="UNDER_MAINTENANCE">Em Manutenção</option>
              <option value="FULLY_DEPRECIATED">Totalmente Amortizados</option>
              <option value="DISPOSED">Alienados</option>
              <option value="WRITTEN_OFF">Abatidos</option>
            </select>
          </div>

          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3">Código / Bem</th>
                    <th className="px-4 py-3">Localização / Responsável</th>
                    <th className="px-4 py-3">Taxa / Vida Útil</th>
                    <th className="px-4 py-3 text-right">Aquisição</th>
                    <th className="px-4 py-3 text-right">Amortizado</th>
                    <th className="px-4 py-3 text-right">VLC (Líquido)</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(assetsQuery.data || []).length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                        Nenhum ativo fixo registado. Clique em "Novo Ativo Fixo" para cadastrar o património.
                      </td>
                    </tr>
                  ) : (
                    (assetsQuery.data || []).map((asset) => {
                      const meta = assetStatusMeta(asset.status);
                      return (
                        <tr key={asset.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">
                              {asset.asset_code}
                            </div>
                            <div className="font-semibold text-slate-700 dark:text-slate-200">
                              {asset.name}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              PGC {asset.pgc_asset_account} {asset.category_name ? `• ${asset.category_name}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div>{asset.location || '—'}</div>
                            <div className="text-[11px] text-slate-500">
                              {asset.responsible_name || 'Sem responsável'}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono">
                            {asset.annual_rate_pct}% / ano
                            <span className="block text-[10px] text-slate-400">
                              {asset.useful_life_months} meses
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <KzAmount value={asset.acquisition_value} />
                          </td>
                          <td className="px-4 py-3 text-right text-amber-700 dark:text-amber-400">
                            <KzAmount value={asset.accumulated_depreciation} />
                          </td>
                          <td className="px-4 py-3 text-right font-bold">
                            <KzAmount value={asset.net_book_value} />
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={meta.type} label={meta.label} size="small" />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openQrLabel(asset)}
                                title="Etiqueta QR Patrimonial"
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setMaintAsset(asset)}
                                title="Histórico de Manutenções"
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                <Wrench className="w-3.5 h-3.5" />
                              </button>
                              {asset.status !== 'DISPOSED' && asset.status !== 'WRITTEN_OFF' && (
                                <button
                                  type="button"
                                  onClick={() => setDisposeAssetTarget(asset)}
                                  title="Abate / Alienação"
                                  className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                >
                                  <ArchiveX className="w-3.5 h-3.5" />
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
        </div>
      )}

      {activeTab === 'depreciations' && (
        <div className="no-print space-y-4">
          <GlassCard className="p-4 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Ano Fiscal
                </label>
                <input
                  type="number"
                  value={depYear}
                  onChange={(e) => setDepYear(Number(e.target.value))}
                  className="input-field w-28 font-mono text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Mês
                </label>
                <select
                  value={depMonth}
                  onChange={(e) => setDepMonth(Number(e.target.value))}
                  className="input-field w-36 text-xs"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      Mês {String(m).padStart(2, '0')}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              disabled={depreciateMutation.isPending}
              onClick={() => depreciateMutation.mutate()}
              className="btn-primary text-xs"
            >
              <Calculator className="w-4 h-4" />
              {depreciateMutation.isPending
                ? 'A contabilizar amortizações...'
                : `Processar Amortizações (${depYear}-${String(depMonth).padStart(2, '0')})`}
            </button>
          </GlassCard>

          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3">Período</th>
                    <th className="px-4 py-3">Ativo</th>
                    <th className="px-4 py-3 text-right">Quota do Mês</th>
                    <th className="px-4 py-3 text-right">Acumulado Após</th>
                    <th className="px-4 py-3 text-right">VLC Após</th>
                    <th className="px-4 py-3">Lançamento PGC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(depreciationsQuery.data || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                        Nenhuma amortização mensal processada ainda.
                      </td>
                    </tr>
                  ) : (
                    (depreciationsQuery.data || []).map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-3 font-mono font-bold">{d.period_key}</td>
                        <td className="px-4 py-3">
                          <span className="font-mono font-bold">{d.asset_code}</span> — {d.asset_name}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-blue-600 dark:text-blue-400">
                          <KzAmount value={d.depreciation_amount} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <KzAmount value={d.accumulated_after} />
                        </td>
                        <td className="px-4 py-3 text-right font-semibold">
                          <KzAmount value={d.net_book_value_after} />
                        </td>
                        <td className="px-4 py-3 font-mono text-emerald-700 dark:text-emerald-400">
                          {d.journal_entry_number || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      )}

      {activeTab === 'categories' && (
        <div className="no-print space-y-4">
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => seedMutation.mutate()}
              disabled={seedMutation.isPending}
              className="btn-secondary text-xs"
            >
              <Sparkles className="w-4 h-4 text-emerald-600" />
              Semear Tabela DP 207/15
            </button>
            <button
              type="button"
              onClick={() => setShowCreateCategory(true)}
              className="btn-primary text-xs"
            >
              <PlusCircle className="w-4 h-4" />
              Nova Categoria
            </button>
          </div>

          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3">Código</th>
                    <th className="px-4 py-3">Designação</th>
                    <th className="px-4 py-3">Contas PGC (Ativo / Acum. / Custo)</th>
                    <th className="px-4 py-3 text-right">Taxa Anual</th>
                    <th className="px-4 py-3 text-right">Vida Útil</th>
                    <th className="px-4 py-3">Base Legal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {categories.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-3 font-mono font-bold">{c.code}</td>
                      <td className="px-4 py-3 font-semibold">{c.name}</td>
                      <td className="px-4 py-3 font-mono">
                        {c.pgc_asset_account} / {c.pgc_accum_dep_account} / {c.pgc_expense_account}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold">{c.annual_rate_pct}%</td>
                      <td className="px-4 py-3 text-right font-mono">{c.useful_life_months} meses</td>
                      <td className="px-4 py-3 text-slate-500">{c.legal_ref}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      )}

      {showCreateAsset && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Registar Novo Ativo Fixo / Imobilizado
              </h3>
              <button type="button" onClick={() => setShowCreateAsset(false)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createAssetMutation.mutate();
              }}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              <div className="sm:col-span-2">
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Designação do Bem / Equipamento *
                </label>
                <input
                  type="text"
                  placeholder="Ex: Viatura Toyota Hilux LD-44-22-HX"
                  value={assetForm.name}
                  onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })}
                  className="input-field"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Categoria Fiscal (DP 207/15)
                </label>
                <select
                  value={assetForm.category_id}
                  onChange={(e) => {
                    const cat = categories.find((c) => c.id === e.target.value);
                    setAssetForm({
                      ...assetForm,
                      category_id: e.target.value,
                      useful_life_months: cat ? String(cat.useful_life_months) : assetForm.useful_life_months,
                      annual_rate_pct: cat ? String(cat.annual_rate_pct) : assetForm.annual_rate_pct,
                      pgc_asset_account: cat ? cat.pgc_asset_account : assetForm.pgc_asset_account,
                      pgc_accum_dep_account: cat ? cat.pgc_accum_dep_account : assetForm.pgc_accum_dep_account,
                      pgc_expense_account: cat ? cat.pgc_expense_account : assetForm.pgc_expense_account,
                    });
                  }}
                  className="input-field"
                >
                  <option value="">Personalizado...</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name} ({c.annual_rate_pct}%)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Centro de Custo
                </label>
                <select
                  value={assetForm.cost_center_id}
                  onChange={(e) => setAssetForm({ ...assetForm, cost_center_id: e.target.value })}
                  className="input-field"
                >
                  <option value="">Opcional...</option>
                  {(costCentersQuery.data || []).map((cc) => (
                    <option key={cc.id} value={cc.id}>
                      {cc.code} — {cc.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Valor de Aquisição (AOA) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={assetForm.acquisition_value}
                  onChange={(e) => setAssetForm({ ...assetForm, acquisition_value: e.target.value })}
                  className="input-field font-mono"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Data de Aquisição
                </label>
                <input
                  type="date"
                  value={assetForm.acquisition_date}
                  onChange={(e) => setAssetForm({ ...assetForm, acquisition_date: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Vida Útil (Meses)
                </label>
                <input
                  type="number"
                  min="1"
                  value={assetForm.useful_life_months}
                  onChange={(e) => setAssetForm({ ...assetForm, useful_life_months: e.target.value })}
                  className="input-field font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Taxa Anual (%)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={assetForm.annual_rate_pct}
                  onChange={(e) => setAssetForm({ ...assetForm, annual_rate_pct: e.target.value })}
                  className="input-field font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Localização
                </label>
                <input
                  type="text"
                  value={assetForm.location}
                  onChange={(e) => setAssetForm({ ...assetForm, location: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Responsável
                </label>
                <input
                  type="text"
                  value={assetForm.responsible_name}
                  onChange={(e) => setAssetForm({ ...assetForm, responsible_name: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  N.º de Série
                </label>
                <input
                  type="text"
                  value={assetForm.serial_number}
                  onChange={(e) => setAssetForm({ ...assetForm, serial_number: e.target.value })}
                  className="input-field font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Ref. Fatura Fornecedor
                </label>
                <input
                  type="text"
                  value={assetForm.purchase_invoice_ref}
                  onChange={(e) => setAssetForm({ ...assetForm, purchase_invoice_ref: e.target.value })}
                  className="input-field font-mono"
                />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-3">
                <button type="button" onClick={() => setShowCreateAsset(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={createAssetMutation.isPending} className="btn-primary text-xs">
                  {createAssetMutation.isPending ? 'A guardar...' : 'Registar Ativo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCreateCategory && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg p-6 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Nova Categoria de Imobilizado
              </h3>
              <button type="button" onClick={() => setShowCreateCategory(false)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createCatMutation.mutate();
              }}
              className="grid grid-cols-2 gap-3"
            >
              <div>
                <label className="text-xs font-bold block mb-1">Código *</label>
                <input
                  type="text"
                  value={catForm.code}
                  onChange={(e) => setCatForm({ ...catForm, code: e.target.value })}
                  className="input-field font-mono"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">Taxa Anual (%) *</label>
                <input
                  type="number"
                  step="0.01"
                  value={catForm.annual_rate_pct}
                  onChange={(e) => setCatForm({ ...catForm, annual_rate_pct: e.target.value })}
                  className="input-field font-mono"
                  required
                />
              </div>
              <div className="col-span-2">
                <label className="text-xs font-bold block mb-1">Designação *</label>
                <input
                  type="text"
                  value={catForm.name}
                  onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                  className="input-field"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">Vida Útil (Meses)</label>
                <input
                  type="number"
                  value={catForm.useful_life_months}
                  onChange={(e) => setCatForm({ ...catForm, useful_life_months: e.target.value })}
                  className="input-field font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">Conta Ativo PGC</label>
                <input
                  type="text"
                  value={catForm.pgc_asset_account}
                  onChange={(e) => setCatForm({ ...catForm, pgc_asset_account: e.target.value })}
                  className="input-field font-mono"
                />
              </div>
              <div className="col-span-2 flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreateCategory(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={createCatMutation.isPending} className="btn-primary text-xs">
                  Guardar Categoria
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {qrAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-sm p-6 text-center space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="no-print flex items-center justify-between">
              <span className="text-sm font-bold">Etiqueta Patrimonial QR</span>
              <button type="button" onClick={() => setQrAsset(null)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-white text-slate-900 inline-block">
              <img src={qrAsset.dataUrl} alt={qrAsset.asset.asset_code} className="mx-auto w-44 h-44" />
              <div className="mt-2 font-mono font-extrabold text-base">{qrAsset.asset.asset_code}</div>
              <div className="text-xs font-semibold">{qrAsset.asset.name}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {qrAsset.asset.location || 'Património Kudiba ERP'}
              </div>
            </div>
            <div className="no-print flex justify-center gap-2">
              <button type="button" onClick={() => window.print()} className="btn-primary text-xs">
                <Printer className="w-4 h-4" />
                Imprimir Etiqueta
              </button>
            </div>
          </div>
        </div>
      )}

      {maintAsset && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Manutenções — {maintAsset.asset_code}
                </h3>
                <p className="text-xs text-slate-500">{maintAsset.name}</p>
              </div>
              <button type="button" onClick={() => setMaintAsset(null)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMaintMutation.mutate();
              }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50"
            >
              <input
                type="date"
                value={maintForm.maintenance_date}
                onChange={(e) => setMaintForm({ ...maintForm, maintenance_date: e.target.value })}
                className="input-field text-xs"
              />
              <select
                value={maintForm.maintenance_type}
                onChange={(e) => setMaintForm({ ...maintForm, maintenance_type: e.target.value })}
                className="input-field text-xs"
              >
                <option value="PREVENTIVE">Preventiva</option>
                <option value="CORRECTIVE">Corretiva</option>
                <option value="INSPECTION">Inspeção</option>
                <option value="UPGRADE">Beneficiação</option>
              </select>
              <input
                type="number"
                step="0.01"
                placeholder="Custo (AOA)"
                value={maintForm.cost}
                onChange={(e) => setMaintForm({ ...maintForm, cost: e.target.value })}
                className="input-field text-xs font-mono"
              />
              <input
                type="text"
                placeholder="Descrição da intervenção *"
                value={maintForm.description}
                onChange={(e) => setMaintForm({ ...maintForm, description: e.target.value })}
                className="input-field text-xs sm:col-span-2"
                required
              />
              <button type="submit" disabled={createMaintMutation.isPending} className="btn-primary text-xs">
                Registar
              </button>
            </form>

            <div className="space-y-2">
              {(maintenancesQuery.data || []).length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  Sem intervenções de manutenção registadas.
                </p>
              ) : (
                (maintenancesQuery.data || []).map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{m.description}</div>
                      <div className="text-[11px] text-slate-500">
                        {m.maintenance_date} • {m.maintenance_type}
                        {m.supplier_name ? ` • ${m.supplier_name}` : ''}
                      </div>
                    </div>
                    <div className="font-bold">
                      <KzAmount value={m.cost} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {disposeAssetTarget && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md p-6 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-rose-600">
                Abate / Alienação — {disposeAssetTarget.asset_code}
              </h3>
              <button type="button" onClick={() => setDisposeAssetTarget(null)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              VLC atual: <strong><KzAmount value={disposeAssetTarget.net_book_value} /></strong>. Será gerado lançamento automático no diário OD (anulação da conta 18.x, baixa da conta {disposeAssetTarget.pgc_asset_account} e apuramento de mais/menos-valia).
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                disposeMutation.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label className="text-xs font-bold block mb-1">Tipo de Baixa</label>
                <select
                  value={disposeForm.disposal_type}
                  onChange={(e) =>
                    setDisposeForm({
                      ...disposeForm,
                      disposal_type: e.target.value as 'DISPOSED' | 'WRITTEN_OFF',
                    })
                  }
                  className="input-field"
                >
                  <option value="WRITTEN_OFF">Abate (Sinistro / Inutilização)</option>
                  <option value="DISPOSED">Alienação (Venda)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">Valor de Venda / Alienação (AOA)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={disposeForm.disposal_value}
                  onChange={(e) => setDisposeForm({ ...disposeForm, disposal_value: e.target.value })}
                  className="input-field font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">Motivo *</label>
                <input
                  type="text"
                  value={disposeForm.reason}
                  onChange={(e) => setDisposeForm({ ...disposeForm, reason: e.target.value })}
                  className="input-field"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setDisposeAssetTarget(null)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={disposeMutation.isPending}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                >
                  {disposeMutation.isPending ? 'A contabilizar...' : 'Confirmar Baixa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
