import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Send,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  ShieldCheck,
  FileCheck2,
  Settings,
  Calendar,
  PlusCircle,
  Search,
  ListFilter,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { StatusBadge, StatusType } from '../../components/common/StatusBadge';
import {
  AgtConsultInvoiceResponse,
  AgtListInvoicesResponse,
  AgtSeriesRequestResult,
  AgtSubmissionRecord,
  AgtSubmissionResult,
  AgtSubmissionWithItems,
  invoicingApi,
} from '../../api/invoicing';
import { toast } from '../../stores/toastStore';

interface AgtElectronicInvoicingTabProps {
  tenantId: string;
  onOpenSaft?: () => void;
  onOpenSettings?: () => void;
}

const MONTHS = [
  { value: '', label: 'Todo o Ano' },
  { value: '1', label: 'Janeiro' },
  { value: '2', label: 'Fevereiro' },
  { value: '3', label: 'Março' },
  { value: '4', label: 'Abril' },
  { value: '5', label: 'Maio' },
  { value: '6', label: 'Junho' },
  { value: '7', label: 'Julho' },
  { value: '8', label: 'Agosto' },
  { value: '9', label: 'Setembro' },
  { value: '10', label: 'Outubro' },
  { value: '11', label: 'Novembro' },
  { value: '12', label: 'Dezembro' },
];

const STATUS_FILTERS = [
  { value: '', label: 'Todos os Estados' },
  { value: 'SUBMITTED', label: 'Submetidos' },
  { value: 'PROCESSING', label: 'Em Processamento' },
  { value: 'VALIDATED', label: 'Validados' },
  { value: 'PARTIALLY_VALIDATED', label: 'Parcialmente Validados' },
  { value: 'CONTINGENCY_QUEUED', label: 'Em Contingência' },
  { value: 'REJECTED', label: 'Rejeitados' },
];

function submissionStatusMeta(status: string): { type: StatusType; label: string } {
  switch (status) {
    case 'VALIDATED':
    case 'VALID':
    case 'ACCEPTED':
      return { type: 'ok', label: status === 'VALID' ? 'Válida (V)' : 'Validada' };
    case 'SUBMITTED':
    case 'PROCESSING':
      return { type: 'acompanhar', label: status === 'SUBMITTED' ? 'Submetida' : 'Em Curso' };
    case 'CONTINGENCY_QUEUED':
    case 'PARTIALLY_VALIDATED':
    case 'PARTIAL':
    case 'PENDING':
      return {
        type: 'medio',
        label:
          status === 'CONTINGENCY_QUEUED'
            ? 'Contingência'
            : status === 'PARTIALLY_VALIDATED'
              ? 'Parcial'
              : status,
      };
    default:
      return {
        type: 'critico',
        label: status === 'INVALID' ? 'Inválida (I)' : status === 'CANCELLED' ? 'Cancelada' : 'Rejeitada',
      };
  }
}

