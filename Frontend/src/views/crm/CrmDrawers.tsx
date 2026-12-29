import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  X,
  AlertTriangle,
  Clock,
  FileText,
  Receipt,
  CheckCircle2,
  PlusCircle,
  Trash2,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Tag,
  Save,
  Package,
  History,
  PhoneCall,
  MessageSquare,
  Mail,
  Lock,
  UserX,
} from 'lucide-react';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge, StatusType } from '../../components/common/StatusBadge';
import {
  ConsentLegalBasis,
  ContactStage,
  CrmLineInput,
  CrmOpportunity,
  CrmSalesperson,
  LostReasonCode,
  OpportunityStage,
  RelationshipType,
  crmApi,
} from '../../api/crm';
import type { Product } from '../../api/inventory';
import type { InvoiceReceivable } from '../../api/treasury';
import { toast } from '../../stores/toastStore';

export const LOST_REASON_OPTIONS: Array<{ code: LostReasonCode; label: string }> = [
  { code: 'PRICE', label: 'Preço / Condições Comerciais' },
  { code: 'COMPETITOR', label: 'Escolheu Concorrente' },
  { code: 'NO_BUDGET', label: 'Sem Orçamento Aprovado' },
  { code: 'TIMING', label: 'Timing / Projeto Adiado' },
  { code: 'SCOPE', label: 'Requisitos / Âmbito Técnico' },
  { code: 'NO_RESPONSE', label: 'Sem Retorno do Cliente' },
  { code: 'OTHER', label: 'Outro Motivo' },
];

const STAGE_LABELS: Record<OpportunityStage, string> = {
  LEAD: 'Lead',
  QUALIFIED: 'Qualificado',
  PROPOSAL: 'Proposta / Proforma',
  NEGOTIATION: 'Negociação',
  WON: 'Ganho',
  LOST: 'Perdido',
};

const CONTACT_STAGE_META: Record<ContactStage, { label: string; type: StatusType }> = {
  NEW: { label: 'Novo', type: 'acompanhar' },
  CONTACTED: { label: 'Contactado', type: 'medio' },
  QUALIFIED: { label: 'Qualificado', type: 'ok' },
  CONVERTED: { label: 'Convertido', type: 'ok' },
  DISQUALIFIED: { label: 'Descartado', type: 'critico' },
};

export function productToCrmLine(product: Product): CrmLineInput {
  return {
    productCode: product.code,
    description: product.name,
    quantity: 1,
    unitPrice: Number(product.sale_price || 0),
    taxRate: Number(product.tax_percentage ?? 14),
    taxExemptionCode: product.exemption_reason_code || null,
    isService: product.product_type === 'S',
  };
}

export const LostReasonModal: React.FC<{
  opportunity: CrmOpportunity;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (code: LostReasonCode, details: string) => void;
}> = ({ opportunity, isPending, onClose, onConfirm }) => {
  const [reasonCode, setReasonCode] = useState<LostReasonCode>('PRICE');
  const [details, setDetails] = useState('');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-rose-500" />
            Registar Motivo de Perda
          </h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-500">
          Oportunidade: <strong className="text-slate-800 dark:text-slate-200">{opportunity.opportunity_code} — {opportunity.title}</strong>
        </p>

        <div className="space-y-3 text-sm">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Motivo Principal (Win/Loss) *
            </label>
            <select
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value as LostReasonCode)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {LOST_REASON_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Observações / Contexto
            </label>
            <textarea
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Ex.: Cliente optou por proposta 10% inferior do concorrente..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
          >
            Cancelar
          </button>
          <button
            onClick={() => onConfirm(reasonCode, details)}
            disabled={isPending}
            className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold disabled:opacity-50"
          >
            Confirmar Perda
          </button>
        </div>
      </div>
    </div>
  );
};

