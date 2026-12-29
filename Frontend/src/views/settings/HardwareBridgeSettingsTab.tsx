import React, { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Monitor,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Unlock,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';
import { backofficeApi } from '../../api/backoffice';
import { BridgeRelease } from '../../types/backoffice';
import {
  PosHardwarePairingTokenResponse,
  PosHardwareTerminal,
  treasuryApi,
} from '../../api/treasury';
import {
  bridgeStatus,
  DEFAULT_BRIDGE_URL,
  getBridgePairingMeta,
  getBridgeUrl,
  pairBridge,
  pairBridgeCloud,
  requestBridgeChallenge,
  revokeBridgeToken,
  rotateBridgeToken,
  setBridgeUrl,
  type BridgeStatus,
} from '../../services/hardwareBridge';

export const HardwareBridgeSettingsTab: React.FC = () => {
  const { activeTenant, activeBranch } = useAuthStore();
  const queryClient = useQueryClient();

  const [bridgeUrlInput, setBridgeUrlInput] = useState<string>(() => getBridgeUrl());
  const [terminalLabel, setTerminalLabel] = useState<string>(
    () => `POS ${activeBranch?.code || '01'}`
  );
  const [activationToken, setActivationToken] = useState('');
  const [bridgeCode, setBridgeCode] = useState('');
  const [statusData, setStatusData] = useState<BridgeStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const [bridgeMessage, setBridgeMessage] = useState<string | null>(null);
  const [downloadingPlatform, setDownloadingPlatform] = useState<string | null>(null);

  const [newTerminalCode, setNewTerminalCode] = useState('');
  const [newTerminalName, setNewTerminalName] = useState('');
  const [generatedToken, setGeneratedToken] = useState<{
    terminalCode: string;
    token: string;
    expiresAt: string;
  } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const { data: bridgeReleases = [], isLoading: loadingReleases } = useQuery({
    queryKey: ['settings_bridge_releases'],
    queryFn: () => backofficeApi.listBridgeReleases(),
    retry: false,
  });

  const {
    data: posTerminals = [],
    isLoading: loadingTerminals,
    isError: terminalsError,
  } = useQuery({
    queryKey: ['settings_pos_terminals', activeTenant?.id],
    queryFn: () => treasuryApi.listPosTerminals(),
    enabled: Boolean(activeTenant?.id),
    retry: false,
  });

  const refreshBridgeStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const status = await bridgeStatus();
      setStatusData(status);
      setBridgeMessage(
        status.locked
          ? 'Emparelhamento temporariamente bloqueado; aguarde a expiração ou solicite um novo código.'
          : null
      );
    } catch {
      setStatusData(null);
      setBridgeMessage(
        `Agente local indisponível em ${getBridgeUrl()}. Descarregue e execute o agente neste posto de trabalho.`
      );
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshBridgeStatus();
  }, [activeTenant?.id, refreshBridgeStatus]);

  const createTerminalMutation = useMutation({
    mutationFn: () =>
      treasuryApi.createPosTerminal({
        code: newTerminalCode.trim().toUpperCase(),
        name: newTerminalName.trim() || undefined,
      }),
    onSuccess: (created) => {
      setNewTerminalCode('');
      setNewTerminalName('');
      queryClient.invalidateQueries({ queryKey: ['settings_pos_terminals'] });
      toast.success(`Terminal ${created.code} registado com sucesso.`);
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          'Não foi possível registar o terminal POS.'
      );
    },
  });

  const generateTokenMutation = useMutation({
    mutationFn: async (terminal: PosHardwareTerminal) => {
      const res: PosHardwarePairingTokenResponse = await treasuryApi.createPosPairingToken(
        terminal.id
      );
      return { terminal, res };
    },
    onSuccess: ({ terminal, res }) => {
      setGeneratedToken({
        terminalCode: terminal.code,
        token: res.token,
        expiresAt: res.expiresAt,
      });
      setCopiedToken(false);
      toast.success(`Token de ativação gerado para ${terminal.code} (válido por 5 minutos).`);
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          'Não foi possível gerar o token de ativação.'
      );
    },
  });

  const revokeTerminalMutation = useMutation({
    mutationFn: (terminalId: string) => treasuryApi.revokePosTerminal(terminalId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings_pos_terminals'] });
      toast.success('Credenciais do terminal revogadas na cloud.');
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          'Não foi possível revogar o terminal.'
      );
    },
  });

  const handleDownloadBridge = async (release: BridgeRelease) => {
    setDownloadingPlatform(release.platform);
    try {
      const { blob, filename } = await backofficeApi.downloadBridgeRelease(release);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success(`Download iniciado: ${filename}`);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail ||
          'Não foi possível descarregar o agente local de impressão.'
      );
    } finally {
      setDownloadingPlatform(null);
    }
  };

  const handleSaveBridgeUrl = async () => {
    const saved = setBridgeUrl(bridgeUrlInput);
    setBridgeUrlInput(saved);
    toast.success(`Endereço do agente definido para ${saved}`);
    await refreshBridgeStatus();
  };

  const handleResetBridgeUrl = async () => {
    const saved = setBridgeUrl(DEFAULT_BRIDGE_URL);
    setBridgeUrlInput(saved);
    toast.success(`Endereço reposto para ${saved}`);
    await refreshBridgeStatus();
  };

  const handlePairBridgeCloud = async () => {
    if (!activeTenant?.id) {
      toast.error('Selecione uma empresa antes de emparelhar o agente local.');
      return;
    }
    const token = activationToken.trim();
    if (!token) {
      toast.error('Introduza o token de ativação gerado para o terminal.');
      return;
    }
    setBridgeBusy(true);
    setBridgeMessage(null);
    try {
      const result = await pairBridgeCloud(token, terminalLabel.trim() || 'POS 01');
      setActivationToken('');
      await refreshBridgeStatus();
      queryClient.invalidateQueries({ queryKey: ['settings_pos_terminals'] });
      toast.success(
        `Agente emparelhado com a cloud no terminal ${result.terminalId} (credencial v${result.credentialEpoch}).`
      );
    } catch (error: any) {
      const detail = error?.message || 'Não foi possível emparelhar o agente com a cloud.';
      await refreshBridgeStatus();
      setBridgeMessage(detail);
      toast.error(detail);
    } finally {
      setBridgeBusy(false);
    }
  };

  const handlePairBridgeLocal = async () => {
    if (!activeTenant?.id) {
      toast.error('Selecione uma empresa antes de emparelhar o agente local.');
      return;
    }
    if (!/^\d{6}$/.test(bridgeCode.trim())) {
      toast.error('Introduza o código de 6 dígitos apresentado no arranque do agente.');
      return;
    }
    setBridgeBusy(true);
    setBridgeMessage(null);
    try {
      await pairBridge(bridgeCode.trim(), activeTenant.id, terminalLabel.trim() || 'POS 01');
      setBridgeCode('');
      await refreshBridgeStatus();
      toast.success('Agente local emparelhado com esta empresa.');
    } catch (error: any) {
      const detail = error?.message || 'Não foi possível emparelhar o agente local.';
      setBridgeMessage(detail);
      toast.error(detail);
      await refreshBridgeStatus();
    } finally {
      setBridgeBusy(false);
    }
  };

  const handleRequestBridgeChallenge = async () => {
    setBridgeBusy(true);
    setBridgeMessage(null);
    try {
      await requestBridgeChallenge();
      await refreshBridgeStatus();
      toast.success('Novo código de 6 dígitos emitido no log do agente local.');
    } catch (error: any) {
      const detail = error?.message || 'Não foi possível emitir novo código.';
      setBridgeMessage(detail);
      toast.error(detail);
    } finally {
      setBridgeBusy(false);
    }
  };

  const handleRotateBridgeToken = async () => {
    if (!activeTenant?.id) return;
    setBridgeBusy(true);
    setBridgeMessage(null);
    try {
      await rotateBridgeToken(activeTenant.id);
      await refreshBridgeStatus();
      toast.success('Token local rotacionado. A sessão continua emparelhada.');
    } catch (error: any) {
      const detail = error?.message || 'Não foi possível rodar o token local.';
      setBridgeMessage(detail);
      toast.error(detail);
    } finally {
      setBridgeBusy(false);
    }
  };

  const handleRevokeBridgeToken = async () => {
    if (!activeTenant?.id) return;
    setBridgeBusy(true);
    setBridgeMessage(null);
    try {
      await revokeBridgeToken(activeTenant.id);
      await refreshBridgeStatus();
      toast.success('Credencial local revogada. Pode voltar a emparelhar com um novo token ou código.');
    } catch (error: any) {
      const detail = error?.message || 'Não foi possível revogar o token local.';
      setBridgeMessage(detail);
      toast.error(detail);
    } finally {
      setBridgeBusy(false);
    }
  };

  const copyGeneratedToken = async () => {
    if (!generatedToken) return;
    try {
      await navigator.clipboard.writeText(generatedToken.token);
      setCopiedToken(true);
      toast.success('Token de ativação copiado para a área de transferência.');
      window.setTimeout(() => setCopiedToken(false), 2500);
    } catch {
      toast.error('Não foi possível copiar automaticamente. Copie o texto manualmente.');
    }
  };

  const pairingMeta = getBridgePairingMeta();
  const isPaired = statusData?.paired === true;
  const isAwaitingCode = statusData?.awaitingCode === true;

  return (
    <div className="space-y-6">
      <GlassCard className="p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 shrink-0">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                1. Transferir Agente Local de Impressão &amp; Hardware POS
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Instale o executável <span className="font-mono">kudiba-hardware-bridge</span> no computador do balcão para impressão térmica direta (ESC/POS 80mm), abertura de gaveta e leitura de código de barras.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {loadingReleases ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                A verificar versões disponíveis...
              </span>
            ) : bridgeReleases.length === 0 ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60">
                <AlertCircle className="w-3.5 h-3.5" />
                Nenhum executável publicado neste servidor
              </span>
            ) : (
              bridgeReleases.map((release) => (
                <button
                  key={release.platform}
                  type="button"
                  disabled={downloadingPlatform === release.platform}
                  onClick={() => handleDownloadBridge(release)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-60"
                >
                  {downloadingPlatform === release.platform ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {release.platform === 'windows-x64' ? (
                    <Monitor className="w-4 h-4" />
                  ) : (
                    <Terminal className="w-4 h-4" />
                  )}
                  Baixar para {release.platform === 'windows-x64' ? 'Windows (x64)' : 'Linux (x64)'}{' '}
                  · v{release.version} · {(release.size_bytes / 1024 / 1024).toFixed(1)} MB
                </button>
              ))
            )}
          </div>
        </div>

        {bridgeReleases.length > 0 ? (
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            {bridgeReleases.map((release) => (
              <span key={release.platform} className="font-mono">
                {release.filename} · SHA-256: {release.sha256.slice(0, 16)}…
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Para publicar os instaladores neste servidor, execute{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px]">
              make bridge-release
            </code>{' '}
            e configure a variável{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px]">
              BRIDGE_RELEASE_DIR
            </code>{' '}
            no serviço de Backoffice. Sem o agente local, o POS continua a imprimir normalmente pelo diálogo do navegador.
          </p>
        )}
      </GlassCard>

      <GlassCard className="p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                2. Parâmetros de Ativação &amp; Emparelhamento deste Posto
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Configure o endereço local do agente e emparelhe este navegador com a impressora térmica do posto de venda.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg ${
                isPaired
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                  : isAwaitingCode
                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {isPaired ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              {statusLoading
                ? 'A verificar...'
                : isPaired
                  ? 'Emparelhado'
                  : isAwaitingCode
                    ? 'A aguardar ativação'
                    : 'Indisponível'}
            </span>
            <button
              type="button"
              onClick={() => void refreshBridgeStatus()}
              disabled={statusLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${statusLoading ? 'animate-spin' : ''}`} />
              Verificar
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase block mb-1">
              Endereço do Agente Local (URL)
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={bridgeUrlInput}
                onChange={(e) => setBridgeUrlInput(e.target.value)}
                placeholder={DEFAULT_BRIDGE_URL}
                className="input-field font-mono text-xs flex-1"
              />
              <button
                type="button"
                onClick={() => void handleSaveBridgeUrl()}
                className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer shrink-0"
              >
                Guardar
              </button>
              <button
                type="button"
                title="Repor endereço padrão"
                onClick={() => void handleResetBridgeUrl()}
                className="p-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Padrão: <span className="font-mono">{DEFAULT_BRIDGE_URL}</span>
            </p>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase block mb-1">
              Identificação deste Posto (Etiqueta)
            </label>
            <input
              type="text"
              value={terminalLabel}
              onChange={(e) => setTerminalLabel(e.target.value)}
              placeholder="Ex: POS Balcão Principal"
              className="input-field text-xs"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Usada para identificar este caixa durante o emparelhamento.
            </p>
          </div>
        </div>

        {statusData && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Modelo / Ligação</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {statusData.profile
                  ? `${statusData.profile.model} (${statusData.profile.connectionMode})`
                  : 'Padrão POS-80'}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Capacidades</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {[
                  statusData.capabilities?.printer && 'Impressora',
                  statusData.capabilities?.drawer && 'Gaveta',
                  statusData.capabilities?.scanner && 'Scanner',
                  statusData.capabilities?.qr && 'QR',
                ]
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Credencial / Seed</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                Época {statusData.credentialEpoch ?? 0}
                {statusData.seedVersion != null ? ` · Seed v${statusData.seedVersion}` : ''}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Emparelhado em</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {pairingMeta.pairedAt
                  ? new Date(pairingMeta.pairedAt).toLocaleString('pt-AO')
                  : 'Não registado'}
              </span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h4 className="text-xs font-bold uppercase text-slate-700 dark:text-slate-200">
                Ativação via Token Cloud (Produção)
              </h4>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Cole o token de ativação gerado na secção de Terminais POS abaixo. O token expira em 5 minutos e é de utilização única.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                autoComplete="off"
                value={activationToken}
                onChange={(e) => setActivationToken(e.target.value)}
                placeholder="Token de ativação (64 caracteres hex)"
                className="min-w-0 flex-1 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={bridgeBusy || isPaired}
                onClick={() => void handlePairBridgeCloud()}
                className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                Emparelhar com a cloud
              </button>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2">
              <Unlock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h4 className="text-xs font-bold uppercase text-slate-700 dark:text-slate-200">
                Emparelhamento Local (Código de 6 Dígitos — Desenvolvimento)
              </h4>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Introduza o código de 6 dígitos apresentado na consola ao arrancar o agente local (válido 5 minutos). Nunca o partilhe.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={bridgeCode}
                onChange={(e) => setBridgeCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                className="w-28 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold tracking-widest text-center text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={bridgeBusy || isPaired}
                onClick={() => void handlePairBridgeLocal()}
                className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                Emparelhar
              </button>
              {!isPaired && (
                <button
                  type="button"
                  disabled={bridgeBusy}
                  onClick={() => void handleRequestBridgeChallenge()}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  Novo código
                </button>
              )}
              {isPaired && (
                <>
                  <button
                    type="button"
                    disabled={bridgeBusy}
                    onClick={() => void handleRotateBridgeToken()}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    Rodar token
                  </button>
                  <button
                    type="button"
                    disabled={bridgeBusy}
                    onClick={() => void handleRevokeBridgeToken()}
                    className="px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 cursor-pointer"
                  >
                    Revogar
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {bridgeMessage && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{bridgeMessage}</span>
          </div>
        )}
      </GlassCard>

      <GlassCard className="p-6 space-y-5">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Terminal className="w-4 h-4 text-brand-600" />
            3. Terminais POS Registados &amp; Geração de Tokens de Ativação
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Registe cada posto de venda físico da empresa para emitir tokens de ativação cloud (válidos por 5 minutos) ou revogar acessos comprometidos.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newTerminalCode.trim()) return;
            createTerminalMutation.mutate();
          }}
          className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <div>
            <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase block mb-1">
              Código do Terminal *
            </label>
            <input
              type="text"
              required
              value={newTerminalCode}
              onChange={(e) => setNewTerminalCode(e.target.value.toUpperCase())}
              placeholder="Ex: POS-01"
              className="input-field font-mono font-bold text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase block mb-1">
              Descrição / Localização
            </label>
            <input
              type="text"
              value={newTerminalName}
              onChange={(e) => setNewTerminalName(e.target.value)}
              placeholder="Ex: Caixa Balcão Sede"
              className="input-field text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={!newTerminalCode.trim() || createTerminalMutation.isPending}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {createTerminalMutation.isPending ? 'A registar...' : 'Registar Terminal POS'}
          </button>
        </form>

        {generatedToken && (
          <div className="p-4 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-sky-900 dark:text-sky-200">
                Token de Ativação — {generatedToken.terminalCode} (expira às{' '}
                {new Date(generatedToken.expiresAt).toLocaleTimeString('pt-AO')})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyGeneratedToken()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 text-xs font-bold text-sky-700 dark:text-sky-300 cursor-pointer"
                >
                  {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedToken ? 'Copiado' : 'Copiar'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActivationToken(generatedToken.token);
                    setTerminalLabel(generatedToken.terminalCode);
                    toast.success('Token preenchido no formulário de emparelhamento acima.');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold cursor-pointer"
                >
                  Usar neste posto
                </button>
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-sky-200 dark:border-sky-900 font-mono text-xs break-all text-slate-900 dark:text-slate-100 select-all">
              {generatedToken.token}
            </div>
          </div>
        )}

        {terminalsError ? (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            Serviço de terminais POS (Tesouraria) indisponível neste momento. Pode continuar a utilizar o emparelhamento local acima.
          </div>
        ) : loadingTerminals ? (
          <div className="py-6 text-center text-xs text-slate-500">A carregar terminais...</div>
        ) : posTerminals.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">
            Nenhum terminal POS registado para esta empresa.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                  <th className="py-2 pr-4">Código</th>
                  <th className="py-2 pr-4">Nome</th>
                  <th className="py-2 pr-4">Estado</th>
                  <th className="py-2 pr-4">Época</th>
                  <th className="py-2 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {posTerminals.map((terminal) => (
                  <tr key={terminal.id}>
                    <td className="py-2.5 pr-4 font-mono font-bold text-slate-900 dark:text-white">
                      {terminal.code}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700 dark:text-slate-300">
                      {terminal.name}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          terminal.status === 'ACTIVE' || terminal.status === 'PAIRED'
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : terminal.status === 'REVOKED'
                              ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {terminal.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-500">
                      v{terminal.credentialEpoch}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={generateTokenMutation.isPending}
                          onClick={() => generateTokenMutation.mutate(terminal)}
                          className="px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          Gerar Token
                        </button>
                        <button
                          type="button"
                          disabled={revokeTerminalMutation.isPending}
                          onClick={() => revokeTerminalMutation.mutate(terminal.id)}
                          className="px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          Revogar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
};
