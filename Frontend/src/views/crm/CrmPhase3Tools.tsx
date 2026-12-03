import React, { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  Bell,
  Clock,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  X,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge } from '../../components/common/StatusBadge';
import type {
  CrmAlertsSummary,
  CrmContact,
  RelationshipType,
  SyncCrmContactItem,
} from '../../api/crm';
import { crmApi } from '../../api/crm';
import { toast } from '../../stores/toastStore';

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseContactsCsv(raw: string): SyncCrmContactItem[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const headers = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());

  const idxOf = (aliases: string[]) =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const nameIdx = idxOf(['nome', 'full_name', 'name', 'contacto', 'cliente']);
  const compIdx = idxOf(['empresa', 'company', 'company_name', 'entidade']);
  const nifIdx = idxOf(['nif', 'tax_id', 'contribuinte']);
  const emailIdx = idxOf(['email', 'e-mail']);
  const phoneIdx = idxOf(['telefone', 'phone', 'telemovel', 'whatsapp']);
  const cityIdx = idxOf(['cidade', 'city', 'provincia']);
  const relIdx = idxOf(['relacao', 'relação', 'relationship', 'tipo']);

  const items: SyncCrmContactItem[] = [];
  for (const line of lines.slice(1)) {
    const cols = splitCsvLine(line, delimiter);
    const fullName = (nameIdx >= 0 ? cols[nameIdx] : cols[0])?.trim() || '';
    if (!fullName) continue;

    const rawRel = (relIdx >= 0 ? cols[relIdx] : '')?.trim().toUpperCase();
    let relationship_type: RelationshipType = 'CUSTOMER';
    if (rawRel.includes('FORN') || rawRel === 'SUPPLIER') relationship_type = 'SUPPLIER';
    else if (rawRel.includes('AMBO') || rawRel === 'BOTH') relationship_type = 'BOTH';
    else if (rawRel === 'LEAD') relationship_type = 'LEAD';

    items.push({
      full_name: fullName,
      company_name: (compIdx >= 0 ? cols[compIdx] : null) || null,
      nif: (nifIdx >= 0 ? cols[nifIdx] : null) || null,
      email: (emailIdx >= 0 ? cols[emailIdx] : null) || null,
      phone: (phoneIdx >= 0 ? cols[phoneIdx] : null) || null,
      city: (cityIdx >= 0 ? cols[cityIdx] : null) || null,
      relationship_type,
      source: 'CSV_IMPORT',
      stage: 'NEW',
    });
  }
  return items;
}

