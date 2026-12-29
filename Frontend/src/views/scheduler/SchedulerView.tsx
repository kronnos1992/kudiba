import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Clock,
  Play,
  PlusCircle,
  Power,
  History,
  CheckCircle2,
  XCircle,
  X,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { ScheduledJob, schedulerApi } from '../../api/platform';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';

const JOB_TYPE_LABELS: Record<ScheduledJob['job_type'], string> = {
  CONTRACT_BILLING: 'Faturação Automática de Contratos',
  OVERDUE_INVOICE_ALERTS: 'Alertas de Faturas Vencidas',
  ASSET_DEPRECIATION_REMINDER: 'Amortizações Mensais (Imobilizado)',
  SAFT_IVA_REMINDER: 'Lembrete SAF-T (AO) & IVA',
  EXECUTIVE_DIGEST: 'Relatório Executivo Periódico',
};

const PRESET_LABELS: Record<string, string> = {
  HOURLY: 'A cada hora',
  'DAILY_08:00': 'Diário (08:00)',
  'WEEKLY_MON_08:00': 'Semanal (Seg 08:00)',
  MONTHLY_DAY_01: 'Mensal (Dia 1)',
  MONTHLY_DAY_10: 'Mensal (Dia 10)',
};

export const SchedulerView: React.FC = () => {
  const { activeTenant } = useAuthStore();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<'jobs' | 'runs'>('jobs');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    name: '',
    job_type: 'OVERDUE_INVOICE_ALERTS' as ScheduledJob['job_type'],
    schedule_preset: 'DAILY_08:00',
    channel: 'BOTH',
    recipients: '',
  });

  const jobsQuery = useQuery({
    queryKey: ['scheduler_jobs', activeTenant?.id],
    queryFn: schedulerApi.listJobs,
    enabled: Boolean(activeTenant?.id),
  });

  const runsQuery = useQuery({
    queryKey: ['scheduler_runs', activeTenant?.id],
    queryFn: () => schedulerApi.listRuns(),
    enabled: Boolean(activeTenant?.id),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['scheduler_jobs'] });
    queryClient.invalidateQueries({ queryKey: ['scheduler_runs'] });
  };

  const runNowMutation = useMutation({
    mutationFn: (id: string) => schedulerApi.runJobNow(id),
    onSuccess: (run) => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ['contracts_dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['contracts_list'] });
      queryClient.invalidateQueries({ queryKey: ['contracts_billings'] });
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard_invoicing_summary'] });
      toast.success(`${run.job_name}: ${run.summary}`);
    },
    onError: () => toast.error('Erro ao executar tarefa agendada.'),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, is_enabled }: { id: string; is_enabled: boolean }) =>
      schedulerApi.updateJob(id, { is_enabled }),
    onSuccess: () => {
      invalidateAll();
      toast.success('Agendamento atualizado.');
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      schedulerApi.createJob({
        name: form.name,
        job_type: form.job_type,
        schedule_preset: form.schedule_preset,
        channel: form.channel,
        recipients: form.recipients || null,
        is_enabled: true,
      }),
    onSuccess: () => {
      invalidateAll();
      setShowModal(false);
      setForm({
        name: '',
        job_type: 'OVERDUE_INVOICE_ALERTS',
        schedule_preset: 'DAILY_08:00',
        channel: 'BOTH',
        recipients: '',
      });
      toast.success('Automação agendada criada!');
    },
    onError: () => toast.error('Erro ao criar tarefa agendada.'),
  });

  const jobs = jobsQuery.data || [];
  const runs = runsQuery.data || [];
  const enabledCount = jobs.filter((j) => j.is_enabled).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Clock className="w-7 h-7 text-emerald-600" />
            Painel de Tarefas Agendadas &amp; Automações
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Motor multi-tenant para alertas de cobrança (Email/WhatsApp), faturação de contratos, lembretes SAF-T/IVA, amortizações e log completo de execuções.
          </p>
        </div>

        <button
          onClick={() => setShowModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm"
        >
          <PlusCircle className="w-4 h-4" />
          Nova Automação
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase text-slate-500">Automações Ativas</p>
          <div className="mt-2 text-2xl font-bold text-emerald-600">
            {enabledCount} / {jobs.length}
          </div>
          <p className="text-xs text-slate-500 mt-1">Monitorizadas continuamente pelo worker</p>
        </GlassCard>

        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase text-slate-500">Execuções Registadas</p>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {runs.length}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {runs.filter((r) => r.status === 'SUCCESS').length} com sucesso ·{' '}
            {runs.filter((r) => r.status === 'FAILED').length} com falha
          </p>
        </GlassCard>

        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase text-slate-500">Última Execução</p>
          <div className="mt-2 text-sm font-bold text-slate-800 dark:text-slate-200">
            {runs[0] ? runs[0].job_name : 'Ainda sem execuções'}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {runs[0] ? new Date(runs[0].started_at).toLocaleString('pt-AO') : 'Clique em Executar Agora'}
          </p>
        </GlassCard>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800">
        <button
          onClick={() => setActiveTab('jobs')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 ${
            activeTab === 'jobs'
              ? 'border-emerald-600 text-emerald-600 font-semibold'
              : 'border-transparent text-slate-500'
          }`}
        >
          Tarefas Configuradas ({jobs.length})
        </button>
        <button
          onClick={() => setActiveTab('runs')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 flex items-center gap-1.5 ${
            activeTab === 'runs'
              ? 'border-emerald-600 text-emerald-600 font-semibold'
              : 'border-transparent text-slate-500'
          }`}
        >
          <History className="w-4 h-4" />
          Log de Execuções ({runs.length})
        </button>
      </div>

      {activeTab === 'jobs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {jobs.map((job) => (
            <GlassCard key={job.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {job.job_code}
                    </span>
                    <StatusBadge
                      status={job.is_enabled ? 'ok' : 'acompanhar'}
                      label={job.is_enabled ? 'Ativa' : 'Pausada'}
                    />
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1.5">
                    {job.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {JOB_TYPE_LABELS[job.job_type] || job.job_type} ·{' '}
                    {PRESET_LABELS[job.schedule_preset] || job.schedule_preset} · Canal: {job.channel}
                  </p>
                </div>
              </div>

              {job.last_summary && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                  <div className="font-semibold mb-0.5 flex items-center gap-1">
                    {job.last_status === 'SUCCESS' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-rose-600" />
                    )}
                    Último resultado ({job.last_run_at ? new Date(job.last_run_at).toLocaleString('pt-AO') : ''}):
                  </div>
                  {job.last_summary}
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                <span>Próxima: {new Date(job.next_run_at).toLocaleString('pt-AO')}</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      toggleMutation.mutate({ id: job.id, is_enabled: !job.is_enabled })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold"
                  >
                    <Power className="w-3.5 h-3.5" />
                    {job.is_enabled ? 'Pausar' : 'Ativar'}
                  </button>
                  <button
                    onClick={() => runNowMutation.mutate(job.id)}
                    disabled={runNowMutation.isPending}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Executar Agora
                  </button>
                </div>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {activeTab === 'runs' && (
        <GlassCard className="p-5 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 pr-4">Data / Hora</th>
                <th className="py-3 pr-4">Tarefa</th>
                <th className="py-3 pr-4">Origem</th>
                <th className="py-3 pr-4">Resumo da Execução</th>
                <th className="py-3 pr-4 text-right">Duração</th>
                <th className="py-3">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Nenhuma execução registada ainda. Clique em <strong>Executar Agora</strong> numa tarefa.
                  </td>
                </tr>
              ) : (
                runs.map((run) => (
                  <tr key={run.id}>
                    <td className="py-3 pr-4 text-xs whitespace-nowrap">
                      {new Date(run.started_at).toLocaleString('pt-AO')}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {run.job_name}
                      </div>
                      <div className="text-xs font-mono text-slate-400">{run.job_code}</div>
                    </td>
                    <td className="py-3 pr-4 text-xs">{run.trigger_source}</td>
                    <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300 max-w-md">
                      {run.summary}
                    </td>
                    <td className="py-3 pr-4 text-right text-xs font-mono">{run.duration_ms} ms</td>
                    <td className="py-3">
                      <StatusBadge
                        status={run.status === 'SUCCESS' ? 'ok' : 'critico'}
                        label={run.status === 'SUCCESS' ? 'Sucesso' : 'Falha'}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </GlassCard>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Nova Tarefa Agendada
              </h3>
              <button onClick={() => setShowModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Nome da automação *"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <select
                value={form.job_type}
                onChange={(e) =>
                  setForm({ ...form, job_type: e.target.value as ScheduledJob['job_type'] })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {Object.entries(JOB_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={form.schedule_preset}
                  onChange={(e) => setForm({ ...form, schedule_preset: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {Object.entries(PRESET_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  value={form.channel}
                  onChange={(e) => setForm({ ...form, channel: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="EMAIL">Email</option>
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="BOTH">Email + WhatsApp</option>
                  <option value="INTERNAL">Interno</option>
                </select>
              </div>
              <input
                value={form.recipients}
                onChange={(e) => setForm({ ...form, recipients: e.target.value })}
                placeholder="Destinatários (ex.: financeiro@empresa.ao, +244923000000)"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={() => createMutation.mutate()}
                disabled={!form.name || createMutation.isPending}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
              >
                Criar Automação
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