export const OpportunityDrawer360: React.FC<{
  opportunityId: string;
  tenantId?: string;
  salespeople: CrmSalesperson[];
  products: Product[];
  onClose: () => void;
  onUpdated: () => void;
  onRequestLost: (opp: CrmOpportunity) => void;
}> = ({ opportunityId, tenantId, salespeople, products, onClose, onUpdated, onRequestLost }) => {
  const timelineQuery = useQuery({
    queryKey: ['crm_opportunity_timeline', opportunityId],
    queryFn: () => crmApi.getOpportunityTimeline(opportunityId),
  });

  const campaignsQuery = useQuery({
    queryKey: ['crm_campaigns', tenantId],
    queryFn: crmApi.listCampaigns,
    enabled: Boolean(tenantId),
  });

  const opp = timelineQuery.data?.opportunity;

  const [form, setForm] = useState({
    title: '',
    customer_name: '',
    customer_nif: '',
    customer_address: '',
    customer_city: '',
    salesperson_id: '',
    campaign_id: '',
    probability_pct: 20,
    expected_value: '',
    expected_close_date: '',
    tagsText: '',
    notes: '',
    items: [] as CrmLineInput[],
  });

  const [quickAct, setQuickAct] = useState({
    activity_type: 'CALL',
    subject: '',
    due_at: '',
  });
  const [selectedProductId, setSelectedProductId] = useState('');

  useEffect(() => {
    if (!opp) return;
    setForm({
      title: opp.title || '',
      customer_name: opp.customer_name || '',
      customer_nif: opp.customer_nif || '',
      customer_address: opp.customer_address || '',
      customer_city: opp.customer_city || '',
      salesperson_id: opp.salesperson_id || '',
      campaign_id: opp.campaign_id || '',
      probability_pct: opp.probability_pct,
      expected_value: String(opp.expected_value || ''),
      expected_close_date: opp.expected_close_date || '',
      tagsText: (opp.tags || []).join(', '),
      notes: opp.notes || '',
      items: opp.items || [],
    });
  }, [opp?.id, opp?.stage, opp?.expected_value]);

  const updateMutation = useMutation({
    mutationFn: () => {
      const tags = form.tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const validItems = form.items.filter((i) => i.description.trim() && i.unitPrice > 0);
      return crmApi.updateOpportunity(opportunityId, {
        title: form.title,
        customer_name: form.customer_name,
        customer_nif: form.customer_nif || null,
        customer_address: form.customer_address || null,
        customer_city: form.customer_city || null,
        salesperson_id: form.salesperson_id || null,
        campaign_id: form.campaign_id || null,
        probability_pct: form.probability_pct,
        expected_value: validItems.length > 0 ? undefined : form.expected_value || '0',
        expected_close_date: form.expected_close_date || null,
        tags,
        items: validItems,
        notes: form.notes || null,
      });
    },
    onSuccess: () => {
      timelineQuery.refetch();
      onUpdated();
      toast.success('Oportunidade atualizada.');
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao guardar oportunidade.'),
  });

  const addActivityMutation = useMutation({
    mutationFn: () =>
      crmApi.createActivity({
        opportunity_id: opportunityId,
        contact_id: opp?.contact_id || null,
        activity_type: quickAct.activity_type,
        subject: quickAct.subject,
        due_at: quickAct.due_at ? new Date(quickAct.due_at).toISOString() : null,
      }),
    onSuccess: () => {
      setQuickAct({ activity_type: 'CALL', subject: '', due_at: '' });
      timelineQuery.refetch();
      onUpdated();
      toast.success('Follow-up adicionado à timeline.');
    },
    onError: () => toast.error('Erro ao registar follow-up.'),
  });

  const activeProducts = useMemo(() => products.filter((p) => p.is_active !== false), [products]);

  const handleAddCatalogProduct = () => {
    const prod = activeProducts.find((p) => p.id === selectedProductId);
    if (!prod) return;
    setForm((prev) => ({
      ...prev,
      items: [...prev.items, productToCrmLine(prod)],
    }));
    setSelectedProductId('');
  };

  const timelineEvents = useMemo(() => {
    const items: Array<{ id: string; date: string; kind: 'STAGE' | 'ACTIVITY'; title: string; subtitle?: string; done?: boolean }> = [];
    for (const h of timelineQuery.data?.stage_history || []) {
      const fromLabel = h.from_stage ? STAGE_LABELS[h.from_stage] || h.from_stage : 'Criação';
      const toLabel = STAGE_LABELS[h.to_stage] || h.to_stage;
      const reason = h.lost_reason_code
        ? ` · Motivo: ${LOST_REASON_OPTIONS.find((r) => r.code === h.lost_reason_code)?.label || h.lost_reason_code}${h.lost_reason ? ` (${h.lost_reason})` : ''}`
        : '';
      items.push({
        id: `st-${h.id}`,
        date: h.changed_at,
        kind: 'STAGE',
        title: `Etapa: ${fromLabel} → ${toLabel}`,
        subtitle: `${h.changed_by || 'Sistema'}${reason}`,
      });
    }
    for (const a of timelineQuery.data?.activities || []) {
      items.push({
        id: `act-${a.id}`,
        date: a.created_at,
        kind: 'ACTIVITY',
        title: `[${a.activity_type}] ${a.subject}`,
        subtitle: [a.description, a.due_at ? `Prazo: ${new Date(a.due_at).toLocaleString('pt-AO')}` : null]
          .filter(Boolean)
          .join(' · '),
        done: a.status === 'DONE',
      });
    }
    items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return items;
  }, [timelineQuery.data]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-900 w-full max-w-2xl h-full overflow-y-auto shadow-2xl border-l border-slate-200 dark:border-slate-800 p-6 space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-slate-400">{opp?.opportunity_code || '...'}</span>
              {opp && (
                <StatusBadge
                  status={opp.stage === 'WON' ? 'ok' : opp.stage === 'LOST' ? 'critico' : 'acompanhar'}
                  label={STAGE_LABELS[opp.stage] || opp.stage}
                />
              )}
              {opp?.is_stalled && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                  <Clock className="w-3 h-3" />
                  Parado há {opp.days_in_stage}d
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-1">
              {opp?.title || 'A carregar oportunidade...'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {timelineQuery.isLoading ? (
          <div className="py-12 text-center text-sm text-slate-500">A carregar detalhes...</div>
        ) : opp ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Título</label>
                <input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Cliente</label>
                <input
                  value={form.customer_name}
                  onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">NIF</label>
                <input
                  value={form.customer_nif}
                  onChange={(e) => setForm({ ...form, customer_nif: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Vendedor</label>
                <select
                  value={form.salesperson_id}
                  onChange={(e) => setForm({ ...form, salesperson_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="">Sem vendedor</option>
                  {salespeople.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Campanha</label>
                <select
                  value={form.campaign_id}
                  onChange={(e) => setForm({ ...form, campaign_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="">Sem campanha</option>
                  {(campaignsQuery.data || []).map((campaign) => (
                    <option key={campaign.id} value={campaign.id}>{campaign.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Previsão de Fecho</label>
                <input
                  type="date"
                  value={form.expected_close_date}
                  onChange={(e) => setForm({ ...form, expected_close_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Probabilidade (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.probability_pct}
                  onChange={(e) => setForm({ ...form, probability_pct: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Valor Estimado (Kz)
                </label>
                <input
                  type="number"
                  value={form.expected_value}
                  onChange={(e) => setForm({ ...form, expected_value: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-500 mb-1 flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5" />
                  Etiquetas (separadas por vírgula)
                </label>
                <input
                  value={form.tagsText}
                  onChange={(e) => setForm({ ...form, tagsText: e.target.value })}
                  placeholder="VIP, Licenciamento, Renovação"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5" />
                  Linhas da Proposta (Catálogo Real)
                </span>
                <div className="flex items-center gap-1.5">
                  {activeProducts.length > 0 && (
                    <>
                      <select
                        value={selectedProductId}
                        onChange={(e) => setSelectedProductId(e.target.value)}
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs max-w-[220px]"
                      >
                        <option value="">Selecionar produto/serviço...</option>
                        {activeProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} — {p.name} ({Number(p.sale_price).toLocaleString('pt-AO')} Kz)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleAddCatalogProduct}
                        disabled={!selectedProductId}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-40"
                      >
                        + Catálogo
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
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
                    + Manual
                  </button>
                </div>
              </div>

              {form.items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <input
                    value={item.description}
                    onChange={(e) => {
                      const next = [...form.items];
                      next[idx] = { ...next[idx], description: e.target.value };
                      setForm({ ...form, items: next });
                    }}
                    placeholder="Descrição"
                    className="col-span-5 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    type="number"
                    min={1}
                    value={item.quantity}
                    onChange={(e) => {
                      const next = [...form.items];
                      next[idx] = { ...next[idx], quantity: Number(e.target.value) || 1 };
                      setForm({ ...form, items: next });
                    }}
                    className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    type="number"
                    value={item.unitPrice}
                    onChange={(e) => {
                      const next = [...form.items];
                      next[idx] = { ...next[idx], unitPrice: Number(e.target.value) || 0 };
                      setForm({ ...form, items: next });
                    }}
                    className="col-span-3 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    type="number"
                    value={item.taxRate}
                    onChange={(e) => {
                      const next = [...form.items];
                      next[idx] = { ...next[idx], taxRate: Number(e.target.value) || 0 };
                      setForm({ ...form, items: next });
                    }}
                    className="col-span-1 px-1.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <button
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        items: prev.items.filter((_, i) => i !== idx),
                      }))
                    }
                    className="col-span-1 p-1 text-rose-500 hover:bg-rose-50 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-1.5">
                {opp.stage !== 'WON' && opp.stage !== 'LOST' && (
                  <button
                    onClick={() => onRequestLost(opp)}
                    className="px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    Marcar como Perdida...
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const text = `Olá ${opp.customer_name}, segue a proposta ${opp.proforma_number || opp.opportunity_code} (${opp.title}) no valor de ${Number(opp.expected_value).toLocaleString('pt-AO')} ${opp.currency}.`;
                    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
                    crmApi
                      .createActivity({
                        opportunity_id: opportunityId,
                        contact_id: opp.contact_id || null,
                        activity_type: 'WHATSAPP',
                        subject: `Proposta ${opp.proforma_number || opp.opportunity_code} partilhada via WhatsApp`,
                        description: text,
                      })
                      .then(() => {
                        timelineQuery.refetch();
                        onUpdated();
                      })
                      .catch(() => {});
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const subject = `Proposta ${opp.proforma_number || opp.opportunity_code} — ${opp.title}`;
                    const body = `Exmo(a). ${opp.customer_name},\n\nEnviamos os detalhes da proposta ${opp.proforma_number || opp.opportunity_code} (${opp.title}) no valor estimado de ${Number(opp.expected_value).toLocaleString('pt-AO')} ${opp.currency}.\n\nFicamos ao dispor.`;
                    window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
                    crmApi
                      .createActivity({
                        opportunity_id: opportunityId,
                        contact_id: opp.contact_id || null,
                        activity_type: 'EMAIL',
                        subject: `Proposta ${opp.proforma_number || opp.opportunity_code} enviada por Email`,
                        description: subject,
                      })
                      .then(() => {
                        timelineQuery.refetch();
                        onUpdated();
                      })
                      .catch(() => {});
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-xs font-semibold hover:bg-sky-50 dark:hover:bg-sky-950/30"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Email
                </button>
              </div>
              <button
                onClick={() => updateMutation.mutate()}
                disabled={updateMutation.isPending || !form.title || !form.customer_name}
                className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                Guardar Alterações
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <History className="w-4 h-4" />
                Timeline Comercial &amp; Histórico de Etapas
              </h3>

              <div className="flex flex-wrap gap-2">
                <select
                  value={quickAct.activity_type}
                  onChange={(e) => setQuickAct({ ...quickAct, activity_type: e.target.value })}
                  className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="CALL">Chamada</option>
                  <option value="EMAIL">Email</option>
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="MEETING">Reunião</option>
                  <option value="NOTE">Nota</option>
                </select>
                <input
                  value={quickAct.subject}
                  onChange={(e) => setQuickAct({ ...quickAct, subject: e.target.value })}
                  placeholder="Registar interação rápida..."
                  className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-xs"
                />
                <button
                  onClick={() => addActivityMutation.mutate()}
                  disabled={!quickAct.subject.trim() || addActivityMutation.isPending}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Registar
                </button>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {timelineEvents.length === 0 ? (
                  <p className="text-xs text-slate-400">Sem eventos registados.</p>
                ) : (
                  timelineEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-xs"
                    >
                      {ev.kind === 'STAGE' ? (
                        <TrendingUp className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                      ) : ev.done ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <PhoneCall className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {ev.title}
                        </div>
                        {ev.subtitle && <div className="text-slate-500 mt-0.5">{ev.subtitle}</div>}
                        <div className="text-[10px] text-slate-400 mt-1">
                          {new Date(ev.date).toLocaleString('pt-AO')}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};

export const ContactDrawer360: React.FC<{
  contactId: string;
  tenantId?: string;
  salespeople: CrmSalesperson[];
  receivables: InvoiceReceivable[];
  onClose: () => void;
  onUpdated: () => void;
  onOpenOpportunity: (oppId: string) => void;
}> = ({ contactId, tenantId, salespeople, receivables, onClose, onUpdated, onOpenOpportunity }) => {
  const [innerTab, setInnerTab] = useState<'docs' | 'opps' | 'activities' | 'edit' | 'privacy'>('docs');
  const [confirmAnon, setConfirmAnon] = useState(false);
  const [consentForm, setConsentForm] = useState({
    consent_email: false,
    consent_whatsapp: false,
    consent_phone: false,
    consent_legal_basis: 'CONSENT' as ConsentLegalBasis,
    consent_source: 'CRM',
  });

  const profileQuery = useQuery({
    queryKey: ['crm_contact_profile', contactId],
    queryFn: () => crmApi.getContactProfile(contactId),
  });

  const campaignsQuery = useQuery({
    queryKey: ['crm_campaigns', tenantId],
    queryFn: crmApi.listCampaigns,
    enabled: Boolean(tenantId),
  });

  const profile = profileQuery.data;
  const contact = profile?.contact;

  const [editForm, setEditForm] = useState({
    full_name: '',
    job_title: '',
    company_name: '',
    nif: '',
    email: '',
    phone: '',
    city: '',
    stage: 'NEW' as ContactStage,
    relationship_type: 'CUSTOMER' as RelationshipType,
    salesperson_id: '',
    campaign_id: '',
    tagsText: '',
    notes: '',
  });

  useEffect(() => {
    if (!contact) return;
    setEditForm({
      full_name: contact.full_name || '',
      job_title: contact.job_title || '',
      company_name: contact.company_name || '',
      nif: contact.nif || '',
      email: contact.email || '',
      phone: contact.phone || '',
      city: contact.city || '',
      stage: contact.stage,
      relationship_type: contact.relationship_type || 'CUSTOMER',
      salesperson_id: contact.salesperson_id || '',
      campaign_id: contact.campaign_id || '',
      tagsText: (contact.tags || []).join(', '),
      notes: contact.notes || '',
    });
    setConsentForm({
      consent_email: Boolean(contact.consent_email),
      consent_whatsapp: Boolean(contact.consent_whatsapp),
      consent_phone: Boolean(contact.consent_phone),
      consent_legal_basis: (contact.consent_legal_basis || 'CONSENT') as ConsentLegalBasis,
      consent_source: contact.consent_source || 'CRM',
    });
  }, [contact?.id, contact?.stage, contact?.consent_updated_at]);

  const consentMutation = useMutation({
    mutationFn: () => crmApi.updateContactConsent(contactId, consentForm),
    onSuccess: () => {
      profileQuery.refetch();
      onUpdated();
      toast.success('Consentimento de privacidade atualizado.');
    },
    onError: () => toast.error('Erro ao guardar consentimento.'),
  });

  const anonymizeMutation = useMutation({
    mutationFn: () => crmApi.anonymizeContact(contactId),
    onSuccess: () => {
      setConfirmAnon(false);
      profileQuery.refetch();
      onUpdated();
      toast.success('Dados pessoais anonimizados com preservação dos registos fiscais AGT.');
    },
    onError: () => toast.error('Erro ao anonimizar contacto.'),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      crmApi.updateContact(contactId, {
        full_name: editForm.full_name,
        job_title: editForm.job_title || null,
        company_name: editForm.company_name || null,
        nif: editForm.nif || null,
        email: editForm.email || null,
        phone: editForm.phone || null,
        city: editForm.city || null,
        stage: editForm.stage,
        relationship_type: editForm.relationship_type,
        salesperson_id: editForm.salesperson_id || null,
        campaign_id: editForm.campaign_id || null,
        tags: editForm.tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        notes: editForm.notes || null,
      }),
    onSuccess: () => {
      profileQuery.refetch();
      onUpdated();
      toast.success('Ficha do contacto atualizada.');
    },
    onError: () => toast.error('Erro ao atualizar contacto.'),
  });

  const financialRisk = useMemo(() => {
    if (!profile) {
      return { openDebt: 0, openCount: 0, level: 'OK' as 'OK' | 'WARN' | 'HIGH' };
    }
    const invoiceIds = new Set(profile.invoices.map((i) => i.id));
    const docNums = new Set(profile.invoices.map((i) => i.document_number));
    let openDebt = 0;
    let openCount = 0;

    for (const r of receivables) {
      if (r.status === 'Settled') continue;
      if (invoiceIds.has(r.invoice_id) || docNums.has(r.document_number)) {
        const rem =
          r.remaining_amount !== undefined
            ? Number(r.remaining_amount)
            : Math.max(0, Number(r.gross_total || 0) - Number(r.paid_amount || 0));
        if (rem > 0) {
          openDebt += rem;
          openCount += 1;
        }
      }
    }

    const level = openDebt >= 1_000_000 || openCount >= 3 ? 'HIGH' : openDebt > 0 ? 'WARN' : 'OK';
    return { openDebt, openCount, level };
  }, [profile, receivables]);

  const score = profile?.computed_lead_score ?? contact?.lead_score ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-900 w-full max-w-2xl h-full overflow-y-auto shadow-2xl border-l border-slate-200 dark:border-slate-800 p-6 space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-slate-400">{contact?.contact_code}</span>
              {contact && (
                <StatusBadge
                  status={CONTACT_STAGE_META[contact.stage]?.type || 'acompanhar'}
                  label={CONTACT_STAGE_META[contact.stage]?.label || contact.stage}
                />
              )}
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-1">
              {contact?.full_name || 'A carregar perfil 360º...'}
            </h2>
            {contact && (
              <p className="text-xs text-slate-500">
                {[contact.job_title, contact.company_name, contact.nif ? `NIF: ${contact.nif}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {profileQuery.isLoading ? (
          <div className="py-12 text-center text-sm text-slate-500">A carregar visão 360º...</div>
        ) : profile && contact ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Lead Score</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-xl font-bold text-slate-900 dark:text-white">{score}</span>
                  <span className="text-xs text-slate-400">/ 100</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 mt-2 overflow-hidden">
                  <div
                    className={`h-full ${
                      score >= 70 ? 'bg-emerald-500' : score >= 40 ? 'bg-amber-500' : 'bg-slate-400'
                    }`}
                    style={{ width: `${score}%` }}
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                <div className="text-[11px] font-semibold uppercase text-slate-500">
                  Total Faturado
                </div>
                <div className="mt-1 text-lg font-bold text-emerald-600 dark:text-emerald-400">
                  <KzAmount value={Number(profile.total_billed || 0)} />
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {profile.invoices_count} fatura(s) · {profile.proformas.length} proforma(s)
                </div>
              </div>

              <div
                className={`p-3.5 rounded-xl border ${
                  financialRisk.level === 'HIGH'
                    ? 'border-rose-300 bg-rose-50/70 dark:border-rose-800 dark:bg-rose-950/30'
                    : financialRisk.level === 'WARN'
                      ? 'border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30'
                      : 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/20'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-600 dark:text-slate-300">
                  <span>Risco Financeiro</span>
                  {financialRisk.level === 'OK' ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <ShieldAlert
                      className={`w-4 h-4 ${
                        financialRisk.level === 'HIGH' ? 'text-rose-600' : 'text-amber-600'
                      }`}
                    />
                  )}
                </div>
                <div className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                  {financialRisk.openDebt > 0 ? (
                    <KzAmount value={financialRisk.openDebt} />
                  ) : (
                    'Regularizado'
                  )}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {financialRisk.openCount > 0
                    ? `${financialRisk.openCount} título(s) em aberto`
                    : 'Sem dívida vencida'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
              {[
                { key: 'docs', label: `Documentos (${profile.invoices.length + profile.proformas.length})` },
                { key: 'opps', label: `Oportunidades (${profile.opportunities.length})` },
                { key: 'activities', label: `Interações (${profile.activities.length})` },
                { key: 'edit', label: 'Editar Ficha' },
                { key: 'privacy', label: 'Privacidade (Lei 22/11)' },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => setInnerTab(t.key as any)}
                  className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
                    innerTab === t.key
                      ? 'border-emerald-600 text-emerald-600'
                      : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {innerTab === 'docs' && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-xs font-bold uppercase text-slate-500 mb-2 flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5" />
                    Faturas Fiscais ({profile.invoices.length})
                  </h4>
                  {profile.invoices.length === 0 ? (
                    <p className="text-xs text-slate-400">Sem faturas emitidas.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto">
                      {profile.invoices.map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                        >
                          <div>
                            <span className="font-mono font-semibold">{inv.document_number}</span>
                            <span className="ml-2 text-slate-400">
                              {new Date(inv.issued_at).toLocaleDateString('pt-AO')}
                            </span>
                          </div>
                          <span className="font-bold">
                            <KzAmount value={Number(inv.gross_total)} />
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase text-slate-500 mb-2 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    Proformas ({profile.proformas.length})
                  </h4>
                  {profile.proformas.length === 0 ? (
                    <p className="text-xs text-slate-400">Sem proformas associadas.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {profile.proformas.map((pf) => (
                        <div
                          key={pf.id}
                          className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                        >
                          <div>
                            <span className="font-mono font-semibold">{pf.document_number}</span>
                            <span className="ml-2 text-slate-400">{pf.status}</span>
                          </div>
                          <span className="font-bold">
                            <KzAmount value={Number(pf.gross_total)} />
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {innerTab === 'opps' && (
              <div className="space-y-2">
                {profile.opportunities.length === 0 ? (
                  <p className="text-xs text-slate-400">Sem oportunidades registadas.</p>
                ) : (
                  profile.opportunities.map((o) => (
                    <button
                      key={o.id}
                      onClick={() => onOpenOpportunity(o.id)}
                      className="w-full text-left flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {o.opportunity_code} — {o.title}
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          Etapa: {STAGE_LABELS[o.stage] || o.stage} · Prob.: {o.probability_pct}%
                        </div>
                      </div>
                      <span className="font-bold text-emerald-600">
                        <KzAmount value={Number(o.expected_value)} />
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}

            {innerTab === 'activities' && (
              <div className="space-y-2">
                {profile.activities.length === 0 ? (
                  <p className="text-xs text-slate-400">Sem interações registadas.</p>
                ) : (
                  profile.activities.map((a) => (
                    <div
                      key={a.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">
                          [{a.activity_type}] {a.subject}
                        </span>
                        <StatusBadge
                          status={a.status === 'DONE' ? 'ok' : 'medio'}
                          label={a.status === 'DONE' ? 'Concluído' : 'Pendente'}
                        />
                      </div>
                      {a.description && <p className="text-slate-500 mt-1">{a.description}</p>}
                      <div className="text-[10px] text-slate-400 mt-1">
                        {new Date(a.created_at).toLocaleString('pt-AO')}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {innerTab === 'edit' && (
              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={editForm.full_name}
                    onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                    placeholder="Nome completo *"
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    value={editForm.job_title}
                    onChange={(e) => setEditForm({ ...editForm, job_title: e.target.value })}
                    placeholder="Cargo / Função"
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    value={editForm.company_name}
                    onChange={(e) => setEditForm({ ...editForm, company_name: e.target.value })}
                    placeholder="Empresa"
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    value={editForm.nif}
                    onChange={(e) => setEditForm({ ...editForm, nif: e.target.value })}
                    placeholder="NIF"
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    placeholder="Telefone"
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    placeholder="Email"
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <select
                    value={editForm.relationship_type}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        relationship_type: e.target.value as RelationshipType,
                      })
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="CUSTOMER">Cliente (Compra)</option>
                    <option value="SUPPLIER">Fornecedor (Vende)</option>
                    <option value="BOTH">Cliente &amp; Fornecedor</option>
                    <option value="LEAD">Lead / Potencial</option>
                  </select>
                  <select
                    value={editForm.salesperson_id}
                    onChange={(e) => setEditForm({ ...editForm, salesperson_id: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">Sem vendedor</option>
                    {salespeople.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={editForm.campaign_id}
                    onChange={(e) => setEditForm({ ...editForm, campaign_id: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">Sem campanha</option>
                    {(campaignsQuery.data || []).map((campaign) => (
                      <option key={campaign.id} value={campaign.id}>{campaign.name}</option>
                    ))}
                  </select>
                  <input
                    value={editForm.tagsText}
                    onChange={(e) => setEditForm({ ...editForm, tagsText: e.target.value })}
                    placeholder="Etiquetas (ex.: VIP, Luanda, Setor Público)"
                    className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <textarea
                    rows={3}
                    value={editForm.notes}
                    onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                    placeholder="Notas comerciais..."
                    className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    onClick={() => updateMutation.mutate()}
                    disabled={!editForm.full_name || updateMutation.isPending}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Guardar Ficha
                  </button>
                </div>
              </div>
            )}

            {innerTab === 'privacy' && (
              <div className="space-y-4 text-xs">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Lock className="w-4 h-4 text-sky-600" />
                      Gestão de Consentimento (RGPD / Lei n.º 22/11)
                    </h4>
                    {contact.consent_updated_at && (
                      <span className="text-[11px] text-slate-400">
                        Atualizado: {new Date(contact.consent_updated_at).toLocaleString('pt-AO')}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      { key: 'consent_email', label: 'Opt-in Email' },
                      { key: 'consent_whatsapp', label: 'Opt-in WhatsApp' },
                      { key: 'consent_phone', label: 'Opt-in Chamadas' },
                    ].map((ch) => (
                      <label
                        key={ch.key}
                        className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={(consentForm as any)[ch.key]}
                          onChange={(e) =>
                            setConsentForm({ ...consentForm, [ch.key]: e.target.checked })
                          }
                          disabled={Boolean(contact.anonymized_at)}
                        />
                        <span className="font-medium">{ch.label}</span>
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Base Legal de Tratamento
                      </label>
                      <select
                        value={consentForm.consent_legal_basis}
                        onChange={(e) =>
                          setConsentForm({
                            ...consentForm,
                            consent_legal_basis: e.target.value as ConsentLegalBasis,
                          })
                        }
                        disabled={Boolean(contact.anonymized_at)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="CONSENT">Consentimento Explícito</option>
                        <option value="CONTRACT">Execução de Contrato</option>
                        <option value="LEGAL_OBLIGATION">Obrigação Legal / Fiscal</option>
                        <option value="LEGITIMATE_INTEREST">Interesse Legítimo B2B</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Origem da Recolha
                      </label>
                      <input
                        value={consentForm.consent_source}
                        onChange={(e) =>
                          setConsentForm({ ...consentForm, consent_source: e.target.value })
                        }
                        disabled={Boolean(contact.anonymized_at)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      onClick={() => consentMutation.mutate()}
                      disabled={consentMutation.isPending || Boolean(contact.anonymized_at)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Guardar Consentimento
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 space-y-2">
                  <div className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                    <UserX className="w-4 h-4" />
                    Direito ao Apagamento — Anonimização Segura
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">
                    Remove nome pessoal, email, telefone, morada e notas deste contacto no CRM e revoga todos os consentimentos, mantendo intacta a integridade legal das faturas fiscais AGT.
                  </p>
                  {contact.anonymized_at ? (
                    <div className="text-rose-700 dark:text-rose-300 font-semibold">
                      Titular anonimizado em {new Date(contact.anonymized_at).toLocaleString('pt-AO')}.
                    </div>
                  ) : !confirmAnon ? (
                    <button
                      onClick={() => setConfirmAnon(true)}
                      className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 font-semibold hover:bg-rose-100/70"
                    >
                      Anonimizar Dados Pessoais...
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        onClick={() => anonymizeMutation.mutate()}
                        disabled={anonymizeMutation.isPending}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                      >
                        Confirmar Anonimização Irreversível
                      </button>
                      <button
                        onClick={() => setConfirmAnon(false)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
};
