import React, { useState } from 'react';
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
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge, StatusType } from '../../components/common/StatusBadge';
import {
  ContactStage,
  CrmLineInput,
  CrmOpportunity,
  OpportunityStage,
  crmApi,
} from '../../api/crm';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';

type CrmTab = 'pipeline' | 'contacts' | 'activities' | 'salespeople';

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
};

export const CrmView: React.FC = () => {
  const { activeTenant } = useAuthStore();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<CrmTab>('pipeline');
  const [pipelineMode, setPipelineMode] = useState<'kanban' | 'table'>('kanban');
  const [salespersonFilter, setSalespersonFilter] = useState<string>('ALL');

  const [showOppModal, setShowOppModal] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [showActivityModal, setShowActivityModal] = useState(false);
  const [showSalespersonModal, setShowSalespersonModal] = useState(false);

  const [oppForm, setOppForm] = useState({
    title: '',
    customer_name: '',
    customer_nif: '',
    customer_address: '',
    customer_city: 'Luanda',
    salesperson_id: '',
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
    salesperson_id: '',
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
    email: '',
    phone: '',
    commission_rate_pct: '5',
    monthly_target: '5000000',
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

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['crm_dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['crm_salespeople'] });
    queryClient.invalidateQueries({ queryKey: ['crm_contacts'] });
    queryClient.invalidateQueries({ queryKey: ['crm_opportunities'] });
    queryClient.invalidateQueries({ queryKey: ['crm_activities'] });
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
    mutationFn: ({ id, stage }: { id: string; stage: OpportunityStage }) =>
      crmApi.updateOpportunityStage(id, { stage }),
    onSuccess: () => {
      invalidateAll();
      toast.success('Etapa atualizada no funil comercial.');
    },
    onError: () => toast.error('Erro ao alterar etapa.'),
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
        salesperson_id: contactForm.salesperson_id || null,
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
        salesperson_id: '',
        notes: '',
      });
      toast.success(`Contacto ${created.contact_code} registado!`);
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao criar contacto.'),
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
  });

  const createSalespersonMutation = useMutation({
    mutationFn: () =>
      crmApi.createSalesperson({
        name: spForm.name,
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
        email: '',
        phone: '',
        commission_rate_pct: '5',
        monthly_target: '5000000',
      });
      toast.success('Vendedor adicionado à equipa comercial!');
    },
    onError: () => toast.error('Erro ao criar vendedor.'),
  });

  const dash = dashboardQuery.data;
  const salespeople = salespeopleQuery.data || [];
  const contacts = contactsQuery.data || [];
  const opportunities = opportunitiesQuery.data || [];
  const activities = activitiesQuery.data || [];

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
          onChange={(e) =>
            stageMutation.mutate({ id: opp.id, stage: e.target.value as OpportunityStage })
          }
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
            { key: 'contacts', label: `Leads & Contactos (${contacts.length})` },
            { key: 'activities', label: `Interações & Follow-ups (${activities.length})` },
            { key: 'salespeople', label: `Vendedores & Comissões (${salespeople.length})` },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key as CrmTab)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                activeTab === tab.key
                  ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              {tab.label}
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
                        <div className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                          {opp.title}
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {opp.probability_pct}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {opp.customer_name}
                        {opp.salesperson_name ? ` · ${opp.salesperson_name}` : ''}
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
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {opp.opportunity_code} — {opp.title}
                    </div>
                    <div className="text-xs text-slate-500">Prob.: {opp.probability_pct}%</div>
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

      {/* Tab 2: Contacts / Leads */}
      {activeTab === 'contacts' && (
        <GlassCard className="p-5 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 pr-4">Lead / Contacto</th>
                <th className="py-3 pr-4">Empresa &amp; NIF</th>
                <th className="py-3 pr-4">Contactos</th>
                <th className="py-3 pr-4">Origem</th>
                <th className="py-3 pr-4">Vendedor</th>
                <th className="py-3 pr-4">Estado</th>
                <th className="py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {contacts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Nenhum contacto/lead registado. Clique em <strong>Novo Lead</strong>.
                  </td>
                </tr>
              ) : (
                contacts.map((c) => {
                  const meta = CONTACT_STAGE_LABELS[c.stage] || { label: c.stage, type: 'acompanhar' };
                  return (
                    <tr key={c.id}>
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {c.full_name}
                        </div>
                        <div className="text-xs font-mono text-slate-400">{c.contact_code}</div>
                      </td>
                      <td className="py-3 pr-4">
                        <div>{c.company_name || '—'}</div>
                        {c.nif && <div className="text-xs text-slate-500">NIF: {c.nif}</div>}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300">
                        {c.phone && <div>{c.phone}</div>}
                        {c.email && <div>{c.email}</div>}
                      </td>
                      <td className="py-3 pr-4 text-xs">{SOURCE_LABELS[c.source] || c.source}</td>
                      <td className="py-3 pr-4 text-xs">{c.salesperson_name || '—'}</td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={meta.type} label={meta.label} />
                      </td>
                      <td className="py-3 text-right">
                        {c.stage !== 'CONVERTED' && (
                          <button
                            onClick={() => convertContactMutation.mutate(c.id)}
                            disabled={convertContactMutation.isPending}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                          >
                            Criar Oportunidade
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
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
                    status={act.status === 'DONE' ? 'ok' : 'medio'}
                    label={act.status === 'DONE' ? 'Concluído' : 'Pendente'}
                  />
                  {act.status === 'OPEN' && (
                    <button
                      onClick={() => completeActivityMutation.mutate(act.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Concluir
                    </button>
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
              onClick={() => setShowSalespersonModal(true)}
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
                          <div className="font-semibold text-slate-900 dark:text-white">{sp.name}</div>
                          <div className="text-xs text-slate-500">
                            {sp.email || sp.phone || '—'} · {sp.won_deals_count} fecho(s)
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
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-500">
                  Linhas da Proposta (prontas para Proforma / Fatura)
                </span>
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
              Adicionar Vendedor
            </h3>
            <div className="space-y-3 text-sm">
              <input
                value={spForm.name}
                onChange={(e) => setSpForm({ ...spForm, name: e.target.value })}
                placeholder="Nome do vendedor *"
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
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowSalespersonModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={() => createSalespersonMutation.mutate()}
                disabled={!spForm.name || createSalespersonMutation.isPending}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
              >
                Guardar Vendedor
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
