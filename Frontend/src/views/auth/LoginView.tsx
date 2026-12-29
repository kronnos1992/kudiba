import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  Timer,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { authApi } from '../../api/auth';
import { StatusBadge } from '../../components/common/StatusBadge';
import { TermsAndPoliciesModal } from '../../components/legal/TermsAndPoliciesModal';

const formatCountdown = (totalSeconds: number): string => {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

export interface LoginViewProps {
  onBackToLanding?: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ onBackToLanding }) => {
  const { setSession } = useAuthStore();
  const { themeMode, toggleTheme } = useUiStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [mfaStepRequired, setMfaStepRequired] = useState(false);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockSeconds, setLockSeconds] = useState<number | null>(null);
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<
    'terms' | 'privacy' | 'data_processing' | 'subscription' | 'fiscal'
  >('terms');

  useEffect(() => {
    if (lockSeconds === null) return;
    if (lockSeconds <= 0) {
      setLockSeconds(null);
      setError(null);
      return;
    }
    const timer = setTimeout(() => setLockSeconds((value) => (value === null ? null : value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [lockSeconds]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (lockSeconds !== null && lockSeconds > 0) return;
    setError(null);
    setLockSeconds(null);
    setLoading(true);

    try {
      const response = await authApi.login({
        email,
        password,
        totp_code: mfaStepRequired && !useRecoveryCode && totpCode.trim() ? totpCode.trim() : undefined,
        recovery_code: mfaStepRequired && useRecoveryCode && recoveryCode.trim() ? recoveryCode.trim() : undefined,
      });
      setSession(response);
    } catch (err: unknown) {
      const data =
        err && typeof err === 'object' && 'response' in err
          ? (err as {
              response?: {
                status?: number;
                data?: { detail?: string; code?: string; retry_after_seconds?: number };
              };
            }).response
          : undefined;
      const errorMsg = data?.data?.detail;

      if (data?.data?.code === 'MFA_REQUIRED') {
        setMfaStepRequired(true);
        setError('Introduza o código de 6 dígitos da sua aplicação autenticadora (2FA).');
      } else if (data?.status === 423 && data?.data?.code === 'ACCOUNT_LOCKED') {
        const seconds =
          typeof data.data.retry_after_seconds === 'number' && data.data.retry_after_seconds > 0
            ? data.data.retry_after_seconds
            : 15 * 60;
        setError(
          `Conta temporariamente bloqueada por excesso de tentativas falhadas. Tente novamente em ${formatCountdown(seconds)}.`
        );
        setLockSeconds(seconds);
      } else {
        const message =
          errorMsg ||
          (err instanceof Error && err.message === 'Network Error'
            ? 'Não foi possível contactar o servidor de autenticação. Verifique a ligação e tente novamente.'
            : 'Credenciais inválidas. Verifique o email e a palavra-passe.');
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-dvh bg-[#f3f6f3] p-0 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100 sm:p-4 lg:p-8">
      <div className="mx-auto flex min-h-dvh max-w-[1440px] overflow-hidden bg-white shadow-xl shadow-slate-900/5 dark:bg-slate-900 sm:min-h-[min(900px,calc(100dvh-2rem))] sm:rounded-[28px] lg:h-[calc(100dvh-4rem)] lg:min-h-0">
        <section className="relative hidden w-[52%] min-h-0 flex-col justify-between overflow-y-auto overflow-x-hidden bg-[#073b2c] p-10 text-white lg:flex xl:p-14">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_15%_15%,rgba(52,211,153,0.22),transparent_38%),radial-gradient(ellipse_at_85%_90%,rgba(20,184,166,0.2),transparent_35%)]" />
          <div
            className="absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)',
              backgroundSize: '24px 24px',
            }}
          />

          <div className="relative z-10">
            {onBackToLanding ? (
              <button
                type="button"
                onClick={onBackToLanding}
                title="Voltar ao site oficial"
                className="group flex items-center gap-3 rounded-2xl text-left transition hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-emerald-300/60"
              >
                <img
                  src="/favicon.svg"
                  alt="Kudiba"
                  className="h-12 w-12 rounded-2xl shadow-lg shadow-black/10"
                />
                <div>
                  <span className="text-2xl font-extrabold tracking-tight">KudibaERP</span>
                  <p className="mt-0.5 text-xs text-emerald-100/70">Gestão simples. Negócios em movimento.</p>
                </div>
              </button>
            ) : (
              <div className="flex items-center gap-3">
                <img
                  src="/favicon.svg"
                  alt="Kudiba"
                  className="h-12 w-12 rounded-2xl shadow-lg shadow-black/10"
                />
                <div>
                  <span className="text-2xl font-extrabold tracking-tight">KudibaERP</span>
                  <p className="mt-0.5 text-xs text-emerald-100/70">Gestão simples. Negócios em movimento.</p>
                </div>
              </div>
            )}

            <div className="mt-20 max-w-xl xl:mt-24">
              <h1 className="text-4xl font-semibold leading-[1.15] tracking-tight xl:text-[52px]">
                Gestão empresarial
                <span className="text-emerald-300"> integrada num só lugar.</span>
              </h1>
              <p className="mt-5 text-base font-medium leading-7 text-emerald-50/85">
                Faturação • Contabilidade • Inventário • RH • POS
              </p>
              <p className="mt-3 text-lg font-semibold text-emerald-300">
                Simplifique. Controle. Cresça.
              </p>
            </div>
          </div>

          <footer className="relative z-10 mt-12 border-t border-white/15 pt-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-50/75">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                Serviço disponível
              </span>
              <button
                type="button"
                onClick={() => {
                  setLegalModalTab('fiscal');
                  setIsLegalModalOpen(true);
                }}
                className="transition-opacity hover:opacity-80"
              >
                <StatusBadge status="ok" label="FE/528/AGT/2026" size="small" />
              </button>
            </div>
            <nav
              aria-label="Informação legal"
              className="flex flex-wrap gap-x-3 gap-y-2 text-[11px] text-emerald-50/60"
            >
              {(
                [
                  ['terms', 'Termos de Uso'],
                  ['privacy', 'Privacidade (Lei 22/11)'],
                  ['data_processing', 'Tratamento de Dados'],
                  ['subscription', 'Contrato de Subscrição'],
                ] as const
              ).map(([tab, label], index) => (
                <React.Fragment key={tab}>
                  {index > 0 && <span aria-hidden="true">·</span>}
                  <button
                    type="button"
                    onClick={() => {
                      setLegalModalTab(tab);
                      setIsLegalModalOpen(true);
                    }}
                    className="underline underline-offset-2 transition-colors hover:text-white"
                  >
                    {label}
                  </button>
                </React.Fragment>
              ))}
            </nav>
          </footer>
        </section>

        <section className="flex min-h-dvh w-full flex-col overflow-y-auto px-6 py-6 dark:bg-slate-900 sm:min-h-0 sm:px-10 lg:w-[48%] lg:px-12 xl:px-20">
          <header className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {onBackToLanding && (
                <button
                  type="button"
                  onClick={onBackToLanding}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-emerald-300 hover:bg-slate-50 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-600 dark:hover:bg-slate-700 dark:hover:text-emerald-300"
                  title="Voltar ao site oficial"
                >
                  <ArrowLeft className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Voltar ao site</span>
                </button>
              )}
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Acesso seguro
              </div>
            </div>
            <button
              onClick={toggleTheme}
              type="button"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              title="Alternar modo escuro / claro"
              aria-label="Alternar modo escuro / claro"
            >
              {themeMode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </header>

          <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-12">
            <div className="mb-9 lg:hidden">
              {onBackToLanding ? (
                <button
                  type="button"
                  onClick={onBackToLanding}
                  title="Voltar ao site oficial"
                  className="flex items-center gap-2.5 text-left transition hover:opacity-85"
                >
                  <img
                    src="/favicon.svg"
                    alt="Kudiba"
                    className="h-10 w-10 rounded-xl"
                  />
                  <span className="text-xl font-extrabold tracking-tight dark:text-white">Kudiba</span>
                </button>
              ) : (
                <div className="flex items-center gap-2.5">
                  <img
                    src="/favicon.svg"
                    alt="Kudiba"
                    className="h-10 w-10 rounded-xl"
                  />
                  <span className="text-xl font-extrabold tracking-tight dark:text-white">Kudiba</span>
                </div>
              )}
            </div>

            <div className="mb-8">
              <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">
                Bem-vindo de volta
              </p>
              <h2 className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white sm:text-[34px]">
                Entre na sua conta
              </h2>
            </div>

            {error && (
              <div
                role="alert"
                aria-live="polite"
                className={`mb-6 flex items-start gap-3 rounded-xl border p-4 text-sm ${
                  lockSeconds !== null
                    ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300'
                    : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300'
                }`}
              >
                {lockSeconds !== null ? (
                  <Timer className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>
                  {lockSeconds !== null ? (
                    <>
                      Conta temporariamente bloqueada. Tente novamente em{' '}
                      <strong className="tabular-nums">{formatCountdown(lockSeconds)}</strong>.
                    </>
                  ) : (
                    error
                  )}
                </span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-300"
                >
                  Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    autoComplete="username"
                    placeholder="nome@empresa.ao"
                    className="w-full rounded-xl border border-slate-200 bg-white py-3.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:border-slate-600 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/10"
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor="login-password"
                    className="block text-sm font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Palavra-passe
                  </label>
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Introduza a sua palavra-passe"
                    className="w-full rounded-xl border border-slate-200 bg-white py-3.5 pl-11 pr-12 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:border-slate-600 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:hover:text-slate-200"
                    title={showPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                    aria-label={showPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                  >
                    {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
                  </button>
                </div>
              </div>

              {mfaStepRequired && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-800/60 dark:bg-emerald-950/30">
                  <div className="mb-2 flex items-center justify-between">
                    <label
                      htmlFor="login-mfa-code"
                      className="block text-sm font-semibold text-emerald-900 dark:text-emerald-200"
                    >
                      {useRecoveryCode ? 'Código de recuperação 2FA' : 'Código autenticador (6 dígitos)'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setUseRecoveryCode((prev) => !prev);
                        setTotpCode('');
                        setRecoveryCode('');
                      }}
                      className="text-xs font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-900 dark:text-emerald-400"
                    >
                      {useRecoveryCode ? 'Usar código TOTP' : 'Usar código de recuperação'}
                    </button>
                  </div>
                  <input
                    id="login-mfa-code"
                    type="text"
                    inputMode={useRecoveryCode ? 'text' : 'numeric'}
                    autoComplete="one-time-code"
                    value={useRecoveryCode ? recoveryCode : totpCode}
                    onChange={(event) =>
                      useRecoveryCode
                        ? setRecoveryCode(event.target.value)
                        : setTotpCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    required
                    placeholder={useRecoveryCode ? 'XXXX-XXXX' : '000000'}
                    className="w-full rounded-xl border border-emerald-300 bg-white px-4 py-3 text-center font-mono text-base tracking-[0.25em] text-slate-900 outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15 dark:border-emerald-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading || (lockSeconds !== null && lockSeconds > 0)}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3.5 text-sm font-semibold text-white shadow-lg shadow-emerald-900/15 transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-600/20 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    A entrar...
                  </>
                ) : lockSeconds !== null && lockSeconds > 0 ? (
                  <>
                    <Timer className="h-4 w-4" />
                    Bloqueado ({formatCountdown(lockSeconds)})
                  </>
                ) : (
                  <>
                    Entrar
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-7 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              As suas credenciais são transmitidas em segurança
            </div>
          </div>

        </section>
      </div>
      <TermsAndPoliciesModal
        isOpen={isLegalModalOpen}
        onClose={() => setIsLegalModalOpen(false)}
        defaultTab={legalModalTab}
      />
    </main>
  );
};
