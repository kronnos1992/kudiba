import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FileSignature,
  PlusCircle,
  PlayCircle,
  RefreshCw,
  AlertTriangle,
  Receipt,
  CheckCircle2,
  PauseCircle,
  XCircle,
  CalendarClock,
  X,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge, StatusType } from '../../components/common/StatusBadge';
import {
  BillingCycle,
  CommercialContract,
  ContractStatus,
  ContractType,
  contractsApi,
} from '../../api/contracts';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';

type ContractsTab = 'contracts' | 'billings' | 'alerts';

const CATEGORY_LABELS: Record<string, string> = {
  RETAINER: 'Avença Mensal',
  LEASE: 'Arrendamento',
  MAINTENANCE: 'Manutenção / SLA',
  SAAS: 'SaaS / Subscrição B2B',
  SERVICE: 'Prestação de Serviços',
  OTHER: 'Outro',
};

const CYCLE_LABELS: Record<BillingCycle, string> = {
  MONTHLY: 'Mensal',
  QUARTERLY: 'Trimestral',
  SEMIANNUAL: 'Semestral',
  ANNUAL: 'Anual',
  ONE_TIME: 'Único',
};

function contractStatusMeta(status: string): { type: StatusType; label: string } {
  switch (status) {
    case 'ACTIVE':
      return { type: 'ok', label: 'Ativo' };
    case 'DRAFT':
      return { type: 'acompanhar', label: 'Rascunho' };
    case 'SUSPENDED':
      return { type: 'medio', label: 'Suspenso' };
    case 'EXPIRED':
      return { type: 'critico', label: 'Caducado' };
    case 'CANCELLED':
      return { type: 'critico', label: 'Cancelado' };
    default:
      return { type: 'acompanhar', label: status };
  }
}

