import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Smartphone,
  Download,
  Wifi,
  WifiOff,
  CheckCircle2,
  XCircle,
  Search,
  ShoppingBag,
  TrendingUp,
  Send,
  Package,
  ClipboardCheck,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge } from '../../components/common/StatusBadge';
import { purchasesApi } from '../../api/purchases';
import { inventoryApi } from '../../api/inventory';
import { contractsApi } from '../../api/contracts';
import { crmApi } from '../../api/crm';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';
import { usePwaInstall } from '../../hooks/usePwaInstall';

type MobileSection = 'approvals' | 'field_sales' | 'executive';

export const MobileHubView: React.FC = () => {
  const { activeTenant } = useAuthStore();
  const queryClient = useQueryClient();
  const { canInstall, isInstalled, isOnline, installApp } = usePwaInstall();

  const [section, setSection] = useState<MobileSection>('approvals');
  const [productQuery, setProductQuery] = useState('');
  const [quickDeal, setQuickDeal] = useState({
    customer_name: '',
    customer_nif: '',
    product_id: '',
    quantity: '1',
    unit_price: '',
  });

  const reqsQuery = useQuery({
    queryKey: ['mobile_purchase_reqs', activeTenant?.id],
    queryFn: purchasesApi.listRequisitions,
    enabled: Boolean(activeTenant?.id),
  });

  const ordersQuery = useQuery({
    queryKey: ['mobile_purchase_orders', activeTenant?.id],
    queryFn: purchasesApi.listOrders,
    enabled: Boolean(activeTenant?.id),
  });

  const productsQuery = useQuery({
    queryKey: ['mobile_products', activeTenant?.id],
    queryFn: () => inventoryApi.listProducts(),
    enabled: Boolean(activeTenant?.id),
  });

  const contractsDashQuery = useQuery({
    queryKey: ['mobile_contracts_dash', activeTenant?.id],
    queryFn: contractsApi.getDashboard,
    enabled: Boolean(activeTenant?.id),
  });

  const crmDashQuery = useQuery({
    queryKey: ['mobile_crm_dash', activeTenant?.id],
    queryFn: crmApi.getDashboard,
    enabled: Boolean(activeTenant?.id),
  });

  const approveReqMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'APPROVED' | 'REJECTED' }) =>
      purchasesApi.updateRequisitionStatus(id, status),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['mobile_purchase_reqs'] });
      queryClient.invalidateQueries({ queryKey: ['purchases_requisitions'] });
      queryClient.invalidateQueries({ queryKey: ['purchases_summary'] });
      toast.success(vars.status === 'APPROVED' ? 'Requisição aprovada!' : 'Requisição rejeitada.');
    },
    onError: () => toast.error('Erro ao processar aprovação.'),
  });

  const approveOrderMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'APPROVED' | 'CANCELLED' }) =>
      purchasesApi.updateOrderStatus(id, status),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['mobile_purchase_orders'] });
      queryClient.invalidateQueries({ queryKey: ['purchases_orders'] });
      queryClient.invalidateQueries({ queryKey: ['purchases_summary'] });
      toast.success(
        vars.status === 'APPROVED' ? 'Ordem de compra aprovada!' : 'Ordem de compra cancelada.'
      );
    },
    onError: () => toast.error('Erro ao atualizar ordem de compra.'),
  });

  const quickProformaMutation = useMutation({
    mutationFn: async () => {
      const prod = (productsQuery.data || []).find((p) => p.id === quickDeal.product_id);
      const price = Number(quickDeal.unit_price || prod?.sale_price || 0);
      const qty = Number(quickDeal.quantity || 1);
      const opp = await crmApi.createOpportunity({
        title: `Venda Terreno — ${prod?.name || 'Proposta Rápida'}`,
        customer_name: quickDeal.customer_name,
        customer_nif: quickDeal.customer_nif || null,
        stage: 'PROPOSAL',
        items: [
          {
            productCode: prod?.code || 'FLD-001',
            description: prod?.name || 'Serviço / Artigo Comercial',
            quantity: qty,
            unitPrice: price,
            taxRate: 14,
            isService: false,
          },
        ],
      });
      return crmApi.convertToProforma(opp.id);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['crm_opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['crm_dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['mobile_crm_dash'] });
      queryClient.invalidateQueries({ queryKey: ['proformas'] });
      setQuickDeal({
        customer_name: '',
        customer_nif: '',
        product_id: '',
        quantity: '1',
        unit_price: '',
      });
      toast.success(`Proforma ${res.proforma_number} emitida no terreno!`);
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao emitir proposta.'),
  });

  const pendingReqs = useMemo(
    () => (reqsQuery.data || []).filter((r) => r.status === 'SUBMITTED' || r.status === 'DRAFT'),
    [reqsQuery.data]
  );

  const pendingOrders = useMemo(
    () => (ordersQuery.data || []).filter((o) => o.status === 'DRAFT'),
    [ordersQuery.data]
  );

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const list = productsQuery.data || [];
    if (!q) return list.slice(0, 12);
    return list
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [productsQuery.data, productQuery]);

  const totalPendingApprovals = pendingReqs.length + pendingOrders.length;

  return (
    <div className="space-y-5 max-w-4xl mx-auto pb-20 md:pb-6">
      {/* Header PWA */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Smartphone className="w-6 h-6 text-emerald-600" />
            Kudiba Mobile &amp; PWA
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Aprovações rápidas em 1 toque, força de vendas em terreno e indicadores executivos no telemóvel.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold ${
              isOnline
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                : 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
            }`}
          >
            {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            {isOnline ? 'Online' : 'Offline (Cache PWA)'}
          </span>

          {canInstall ? (
            <button
              onClick={() => {
                void installApp().then((ok) => {
                  if (ok) toast.success('Kudiba ERP instalado como aplicação!');
                });
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
            >
              <Download className="w-4 h-4" />
              Instalar App (PWA)
            </button>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300">
              {isInstalled ? 'PWA Instalada' : 'Pronto p/ Instalar no Browser'}
            </span>
          )}
        </div>
      </div>

      {/* Mobile Segmented Control */}
      <div className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <button
          onClick={() => setSection('approvals')}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
            section === 'approvals'
              ? 'bg-white dark:bg-slate-800 text-emerald-600 shadow-sm'
              : 'text-slate-500'
          }`}
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>Aprovações ({totalPendingApprovals})</span>
        </button>
        <button
          onClick={() => setSection('field_sales')}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
            section === 'field_sales'
              ? 'bg-white dark:bg-slate-800 text-emerald-600 shadow-sm'
              : 'text-slate-500'
          }`}
        >
          <ShoppingBag className="w-4 h-4" />
          <span>Vendas Terreno</span>
        </button>
        <button
          onClick={() => setSection('executive')}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
            section === 'executive'
              ? 'bg-white dark:bg-slate-800 text-emerald-600 shadow-sm'
              : 'text-slate-500'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>Executivo</span>
        </button>
      </div>

      {/* Section 1: Quick Approvals */}
      {section === 'approvals' && (
        <div className="space-y-4">
          <GlassCard className="p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Requisições de Compra Pendentes ({pendingReqs.length})
            </h2>
            {pendingReqs.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                Tudo em dia! Sem requisições pendentes de aprovação.
              </p>
            ) : (
              pendingReqs.map((r) => (
                <div
                  key={r.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {r.requisition_number} · {r.department}
                      </div>
                      <div className="text-xs text-slate-500">
                        Requisitante: {r.requester_name} · {r.items.length} artigo(s)
                      </div>
                    </div>
                    <StatusBadge status="medio" label={r.status} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => approveReqMutation.mutate({ id: r.id, status: 'APPROVED' })}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Aprovar
                    </button>
                    <button
                      onClick={() => approveReqMutation.mutate({ id: r.id, status: 'REJECTED' })}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-700 text-sm font-bold"
                    >
                      <XCircle className="w-4 h-4" />
                      Rejeitar
                    </button>
                  </div>
                </div>
              ))
            )}
          </GlassCard>

          <GlassCard className="p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Ordens de Compra em Rascunho ({pendingOrders.length})
            </h2>
            {pendingOrders.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                Sem ordens de compra pendentes de validação.
              </p>
            ) : (
              pendingOrders.map((o) => (
                <div
                  key={o.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {o.order_number} · {o.supplier_name}
                      </div>
                      <div className="text-sm font-bold text-emerald-600 mt-0.5">
                        <KzAmount value={Number(o.total_amount)} />
                      </div>
                    </div>
                    <StatusBadge status="acompanhar" label="Rascunho" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => approveOrderMutation.mutate({ id: o.id, status: 'APPROVED' })}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Aprovar OC
                    </button>
                    <button
                      onClick={() => approveOrderMutation.mutate({ id: o.id, status: 'CANCELLED' })}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-rose-100 text-rose-700 text-sm font-bold"
                    >
                      <XCircle className="w-4 h-4" />
                      Cancelar
                    </button>
                  </div>
                </div>
              ))
            )}
          </GlassCard>
        </div>
      )}

      {/* Section 2: Field Sales */}
      {section === 'field_sales' && (
        <div className="space-y-4">
          <GlassCard className="p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Emissão Rápida de Proposta / Proforma no Terreno
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
              <input
                value={quickDeal.customer_name}
                onChange={(e) => setQuickDeal({ ...quickDeal, customer_name: e.target.value })}
                placeholder="Nome do Cliente *"
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={quickDeal.customer_nif}
                onChange={(e) => setQuickDeal({ ...quickDeal, customer_nif: e.target.value })}
                placeholder="NIF do Cliente (opcional)"
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <select
                value={quickDeal.product_id}
                onChange={(e) => {
                  const prod = (productsQuery.data || []).find((p) => p.id === e.target.value);
                  setQuickDeal({
                    ...quickDeal,
                    product_id: e.target.value,
                    unit_price: prod ? String(prod.sale_price || 0) : quickDeal.unit_price,
                  });
                }}
                className="sm:col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="">Selecionar artigo do catálogo...</option>
                {(productsQuery.data || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name} ({Number(p.sale_price || 0).toLocaleString('pt-AO')} Kz)
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={quickDeal.quantity}
                onChange={(e) => setQuickDeal({ ...quickDeal, quantity: e.target.value })}
                placeholder="Quantidade"
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                type="number"
                value={quickDeal.unit_price}
                onChange={(e) => setQuickDeal({ ...quickDeal, unit_price: e.target.value })}
                placeholder="Preço Unitário (Kz)"
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </div>
            <button
              onClick={() => quickProformaMutation.mutate()}
              disabled={!quickDeal.customer_name || quickProformaMutation.isPending}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {quickProformaMutation.isPending
                ? 'A emitir Proforma...'
                : 'Registar no CRM & Emitir Proforma'}
            </button>
          </GlassCard>

          <GlassCard className="p-4 sm:p-5 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder="Consultar preço ou SKU em tempo real..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
              />
            </div>

            <div className="space-y-2">
              {filteredProducts.map((p) => (
                <div
                  key={p.id}
                  onClick={() =>
                    setQuickDeal((prev) => ({
                      ...prev,
                      product_id: p.id,
                      unit_price: String(p.sale_price || 0),
                    }))
                  }
                  className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-emerald-400 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Package className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {p.name}
                      </div>
                      <div className="text-xs text-slate-500">
                        SKU: {p.code} · {p.unit_of_measure}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-bold text-sm text-emerald-600">
                    <KzAmount value={Number(p.sale_price || 0)} />
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      )}

      {/* Section 3: Executive KPIs */}
      {section === 'executive' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <GlassCard className="p-5">
            <p className="text-xs font-semibold uppercase text-slate-500">MRR Contratos Ativos</p>
            <div className="mt-2 text-2xl font-bold text-emerald-600">
              <KzAmount value={Number(contractsDashQuery.data?.monthly_recurring_revenue || 0)} />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {contractsDashQuery.data?.due_for_billing_count || 0} contrato(s) prontos para faturar
            </p>
          </GlassCard>

          <GlassCard className="p-5">
            <p className="text-xs font-semibold uppercase text-slate-500">Pipeline CRM Aberto</p>
            <div className="mt-2 text-2xl font-bold text-indigo-600">
              <KzAmount value={Number(crmDashQuery.data?.open_pipeline_value || 0)} />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Taxa de conversão: {crmDashQuery.data?.conversion_rate_pct || 0}%
            </p>
          </GlassCard>

          <GlassCard className="p-5">
            <p className="text-xs font-semibold uppercase text-slate-500">Vendas Ganhas CRM</p>
            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
              <KzAmount value={Number(crmDashQuery.data?.won_value_total || 0)} />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Comissões: <KzAmount value={Number(crmDashQuery.data?.total_commissions_earned || 0)} />
            </p>
          </GlassCard>

          <GlassCard className="p-5">
            <p className="text-xs font-semibold uppercase text-slate-500">Aprovações &amp; Follow-ups</p>
            <div className="mt-2 text-2xl font-bold text-amber-600">
              {totalPendingApprovals} aprovações · {crmDashQuery.data?.pending_followups_count || 0} follow-ups
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {contractsDashQuery.data?.expiring_soon_count || 0} alerta(s) de renovação de contrato
            </p>
          </GlassCard>
        </div>
      )}
    </div>
  );
};
