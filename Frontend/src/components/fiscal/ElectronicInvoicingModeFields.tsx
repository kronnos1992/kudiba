import React, { useRef } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  FileCheck2,
  Key,
  Lock,
  Upload,
} from 'lucide-react';
import { ElectronicInvoicingMode } from '../../api/invoicing';
import { StatusBadge } from '../common/StatusBadge';
import { toast } from '../../stores/toastStore';

export interface ElectronicInvoicingModeFieldsProps {
  mode: ElectronicInvoicingMode;
  onModeChange: (mode: ElectronicInvoicingMode) => void;
  adhesionDate: string;
  onAdhesionDateChange: (date: string) => void;
  privateKeyPem: string;
  onPrivateKeyPemChange: (pem: string) => void;
  keyVersion: string;
  onKeyVersionChange: (version: string) => void;
  keyConfigured: boolean;
  configuredKeyVersion?: string | null;
  configuredFingerprint?: string | null;
  configuredUpdatedAt?: string | null;
  agtBasicAuthConfigured?: boolean;
}

export const ElectronicInvoicingModeFields: React.FC<ElectronicInvoicingModeFieldsProps> = ({
  mode,
  onModeChange,
  adhesionDate,
  onAdhesionDateChange,
  privateKeyPem,
  onPrivateKeyPemChange,
  keyVersion,
  onKeyVersionChange,
  keyConfigured,
  configuredKeyVersion,
  configuredFingerprint,
  configuredUpdatedAt,
  agtBasicAuthConfigured = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const effectiveMode: ElectronicInvoicingMode = agtBasicAuthConfigured ? mode : 'SAFT_ONLY';

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      onPrivateKeyPemChange(content.trim());
      toast.info(`Ficheiro "${file.name}" carregado. Guarde a parametrização para validar e cifrar a chave.`);
    } catch {
      toast.error('Não foi possível ler o ficheiro selecionado.');
    } finally {
      event.target.value = '';
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
            <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
            Tipo de Faturação da Empresa (DP n.º 71/25)
          </span>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Defina se a empresa opera em regime tradicional SAF-T (AO) ou se já aderiu à Faturação Eletrónica da AGT.
          </p>
        </div>
        {effectiveMode === 'FE_ENABLED' ? (
          <StatusBadge status="ok" label="Faturação Eletrónica (AGT)" size="small" />
        ) : (
          <StatusBadge status="acompanhar" label="Regime SAF-T (AO)" size="small" />
        )}
      </div>

      {!agtBasicAuthConfigured && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>
            Enquanto os dados de acesso (Basic Auth) da AGT não estiverem disponíveis no servidor, todos os clientes permanecem automaticamente no modelo <strong>SAF-T (AO)</strong>.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onModeChange('SAFT_ONLY')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            effectiveMode === 'SAFT_ONLY'
              ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20'
              : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-900/60'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-xs font-bold text-slate-900 dark:text-white">
              Regime Tradicional — SAF-T (AO)
            </span>
            {effectiveMode === 'SAFT_ONLY' && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Emissão local certificada com encadeamento RSA e exportação mensal SAF-T XML, sem submissão online à API de FE.
          </p>
        </button>

        <button
          type="button"
          disabled={!agtBasicAuthConfigured}
          onClick={() => agtBasicAuthConfigured && onModeChange('FE_ENABLED')}
          className={`p-3.5 rounded-xl border text-left transition-all ${
            !agtBasicAuthConfigured
              ? 'border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/40 opacity-60 cursor-not-allowed'
              : effectiveMode === 'FE_ENABLED'
                ? 'cursor-pointer border-blue-600 bg-blue-50/80 dark:bg-blue-950/30 ring-2 ring-blue-500/20'
                : 'cursor-pointer border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-900/60'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-xs font-bold text-slate-900 dark:text-white">
              Faturação Eletrónica — AGT (DP 71/25)
            </span>
            {effectiveMode === 'FE_ENABLED' ? (
              <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
            ) : !agtBasicAuthConfigured ? (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                Aguarda Basic Auth AGT
              </span>
            ) : null}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Para empresas aderentes no Portal do Contribuinte da AGT. Exige credenciais Basic Auth da AGT e a chave privada RSA-2048 do contribuinte.
          </p>
        </button>
      </div>

      {effectiveMode === 'FE_ENABLED' && (
        <div className="space-y-4 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-slate-900/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Key className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Adesão &amp; Chave Privada AGT do Contribuinte (JWS RS256)
              </span>
            </div>
            {keyConfigured ? (
              <StatusBadge status="ok" label={`Chave Cifrada (v${configuredKeyVersion || '1'})`} size="small" />
            ) : (
              <StatusBadge status="medio" label="Chave por Registar" size="small" />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase flex items-center gap-1.5 mb-1">
                <Calendar className="w-3.5 h-3.5 text-blue-600" />
                Data de Adesão à FE (Data de Corte)
              </label>
              <input
                type="date"
                value={adhesionDate}
                onChange={(e) => onAdhesionDateChange(e.target.value)}
                className="input-field font-mono"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Faturas anteriores a esta data mantêm-se no regime SAF-T (AO).
              </p>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase block mb-1">
                Versão da Chave AGT
              </label>
              <input
                type="text"
                value={keyVersion}
                onChange={(e) => onKeyVersionChange(e.target.value)}
                placeholder="1"
                className="input-field font-mono"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Versão indicada no Portal / Quiosque do Contribuinte da AGT.
              </p>
            </div>
          </div>

          {keyConfigured && (
            <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 text-[11px] text-emerald-900 dark:text-emerald-200 space-y-1">
              <div className="font-semibold flex items-center justify-between gap-2">
                <span>Chave privada já registada e cifrada (AES-256-GCM).</span>
                {configuredUpdatedAt && (
                  <span className="font-mono text-[10px] opacity-80">
                    {new Date(configuredUpdatedAt).toLocaleString('pt-AO')}
                  </span>
                )}
              </div>
              {configuredFingerprint && (
                <p className="font-mono text-[10px] break-all opacity-80">
                  SHA-256: {configuredFingerprint}
                </p>
              )}
            </div>
          )}

          {!keyConfigured && !privateKeyPem.trim() && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Para ativar a Faturação Eletrónica, cole ou carregue abaixo a chave privada RSA-2048 obtida no Portal / Quiosque do Contribuinte da AGT (<em>Faturação Eletrónica → Detalhes da Adesão</em>).
              </span>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {keyConfigured
                  ? 'Substituir Chave Privada do Contribuinte (opcional)'
                  : 'Chave Privada do Contribuinte (PEM / Base64) *'}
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
                Carregar ficheiro .pem / .key
              </button>
            </div>

            <textarea
              value={privateKeyPem}
              onChange={(e) => onPrivateKeyPemChange(e.target.value)}
              rows={4}
              placeholder={'-----BEGIN PRIVATE KEY-----\n... ou cole o conteúdo Base64 copiado do Quiosque da AGT'}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              autoComplete="off"
              spellCheck={false}
            />

            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              A chave privada é cifrada em repouso (AES-256-GCM) vinculada ao tenant e a chave pública é derivada automaticamente.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
