import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import {
  authApi,
  MfaSetupResponse,
  MfaStatusResponse,
  TenantMember,
} from '../../api/auth';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';

export const SecurityAndPrivacyTab: React.FC = () => {
  const { user, activeTenant } = useAuthStore();

  const [mfaStatus, setMfaStatus] = useState<MfaStatusResponse | null>(null);
  const [loadingMfa, setLoadingMfa] = useState(true);
  const [setupData, setSetupData] = useState<MfaSetupResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [confirmCode, setConfirmCode] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableUseRecovery, setDisableUseRecovery] = useState(false);

  const [members, setMembers] = useState<TenantMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [anonymizeTarget, setAnonymizeTarget] = useState<TenantMember | null>(null);
  const [anonymizeReason, setAnonymizeReason] = useState('Pedido do titular (Lei n.º 22/11 — APD)');

  const roles = (user?.roles?.length ? user.roles : activeTenant?.roles) ?? [];
  const permissions = (user?.permissions?.length ? user.permissions : activeTenant?.permissions) ?? [];
  const canManagePrivacy =
    Boolean(user?.is_superadmin) ||
    roles.some((r) => ['ADMIN', 'SYSADMIN', 'SUPER_ADMIN'].includes(r.toUpperCase())) ||
    permissions.includes('users:manage');

  const loadMfaStatus = async () => {
    setLoadingMfa(true);
    try {
      const status = await authApi.getMfaStatus();
      setMfaStatus(status);
    } catch {
      toast.error('Não foi possível consultar o estado 2FA.');
    } finally {
      setLoadingMfa(false);
    }
  };

  const loadMembers = async () => {
    if (!canManagePrivacy) return;
    setLoadingMembers(true);
    try {
      const list = await authApi.listMembers();
      setMembers(list);
    } catch {
      setMembers([]);
    } finally {
      setLoadingMembers(false);
    }
  };

  useEffect(() => {
    void loadMfaStatus();
    void loadMembers();
  }, [canManagePrivacy]);

  const handleStartMfaSetup = async () => {
    setBusyAction('setup');
    try {
      const data = await authApi.setupMfa();
      const qr = await QRCode.toDataURL(data.otpauth_uri, { width: 220, margin: 1 });
      setSetupData(data);
      setQrDataUrl(qr);
      setConfirmCode('');
    } catch (err: unknown) {
      const detail =
        err && typeof err === 'object' && 'response' in err
          ? (err as { response?: { data?: { detail?: string } } }).response?.data?.detail
          : undefined;
      toast.error(detail || 'Falha ao iniciar a configuração 2FA.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmMfa = async (event: React.FormEvent) => {
    event.preventDefault();
    if (confirmCode.trim().length !== 6) return;
    setBusyAction('confirm');
    try {
      const updated = await authApi.confirmMfa(confirmCode.trim());
      setMfaStatus(updated);
      setSetupData(null);
      setQrDataUrl(null);
      setConfirmCode('');
      toast.success('Autenticação de dois factores (2FA) activada com sucesso.');
    } catch (err: unknown) {
      const detail =
        err && typeof err === 'object' && 'response' in err
          ? (err as { response?: { data?: { detail?: string } } }).response?.data?.detail
          : undefined;
      toast.error(detail || 'Código TOTP inválido. Verifique a hora do dispositivo.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisableMfa = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!disablePassword || !disableCode.trim()) return;
    setBusyAction('disable');
    try {
      await authApi.disableMfa({
        current_password: disablePassword,
        totp_code: disableUseRecovery ? undefined : disableCode.trim(),
        recovery_code: disableUseRecovery ? disableCode.trim() : undefined,
      });
      setDisablePassword('');
      setDisableCode('');
      await loadMfaStatus();
      toast.success('Autenticação 2FA desactivada.');
    } catch (err: unknown) {
      const detail =
        err && typeof err === 'object' && 'response' in err
          ? (err as { response?: { data?: { detail?: string } } }).response?.data?.detail
          : undefined;
      toast.error(detail || 'Não foi possível desactivar o 2FA. Verifique a password e o código.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadRecoveryCodes = () => {
    if (!setupData) return;
    const text = [
      'KUDIBA ERP — CÓDIGOS DE RECUPERAÇÃO 2FA (USO ÚNICO)',
      `Utilizador: ${user?.email || ''}`,
      `Gerado em: ${new Date().toISOString()}`,
      '',
      ...setupData.recovery_codes,
      '',
      'Guarde estes códigos em local seguro offline. Cada código só pode ser usado uma vez.',
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kudiba-codigos-recuperacao-2fa.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportMyData = async () => {
    setBusyAction('export');
    try {
      const payload = await authApi.exportMyPrivacyData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `kudiba-dados-pessoais-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success('Exportação de dados pessoais concluída (Lei n.º 22/11).');
    } catch {
      toast.error('Erro ao exportar os dados pessoais.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAnonymizeConfirm = async () => {
    if (!anonymizeTarget) return;
    setBusyAction('anonymize');
    try {
      await authApi.anonymizeUser(anonymizeTarget.user_id, anonymizeReason.trim());
      toast.success(`Utilizador ${anonymizeTarget.full_name} anonimizado preservando a trilha fiscal AGT.`);
      setAnonymizeTarget(null);
      await loadMembers();
    } catch (err: unknown) {
      const detail =
        err && typeof err === 'object' && 'response' in err
          ? (err as { response?: { data?: { detail?: string } } }).response?.data?.detail
          : undefined;
      toast.error(detail || 'Não foi possível anonimizar o utilizador.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <GlassCard className="p-6 space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Autenticação de Dois Factores (2FA / TOTP)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Compatível com Google Authenticator, Microsoft Authenticator ou Authy (RFC 6238).
                </p>
              </div>
            </div>
            {loadingMfa ? (
              <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
            ) : (
              <StatusBadge
                status={mfaStatus?.mfa_enabled ? 'ok' : 'medio'}
                label={mfaStatus?.mfa_enabled ? '2FA Activo' : '2FA Desactivo'}
                size="small"
              />
            )}
          </div>

          {!loadingMfa && !mfaStatus?.mfa_enabled && !setupData && (
            <div className="space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Proteja contas de administração, facturação e tesouraria exigindo um código dinâmico de 6 dígitos
                em cada início de sessão. A sessão usa cookies <code>HttpOnly; SameSite=Strict</code>.
              </p>
              <button
                type="button"
                onClick={handleStartMfaSetup}
                disabled={busyAction === 'setup'}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {busyAction === 'setup' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                Configurar 2FA com QR Code
              </button>
            </div>
          )}

          {setupData && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-4 items-center rounded-xl border border-slate-200 dark:border-slate-700 p-4 bg-slate-50/70 dark:bg-slate-800/40">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt="QR Code 2FA TOTP"
                    className="w-44 h-44 rounded-lg border border-slate-200 bg-white p-2 shrink-0"
                  />
                )}
                <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 flex-1">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    1. Leia o QR Code na sua app autenticadora
                  </p>
                  <p>Ou introduza manualmente a chave secreta Base32:</p>
                  <div className="flex items-center gap-2">
                    <code className="px-2.5 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-900 font-mono text-xs break-all">
                      {setupData.secret}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(setupData.secret);
                        toast.success('Chave copiada.');
                      }}
                      className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Copiar chave secreta"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                    2. Guarde os 8 códigos de recuperação (uso único)
                  </span>
                  <button
                    type="button"
                    onClick={handleDownloadRecoveryCodes}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200 underline"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descarregar .txt
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {setupData.recovery_codes.map((code) => (
                    <code
                      key={code}
                      className="text-center py-1 px-2 rounded bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-800 font-mono text-xs"
                    >
                      {code}
                    </code>
                  ))}
                </div>
              </div>

              <form onSubmit={handleConfirmMfa} className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    3. Introduza o código de 6 dígitos para confirmar
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={confirmCode}
                    onChange={(e) => setConfirmCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    required
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 font-mono text-center tracking-[0.25em]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyAction === 'confirm' || confirmCode.length !== 6}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {busyAction === 'confirm' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  Activar 2FA
                </button>
              </form>
            </div>
          )}

          {!loadingMfa && mfaStatus?.mfa_enabled && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                <p className="font-semibold">Protecção 2FA activa nesta conta.</p>
                {mfaStatus.mfa_verified_at && (
                  <p>Activada em: {new Date(mfaStatus.mfa_verified_at).toLocaleString('pt-AO')}</p>
                )}
                <p>Códigos de recuperação restantes: {mfaStatus.recovery_codes_remaining}</p>
              </div>

              <form onSubmit={handleDisableMfa} className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Desactivar 2FA
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDisableUseRecovery((prev) => !prev);
                      setDisableCode('');
                    }}
                    className="text-xs text-blue-600 dark:text-blue-400 underline"
                  >
                    {disableUseRecovery ? 'Usar código TOTP' : 'Usar código de recuperação'}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="password"
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    placeholder="Palavra-passe actual"
                    required
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    value={disableCode}
                    onChange={(e) =>
                      setDisableCode(
                        disableUseRecovery
                          ? e.target.value
                          : e.target.value.replace(/\D/g, '').slice(0, 6)
                      )
                    }
                    placeholder={disableUseRecovery ? 'Código XXXX-XXXX' : 'Código 6 dígitos'}
                    required
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyAction === 'disable'}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100"
                >
                  {busyAction === 'disable' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  Confirmar desactivação do 2FA
                </button>
              </form>
            </div>
          )}
        </GlassCard>

        <GlassCard className="p-6 space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Protecção de Dados (Lei n.º 22/11 — APD)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Direitos ARCO harmonizados com a guarda fiscal de 5 anos (Dec. Pres. n.º 71/25 — AGT).
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
            <p>
              Pode descarregar em formato portátil JSON todos os dados pessoais associados à sua conta
              (identificação, organizações, papéis e estado de segurança), sem exposição de segredos criptográficos.
            </p>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 text-xs text-slate-600 dark:text-slate-300">
              <strong>Nota Fiscal AGT:</strong> documentos fiscais emitidos, assinaturas RSA encadeadas e trilhas de
              auditoria ligadas ao UUID permanecem imutáveis durante <strong>5 anos</strong> por obrigação legal.
            </div>
            <button
              type="button"
              onClick={handleExportMyData}
              disabled={busyAction === 'export'}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {busyAction === 'export' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              Exportar os Meus Dados (JSON)
            </button>
          </div>
        </GlassCard>
      </div>

      {canManagePrivacy && (
        <GlassCard className="p-6 space-y-4">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Anonimização de Titulares (Administração — Lei n.º 22/11)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Remove nome, email, telefone e segredos 2FA de utilizadores desligados, revoga todas as sessões e preserva o UUID para auditoria fiscal AGT.
            </p>
          </div>

          {loadingMembers ? (
            <div className="py-6 text-center text-sm text-slate-500">A carregar utilizadores...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                    <th className="py-2 pr-4">Utilizador</th>
                    <th className="py-2 pr-4">Email</th>
                    <th className="py-2 pr-4">Estado</th>
                    <th className="py-2 text-right">Acção</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {members
                    .filter((m) => m.user_id !== user?.id)
                    .map((member) => {
                      const alreadyAnon = member.email.endsWith('@anonymized.kudiba.local');
                      return (
                        <tr key={member.user_id}>
                          <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-white">
                            {member.full_name}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                            {member.email}
                          </td>
                          <td className="py-2.5 pr-4">
                            <StatusBadge
                              status={alreadyAnon ? 'acompanhar' : member.status === 'ACTIVE' ? 'ok' : 'medio'}
                              label={alreadyAnon ? 'Anonimizado' : member.status}
                              size="small"
                            />
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              disabled={alreadyAnon}
                              onClick={() => setAnonymizeTarget(member)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-800/70 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40"
                            >
                              <UserX className="w-3.5 h-3.5" />
                              Anonimizar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  {members.filter((m) => m.user_id !== user?.id).length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-xs text-slate-500">
                        Não existem outros membros elegíveis nesta organização.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      )}

      {anonymizeTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800">
            <h4 className="text-base font-bold text-slate-900 dark:text-white">
              Confirmar Anonimização Irreversível
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Vai anonimizar <strong>{anonymizeTarget.full_name}</strong> ({anonymizeTarget.email}). As sessões
              activas serão revogadas e os dados pessoais removidos, mantendo o UUID para conformidade fiscal AGT (5 anos).
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Motivo / Referência do Pedido
              </label>
              <input
                type="text"
                value={anonymizeReason}
                onChange={(e) => setAnonymizeReason(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAnonymizeTarget(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyAction === 'anonymize' || anonymizeReason.trim().length < 3}
                onClick={handleAnonymizeConfirm}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {busyAction === 'anonymize' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirmar Anonimização
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
