import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Info,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  ConfirmDialogVariant,
  useConfirmDialogStore,
} from '../../stores/confirmDialogStore';

const VARIANT_STYLES: Record<
  ConfirmDialogVariant,
  {
    iconBg: string;
    iconText: string;
    accentBar: string;
    confirmBtn: string;
    auditBg: string;
    auditText: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  audit: {
    iconBg: 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/60',
    iconText: 'text-emerald-600 dark:text-emerald-400',
    accentBar: 'from-emerald-500 via-teal-500 to-emerald-600',
    confirmBtn:
      'bg-emerald-600 hover:bg-emerald-700 focus:ring-emerald-500/40 text-white shadow-sm shadow-emerald-600/20',
    auditBg: 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/70 dark:border-emerald-800/50',
    auditText: 'text-emerald-800 dark:text-emerald-300',
    Icon: ShieldCheck,
  },
  danger: {
    iconBg: 'bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-800/60',
    iconText: 'text-rose-600 dark:text-rose-400',
    accentBar: 'from-rose-500 via-red-500 to-rose-600',
    confirmBtn:
      'bg-rose-600 hover:bg-rose-700 focus:ring-rose-500/40 text-white shadow-sm shadow-rose-600/20',
    auditBg: 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200/70 dark:border-rose-800/50',
    auditText: 'text-rose-800 dark:text-rose-300',
    Icon: Trash2,
  },
  warning: {
    iconBg: 'bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/60',
    iconText: 'text-amber-600 dark:text-amber-400',
    accentBar: 'from-amber-500 via-orange-500 to-amber-600',
    confirmBtn:
      'bg-amber-600 hover:bg-amber-700 focus:ring-amber-500/40 text-white shadow-sm shadow-amber-600/20',
    auditBg: 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/70 dark:border-amber-800/50',
    auditText: 'text-amber-800 dark:text-amber-300',
    Icon: AlertTriangle,
  },
  info: {
    iconBg: 'bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800/60',
    iconText: 'text-blue-600 dark:text-blue-400',
    accentBar: 'from-blue-500 via-indigo-500 to-blue-600',
    confirmBtn:
      'bg-blue-600 hover:bg-blue-700 focus:ring-blue-500/40 text-white shadow-sm shadow-blue-600/20',
    auditBg: 'bg-blue-50/80 dark:bg-blue-950/30 border-blue-200/70 dark:border-blue-800/50',
    auditText: 'text-blue-800 dark:text-blue-300',
    Icon: Info,
  },
};

export const ConfirmDialogHost: React.FC = () => {
  const current = useConfirmDialogStore((s) => s.current);
  const close = useConfirmDialogStore((s) => s.close);
  const [inputValue, setInputValue] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!current) return;
    setInputValue(current.defaultValue ?? '');
    setInputError(null);
    const timer = window.setTimeout(() => {
      if (current.mode === 'prompt') {
        inputRef.current?.focus();
      } else {
        confirmButtonRef.current?.focus();
      }
    }, 20);
    return () => window.clearTimeout(timer);
  }, [current]);

  useEffect(() => {
    if (!current) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (current.mode === 'prompt') close(null);
        else if (current.mode === 'alert') close(undefined);
        else close(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [current, close]);

  if (!current) return null;

  const variant: ConfirmDialogVariant = current.variant ?? 'info';
  const style = VARIANT_STYLES[variant];
  const Icon = style.Icon;

  const handleCancel = () => {
    if (current.mode === 'prompt') close(null);
    else if (current.mode === 'alert') close(undefined);
    else close(false);
  };

  const handleConfirm = () => {
    if (current.mode === 'prompt') {
      const trimmed = inputValue.trim();
      if (current.inputRequired !== false && !trimmed) {
        setInputError('Este campo é obrigatório.');
        inputRef.current?.focus();
        return;
      }
      close(trimmed);
      return;
    }
    if (current.mode === 'alert') {
      close(undefined);
      return;
    }
    close(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kudiba-confirm-dialog-title"
      aria-describedby="kudiba-confirm-dialog-desc"
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-150"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleCancel();
      }}
    >
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xl shadow-slate-950/25">
        <div className={`h-1.5 w-full bg-gradient-to-r ${style.accentBar}`} />

        <div className="p-6 space-y-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${style.iconBg} ${style.iconText}`}
            >
              <Icon className="w-5 h-5" />
            </div>

            <div className="min-w-0 flex-1 pt-0.5">
              <h3
                id="kudiba-confirm-dialog-title"
                className="text-base font-extrabold text-slate-900 dark:text-white leading-snug"
              >
                {current.title}
              </h3>
              <p
                id="kudiba-confirm-dialog-desc"
                className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed"
              >
                {current.description}
              </p>
            </div>

            <button
              type="button"
              onClick={handleCancel}
              aria-label="Fechar"
              className="p-1.5 -mr-1 -mt-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {current.details && current.details.length > 0 && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3.5 max-h-48 overflow-y-auto space-y-1.5">
              {current.details.map((item, idx) => (
                <div
                  key={idx}
                  className="text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2"
                >
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500 shrink-0" />
                  <span className="leading-relaxed">{item}</span>
                </div>
              ))}
            </div>
          )}

          {current.auditNote && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${style.auditBg} ${style.auditText}`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{current.auditNote}</span>
            </div>
          )}

          {current.mode === 'prompt' && (
            <div className="space-y-1.5">
              {current.inputLabel && (
                <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                  {current.inputLabel}
                </label>
              )}
              <textarea
                ref={inputRef}
                rows={3}
                value={inputValue}
                onChange={(e) => {
                  setInputValue(e.target.value);
                  if (inputError) setInputError(null);
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleConfirm();
                  }
                }}
                placeholder={current.inputPlaceholder || 'Escreva aqui...'}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              />
              {inputError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {inputError}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            {current.mode !== 'alert' && (
              <button
                type="button"
                onClick={handleCancel}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer"
              >
                {current.cancelLabel || 'Cancelar'}
              </button>
            )}
            <button
              ref={confirmButtonRef}
              type="button"
              onClick={handleConfirm}
              className={`px-5 py-2.5 rounded-xl text-xs font-bold transition focus:outline-none focus:ring-2 cursor-pointer ${style.confirmBtn}`}
            >
              {current.confirmLabel || (current.mode === 'alert' ? 'Entendido' : 'Confirmar')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