export function contactsToCsv(contacts: CrmContact[]): string {
  const esc = (v?: string | number | null) => {
    const s = v === null || v === undefined ? '' : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const header = [
    'Codigo',
    'Nome',
    'Empresa',
    'NIF',
    'Email',
    'Telefone',
    'Cidade',
    'Relacao',
    'Estado',
    'Origem',
    'Score',
    'ConsentEmail',
    'ConsentWhatsApp',
  ].join(',');

  const rows = contacts
    .filter((c) => !c.anonymized_at)
    .map((c) =>
      [
        esc(c.contact_code),
        esc(c.full_name),
        esc(c.company_name),
        esc(c.nif),
        esc(c.email),
        esc(c.phone),
        esc(c.city),
        esc(c.relationship_type),
        esc(c.stage),
        esc(c.source),
        esc(c.lead_score ?? 0),
        esc(c.consent_email ? 'SIM' : 'NAO'),
        esc(c.consent_whatsapp ? 'SIM' : 'NAO'),
      ].join(',')
    );
  return [header, ...rows].join('\n');
}

export function downloadContactsCsv(contacts: CrmContact[]): void {
  const csv = contactsToCsv(contacts);
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kudiba-crm-contactos-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export const CsvImportModal: React.FC<{
  onClose: () => void;
  onImported: () => void;
}> = ({ onClose, onImported }) => {
  const [csvText, setCsvText] = useState(
    'Nome,Empresa,NIF,Email,Telefone,Cidade,Relacao\n'
  );
  const [validateOnImport, setValidateOnImport] = useState(false);

  const parsed = useMemo(() => parseContactsCsv(csvText), [csvText]);

  const importMutation = useMutation({
    mutationFn: () =>
      crmApi.syncContacts(
        parsed.map((item) => ({
          ...item,
          stage: validateOnImport ? 'QUALIFIED' : 'NEW',
        }))
      ),
    onSuccess: (res) => {
      onImported();
      onClose();
      toast.success(
        `CSV importado: ${res.created_count} criado(s), ${res.updated_count} atualizado(s), ${res.skipped_count} ignorado(s).`
      );
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao importar CSV.'),
  });

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result || ''));
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
            Importar Contactos via CSV (com Deduplicação por NIF/Nome)
          </h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold">
            <Upload className="w-3.5 h-3.5" />
            Carregar ficheiro .CSV
            <input type="file" accept=".csv,text/csv" onChange={handleFile} className="hidden" />
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={validateOnImport}
              onChange={(e) => setValidateOnImport(e.target.checked)}
            />
            Marcar importados como <strong>Qualificados</strong>
          </label>
        </div>

        <textarea
          rows={6}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder="Cole aqui o conteúdo CSV..."
          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent font-mono text-xs"
        />

        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Pré-visualização ({parsed.length} registo(s) válido(s))
          </div>
          {parsed.length > 0 && (
            <div className="max-h-40 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {parsed.slice(0, 10).map((row, idx) => (
                <div key={idx} className="px-3 py-1.5 flex items-center justify-between gap-2">
                  <div>
                    <strong>{row.full_name}</strong>
                    {row.company_name ? ` · ${row.company_name}` : ''}
                    {row.nif ? ` · NIF ${row.nif}` : ''}
                  </div>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold">
                    {row.relationship_type}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
          >
            Cancelar
          </button>
          <button
            onClick={() => importMutation.mutate()}
            disabled={parsed.length === 0 || importMutation.isPending}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
          >
            Importar {parsed.length} Contacto(s)
          </button>
        </div>
      </div>
    </div>
  );
};

export const CrmAlertsTab: React.FC<{
  alerts?: CrmAlertsSummary;
  isLoading: boolean;
  onRefresh: () => void;
  onOpenContact: (id: string) => void;
  onOpenOpportunity: (id: string) => void;
}> = ({ alerts, isLoading, onRefresh, onOpenContact, onOpenOpportunity }) => {
  const renewalsMutation = useMutation({
    mutationFn: crmApi.generateRenewalOpportunities,
    onSuccess: (res) => {
      onRefresh();
      toast.success(
        `Renovações processadas: ${res.created_count} oportunidade(s) criada(s), ${res.skipped_count} já existente(s).`
      );
    },
    onError: () => toast.error('Erro ao gerar oportunidades de renovação.'),
  });

  const categoryLabels: Record<string, string> = {
    CONTRACT_RENEWAL: 'Renovação Contrato',
    LEAD_SLA: 'SLA Lead > 24h',
    OVERDUE_FOLLOWUP: 'Follow-up Atrasado',
    STALLED_DEAL: 'Negócio Parado',
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase text-slate-500 flex items-center justify-between">
            <span>Contratos a Vencer (60d)</span>
            <CalendarClock className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-indigo-600">
            {alerts?.contract_renewals_count || 0}
          </div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase text-slate-500 flex items-center justify-between">
            <span>Violações SLA Lead (&gt;24h)</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-600">
            {alerts?.lead_sla_breaches_count || 0}
          </div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase text-slate-500 flex items-center justify-between">
            <span>Follow-ups em Atraso</span>
            <Bell className="w-4 h-4 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-rose-600">
            {alerts?.overdue_followups_count || 0}
          </div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase text-slate-500 flex items-center justify-between">
            <span>Negócios Estagnados (≥14d)</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {alerts?.stalled_deals_count || 0}
          </div>
        </GlassCard>
      </div>

      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-500" />
            Central de Alertas Comerciais, SLAs &amp; Renovações
          </h3>
          <button
            onClick={() => renewalsMutation.mutate()}
            disabled={renewalsMutation.isPending}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${renewalsMutation.isPending ? 'animate-spin' : ''}`} />
            Gerar Oportunidades de Renovação
          </button>
        </div>

        {isLoading ? (
          <div className="py-10 text-center text-sm text-slate-500">A analisar SLAs e contratos...</div>
        ) : !alerts || alerts.items.length === 0 ? (
          <div className="py-10 text-center text-emerald-600 text-sm font-medium flex flex-col items-center gap-2">
            <CheckCircle2 className="w-7 h-7" />
            Sem alertas pendentes — todos os SLAs, follow-ups e renovações estão em dia!
          </div>
        ) : (
          <div className="space-y-2">
            {alerts.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      status={item.severity === 'HIGH' ? 'critico' : 'medio'}
                      label={categoryLabels[item.category] || item.category}
                    />
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      {item.title}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">{item.subtitle}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {item.amount !== null && item.amount !== undefined && (
                    <span className="text-xs font-bold text-emerald-600">
                      <KzAmount value={Number(item.amount)} />
                    </span>
                  )}
                  {(item.entity_type === 'CONTACT' || item.entity_type === 'OPPORTUNITY') && (
                    <button
                      onClick={() =>
                        item.entity_type === 'CONTACT'
                          ? onOpenContact(item.entity_id)
                          : onOpenOpportunity(item.entity_id)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Abrir 360º
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