export const AgtElectronicInvoicingTab: React.FC<AgtElectronicInvoicingTabProps> = ({
  tenantId,
  onOpenSaft,
  onOpenSettings,
}) => {
  const queryClient = useQueryClient();
  const currentYear = new Date().getFullYear();

  const [fiscalYear, setFiscalYear] = useState(currentYear);
  const [fiscalMonth, setFiscalMonth] = useState<string>(String(new Date().getMonth() + 1));
  const [forceResend, setForceResend] = useState(false);
  const [asyncDispatch, setAsyncDispatch] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [lastSyncResult, setLastSyncResult] = useState<AgtSubmissionResult | null>(null);
  const [deductibleVatPct, setDeductibleVatPct] = useState('100');
  const [seriesDocType, setSeriesDocType] = useState('FT');
  const [seriesYear, setSeriesYear] = useState(currentYear);
  const [seriesEstablishment, setSeriesEstablishment] = useState('SEDE');
  const [seriesContingency, setSeriesContingency] = useState<'N' | 'C'>('N');
  const [lastRequestedSeries, setLastRequestedSeries] = useState<AgtSeriesRequestResult | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedDetails, setExpandedDetails] = useState<Record<string, AgtSubmissionWithItems>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [consultInvoiceNo, setConsultInvoiceNo] = useState('');
  const [consultResult, setConsultResult] = useState<AgtConsultInvoiceResponse | null>(null);
  const todayIso = new Date().toISOString().slice(0, 10);
  const monthStartIso = `${todayIso.slice(0, 8)}01`;
  const [agtListStartDate, setAgtListStartDate] = useState(monthStartIso);
  const [agtListEndDate, setAgtListEndDate] = useState(todayIso);
  const [agtInvoicesResult, setAgtInvoicesResult] = useState<AgtListInvoicesResponse | null>(null);

  const statusQuery = useQuery({
    queryKey: ['fiscal', 'agt', 'status'],
    queryFn: () => invoicingApi.getAgtStatus(),
  });

  const submissionsQuery = useQuery({
    queryKey: ['fiscal', 'agt', 'submissions', statusFilter],
    queryFn: () =>
      invoicingApi.listAgtSubmissions({
        ...(statusFilter ? { status: statusFilter } : {}),
        limit: 50,
      }),
  });

  const syncMutation = useMutation({
    mutationFn: () =>
      invoicingApi.syncAgt({
        tenantId,
        fiscalYear,
        ...(fiscalMonth ? { fiscalMonth: Number(fiscalMonth) } : {}),
        force: forceResend,
        asyncDispatch,
      }),
    onSuccess: (result) => {
      setLastSyncResult(result);
      queryClient.invalidateQueries({ queryKey: ['fiscal', 'agt'] });
      if (result.totalDocuments === 0) {
        toast.info(result.details || 'Nenhum documento pendente para submeter.');
      } else if (result.status === 'CONTINGENCY_QUEUED') {
        toast.warning('AGT indisponível: lotes colocados em fila de contingência.');
      } else if (result.status === 'REJECTED') {
        toast.error(result.details || 'Lote rejeitado pela AGT.');
      } else {
        toast.success(
          `Submetido(s) ${result.totalDocuments} documento(s) em ${result.batches?.length || 1} lote(s).`
        );
      }
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Falha ao submeter lotes à AGT.';
      toast.error(msg);
    },
  });

  const pollMutation = useMutation({
    mutationFn: (id: string) => invoicingApi.pollAgtSubmission(id),
    onSuccess: (updated) => {
      setExpandedDetails((prev) => ({ ...prev, [updated.id]: updated }));
      setExpandedId(updated.id);
      queryClient.invalidateQueries({ queryKey: ['fiscal', 'agt'] });
      toast.info(`Estado atualizado via obterEstado: ${updated.status}`);
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Falha ao consultar obterEstado.';
      toast.error(msg);
    },
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) => invoicingApi.retryAgtSubmission(id),
    onSuccess: (updated) => {
      setExpandedDetails((prev) => ({ ...prev, [updated.id]: updated }));
      setExpandedId(updated.id);
      queryClient.invalidateQueries({ queryKey: ['fiscal', 'agt'] });
      toast.success(`Reenvio concluído: estado ${updated.status}`);
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Falha ao reenviar lote.';
      toast.error(msg);
    },
  });

  const requestSeriesMutation = useMutation({
    mutationFn: () =>
      invoicingApi.requestAgtSeries({
        documentType: seriesDocType,
        fiscalYear: seriesYear,
        establishmentNumber: seriesEstablishment.trim() || 'SEDE',
        seriesContingencyIndicator: seriesContingency,
        firstDocumentNumber: 1,
      }),
    onSuccess: (created) => {
      setLastRequestedSeries(created);
      queryClient.invalidateQueries({ queryKey: ['fiscal', 'series'] });
      queryClient.invalidateQueries({ queryKey: ['series'] });
      queryClient.invalidateQueries({ queryKey: ['invoicing_series'] });
      toast.success(
        `Série oficial AGT ${created.documentType} ${created.seriesCode} (${created.fiscalYear}) criada e ativada.`
      );
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Falha ao solicitar série oficial na AGT.';
      toast.error(msg);
    },
  });

  const consultInvoiceMutation = useMutation({
    mutationFn: (invoiceNo: string) => invoicingApi.consultAgtInvoice(invoiceNo.trim()),
    onSuccess: (result) => {
      setConsultResult(result);
      toast.success(`Documento ${result.invoiceNo} consultado com sucesso na AGT.`);
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Falha ao consultar documento na AGT.';
      toast.error(msg);
    },
  });

  const listAgtInvoicesMutation = useMutation({
    mutationFn: () =>
      invoicingApi.listAgtInvoices({
        startDate: agtListStartDate,
        endDate: agtListEndDate,
      }),
    onSuccess: (result) => {
      setAgtInvoicesResult(result);
      toast.info(`AGT devolveu ${result.totalCount} documento(s) no período selecionado.`);
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Falha ao listar faturas na AGT.';
      toast.error(msg);
    },
  });

  const validateDocMutation = useMutation({
    mutationFn: (payload: { documentNo: string; action: 'C' | 'R' }) =>
      invoicingApi.validateAgtDocument({
        documentNo: payload.documentNo,
        action: payload.action,
        ...(payload.action === 'C' && deductibleVatPct.trim()
          ? { deductibleVATPercentage: deductibleVatPct.trim() }
          : {}),
      }),
    onSuccess: (result) => {
      toast.success(
        `Documento ${result.documentNo} ${result.action === 'C' ? 'confirmado (C)' : 'rejeitado (R)'} na AGT.`
      );
      if (agtInvoicesResult) {
        listAgtInvoicesMutation.mutate();
      }
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Falha ao validar documento na AGT.';
      toast.error(msg);
    },
  });

  const toggleExpand = async (record: AgtSubmissionRecord) => {
    if (expandedId === record.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(record.id);
    setLoadingDetailId(record.id);
    try {
      const detail = await invoicingApi.getAgtSubmission(record.id);
      setExpandedDetails((prev) => ({ ...prev, [record.id]: detail }));
    } catch {
      toast.error('Não foi possível carregar os documentos desta submissão.');
    } finally {
      setLoadingDetailId(null);
    }
  };

  const agtStatus = statusQuery.data;
  const queue = agtStatus?.queueSummary;
  const submissions = submissionsQuery.data?.submissions || [];
  const agtBasicAuthConfigured = Boolean(agtStatus?.agtBasicAuthConfigured);
  const feEnabled = agtBasicAuthConfigured && (agtStatus?.feEnabled ?? false);

  if (!statusQuery.isLoading && agtStatus && !feEnabled) {
    return (
      <div className="space-y-5 no-print">
        <GlassCard className="p-6 space-y-5">
          {!agtBasicAuthConfigured && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>
                Enquanto os dados de acesso (<strong>Basic Auth</strong>) da AGT não estiverem disponíveis no servidor, todos os clientes permanecem automaticamente no modelo <strong>SAF-T (AO)</strong>.
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Empresa em Regime Tradicional — SAF-T (AO)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 max-w-2xl leading-relaxed">
                  Esta organização ainda não ativou a Faturação Eletrónica (Decreto Presidencial n.º 71/25).
                  A emissão de faturas continua legalmente certificada com assinatura RSA encadeada e numeração imutável, sem envio à API de FE nem bloqueio de contingência.
                </p>
              </div>
            </div>
            <StatusBadge status="acompanhar" label="Modo SAF-T (AO)" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <span className="font-bold text-slate-900 dark:text-white block">
                1. Aderir no Portal da AGT
              </span>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Quando a empresa aderir à Faturação Eletrónica, descarregue a chave privada RSA do contribuinte no Portal / Quiosque da AGT.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <span className="font-bold text-slate-900 dark:text-white block">
                2. Parametrizar Empresa &amp; Importar Chave
              </span>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Em <strong>Configurações → Certificação &amp; Chaves RSA</strong>, importe a chave privada cifrada do contribuinte, selecione <strong>Faturação Eletrónica — AGT</strong> e defina a data de adesão.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <span className="font-bold text-slate-900 dark:text-white block">
                3. Abrir Série Dedicada
              </span>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Documentos anteriores à data de adesão mantêm-se no SAF-T (AO); apenas faturas emitidas a partir da adesão entram nos lotes AGT.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {onOpenSaft && (
              <button
                type="button"
                onClick={onOpenSaft}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-700 text-white hover:bg-emerald-800"
              >
                <FileCheck2 className="w-4 h-4" />
                Ir para Exportação SAF-T (AO)
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Settings className="w-4 h-4" />
                Parametrizar Faturação Eletrónica da Empresa
              </button>
            )}
          </div>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="space-y-5 no-print">
      {(queue?.contingencyQueuedCount ?? 0) > 0 && (() => {
        const queuedSubs = submissions.filter((s) => s.status === 'CONTINGENCY_QUEUED');
        const oldestTs = queuedSubs.reduce<number | null>((acc, s) => {
          const ts = new Date(s.createdAt).getTime();
          if (Number.isNaN(ts)) return acc;
          return acc === null || ts < acc ? ts : acc;
        }, null);
        const hoursOld = oldestTs !== null ? Math.max(0, (Date.now() - oldestTs) / 3600000) : 0;
        const daysRemaining = Math.max(0, Math.ceil(60 - hoursOld / 24));
        const isCritical = hoursOld >= 2;
        return (
          <div
            className={`px-4 py-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-3 ${
              isCritical
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>
                  Alerta de Contingência AGT: {queue?.contingencyQueuedCount} lote(s) em fila de reenvio automático
                </strong>
                <p className="mt-0.5 opacity-90">
                  O AgtSyncWorker reenvia automaticamente com circuit breaker e backoff exponencial.
                  {oldestTs !== null && (
                    <span>
                      {' '}
                      Lote mais antigo há <strong>{hoursOld < 1 ? '< 1h' : `${Math.floor(hoursOld)}h`}</strong> ·{' '}
                      <strong>{daysRemaining} dia(s)</strong> restantes na janela legal de 60 dias (Dec. Pres. 71/25).
                    </span>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('CONTINGENCY_QUEUED');
                statusQuery.refetch();
                submissionsQuery.refetch();
              }}
              className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white/80 dark:bg-slate-900/70 border border-current/20 hover:bg-white"
            >
              Ver lotes em contingência
            </button>
          </div>
        );
      })()}
      {agtStatus?.feAdhesionDate && (
        <div className="px-4 py-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              <strong>Data de adesão à FE:</strong>{' '}
              {new Date(agtStatus.feAdhesionDate).toLocaleDateString('pt-AO')} — faturas anteriores a esta data permanecem no regime SAF-T (AO).
            </span>
          </span>
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <GlassCard className="p-3.5">
          <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
            Canal AGT
          </span>
          <div className="mt-1.5">
            {agtStatus?.credentialsConfigured ? (
              <StatusBadge status="ok" label="Credenciais OK" />
            ) : (
              <StatusBadge status="critico" label="Sem Credenciais" />
            )}
          </div>
          <span className="text-[10px] font-mono text-slate-500 block mt-1 truncate">
            {agtStatus?.endpoint || '—'}
          </span>
        </GlassCard>

        <GlassCard className="p-3.5">
          <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
            Chave Contribuinte
          </span>
          <div className="mt-1.5">
            {agtStatus?.tenantKeyConfigured ? (
              <StatusBadge status="ok" label="Configurada" />
            ) : (
              <StatusBadge status="medio" label="Por Configurar" />
            )}
          </div>
          <span className="text-[10px] text-slate-500 block mt-1">
            Definições → Certificação
          </span>
        </GlassCard>

        <GlassCard className="p-3.5">
          <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
            Em Processamento
          </span>
          <div className="text-lg font-extrabold text-sky-600 mt-1 flex items-center gap-1.5">
            <Clock className="w-4 h-4" />
            {queue?.processingCount ?? 0}
          </div>
          <span className="text-[10px] text-slate-500 block mt-0.5">A aguardar obterEstado</span>
        </GlassCard>

        <GlassCard className="p-3.5">
          <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
            Contingência
          </span>
          <div className="text-lg font-extrabold text-amber-600 mt-1 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" />
            {queue?.contingencyQueuedCount ?? 0}
          </div>
          <span className="text-[10px] text-slate-500 block mt-0.5">Reenvio automático ativo</span>
        </GlassCard>

        <GlassCard className="p-3.5">
          <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
            Validadas / Rejeitadas
          </span>
          <div className="text-lg font-extrabold mt-1 flex items-center gap-2">
            <span className="text-emerald-600">{queue?.validatedCount ?? 0}</span>
            <span className="text-slate-300">/</span>
            <span className="text-rose-600">{queue?.rejectedCount ?? 0}</span>
          </div>
          <span className="text-[10px] text-slate-500 block mt-0.5">Lotes concluídos</span>
        </GlassCard>
      </div>

      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <PlusCircle className="w-5 h-5 text-sky-600" />
              Séries Fiscais Oficiais AGT (solicitarSerie)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Solicita à AGT uma série autorizada e regista-a automaticamente no Kudiba para emissão sem erros{' '}
              <code className="font-mono">E32</code>/<code className="font-mono">E34</code>.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Tipo Documento
            </label>
            <select
              value={seriesDocType}
              onChange={(e) => setSeriesDocType(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            >
              <option value="FT">FT — Fatura</option>
              <option value="FR">FR — Fatura-Recibo</option>
              <option value="NC">NC — Nota de Crédito</option>
              <option value="ND">ND — Nota de Débito</option>
              <option value="RC">RC — Recibo</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Ano Fiscal
            </label>
            <input
              type="number"
              min={2025}
              max={2100}
              value={seriesYear}
              onChange={(e) => setSeriesYear(Number(e.target.value) || currentYear)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Estabelecimento
            </label>
            <input
              type="text"
              value={seriesEstablishment}
              onChange={(e) => setSeriesEstablishment(e.target.value)}
              placeholder="SEDE"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Regime da Série
            </label>
            <select
              value={seriesContingency}
              onChange={(e) => setSeriesContingency(e.target.value as 'N' | 'C')}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            >
              <option value="N">Normal (N)</option>
              <option value="C">Contingência (C)</option>
            </select>
          </div>

          <button
            type="button"
            disabled={requestSeriesMutation.isPending}
            onClick={() => requestSeriesMutation.mutate()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-50"
          >
            <PlusCircle className="w-4 h-4" />
            {requestSeriesMutation.isPending ? 'A solicitar...' : 'Solicitar Série AGT'}
          </button>
        </div>

        {lastRequestedSeries && (
          <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold text-emerald-900 dark:text-emerald-200">
                Série autorizada pela AGT e pronta a faturar:{' '}
              </span>
              <code className="font-mono font-bold text-emerald-800 dark:text-emerald-300">
                {lastRequestedSeries.documentType} {lastRequestedSeries.seriesCode}
              </code>
              <span className="text-emerald-700 dark:text-emerald-400 ml-2">
                ({lastRequestedSeries.fiscalYear} · {lastRequestedSeries.establishmentNumber})
              </span>
            </div>
            <StatusBadge status="ok" label="Autorizada AGT" />
          </div>
        )}
      </GlassCard>

      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              Submissão de Documentos Fiscais (registarFactura)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Divide automaticamente em lotes de até 30 documentos com assinatura JWS RS256 e regista o{' '}
              <code className="font-mono">requestID</code> para acompanhamento via{' '}
              <code className="font-mono">obterEstado</code>.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Exercício Fiscal
            </label>
            <input
              type="number"
              min={2020}
              max={2100}
              value={fiscalYear}
              onChange={(e) => setFiscalYear(Number(e.target.value) || currentYear)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Mês Fiscal
            </label>
            <select
              value={fiscalMonth}
              onChange={(e) => setFiscalMonth(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            >
              {MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5 py-1">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={forceResend}
                onChange={(e) => setForceResend(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Forçar reenvio de já submetidos
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={asyncDispatch}
                onChange={(e) => setAsyncDispatch(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Enfileirar em background (não aguardar AGT)
            </label>
          </div>

          <button
            type="button"
            disabled={syncMutation.isPending}
            onClick={() => syncMutation.mutate()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {syncMutation.isPending ? 'A submeter à AGT...' : 'Submeter à AGT'}
          </button>
        </div>

        {lastSyncResult && (
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-900 dark:text-white">
                Último Despacho: {lastSyncResult.totalDocuments} documento(s)
              </span>
              <StatusBadge
                status={submissionStatusMeta(lastSyncResult.status).type}
                label={submissionStatusMeta(lastSyncResult.status).label}
              />
            </div>
            {lastSyncResult.protocolNumber && (
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                requestID: {lastSyncResult.protocolNumber}
              </p>
            )}
            {lastSyncResult.details && (
              <p className="text-slate-600 dark:text-slate-300">{lastSyncResult.details}</p>
            )}
          </div>
        )}
      </GlassCard>

      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Histórico de Submissões AGT ({submissions.length})
          </h3>
          <div className="flex items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold"
            >
              {STATUS_FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                statusQuery.refetch();
                submissionsQuery.refetch();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${submissionsQuery.isFetching ? 'animate-spin' : ''}`}
              />
              Atualizar
            </button>
          </div>
        </div>

        {submissions.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Nenhuma submissão AGT registada para este filtro.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-2.5 px-2 w-8" />
                  <th className="py-2.5 px-2">Data</th>
                  <th className="py-2.5 px-2">Período</th>
                  <th className="py-2.5 px-2">requestID</th>
                  <th className="py-2.5 px-2">Docs</th>
                  <th className="py-2.5 px-2">Estado</th>
                  <th className="py-2.5 px-2 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {submissions.map((sub) => {
                  const meta = submissionStatusMeta(sub.status);
                  const isExpanded = expandedId === sub.id;
                  const detail = expandedDetails[sub.id];
                  const canPoll = Boolean(sub.requestId && sub.requestId.trim());
                  const canRetry =
                    sub.status === 'CONTINGENCY_QUEUED' ||
                    sub.status === 'REJECTED' ||
                    sub.status === 'PENDING';

                  return (
                    <React.Fragment key={sub.id}>
                      <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-2">
                          <button
                            type="button"
                            onClick={() => toggleExpand(sub)}
                            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            title="Ver documentos do lote"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {new Date(sub.createdAt).toLocaleString('pt-AO')}
                        </td>
                        <td className="py-2.5 px-2 font-mono">
                          {sub.fiscalYear}
                          {sub.fiscalMonth ? `/${String(sub.fiscalMonth).padStart(2, '0')}` : ''}
                        </td>
                        <td className="py-2.5 px-2 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {sub.requestId || '—'}
                        </td>
                        <td className="py-2.5 px-2 font-mono">
                          <span className="text-emerald-600 font-bold">{sub.acceptedCount}</span>
                          {' / '}
                          <span className="text-rose-600 font-bold">{sub.rejectedCount}</span>
                          {' / '}
                          <span>{sub.totalDocuments}</span>
                        </td>
                        <td className="py-2.5 px-2">
                          <StatusBadge status={meta.type} label={meta.label} />
                          {sub.resultCode !== null && sub.resultCode !== undefined && (
                            <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                              rc={sub.resultCode}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right whitespace-nowrap space-x-1.5">
                          {canPoll && (
                            <button
                              type="button"
                              disabled={pollMutation.isPending}
                              onClick={() => pollMutation.mutate(sub.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800 disabled:opacity-50"
                            >
                              <RefreshCw className="w-3 h-3" />
                              obterEstado
                            </button>
                          )}
                          {canRetry && (
                            <button
                              type="button"
                              disabled={retryMutation.isPending}
                              onClick={() => retryMutation.mutate(sub.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Reenviar
                            </button>
                          )}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={7} className="bg-slate-50/70 dark:bg-slate-900/60 px-4 py-3">
                            {sub.lastError && (
                              <div className="mb-3 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-[11px] text-rose-700 dark:text-rose-300">
                                <strong>Última mensagem:</strong> {sub.lastError}
                              </div>
                            )}

                            {loadingDetailId === sub.id ? (
                              <p className="text-xs text-slate-500">A carregar documentos do lote...</p>
                            ) : detail?.items && detail.items.length > 0 ? (
                              <div className="space-y-1.5">
                                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                                  Documentos no Lote ({detail.items.length})
                                </span>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                  {detail.items.map((item) => {
                                    const itemMeta = submissionStatusMeta(item.status);
                                    return (
                                      <div
                                        key={item.id}
                                        className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex items-start justify-between gap-2"
                                      >
                                        <div className="space-y-0.5">
                                          <div className="font-mono font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                                            {item.status === 'VALID' ? (
                                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                            ) : item.status === 'INVALID' ||
                                              item.status === 'REJECTED' ? (
                                              <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                            ) : (
                                              <Clock className="w-3.5 h-3.5 text-sky-600" />
                                            )}
                                            {item.documentNumber}
                                          </div>
                                          {Array.isArray(item.errorList) &&
                                            item.errorList.length > 0 && (
                                              <ul className="text-[10px] text-rose-600 dark:text-rose-400 list-disc pl-4">
                                                {item.errorList.map((e, i) => (
                                                  <li key={i}>
                                                    {e.idError ? `[${e.idError}] ` : ''}
                                                    {e.descriptionError || 'Erro de validação AGT'}
                                                  </li>
                                                ))}
                                              </ul>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <button
                                            type="button"
                                            disabled={consultInvoiceMutation.isPending}
                                            onClick={() => {
                                              setConsultInvoiceNo(item.documentNumber);
                                              consultInvoiceMutation.mutate(item.documentNumber);
                                            }}
                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                            title="Consultar este documento diretamente na AGT"
                                          >
                                            <Search className="w-3 h-3" />
                                            AGT
                                          </button>
                                          <StatusBadge status={itemMeta.type} label={itemMeta.label} />
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            ) : (
                              <p className="text-xs text-slate-500">
                                Sem itens detalhados disponíveis.
                              </p>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <GlassCard className="p-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Search className="w-5 h-5 text-sky-600" />
            Consultar Factura na AGT (consultarFactura)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Consulta em tempo real os dados e o estado de validação de um documento fiscal registado na AGT.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!consultInvoiceNo.trim()) {
              toast.warning('Informe o número do documento (ex.: FT FT7826S14547N/000008).');
              return;
            }
            consultInvoiceMutation.mutate(consultInvoiceNo);
          }}
          className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
        >
          <div className="flex-1">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Número do Documento Fiscal
            </label>
            <input
              type="text"
              value={consultInvoiceNo}
              onChange={(e) => setConsultInvoiceNo(e.target.value)}
              placeholder="Ex.: FT FT7826S14547N/000008"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-semibold"
            />
          </div>
          <button
            type="submit"
            disabled={consultInvoiceMutation.isPending}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-50"
          >
            <Search className="w-4 h-4" />
            {consultInvoiceMutation.isPending ? 'A consultar AGT...' : 'Consultar na AGT'}
          </button>
        </form>

        {consultResult && (
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                  {consultResult.document?.documentNo || consultResult.invoiceNo}
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  Cliente:{' '}
                  <strong>
                    {consultResult.document?.companyName ||
                      consultResult.document?.customerName ||
                      '—'}
                  </strong>{' '}
                  {consultResult.document?.customerTaxID && (
                    <span className="font-mono">({consultResult.document.customerTaxID})</span>
                  )}
                  {consultResult.document?.documentDate && (
                    <span> · Data: {consultResult.document.documentDate}</span>
                  )}
                </div>
              </div>
              <StatusBadge
                status={
                  consultResult.validationStatus === 'V' ||
                  consultResult.validationStatus === 'N' ||
                  Boolean(consultResult.document)
                    ? 'ok'
                    : 'medio'
                }
                label={
                  consultResult.validationStatus
                    ? `Estado AGT: ${consultResult.validationStatus}`
                    : 'Encontrado na AGT'
                }
              />
            </div>

            {consultResult.document?.documentTotals && (
              <div className="grid grid-cols-3 gap-2">
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">Base Líquida</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white">
                    {Number(consultResult.document.documentTotals.netTotal ?? 0).toLocaleString(
                      'pt-AO',
                      { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                    )}{' '}
                    Kz
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">Imposto (IVA)</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white">
                    {Number(consultResult.document.documentTotals.taxPayable ?? 0).toLocaleString(
                      'pt-AO',
                      { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                    )}{' '}
                    Kz
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">Total Bruto</div>
                  <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {Number(consultResult.document.documentTotals.grossTotal ?? 0).toLocaleString(
                      'pt-AO',
                      { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                    )}{' '}
                    Kz
                  </div>
                </div>
              </div>
            )}

            {Array.isArray(consultResult.document?.lines) &&
              consultResult.document.lines.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-400">
                        <th className="py-1.5 px-2">#</th>
                        <th className="py-1.5 px-2">Código</th>
                        <th className="py-1.5 px-2">Descrição</th>
                        <th className="py-1.5 px-2 text-right">Qtd</th>
                        <th className="py-1.5 px-2 text-right">Preço Un.</th>
                        <th className="py-1.5 px-2 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                      {consultResult.document.lines.map((line, idx) => (
                        <tr key={idx}>
                          <td className="py-1.5 px-2 font-mono">{line.lineNumber ?? idx + 1}</td>
                          <td className="py-1.5 px-2 font-mono">{line.productCode || '—'}</td>
                          <td className="py-1.5 px-2">{line.productDescription || '—'}</td>
                          <td className="py-1.5 px-2 text-right font-mono">{line.quantity ?? 0}</td>
                          <td className="py-1.5 px-2 text-right font-mono">
                            {Number(line.unitPrice ?? 0).toLocaleString('pt-AO', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono font-semibold">
                            {Number(
                              Number(line.creditAmount ?? 0) > 0
                                ? line.creditAmount
                                : line.debitAmount ?? 0
                            ).toLocaleString('pt-AO', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
          </div>
        )}
      </GlassCard>

      <GlassCard className="p-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ListFilter className="w-5 h-5 text-indigo-600" />
            Listar Facturas na AGT (listarFacturas)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Obtém diretamente dos webservices da AGT a listagem de faturas eletrónicas registadas no intervalo de datas.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Data Inicial
            </label>
            <input
              type="date"
              value={agtListStartDate}
              onChange={(e) => setAgtListStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Data Final
            </label>
            <input
              type="date"
              value={agtListEndDate}
              onChange={(e) => setAgtListEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              % IVA Dedutível (Confirmar C)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={deductibleVatPct}
              onChange={(e) => setDeductibleVatPct(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            />
          </div>
          <button
            type="button"
            disabled={listAgtInvoicesMutation.isPending}
            onClick={() => listAgtInvoicesMutation.mutate()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-50"
          >
            <ListFilter className="w-4 h-4" />
            {listAgtInvoicesMutation.isPending ? 'A listar da AGT...' : 'Listar Facturas AGT'}
          </button>
        </div>

        {agtInvoicesResult && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Total devolvido pela AGT: <span className="font-mono font-bold">{agtInvoicesResult.totalCount}</span>{' '}
              (a mostrar {Math.min(agtInvoicesResult.documents.length, 50)})
            </div>

            {agtInvoicesResult.documents.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Nenhum documento encontrado na AGT para este período.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-400">
                      <th className="py-2 px-2">Documento</th>
                      <th className="py-2 px-2">Data</th>
                      <th className="py-2 px-2">Emissor (NIF)</th>
                      <th className="py-2 px-2">Cliente (NIF)</th>
                      <th className="py-2 px-2 text-right">Total Bruto</th>
                      <th className="py-2 px-2">Software</th>
                      <th className="py-2 px-2">Estado</th>
                      <th className="py-2 px-2 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {agtInvoicesResult.documents.slice(0, 50).map((doc, idx) => (
                      <tr key={doc.id || `${doc.documentNo}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2 px-2 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {doc.documentNo || '—'}
                        </td>
                        <td className="py-2 px-2 font-mono whitespace-nowrap">
                          {doc.documentDate || '—'}
                        </td>
                        <td className="py-2 px-2 font-mono">{doc.taxRegistrationNumber || '—'}</td>
                        <td className="py-2 px-2 font-mono">{doc.customerTaxId || '—'}</td>
                        <td className="py-2 px-2 text-right font-mono font-semibold whitespace-nowrap">
                          {Number(doc.grossTotal ?? 0).toLocaleString('pt-AO', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          Kz
                        </td>
                        <td className="py-2 px-2 font-mono text-[11px]">
                          {doc.softwareValidationNo || '—'}
                        </td>
                        <td className="py-2 px-2">
                          <StatusBadge
                            status={doc.documentStatus === 'A' ? 'critico' : 'ok'}
                            label={doc.documentStatusDescription || doc.documentStatus || 'Normal'}
                          />
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap space-x-1">
                          {doc.documentNo && (
                            <>
                              <button
                                type="button"
                                disabled={consultInvoiceMutation.isPending}
                                onClick={() => {
                                  setConsultInvoiceNo(doc.documentNo || '');
                                  consultInvoiceMutation.mutate(doc.documentNo || '');
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800"
                              >
                                <Search className="w-3 h-3" />
                                Ver
                              </button>
                              <button
                                type="button"
                                disabled={validateDocMutation.isPending}
                                onClick={() =>
                                  validateDocMutation.mutate({
                                    documentNo: doc.documentNo || '',
                                    action: 'C',
                                  })
                                }
                                title="Confirmar documento recebido na AGT (validarDocumento: C)"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                C
                              </button>
                              <button
                                type="button"
                                disabled={validateDocMutation.isPending}
                                onClick={() =>
                                  validateDocMutation.mutate({
                                    documentNo: doc.documentNo || '',
                                    action: 'R',
                                  })
                                }
                                title="Rejeitar documento recebido na AGT (validarDocumento: R)"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 disabled:opacity-50"
                              >
                                <XCircle className="w-3 h-3" />
                                R
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
