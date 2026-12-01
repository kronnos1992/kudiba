import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileSpreadsheet, Download, Printer } from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import { fiscalMapsApi } from '../../api/platform';
import { useAuthStore } from '../../stores/authStore';

type FiscalMapTab =
  | 'withholding'
  | 'stamp_duty'
  | 'vat_customers'
  | 'vat_suppliers'
  | 'depreciations';

const MONTHS = [
  { value: 0, label: 'Ano Completo' },
  { value: 1, label: 'Janeiro' },
  { value: 2, label: 'Fevereiro' },
  { value: 3, label: 'Março' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Maio' },
  { value: 6, label: 'Junho' },
  { value: 7, label: 'Julho' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Setembro' },
  { value: 10, label: 'Outubro' },
  { value: 11, label: 'Novembro' },
  { value: 12, label: 'Dezembro' },
];

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(';'), ...rows.map((r) => r.map(escape).join(';'))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const FiscalMapsView: React.FC = () => {
  const { activeTenant } = useAuthStore();
  const now = new Date();
  const [activeTab, setActiveTab] = useState<FiscalMapTab>('withholding');
  const [fiscalYear, setFiscalYear] = useState(now.getFullYear());
  const [fiscalMonth, setFiscalMonth] = useState<number>(0);

  const monthParam = fiscalMonth > 0 ? fiscalMonth : undefined;

  const withholdingQuery = useQuery({
    queryKey: ['fiscal_map_withholding', activeTenant?.id, fiscalYear, monthParam],
    queryFn: () => fiscalMapsApi.getWithholdingMap(fiscalYear, monthParam),
    enabled: Boolean(activeTenant?.id) && activeTab === 'withholding',
  });

  const stampDutyQuery = useQuery({
    queryKey: ['fiscal_map_stamp_duty', activeTenant?.id, fiscalYear, monthParam],
    queryFn: () => fiscalMapsApi.getStampDutyMap(fiscalYear, monthParam),
    enabled: Boolean(activeTenant?.id) && activeTab === 'stamp_duty',
  });

  const vatCustomersQuery = useQuery({
    queryKey: ['fiscal_map_vat_customers', activeTenant?.id, fiscalYear, monthParam],
    queryFn: () => fiscalMapsApi.getVatCustomersAnnex(fiscalYear, monthParam),
    enabled: Boolean(activeTenant?.id) && activeTab === 'vat_customers',
  });

  const vatSuppliersQuery = useQuery({
    queryKey: ['fiscal_map_vat_suppliers', activeTenant?.id, fiscalYear, monthParam],
    queryFn: () => fiscalMapsApi.getVatSuppliersAnnex(fiscalYear, monthParam),
    enabled: Boolean(activeTenant?.id) && activeTab === 'vat_suppliers',
  });

  const depreciationQuery = useQuery({
    queryKey: ['fiscal_map_depreciations', activeTenant?.id, fiscalYear],
    queryFn: () => fiscalMapsApi.getDepreciationMap(fiscalYear),
    enabled: Boolean(activeTenant?.id) && activeTab === 'depreciations',
  });

  const handleExportCsv = () => {
    const suffix = monthParam ? `${fiscalYear}-${String(monthParam).padStart(2, '0')}` : `${fiscalYear}`;
    if (activeTab === 'withholding' && withholdingQuery.data) {
      downloadCsv(
        `mapa-retencoes-${suffix}.csv`,
        ['Documento', 'Tipo', 'Data', 'Cliente', 'NIF', 'Base Tributável', 'Retenção na Fonte', 'Total Bruto'],
        withholdingQuery.data.lines.map((l) => [
          l.document_number,
          l.document_type,
          l.issued_at.slice(0, 10),
          l.customer_name,
          l.customer_nif,
          l.net_total,
          l.withholding_total,
          l.gross_total,
        ])
      );
    } else if (activeTab === 'stamp_duty' && stampDutyQuery.data) {
      downloadCsv(
        `mapa-imposto-selo-${suffix}.csv`,
        ['Documento', 'Tipo', 'Data', 'Cliente', 'NIF', 'Base Incidência', 'Imposto de Selo (1%)'],
        stampDutyQuery.data.lines.map((l) => [
          l.document_number,
          l.document_type,
          l.issued_at.slice(0, 10),
          l.customer_name,
          l.customer_nif,
          l.gross_total,
          l.stamp_duty_total,
        ])
      );
    } else if (activeTab === 'vat_customers' && vatCustomersQuery.data) {
      downloadCsv(
        `anexo-clientes-iva-${suffix}.csv`,
        ['NIF Cliente', 'Nome Cliente', 'Qtd Docs', 'Base Tributável', 'IVA Liquidado', 'Retenção', 'Total Bruto'],
        vatCustomersQuery.data.lines.map((l) => [
          l.customer_nif,
          l.customer_name,
          l.documents_count,
          l.taxable_base,
          l.vat_liquidated,
          l.withholding_total,
          l.gross_total,
        ])
      );
    } else if (activeTab === 'vat_suppliers' && vatSuppliersQuery.data) {
      downloadCsv(
        `anexo-fornecedores-iva-${suffix}.csv`,
        ['NIF Fornecedor', 'Fornecedor', 'Qtd Faturas', 'Base Tributável', 'IVA Dedutível', 'Retenção 6,5%', 'Total Bruto'],
        vatSuppliersQuery.data.lines.map((l) => [
          l.supplier_nif,
          l.supplier_name,
          l.invoices_count,
          l.taxable_base,
          l.vat_deductible,
          l.withholding_amount,
          l.gross_total,
        ])
      );
    } else if (activeTab === 'depreciations' && depreciationQuery.data) {
      downloadCsv(
        `mapa-reintegracoes-amortizacoes-${fiscalYear}.csv`,
        ['Código', 'Ativo', 'Categoria', 'Data Aquisição', 'Valor Aquisição', 'Taxa %', 'Acumulada Anterior', 'Amortização Exercício', 'Acumulada Final', 'VCL'],
        depreciationQuery.data.lines.map((l) => [
          l.asset_code,
          l.name,
          l.category_name,
          l.acquisition_date,
          l.acquisition_value,
          l.annual_rate_pct,
          l.prior_accumulated,
          l.year_depreciation,
          l.accumulated_end,
          l.net_book_value,
        ])
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <FileSpreadsheet className="w-7 h-7 text-emerald-600" />
            Mapas Fiscais Oficiais (AGT Angola)
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Retenções na Fonte (II/IRT), Imposto de Selo (1%), Anexos de Clientes e Fornecedores do IVA e Mapa de Reintegrações e Amortizações (DP 207/15).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={fiscalYear}
            onChange={(e) => setFiscalYear(Number(e.target.value))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold"
          >
            {[now.getFullYear() - 2, now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map(
              (y) => (
                <option key={y} value={y}>
                  Exercício {y}
                </option>
              )
            )}
          </select>
          {activeTab !== 'depreciations' && (
            <select
              value={fiscalMonth}
              onChange={(e) => setFiscalMonth(Number(e.target.value))}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              {MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
          >
            <Download className="w-4 h-4" />
            Exportar CSV
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold"
          >
            <Printer className="w-4 h-4" />
            Imprimir
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {[
          { key: 'withholding', label: 'Retenções na Fonte (II/IRT)' },
          { key: 'stamp_duty', label: 'Imposto de Selo (1%)' },
          { key: 'vat_customers', label: 'Anexo Clientes IVA' },
          { key: 'vat_suppliers', label: 'Anexo Fornecedores IVA' },
          { key: 'depreciations', label: 'Reintegrações e Amortizações' },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key as FiscalMapTab)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap ${
              activeTab === t.key
                ? 'border-emerald-600 text-emerald-600 font-semibold'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Map 1: Withholding */}
      {activeTab === 'withholding' && (
        <GlassCard className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900">
              <div className="text-xs text-slate-500 uppercase">Documentos c/ Retenção</div>
              <div className="text-xl font-bold mt-1">{withholdingQuery.data?.documents_count || 0}</div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900">
              <div className="text-xs text-slate-500 uppercase">Base Tributável</div>
              <div className="text-xl font-bold mt-1">
                <KzAmount value={Number(withholdingQuery.data?.total_taxable_base || 0)} />
              </div>
            </div>
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
              <div className="text-xs text-emerald-700 dark:text-emerald-300 uppercase font-semibold">
                Total Retenção na Fonte
              </div>
              <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                <KzAmount value={Number(withholdingQuery.data?.total_withholding || 0)} />
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 pr-4">Documento</th>
                  <th className="py-2.5 pr-4">Data</th>
                  <th className="py-2.5 pr-4">Cliente</th>
                  <th className="py-2.5 pr-4">NIF</th>
                  <th className="py-2.5 pr-4 text-right">Base</th>
                  <th className="py-2.5 text-right">Retenção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(withholdingQuery.data?.lines || []).map((l) => (
                  <tr key={l.invoice_id}>
                    <td className="py-2.5 pr-4 font-mono text-xs font-semibold">{l.document_number}</td>
                    <td className="py-2.5 pr-4 text-xs">{l.issued_at.slice(0, 10)}</td>
                    <td className="py-2.5 pr-4">{l.customer_name}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs">{l.customer_nif}</td>
                    <td className="py-2.5 pr-4 text-right"><KzAmount value={Number(l.net_total)} /></td>
                    <td className="py-2.5 text-right font-bold text-emerald-600">
                      <KzAmount value={Number(l.withholding_total)} />
                    </td>
                  </tr>
                ))}
                {(withholdingQuery.data?.lines || []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Sem documentos com retenção na fonte no período selecionado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {/* Map 2: Stamp Duty */}
      {activeTab === 'stamp_duty' && (
        <GlassCard className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900">
              <div className="text-xs text-slate-500 uppercase">Documentos Sujeitos</div>
              <div className="text-xl font-bold mt-1">{stampDutyQuery.data?.documents_count || 0}</div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900">
              <div className="text-xs text-slate-500 uppercase">Base de Incidência</div>
              <div className="text-xl font-bold mt-1">
                <KzAmount value={Number(stampDutyQuery.data?.total_base_amount || 0)} />
              </div>
            </div>
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40">
              <div className="text-xs text-amber-700 uppercase font-semibold">Imposto de Selo (1%)</div>
              <div className="text-xl font-bold text-amber-700 mt-1">
                <KzAmount value={Number(stampDutyQuery.data?.total_stamp_duty || 0)} />
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 pr-4">Documento</th>
                  <th className="py-2.5 pr-4">Data</th>
                  <th className="py-2.5 pr-4">Cliente</th>
                  <th className="py-2.5 pr-4">NIF</th>
                  <th className="py-2.5 pr-4 text-right">Total Documento</th>
                  <th className="py-2.5 text-right">Imposto de Selo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(stampDutyQuery.data?.lines || []).map((l) => (
                  <tr key={l.invoice_id}>
                    <td className="py-2.5 pr-4 font-mono text-xs font-semibold">{l.document_number}</td>
                    <td className="py-2.5 pr-4 text-xs">{l.issued_at.slice(0, 10)}</td>
                    <td className="py-2.5 pr-4">{l.customer_name}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs">{l.customer_nif}</td>
                    <td className="py-2.5 pr-4 text-right"><KzAmount value={Number(l.gross_total)} /></td>
                    <td className="py-2.5 text-right font-bold text-amber-600">
                      <KzAmount value={Number(l.stamp_duty_total)} />
                    </td>
                  </tr>
                ))}
                {(stampDutyQuery.data?.lines || []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Sem documentos sujeitos a Imposto de Selo no período.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {/* Map 3: VAT Customers Annex */}
      {activeTab === 'vat_customers' && (
        <GlassCard className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900">
              <div className="text-xs text-slate-500 uppercase">Clientes Faturados</div>
              <div className="text-xl font-bold mt-1">{vatCustomersQuery.data?.customers_count || 0}</div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900">
              <div className="text-xs text-slate-500 uppercase">Base Tributável</div>
              <div className="text-xl font-bold mt-1">
                <KzAmount value={Number(vatCustomersQuery.data?.total_taxable_base || 0)} />
              </div>
            </div>
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
              <div className="text-xs text-emerald-700 uppercase font-semibold">IVA Liquidado</div>
              <div className="text-xl font-bold text-emerald-700 mt-1">
                <KzAmount value={Number(vatCustomersQuery.data?.total_vat_liquidated || 0)} />
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 pr-4">NIF Cliente</th>
                  <th className="py-2.5 pr-4">Designação</th>
                  <th className="py-2.5 pr-4 text-right">Docs</th>
                  <th className="py-2.5 pr-4 text-right">Base Tributável</th>
                  <th className="py-2.5 pr-4 text-right">IVA Liquidado</th>
                  <th className="py-2.5 text-right">Total Bruto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(vatCustomersQuery.data?.lines || []).map((l, idx) => (
                  <tr key={`${l.customer_nif}-${idx}`}>
                    <td className="py-2.5 pr-4 font-mono text-xs">{l.customer_nif}</td>
                    <td className="py-2.5 pr-4 font-medium">{l.customer_name}</td>
                    <td className="py-2.5 pr-4 text-right">{l.documents_count}</td>
                    <td className="py-2.5 pr-4 text-right"><KzAmount value={Number(l.taxable_base)} /></td>
                    <td className="py-2.5 pr-4 text-right font-semibold text-emerald-600">
                      <KzAmount value={Number(l.vat_liquidated)} />
                    </td>
                    <td className="py-2.5 text-right font-bold"><KzAmount value={Number(l.gross_total)} /></td>
                  </tr>
                ))}
                {(vatCustomersQuery.data?.lines || []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Sem vendas registadas no período selecionado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {/* Map 4: VAT Suppliers Annex */}
      {activeTab === 'vat_suppliers' && (
        <GlassCard className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900">
              <div className="text-xs text-slate-500 uppercase">Fornecedores</div>
              <div className="text-xl font-bold mt-1">{vatSuppliersQuery.data?.suppliers_count || 0}</div>
            </div>
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
              <div className="text-xs text-emerald-700 uppercase font-semibold">IVA Dedutível</div>
              <div className="text-xl font-bold text-emerald-700 mt-1">
                <KzAmount value={Number(vatSuppliersQuery.data?.total_vat_deductible || 0)} />
              </div>
            </div>
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40">
              <div className="text-xs text-amber-700 uppercase font-semibold">Retenção na Fonte 6,5%</div>
              <div className="text-xl font-bold text-amber-700 mt-1">
                <KzAmount value={Number(vatSuppliersQuery.data?.total_withholding || 0)} />
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 pr-4">NIF Fornecedor</th>
                  <th className="py-2.5 pr-4">Fornecedor</th>
                  <th className="py-2.5 pr-4 text-right">Faturas</th>
                  <th className="py-2.5 pr-4 text-right">Base</th>
                  <th className="py-2.5 pr-4 text-right">IVA Dedutível</th>
                  <th className="py-2.5 text-right">Retenção 6,5%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(vatSuppliersQuery.data?.lines || []).map((l, idx) => (
                  <tr key={`${l.supplier_nif}-${idx}`}>
                    <td className="py-2.5 pr-4 font-mono text-xs">{l.supplier_nif}</td>
                    <td className="py-2.5 pr-4 font-medium">{l.supplier_name}</td>
                    <td className="py-2.5 pr-4 text-right">{l.invoices_count}</td>
                    <td className="py-2.5 pr-4 text-right"><KzAmount value={Number(l.taxable_base)} /></td>
                    <td className="py-2.5 pr-4 text-right font-semibold text-emerald-600">
                      <KzAmount value={Number(l.vat_deductible)} />
                    </td>
                    <td className="py-2.5 text-right font-semibold text-amber-600">
                      <KzAmount value={Number(l.withholding_amount)} />
                    </td>
                  </tr>
                ))}
                {(vatSuppliersQuery.data?.lines || []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Sem faturas de fornecedores contabilizadas no período.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {/* Map 5: Reintegrations & Depreciations (DP 207/15) */}
      {activeTab === 'depreciations' && (
        <GlassCard className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900">
              <div className="text-xs text-slate-500 uppercase">Valor Aquisição</div>
              <div className="text-lg font-bold mt-1">
                <KzAmount value={Number(depreciationQuery.data?.total_acquisition_value || 0)} />
              </div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900">
              <div className="text-xs text-slate-500 uppercase">Amort. Exercício {fiscalYear}</div>
              <div className="text-lg font-bold text-indigo-600 mt-1">
                <KzAmount value={Number(depreciationQuery.data?.total_year_depreciation || 0)} />
              </div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900">
              <div className="text-xs text-slate-500 uppercase">Amort. Acumulada</div>
              <div className="text-lg font-bold text-amber-600 mt-1">
                <KzAmount value={Number(depreciationQuery.data?.total_accumulated_end || 0)} />
              </div>
            </div>
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
              <div className="text-xs text-emerald-700 uppercase font-semibold">VCL (Valor Líquido)</div>
              <div className="text-lg font-bold text-emerald-700 mt-1">
                <KzAmount value={Number(depreciationQuery.data?.total_net_book_value || 0)} />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 pr-4">Código</th>
                  <th className="py-2.5 pr-4">Descrição / Categoria</th>
                  <th className="py-2.5 pr-4 text-right">Aquisição</th>
                  <th className="py-2.5 pr-4 text-right">Taxa</th>
                  <th className="py-2.5 pr-4 text-right">Exercício {fiscalYear}</th>
                  <th className="py-2.5 pr-4 text-right">Acumulada</th>
                  <th className="py-2.5 text-right">VCL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(depreciationQuery.data?.lines || []).map((l) => (
                  <tr key={l.asset_id}>
                    <td className="py-2.5 pr-4 font-mono text-xs font-semibold">{l.asset_code}</td>
                    <td className="py-2.5 pr-4">
                      <div className="font-medium">{l.name}</div>
                      <div className="text-xs text-slate-500">{l.category_name} · {l.acquisition_date}</div>
                    </td>
                    <td className="py-2.5 pr-4 text-right"><KzAmount value={Number(l.acquisition_value)} /></td>
                    <td className="py-2.5 pr-4 text-right text-xs">{l.annual_rate_pct}%</td>
                    <td className="py-2.5 pr-4 text-right font-semibold text-indigo-600">
                      <KzAmount value={Number(l.year_depreciation)} />
                    </td>
                    <td className="py-2.5 pr-4 text-right"><KzAmount value={Number(l.accumulated_end)} /></td>
                    <td className="py-2.5 text-right font-bold text-emerald-600">
                      <KzAmount value={Number(l.net_book_value)} />
                    </td>
                  </tr>
                ))}
                {(depreciationQuery.data?.lines || []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Sem ativos registados no exercício {fiscalYear}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}
    </div>
  );
};