export const ContractsView: React.FC = () => {
  const { activeTenant } = useAuthStore();
  const queryClient = useQueryClient();
  const todayStr = new Date().toISOString().slice(0, 10);

  const [activeTab, setActiveTab] = useState<ContractsTab>('contracts');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [renewTarget, setRenewTarget] = useState<CommercialContract | null>(null);
  const [renewForm, setRenewForm] = useState({ extend_months: '12', new_amount_net: '' });

  const [form, setForm] = useState({
    title: '',
    contract_type: 'CUSTOMER' as ContractType,
    category: 'RETAINER',
    counterparty_name: '',
    counterparty_nif: '',
    counterparty_email: '',
    counterparty_phone: '',
    counterparty_address: '',
    billing_cycle: 'MONTHLY' as BillingCycle,
    currency: 'AOA',
    amount_net: '',
    tax_rate: '14',
    tax_exemption_code: '',
    is_service: true,
    apply_withholding: false,
    withholding_rate: '6.5',
    series_code: 'A',
    document_type: 'FT',
    auto_bill: true,
    auto_renew: true,
    renewal_notice_days: '30',
    start_date: todayStr,
    end_date: '',
    next_billing_date: todayStr,
    notes: '',
  });

  const dashboardQuery = useQuery({
    queryKey: ['contracts_dashboard', activeTenant?.id],
    queryFn: contractsApi.getDashboard,
    enabled: Boolean(activeTenant?.id),
  });

  const contractsQuery = useQuery({
    queryKey: ['contracts_list', activeTenant?.id, typeFilter, statusFilter],
    queryFn: () =>
      contractsApi.listContracts({ contract_type: typeFilter, status: statusFilter }),
    enabled: Boolean(activeTenant?.id),
  });

  const billingsQuery = useQuery({
    queryKey: ['contracts_billings', activeTenant?.id],
    queryFn: () => contractsApi.listBillings(),
    enabled: Boolean(activeTenant?.id),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['contracts_dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['contracts_list'] });
    queryClient.invalidateQueries({ queryKey: ['contracts_billings'] });
    queryClient.invalidateQueries({ queryKey: ['invoices'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard_invoicing_summary'] });
    queryClient.invalidateQueries({ queryKey: ['fiscal_map_withholding'] });
    queryClient.invalidateQueries({ queryKey: ['fiscal_map_stamp_duty'] });
    queryClient.invalidateQueries({ queryKey: ['fiscal_map_vat_customers'] });
    queryClient.invalidateQueries({ queryKey: ['mobile_contracts_dash'] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      contractsApi.createContract({
        title: form.title,
        contract_type: form.contract_type,
        category: form.category,
        counterparty_name: form.counterparty_name,
        counterparty_nif: form.counterparty_nif || null,
        counterparty_email: form.counterparty_email || null,
        counterparty_phone: form.counterparty_phone || null,
        counterparty_address: form.counterparty_address || null,
        billing_cycle: form.billing_cycle,
        currency: form.currency,
        amount_net: form.amount_net || '0',
        tax_rate: form.tax_rate || '14',
        tax_exemption_code: form.tax_exemption_code || null,
        is_service: form.is_service,
        apply_withholding: form.apply_withholding,
        withholding_rate: form.withholding_rate || '6.5',
        series_code: form.series_code || 'A',
        document_type: form.document_type || 'FT',
        auto_bill: form.auto_bill,
        auto_renew: form.auto_renew,
        renewal_notice_days: Number(form.renewal_notice_days) || 30,
        start_date: form.start_date || null,
        end_date: form.end_date || null,
        next_billing_date: form.next_billing_date || form.start_date || null,
        notes: form.notes || null,
      }),
    onSuccess: (created) => {
      invalidateAll();
      setShowCreateModal(false);
      setForm((prev) => ({
        ...prev,
        title: '',
        counterparty_name: '',
        counterparty_nif: '',
        counterparty_email: '',
        counterparty_phone: '',
        amount_net: '',
        end_date: '',
        notes: '',
      }));
      toast.success(`Contrato ${created.contract_number} criado com sucesso!`);
    },
    onError: (err: any) =>
      toast.error(
        err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao criar contrato.'
      ),
  });

  const billSingleMutation = useMutation({
    mutationFn: (id: string) => contractsApi.billContract(id),
    onSuccess: (res) => {
      invalidateAll();
      toast.success(
        `Fatura ${res.invoice_number} emitida para ${res.counterparty_name} (${res.period_key})!`
      );
    },
    onError: (err: any) =>
      toast.error(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          'Erro ao emitir fatura do contrato.'
      ),
  });

  const runBatchMutation = useMutation({
    mutationFn: () => contractsApi.runDueBillings(),
    onSuccess: (res) => {
      invalidateAll();
      toast.success(
        `Processamento concluído: ${res.invoices_issued} fatura(s) emitida(s), ${res.auto_renewed_count} renovado(s), ${res.expired_count} caducado(s).`
      );
    },
    onError: (err: any) =>
      toast.error(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          'Erro ao processar faturação recorrente.'
      ),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ContractStatus }) =>
      contractsApi.updateStatus(id, status),
    onSuccess: () => {
      invalidateAll();
      toast.success('Estado do contrato atualizado.');
    },
    onError: (err: any) =>
      toast.error(
        err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao atualizar estado.'
      ),
  });

  const renewMutation = useMutation({
    mutationFn: () => {
      if (!renewTarget) throw new Error('Sem contrato selecionado');
      return contractsApi.renewContract(renewTarget.id, {
        extend_months: Number(renewForm.extend_months) || 12,
        new_amount_net: renewForm.new_amount_net || undefined,
      });
    },
    onSuccess: (updated) => {
      invalidateAll();
      setRenewTarget(null);
      toast.success(`Contrato ${updated.contract_number} renovado até ${updated.end_date}!`);
    },
    onError: (err: any) =>
      toast.error(
        err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao renovar contrato.'
      ),
  });

  const dash = dashboardQuery.data;
  const contracts = contractsQuery.data || [];
  const billings = billingsQuery.data || [];
  const alerts = dash?.alerts || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <FileSignature className="w-7 h-7 text-emerald-600" />
            Contratos Comerciais &amp; Faturação Recorrente
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Avenças, arrendamentos, SLA/manutenção e SaaS B2B com emissão automática de faturas AGT e alertas de renovação.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => runBatchMutation.mutate()}
            disabled={runBatchMutation.isPending}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
          >
            <PlayCircle className="w-4 h-4" />
            {runBatchMutation.isPending ? 'A processar...' : 'Processar Faturação em Lote'}
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition-colors"
          >
            <PlusCircle className="w-4 h-4" />
            Novo Contrato
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            MRR (Receita Mensal Recorrente)
          </p>
          <div className="mt-2 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            <KzAmount value={Number(dash?.monthly_recurring_revenue || 0)} />
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {dash?.active_customer_contracts || 0} cliente(s) ativo(s) · {dash?.active_supplier_contracts || 0} fornecedor(es)
          </p>
        </GlassCard>

        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Prontos para Faturar Hoje
          </p>
          <div className="mt-2 text-2xl font-bold text-amber-600 dark:text-amber-400">
            {dash?.due_for_billing_count || 0}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Contratos ativos com ciclo vencido ou de hoje
          </p>
        </GlassCard>

        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Alertas de Renovação / Caducidade
          </p>
          <div className="mt-2 text-2xl font-bold text-rose-600 dark:text-rose-400">
            {dash?.expiring_soon_count || 0}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            A vencer nos próximos 30 dias ou já vencidos
          </p>
        </GlassCard>

        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Faturado este Mês
          </p>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            <KzAmount value={Number(dash?.billed_this_month_total || 0)} />
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Compromisso fornecedores/mês: <KzAmount value={Number(dash?.monthly_supplier_commitment || 0)} />
          </p>
        </GlassCard>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        <button
          onClick={() => setActiveTab('contracts')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
            activeTab === 'contracts'
              ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-semibold'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          Carteira de Contratos ({contracts.length})
        </button>
        <button
          onClick={() => setActiveTab('billings')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
            activeTab === 'billings'
              ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-semibold'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          Histórico de Faturação ({billings.length})
        </button>
        <button
          onClick={() => setActiveTab('alerts')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors flex items-center gap-1.5 ${
            activeTab === 'alerts'
              ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-semibold'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-amber-500" />
          Alertas &amp; Renovações ({alerts.length})
        </button>
      </div>

      {/* Tab 1: Contracts List */}
      {activeTab === 'contracts' && (
        <GlassCard className="p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="ALL">Todos os Tipos</option>
              <option value="CUSTOMER">Contratos com Clientes</option>
              <option value="SUPPLIER">Contratos com Fornecedores</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="ALL">Todos os Estados</option>
              <option value="ACTIVE">Ativos</option>
              <option value="DRAFT">Rascunho</option>
              <option value="SUSPENDED">Suspensos</option>
              <option value="EXPIRED">Caducados</option>
              <option value="CANCELLED">Cancelados</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 pr-4">Contrato</th>
                  <th className="py-3 pr-4">Contraparte</th>
                  <th className="py-3 pr-4">Periodicidade</th>
                  <th className="py-3 pr-4 text-right">Valor Base</th>
                  <th className="py-3 pr-4">Próx. Faturação</th>
                  <th className="py-3 pr-4">Validade</th>
                  <th className="py-3 pr-4">Estado</th>
                  <th className="py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {contracts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      Nenhum contrato registado. Clique em <strong>Novo Contrato</strong> para começar.
                    </td>
                  </tr>
                ) : (
                  contracts.map((c) => {
                    const meta = contractStatusMeta(c.status);
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 pr-4">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {c.contract_number} — {c.title}
                          </div>
                          <div className="text-xs text-slate-500">
                            {c.contract_type === 'CUSTOMER' ? 'Cliente' : 'Fornecedor'} ·{' '}
                            {CATEGORY_LABELS[c.category] || c.category}
                            {c.auto_bill && c.contract_type === 'CUSTOMER' ? ' · Auto-Fatura' : ''}
                            {c.auto_renew ? ' · Auto-Renovação' : ''}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {c.counterparty_name}
                          </div>
                          {c.counterparty_nif && (
                            <div className="text-xs text-slate-500">NIF: {c.counterparty_nif}</div>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-slate-700 dark:text-slate-300">
                          {CYCLE_LABELS[c.billing_cycle] || c.billing_cycle}
                        </td>
                        <td className="py-3 pr-4 text-right font-semibold">
                          <KzAmount value={Number(c.amount_net)} />
                          <div className="text-[11px] font-normal text-slate-500">
                            IVA {c.tax_rate}%{c.apply_withholding ? ` · Ret. ${c.withholding_rate}%` : ''}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`text-xs font-semibold ${
                              c.is_due_for_billing
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {c.next_billing_date}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-400">
                          {c.end_date ? (
                            <div>
                              <div>Até {c.end_date}</div>
                              {c.days_until_expiry != null && c.days_until_expiry <= 30 && (
                                <span className="text-rose-600 font-semibold">
                                  {c.days_until_expiry < 0
                                    ? `Vencido há ${Math.abs(c.days_until_expiry)}d`
                                    : `Faltam ${c.days_until_expiry}d`}
                                </span>
                              )}
                            </div>
                          ) : (
                            'Sem termo'
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={meta.type} label={meta.label} />
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {c.status === 'ACTIVE' && c.contract_type === 'CUSTOMER' && (
                              <button
                                onClick={() => billSingleMutation.mutate(c.id)}
                                disabled={billSingleMutation.isPending}
                                title="Emitir fatura fiscal deste período"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                Faturar
                              </button>
                            )}
                            <button
                              onClick={() => {
                                setRenewTarget(c);
                                setRenewForm({
                                  extend_months: '12',
                                  new_amount_net: String(c.amount_net),
                                });
                              }}
                              title="Renovar contrato"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                            {c.status === 'ACTIVE' ? (
                              <button
                                onClick={() =>
                                  statusMutation.mutate({ id: c.id, status: 'SUSPENDED' })
                                }
                                title="Suspender contrato"
                                className="p-1.5 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/30 text-amber-600"
                              >
                                <PauseCircle className="w-4 h-4" />
                              </button>
                            ) : (
                              c.status !== 'CANCELLED' && (
                                <button
                                  onClick={() =>
                                    statusMutation.mutate({ id: c.id, status: 'ACTIVE' })
                                  }
                                  title="Ativar contrato"
                                  className="p-1.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/30 text-emerald-600"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                </button>
                              )
                            )}
                            {c.status !== 'CANCELLED' && (
                              <button
                                onClick={() =>
                                  statusMutation.mutate({ id: c.id, status: 'CANCELLED' })
                                }
                                title="Cancelar contrato"
                                className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/30 text-rose-600"
                              >
                                <XCircle className="w-4 h-4" />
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

      {/* Tab 2: Billing History */}
      {activeTab === 'billings' && (
        <GlassCard className="p-5">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 pr-4">Período</th>
                  <th className="py-3 pr-4">Contrato</th>
                  <th className="py-3 pr-4">Cliente</th>
                  <th className="py-3 pr-4">Documento Fiscal</th>
                  <th className="py-3 pr-4 text-right">Total Bruto</th>
                  <th className="py-3 pr-4">Data</th>
                  <th className="py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {billings.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      Ainda não existem faturas recorrentes emitidas.
                    </td>
                  </tr>
                ) : (
                  billings.map((b) => (
                    <tr key={b.id}>
                      <td className="py-3 pr-4 font-mono text-xs font-semibold">{b.period_key}</td>
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {b.contract_number}
                        </div>
                        <div className="text-xs text-slate-500">{b.contract_title}</div>
                      </td>
                      <td className="py-3 pr-4">{b.counterparty_name}</td>
                      <td className="py-3 pr-4 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        {b.invoice_number || '—'}
                      </td>
                      <td className="py-3 pr-4 text-right font-semibold">
                        <KzAmount value={Number(b.gross_total)} />
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-500">{b.billing_date}</td>
                      <td className="py-3">
                        <StatusBadge
                          status={b.status === 'ISSUED' ? 'ok' : 'critico'}
                          label={b.status === 'ISSUED' ? 'Emitida' : 'Erro'}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {/* Tab 3: Alerts */}
      {activeTab === 'alerts' && (
        <GlassCard className="p-5 space-y-3">
          {alerts.length === 0 ? (
            <div className="py-10 text-center text-slate-500">
              Sem alertas pendentes de renovação ou faturação recorrente.
            </div>
          ) : (
            alerts.map((a, idx) => (
              <div
                key={`${a.contract_id}-${a.alert_type}-${idx}`}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40"
              >
                <div className="flex items-start gap-3">
                  <CalendarClock
                    className={`w-5 h-5 mt-0.5 shrink-0 ${
                      a.alert_type === 'EXPIRED'
                        ? 'text-rose-600'
                        : a.alert_type === 'BILLING_DUE'
                          ? 'text-amber-600'
                          : 'text-indigo-600'
                    }`}
                  />
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {a.contract_number} — {a.title} ({a.counterparty_name})
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {a.alert_type === 'BILLING_DUE'
                        ? `Faturação periódica pronta desde ${a.next_billing_date}`
                        : a.alert_type === 'EXPIRED'
                          ? `Contrato expirado em ${a.end_date} (${Math.abs(a.days_remaining)} dias)`
                          : `Renovação recomendada — termina em ${a.end_date} (${a.days_remaining} dias)`}
                      {a.auto_renew ? ' · Renovação automática ativa' : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {a.alert_type === 'BILLING_DUE' ? (
                    <button
                      onClick={() => billSingleMutation.mutate(a.contract_id)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      Emitir Fatura Agora
                    </button>
                  ) : (
                    <button
                      onClick={() =>
                        contractsApi
                          .renewContract(a.contract_id, { extend_months: 12 })
                          .then(() => {
                            invalidateAll();
                            toast.success(`Contrato ${a.contract_number} renovado por +12 meses!`);
                          })
                          .catch(() => toast.error('Erro ao renovar contrato.'))
                      }
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                    >
                      Renovar +12 Meses
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </GlassCard>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Novo Contrato Comercial
              </h2>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Título / Objeto do Contrato *
                </label>
                <input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Ex.: Avença de Suporte ERP + Cloud Mensal"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tipo</label>
                <select
                  value={form.contract_type}
                  onChange={(e) =>
                    setForm({ ...form, contract_type: e.target.value as ContractType })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="CUSTOMER">Cliente (Faturação Recorrente)</option>
                  <option value="SUPPLIER">Fornecedor (Despesa / Arrendamento)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Categoria</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Cliente / Fornecedor *
                </label>
                <input
                  value={form.counterparty_name}
                  onChange={(e) => setForm({ ...form, counterparty_name: e.target.value })}
                  placeholder="Nome fiscal da entidade"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">NIF</label>
                <input
                  value={form.counterparty_nif}
                  onChange={(e) => setForm({ ...form, counterparty_nif: e.target.value })}
                  placeholder="5401234567"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Periodicidade
                </label>
                <select
                  value={form.billing_cycle}
                  onChange={(e) =>
                    setForm({ ...form, billing_cycle: e.target.value as BillingCycle })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {Object.entries(CYCLE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Valor Base por Ciclo (Kz) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={form.amount_net}
                  onChange={(e) => setForm({ ...form, amount_net: e.target.value })}
                  placeholder="150000"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Taxa IVA (%)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={form.tax_rate}
                  onChange={(e) => setForm({ ...form, tax_rate: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Série Fiscal (FT)
                </label>
                <input
                  value={form.series_code}
                  onChange={(e) => setForm({ ...form, series_code: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Data de Início
                </label>
                <input
                  type="date"
                  value={form.start_date}
                  onChange={(e) =>
                    setForm({ ...form, start_date: e.target.value, next_billing_date: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Data de Término (Opcional)
                </label>
                <input
                  type="date"
                  value={form.end_date}
                  onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.auto_bill}
                    onChange={(e) => setForm({ ...form, auto_bill: e.target.checked })}
                  />
                  Emissão automática periódica (lote / worker)
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.auto_renew}
                    onChange={(e) => setForm({ ...form, auto_renew: e.target.checked })}
                  />
                  Renovação automática no vencimento
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.apply_withholding}
                    onChange={(e) => setForm({ ...form, apply_withholding: e.target.checked })}
                  />
                  Retenção na fonte (6,5%)
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={() => createMutation.mutate()}
                disabled={createMutation.isPending || !form.title || !form.counterparty_name || !form.amount_net}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {createMutation.isPending ? 'A guardar...' : 'Criar Contrato'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Renew Modal */}
      {renewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Renovar Contrato {renewTarget.contract_number}
            </h3>
            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Estender por (meses)
                </label>
                <input
                  type="number"
                  min={1}
                  value={renewForm.extend_months}
                  onChange={(e) => setRenewForm({ ...renewForm, extend_months: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Novo Valor Base por Ciclo (Kz)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={renewForm.new_amount_net}
                  onChange={(e) => setRenewForm({ ...renewForm, new_amount_net: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setRenewTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={() => renewMutation.mutate()}
                disabled={renewMutation.isPending}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
              >
                Confirmar Renovação
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
