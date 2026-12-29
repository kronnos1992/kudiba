import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Pencil, PlusCircle, RefreshCw, Wallet } from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import {
  CrmCampaign,
  CrmCampaignStatus,
  CrmCommission,
  crmApi,
} from '../../api/crm';
import { toast } from '../../stores/toastStore';

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 7)}-01`;

const CAMPAIGN_STATUSES: CrmCampaignStatus[] = ['PLANNED', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'];

export const CrmCampaignsTab: React.FC<{
  tenantId?: string;
  onUpdated: () => void;
}> = ({ tenantId, onUpdated }) => {
  const queryClient = useQueryClient();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [editing, setEditing] = useState<CrmCampaign | null>(null);
  const [pendingPayout, setPendingPayout] = useState<CrmCommission | null>(null);
  const [form, setForm] = useState({
    name: '',
    channel: 'DIRECT',
    status: 'PLANNED' as CrmCampaignStatus,
    budget: '0',
    start_date: today(),
    end_date: '',
    notes: '',
  });

  const campaignsQuery = useQuery({
    queryKey: ['crm_campaigns', tenantId],
    queryFn: crmApi.listCampaigns,
    enabled: Boolean(tenantId),
  });
  const reportQuery = useQuery({
    queryKey: ['crm_performance_report', tenantId, from, to],
    queryFn: () => crmApi.getPerformanceReport(from, to),
    enabled: Boolean(tenantId && from && to),
  });
  const commissionsQuery = useQuery({
    queryKey: ['crm_commissions', tenantId, from, to],
    queryFn: () => crmApi.listCommissions(from, to),
    enabled: Boolean(tenantId && from && to),
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['crm_campaigns'] });
    queryClient.invalidateQueries({ queryKey: ['crm_performance_report'] });
    queryClient.invalidateQueries({ queryKey: ['crm_commissions'] });
    onUpdated();
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name.trim(),
        channel: form.channel.trim(),
        status: form.status,
        budget: form.budget || '0',
        start_date: form.start_date || null,
        end_date: form.end_date || null,
        notes: form.notes.trim() || null,
      };
      if (editing) {
        await crmApi.updateCampaign(editing.id, payload);
      } else {
        await crmApi.createCampaign(payload);
      }
    },
    onSuccess: () => {
      setPendingPayout(null);
      refresh();
      setEditing(null);
      setForm({
        name: '',
        channel: 'DIRECT',
        status: 'PLANNED',
        budget: '0',
        start_date: today(),
        end_date: '',
        notes: '',
      });
      toast.success(editing ? 'Campanha atualizada.' : 'Campanha criada.');
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Não foi possível guardar a campanha.'),
  });

  const payMutation = useMutation({
    mutationFn: crmApi.payCommission,
    onSuccess: () => {
      refresh();
      toast.success('Comissão liquidada.');
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Não foi possível liquidar a comissão.'),
  });

  const campaigns = campaignsQuery.data || [];
  const report = reportQuery.data;
  const commissions = commissionsQuery.data || [];
  const queryFailed = campaignsQuery.isError || reportQuery.isError || commissionsQuery.isError;

  const startEdit = (campaign: CrmCampaign) => {
    setEditing(campaign);
    setForm({
      name: campaign.name,
      channel: campaign.channel || 'DIRECT',
      status: campaign.status as CrmCampaignStatus,
      budget: String(campaign.budget || 0),
      start_date: campaign.start_date || '',
      end_date: campaign.end_date || '',
      notes: campaign.notes || '',
    });
  };

  return (
    <div className="space-y-5">
      {queryFailed && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
          <span>Falha ao carregar campanhas, desempenho ou comissões. Os resultados podem estar incompletos.</span>
          <button onClick={refresh} className="font-semibold underline">Atualizar</button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <GlassCard className="p-5 space-y-4 xl:col-span-1">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Megaphone className="h-4 w-4 text-emerald-600" />
            {editing ? 'Editar campanha' : 'Nova campanha'}
          </h3>
          <div className="space-y-3">
            <input
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="Nome da campanha *"
              className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={form.channel}
                onChange={(event) => setForm({ ...form, channel: event.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                {['DIRECT', 'EMAIL', 'WHATSAPP', 'SOCIAL', 'EVENT', 'REFERRAL', 'OTHER'].map((channel) => (
                  <option key={channel} value={channel}>{channel}</option>
                ))}
              </select>
              <select
                value={form.status}
                onChange={(event) => setForm({ ...form, status: event.target.value as CrmCampaignStatus })}
                className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                {CAMPAIGN_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </div>
            <input
              type="number"
              min="0"
              value={form.budget}
              onChange={(event) => setForm({ ...form, budget: event.target.value })}
              placeholder="Orçamento (Kz)"
              className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-500">
                Início
                <input type="date" value={form.start_date} onChange={(event) => setForm({ ...form, start_date: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-2 py-2 text-sm dark:border-slate-700" />
              </label>
              <label className="text-xs text-slate-500">
                Fim
                <input type="date" value={form.end_date} onChange={(event) => setForm({ ...form, end_date: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-2 py-2 text-sm dark:border-slate-700" />
              </label>
            </div>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
              placeholder="Notas"
              className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
            />
            <div className="flex gap-2">
              <button
                onClick={() => saveMutation.mutate()}
                disabled={!form.name.trim() || saveMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                {editing ? 'Guardar campanha' : 'Criar campanha'}
              </button>
              {editing && (
                <button
                  onClick={() => {
                    setEditing(null);
                    setForm({ name: '', channel: 'DIRECT', status: 'PLANNED', budget: '0', start_date: today(), end_date: '', notes: '' });
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700"
                >
                  Cancelar
                </button>
              )}
            </div>
          </div>
        </GlassCard>

        <GlassCard className="p-5 space-y-3 xl:col-span-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Campanhas e resultados atribuídos</h3>
          {campaignsQuery.isLoading ? (
            <p className="py-6 text-center text-sm text-slate-500">A carregar campanhas...</p>
          ) : campaigns.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Ainda não existem campanhas registadas.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 uppercase text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Campanha</th>
                    <th className="py-2 pr-3">Canal / Estado</th>
                    <th className="py-2 pr-3 text-right">Leads</th>
                    <th className="py-2 pr-3 text-right">Oportunidades</th>
                    <th className="py-2 pr-3 text-right">Ganhos</th>
                    <th className="py-2 pr-3 text-right">Receita ganha</th>
                    <th className="py-2 text-right">Acção</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {campaigns.map((campaign) => (
                    <tr key={campaign.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold">{campaign.name}</div>
                        <div className="font-mono text-slate-400">{campaign.campaign_code}</div>
                      </td>
                      <td className="py-2.5 pr-3">{campaign.channel} · {campaign.status}</td>
                      <td className="py-2.5 pr-3 text-right">{campaign.leads_count}</td>
                      <td className="py-2.5 pr-3 text-right">{campaign.opportunities_count}</td>
                      <td className="py-2.5 pr-3 text-right">{campaign.won_count}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-emerald-600">
                        <KzAmount value={Number(campaign.won_value || 0)} />
                      </td>
                      <td className="py-2.5 text-right">
                        <button onClick={() => startEdit(campaign)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 font-semibold dark:border-slate-700">
                          <Pencil className="h-3 w-3" /> Editar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      </div>

      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Desempenho comercial e retorno</h3>
            <p className="mt-1 text-xs text-slate-500">Filtre o período para comparar origem, campanhas, vendedores e comissões.</p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <label>De <input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} className="ml-1 rounded-lg border border-slate-300 bg-transparent px-2 py-1.5 dark:border-slate-700" /></label>
            <label>Até <input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} className="ml-1 rounded-lg border border-slate-300 bg-transparent px-2 py-1.5 dark:border-slate-700" /></label>
          </div>
        </div>

        {reportQuery.isLoading ? (
          <p className="py-8 text-center text-sm text-slate-500">A calcular o desempenho...</p>
        ) : report ? (
          <>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <Metric label="Leads" value={report.summary.leads_count} />
              <Metric label="Oportunidades" value={report.summary.opportunities_count} />
              <Metric label="Ganhos / Perdidos" value={`${report.summary.won_count} / ${report.summary.lost_count}`} />
              <Metric label="Taxa de ganho" value={`${Number(report.summary.conversion_rate_pct || 0).toFixed(1)}%`} />
              <Metric label="Receita ganha" value={<KzAmount value={Number(report.summary.won_value || 0)} />} />
              <Metric label="Pipeline aberto" value={<KzAmount value={Number(report.summary.pipeline_value || 0)} />} />
            </div>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <ReportTable
                title="Desempenho por vendedor"
                headers={['Vendedor', 'Oportunidades', 'Ganhos', 'Receita', 'Comissão pendente']}
                rows={report.by_salesperson.map((row) => [
                  row.salesperson_name,
                  row.opportunities_count,
                  row.won_count,
                  <KzAmount value={Number(row.won_value || 0)} />,
                  <KzAmount value={Number(row.commission_pending || 0)} />,
                ])}
              />
              <ReportTable
                title="Desempenho por origem"
                headers={['Origem', 'Leads', 'Oportunidades', 'Ganhos', 'Receita']}
                rows={report.by_source.map((row) => [
                  row.source,
                  row.leads_count,
                  row.opportunities_count,
                  row.won_count,
                  <KzAmount value={Number(row.won_value || 0)} />,
                ])}
              />
            </div>
            <ReportTable
              title="Retorno por campanha"
              headers={['Campanha', 'Leads', 'Oportunidades', 'Ganhos', 'Orçamento', 'Receita']}
              rows={report.by_campaign.map((row) => [
                row.campaign_name,
                row.leads_count,
                row.opportunities_count,
                row.won_count,
                <KzAmount value={Number(row.budget || 0)} />,
                <KzAmount value={Number(row.won_value || 0)} />,
              ])}
            />
          </>
        ) : null}
      </GlassCard>

      <GlassCard className="p-5 space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Wallet className="h-4 w-4 text-indigo-600" />
          Comissões sobre valores recebidos
        </h3>
        <p className="text-xs text-slate-500">
          O valor elegível é calculado proporcionalmente aos pagamentos registados nas faturas ligadas às oportunidades.
        </p>
        {commissionsQuery.isLoading ? (
          <p className="py-6 text-center text-sm text-slate-500">A carregar comissões...</p>
        ) : commissions.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">Não há comissões elegíveis no período seleccionado.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 uppercase text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Oportunidade / Vendedor</th>
                  <th className="py-2 pr-3">Factura</th>
                  <th className="py-2 pr-3 text-right">Recebido líquido</th>
                  <th className="py-2 pr-3 text-right">Comissão</th>
                  <th className="py-2 pr-3 text-right">Liquidada</th>
                  <th className="py-2 pr-3 text-right">Pendente</th>
                  <th className="py-2 text-right">Acção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {commissions.map((row) => (
                  <tr key={row.opportunity_id}>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold">{row.opportunity_code} · {row.title}</div>
                      <div className="text-slate-500">{row.salesperson_name || 'Sem vendedor'}</div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{row.invoice_number || '—'}</td>
                    <td className="py-2.5 pr-3 text-right"><KzAmount value={Number(row.collected_net || 0)} /></td>
                    <td className="py-2.5 pr-3 text-right"><KzAmount value={Number(row.commission_earned || 0)} /></td>
                    <td className="py-2.5 pr-3 text-right"><KzAmount value={Number(row.commission_paid || 0)} /></td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-amber-600"><KzAmount value={Number(row.commission_pending || 0)} /></td>
                    <td className="py-2.5 text-right">
                      <button
                        onClick={() => setPendingPayout(row)}
                        disabled={Number(row.commission_pending) <= 0 || payMutation.isPending}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 font-semibold text-white disabled:opacity-40"
                      >
                        <RefreshCw className={`h-3 w-3 ${payMutation.isPending ? 'animate-spin' : ''}`} />
                        Liquidar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {pendingPayout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Confirmar liquidação</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Vai registar o pagamento da comissão pendente de {pendingPayout.opportunity_code} — {pendingPayout.title}.
            </p>
            <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800">
              <span className="text-slate-500">Vendedor: </span>
              <strong>{pendingPayout.salesperson_name || '—'}</strong>
              <div className="mt-1 flex justify-between">
                <span>Valor a liquidar</span>
                <strong className="text-indigo-600"><KzAmount value={Number(pendingPayout.commission_pending)} /></strong>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setPendingPayout(null)}
                disabled={payMutation.isPending}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold dark:border-slate-700"
              >
                Voltar
              </button>
              <button
                onClick={() => payMutation.mutate(pendingPayout.opportunity_id)}
                disabled={payMutation.isPending}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                Confirmar pagamento
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function Metric({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <div className="text-[10px] font-semibold uppercase text-slate-500">{label}</div>
      <div className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{value}</div>
    </div>
  );
}

function ReportTable({
  title,
  headers,
  rows,
  empty = false,
}: {
  title: string;
  headers: string[];
  rows: React.ReactNode[][];
  empty?: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <h4 className="mb-2 text-xs font-bold text-slate-700 dark:text-slate-200">{title}</h4>
      <table className="w-full text-left text-[11px]">
        <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
          <tr>{headers.map((header) => <th key={header} className="py-2 pr-2">{header}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.length === 0 || empty ? (
            <tr><td colSpan={headers.length} className="py-4 text-center text-slate-400">Sem resultados no período.</td></tr>
          ) : rows.map((row, index) => (
            <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex} className="py-2 pr-2">{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
