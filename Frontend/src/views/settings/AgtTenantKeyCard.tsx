import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Key,
  ShieldCheck,
  Upload,
  Trash2,
  Copy,
  Check,
  RefreshCw,
  Lock,
  AlertTriangle,
  FileCheck2,
  Calendar,
  Info,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { ElectronicInvoicingMode, invoicingApi } from '../../api/invoicing';
import { toast } from '../../stores/toastStore';

function formatIsoDateForInput(iso?: string | null): string {
  if (!iso) return '';
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso);
  return match ? match[1] : '';
}

export const AgtTenantKeyCard: React.FC = () => {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [privateKeyInput, setPrivateKeyInput] = useState('');
  const [keyVersion, setKeyVersion] = useState('1');
  const [copiedPublicKey, setCopiedPublicKey] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [selectedMode, setSelectedMode] = useState<ElectronicInvoicingMode>('SAFT_ONLY');
  const [adhesionDateInput, setAdhesionDateInput] = useState('');

  const keyQuery = useQuery({
    queryKey: ['fiscal', 'agt', 'tenant-key'],
    queryFn: () => invoicingApi.getAgtTenantKey(),
  });

  const statusQuery = useQuery({
    queryKey: ['fiscal', 'agt', 'status'],
    queryFn: () => invoicingApi.getAgtStatus(),
  });

  const modeQuery = useQuery({
    queryKey: ['fiscal', 'agt', 'mode'],
    queryFn: () => invoicingApi.getAgtMode(),
  });

  useEffect(() => {
    if (modeQuery.data) {
      setSelectedMode(modeQuery.data.electronicInvoicingMode);
      setAdhesionDateInput(formatIsoDateForInput(modeQuery.data.feAdhesionDate));
    }
  }, [modeQuery.data]);

  const modeMutation = useMutation({
    mutationFn: () =>
      invoicingApi.updateAgtMode({
        electronicInvoicingMode: selectedMode,
        feAdhesionDate:
          selectedMode === 'FE_ENABLED'
            ? adhesionDateInput.trim() || new Date().toISOString().slice(0, 10)
            : adhesionDateInput.trim() || null,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['fiscal', 'agt'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal', 'tenant'] });
      if (updated.feEnabled) {
        toast.success(
          'Faturação Eletrónica (AGT) ativada. Recomendamos abrir uma nova série fiscal dedicada à FE a partir da data de adesão.'
        );
      } else {
        toast.success('Empresa configurada em Regime Tradicional (SAF-T AO).');
      }
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Falha ao atualizar regime de faturação da empresa.';
      toast.error(msg);
    },
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      invoicingApi.saveAgtTenantKey({
        privateKeyPem: privateKeyInput.trim(),
        keyVersion: keyVersion.trim() || '1',
      }),
    onSuccess: () => {
      setPrivateKeyInput('');
      setConfirmingDelete(false);
      queryClient.invalidateQueries({ queryKey: ['fiscal', 'agt'] });
      toast.success('Chave privada AGT do contribuinte validada e guardada cifrada.');
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Falha ao importar chave privada AGT.';
      toast.error(msg);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => invoicingApi.deleteAgtTenantKey(),
    onSuccess: () => {
      setConfirmingDelete(false);
      queryClient.invalidateQueries({ queryKey: ['fiscal', 'agt'] });
      toast.success('Chave privada AGT removida desta organização.');
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Falha ao remover chave privada AGT.';
      toast.error(msg);
    },
  });

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setPrivateKeyInput(content.trim());
      toast.info(`Ficheiro "${file.name}" carregado. Clique em Guardar Chave para validar e cifrar.`);
    } catch {
      toast.error('Não foi possível ler o ficheiro selecionado.');
    } finally {
      event.target.value = '';
    }
  };

  const handleCopyPublicKey = async () => {
    const pem = keyQuery.data?.publicKeyPem;
    if (!pem) return;
    try {
      await navigator.clipboard.writeText(pem);
      setCopiedPublicKey(true);
      setTimeout(() => setCopiedPublicKey(false), 2000);
    } catch {
      toast.error('Não foi possível copiar a chave pública.');
    }
  };

  const keyMeta = keyQuery.data;
  const agtStatus = statusQuery.data;
  const modeConfig = modeQuery.data;
  const queue = agtStatus?.queueSummary;
  const agtBasicAuthAvailable = Boolean(
    modeConfig?.agtBasicAuthConfigured ?? agtStatus?.agtBasicAuthConfigured
  );
  const isFeActive = agtBasicAuthAvailable && (modeConfig?.feEnabled ?? agtStatus?.feEnabled ?? false);
  const canEnableFe = agtBasicAuthAvailable && Boolean(keyMeta?.configured);

  return (
    <div className="space-y-6">
      <GlassCard className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 gap-2">
          <div className="flex items-center gap-2.5">
            <FileCheck2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Regime de Faturação da Empresa (SAF-T AO vs. Faturação Eletrónica AGT)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Selecione se esta organização já aderiu à Faturação Eletrónica (DP n.º 71/25) ou se opera no regime tradicional com exportação SAF-T (AO).
              </p>
            </div>
          </div>
          {isFeActive ? (
            <StatusBadge status="ok" label="Faturação Eletrónica Ativa" />
          ) : (
            <StatusBadge status="acompanhar" label="Regime SAF-T (AO)" />
          )}
        </div>

        {!agtBasicAuthAvailable && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>
              Enquanto os dados de acesso (<strong>Basic Auth</strong>) da AGT não estiverem disponíveis no servidor, todos os clientes permanecem automaticamente no modelo <strong>SAF-T (AO)</strong>.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => setSelectedMode('SAFT_ONLY')}
            className={`text-left p-4 rounded-xl border-2 transition-all space-y-1.5 ${
              selectedMode === 'SAFT_ONLY' || !agtBasicAuthAvailable
                ? 'border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/20'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                Regime Tradicional — SAF-T (AO)
              </span>
              {(selectedMode === 'SAFT_ONLY' || !agtBasicAuthAvailable) && (
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                  Selecionado
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Para empresas que ainda não aderiram à Faturação Eletrónica. Mantém emissão local certificada com encadeamento RSA e exportação mensal SAF-T XML, sem bloqueios de contingência da API de FE.
            </p>
          </button>

          <button
            type="button"
            disabled={!agtBasicAuthAvailable}
            onClick={() => agtBasicAuthAvailable && setSelectedMode('FE_ENABLED')}
            className={`text-left p-4 rounded-xl border-2 transition-all space-y-1.5 ${
              !agtBasicAuthAvailable
                ? 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/40 opacity-60 cursor-not-allowed'
                : selectedMode === 'FE_ENABLED'
                  ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/20'
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                Faturação Eletrónica — AGT (DP 71/25)
              </span>
              {agtBasicAuthAvailable && selectedMode === 'FE_ENABLED' ? (
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-blue-600 text-white">
                  Selecionado
                </span>
              ) : !agtBasicAuthAvailable ? (
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                  Indisponível
                </span>
              ) : null}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Para empresas já aderentes no Portal do Contribuinte da AGT. Ativa envio em lotes (<code className="font-mono">registarFactura</code>), consulta <code className="font-mono">obterEstado</code> e fila de contingência com a chave privada do contribuinte.
            </p>
          </button>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
          {agtBasicAuthAvailable && selectedMode === 'FE_ENABLED' ? (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-600" />
                Data de Adesão à Faturação Eletrónica (data de corte)
              </label>
              <input
                type="date"
                value={adhesionDateInput}
                onChange={(e) => setAdhesionDateInput(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Faturas anteriores a esta data permanecem no regime SAF-T (AO) e não entram na fila FE.
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Info className="w-4 h-4 text-emerald-600 shrink-0" />
              {agtBasicAuthAvailable
                ? 'Pode migrar para Faturação Eletrónica a qualquer momento após importar a chave privada abaixo.'
                : 'A migração para Faturação Eletrónica será desbloqueada assim que o Basic Auth da AGT estiver configurado.'}
            </p>
          )}

          <button
            type="button"
            disabled={
              modeMutation.isPending ||
              !agtBasicAuthAvailable ||
              (selectedMode === 'FE_ENABLED' && !canEnableFe)
            }
            onClick={() => modeMutation.mutate()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            {modeMutation.isPending ? 'A guardar regime...' : 'Guardar Regime de Faturação'}
          </button>
        </div>

        {agtBasicAuthAvailable && selectedMode === 'FE_ENABLED' && !canEnableFe && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Para ativar a Faturação Eletrónica, importe primeiro a chave privada RSA-2048 do contribuinte (obtida no Portal da AGT) no cartão abaixo.
            </span>
          </div>
        )}
      </GlassCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <GlassCard className="p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 gap-2">
          <div className="flex items-center gap-2.5">
            <Key className="w-5 h-5 text-emerald-600 shrink-0" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Chave Privada AGT do Contribuinte (JWS RS256)
            </h3>
          </div>
          {keyMeta?.configured ? (
            <StatusBadge status="ok" label="Configurada & Cifrada" />
          ) : (
            <StatusBadge status="medio" label="Por Configurar" />
          )}
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          Cada empresa (NIF) utiliza a sua chave privada RSA-2048 atribuída pela AGT no{' '}
          <strong>Portal / Quiosque do Contribuinte</strong> (<em>Faturação Eletrónica → Detalhes da Adesão</em>)
          para assinar <code className="font-mono">jwsDocumentSignature</code> e{' '}
          <code className="font-mono">obterEstado</code> em JWS RS256.
        </p>

        {keyMeta?.configured && (
          <div className="space-y-3 font-mono text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 block text-[11px] font-sans">Versão / Algoritmo</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  v{keyMeta.keyVersion || '1'} • JWS RS256
                </span>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 block text-[11px] font-sans">Última Atualização</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {keyMeta.updatedAt
                    ? new Date(keyMeta.updatedAt).toLocaleString('pt-AO')
                    : '—'}
                </span>
              </div>
            </div>

            {keyMeta.keyFingerprintSha256 && (
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300">
                <span className="font-sans font-bold block text-slate-900 dark:text-white mb-1">
                  Fingerprint SHA-256 (Chave Pública)
                </span>
                <p className="break-all text-[11px]">{keyMeta.keyFingerprintSha256}</p>
              </div>
            )}

            {keyMeta.publicKeyPem && (
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-sans font-bold text-slate-900 dark:text-white">
                    Chave Pública Derivada (PEM)
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyPublicKey}
                    className="font-sans inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    {copiedPublicKey ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copiada
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar
                      </>
                    )}
                  </button>
                </div>
                <pre className="whitespace-pre-wrap break-all text-[10px] max-h-24 overflow-y-auto text-slate-600 dark:text-slate-400">
                  {keyMeta.publicKeyPem}
                </pre>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 font-sans">
              {!confirmingDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-rose-200 dark:border-rose-900"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remover Chave
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-rose-600 font-semibold">Confirmar remoção?</span>
                  <button
                    type="button"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate()}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    {deleteMutation.isPending ? 'A remover...' : 'Sim, Remover'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(false)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!privateKeyInput.trim()) {
              toast.error('Cole ou carregue a chave privada RSA obtida no Portal da AGT.');
              return;
            }
            saveMutation.mutate();
          }}
          className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800"
        >
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {keyMeta?.configured
                ? 'Substituir Chave Privada do Contribuinte'
                : 'Importar Chave Privada do Contribuinte'}
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pem,.key,.txt"
              onChange={handleFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Upload className="w-3.5 h-3.5" />
              Carregar .pem
            </button>
          </div>

          <textarea
            value={privateKeyInput}
            onChange={(e) => setPrivateKeyInput(e.target.value)}
            rows={4}
            placeholder="-----BEGIN PRIVATE KEY-----&#10;... ou cole o conteúdo Base64 copiado do Quiosque da AGT"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            autoComplete="off"
            spellCheck={false}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-600 dark:text-slate-300 font-semibold">
                Versão:
              </label>
              <input
                type="text"
                value={keyVersion}
                onChange={(e) => setKeyVersion(e.target.value)}
                className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-mono text-slate-800 dark:text-slate-200"
              />
            </div>

            <button
              type="submit"
              disabled={saveMutation.isPending || !privateKeyInput.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Lock className="w-3.5 h-3.5" />
              {saveMutation.isPending ? 'A validar e cifrar...' : 'Guardar Chave Cifrada'}
            </button>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            Encriptada em repouso com AES-256-GCM vinculada ao tenant. A chave privada nunca volta a ser exibida.
          </p>
        </form>
      </GlassCard>

      <GlassCard className="p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 gap-2">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Canal AGT &amp; Contingência (DP 71/25)
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {!isFeActive ? (
              <StatusBadge status="acompanhar" label="Modo SAF-T (AO)" />
            ) : agtStatus?.contingencyActive ? (
              <StatusBadge status="medio" label="Contingência Ativa" />
            ) : agtStatus?.credentialsConfigured ? (
              <StatusBadge status="ok" label="Pronto para Submissão" />
            ) : (
              <StatusBadge status="critico" label="Credenciais em Falta" />
            )}
            <button
              type="button"
              onClick={() => statusQuery.refetch()}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white"
              title="Atualizar estado AGT"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${statusQuery.isFetching ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          A chave do <strong>produtor de software</strong> (<code className="font-mono">jwsSoftwareSignature</code>)
          é gerida centralmente no servidor do Kudiba ERP. Quando o webservice da AGT fica indisponível, os lotes
          entram automaticamente na fila de contingência persistida com reenvio exponencial.
        </p>

        <div className="p-4 rounded-xl bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900 text-xs space-y-2.5">
          <div className="flex justify-between gap-2">
            <span className="text-slate-600 dark:text-slate-300 font-semibold">Endpoint AGT:</span>
            <span className="font-mono text-[11px] font-bold text-slate-900 dark:text-white truncate max-w-[260px]">
              {agtStatus?.endpoint || '—'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-600 dark:text-slate-300 font-semibold">
              Credenciais do Software (Basic Auth):
            </span>
            <span
              className={`font-bold ${
                agtStatus?.credentialsConfigured ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {agtStatus?.credentialsConfigured ? 'Configuradas' : 'Não Configuradas'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-600 dark:text-slate-300 font-semibold">
              Chave do Contribuinte (Tenant):
            </span>
            <span
              className={`font-bold ${
                agtStatus?.tenantKeyConfigured ? 'text-emerald-600' : 'text-amber-600'
              }`}
            >
              {agtStatus?.tenantKeyConfigured ? 'Configurada' : 'Em Fallback / Por Configurar'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-600 dark:text-slate-300 font-semibold">
              Última Submissão Aceite:
            </span>
            <span className="font-mono font-bold text-slate-900 dark:text-white">
              {queue?.lastSuccessfulSyncAt
                ? new Date(queue.lastSuccessfulSyncAt).toLocaleString('pt-AO')
                : 'Nenhuma ainda'}
            </span>
          </div>
        </div>

        {queue && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
            <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Em Curso</span>
              <span className="text-base font-extrabold text-sky-600">{queue.processingCount}</span>
            </div>
            <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Contingência</span>
              <span className="text-base font-extrabold text-amber-600">
                {queue.contingencyQueuedCount}
              </span>
            </div>
            <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Validadas</span>
              <span className="text-base font-extrabold text-emerald-600">
                {queue.validatedCount}
              </span>
            </div>
            <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Rejeitadas</span>
              <span className="text-base font-extrabold text-rose-600">{queue.rejectedCount}</span>
            </div>
          </div>
        )}

        {isFeActive && !agtStatus?.credentialsConfigured && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Configure <code className="font-mono">AGT_USERNAME</code> e{' '}
              <code className="font-mono">AGT_PASSWORD</code> no servidor de faturação para ativar o
              envio direto à plataforma da AGT.
            </span>
          </div>
        )}

        {!isFeActive && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-2">
            <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              Com o modo <strong>SAF-T (AO)</strong> ativo, a emissão local de faturas não depende da plataforma de Faturação Eletrónica da AGT e nunca sofre bloqueio de contingência FE.
            </span>
          </div>
        )}
      </GlassCard>
      </div>
    </div>
  );
};
