import React, { Suspense, lazy, useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Scale,
  Calendar,
  Layers,
  HardDrive,
  PlusCircle,
  Download,
  Search,
  CheckCircle,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  ArrowRightLeft,
  X,
  FileText,
  Pencil,
  Printer,
  TrendingUp,
  Receipt,
  FileSpreadsheet,
  Lock,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import {
  getLocalDateString,
  ReportDateFilter,
  resolveReportDateRange,
} from '../../components/common/ReportDateFilter';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SortableHeader } from '../../components/common/SortableHeader';
import { useTableSort } from '../../hooks/useTableSort';
import { useAuthStore } from '../../stores/authStore';
import {
  accountingApi,
  JournalEntryResponse,
  TrialBalanceRow,
  AccountResponse,
  PostManualEntryPayload,
  CreateAccountPayload,
  CreateJournalPayload,
  CurrencyRevaluationPayload,
  UpdateEntryPayload,
} from '../../api/accounting';
import { CashFlowStatement, CashFlowData } from './CashFlowStatement';
import { FinancialNotesStatement, FinancialNotesData } from './FinancialNotesStatement';
import { VatSettlementTab } from './VatSettlementTab';
import { TrialBalanceTab } from './TrialBalanceTab';
import { GeneralLedgerTab } from './GeneralLedgerTab';
import { CostCentersTab } from './CostCentersTab';

const FixedAssetsView = lazy(() =>
  import('../assets/FixedAssetsView').then((m) => ({ default: m.FixedAssetsView }))
);
const FiscalMapsView = lazy(() =>
  import('../fiscal/FiscalMapsView').then((m) => ({ default: m.FiscalMapsView }))
);
import {
  exportFinancialStatementCsv,
  exportFinancialStatementExcel,
  exportFinancialStatementPdf,
  StatementExportTarget,
} from './financialStatementsExporter';
import {
  buildCompanyReportMeta,
  CorporateReportDocument,
  exportCorporateReportCsv,
  exportCorporateReportExcel,
  exportCorporateReportPdf,
  fmtReportKz,
} from '../../utils/corporateReportExporter';

type AccountingTab =
  | 'trial_balance'
  | 'entries'
  | 'ledger'
  | 'financial_statements'
  | 'cost_centers'
  | 'fixed_assets'
  | 'vat_settlement'
  | 'fiscal_maps'
  | 'chart'
  | 'journals_years'
  | 'revaluation';

const PGC_CLASSES: { id: string; name: string; prefix: string; desc: string }[] = [
  { id: 'all', name: 'Todas as Classes', prefix: '', desc: 'Todas as contas' },
  { id: '0', name: 'Classe 0', prefix: '0', desc: 'Contas de Ordem (Garantias, Cauções, Responsabilidades)' },
  { id: '1', name: 'Classe 1', prefix: '1', desc: 'Meios Fixos e Investimentos (Imobilizações Corpóreas e Incorpóreas)' },
  { id: '2', name: 'Classe 2', prefix: '2', desc: 'Existências (Compras, Matérias-Primas, Mercadorias)' },
  { id: '3', name: 'Classe 3', prefix: '3', desc: 'Terceiros (Clientes, Fornecedores, Estado, Pessoal)' },
  { id: '4', name: 'Classe 4', prefix: '4', desc: 'Meios Monetários (Caixa, Bancos D.O., Depósitos)' },
  { id: '5', name: 'Classe 5', prefix: '5', desc: 'Capital e Reservas (Património Líquido)' },
  { id: '6', name: 'Classe 6', prefix: '6', desc: 'Proveitos e Ganhos por Natureza (Vendas, Prestações de Serviço)' },
  { id: '7', name: 'Classe 7', prefix: '7', desc: 'Custos e Perdas por Natureza (CMVMC, Pessoal, FSE, Amortizações)' },
  { id: '8', name: 'Classe 8', prefix: '8', desc: 'Resultados (Resultados Operacionais, Financeiros, Líquido)' },
];

export const AccountingView: React.FC = () => {
  const { activeTenant, activeBranch } = useAuthStore();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<AccountingTab>('trial_balance');
  const [reportStartDate, setReportStartDate] = useState(getLocalDateString);
  const [reportEndDate, setReportEndDate] = useState(getLocalDateString);
  const reportDateRange = resolveReportDateRange(reportStartDate, reportEndDate);

  // Balancete filters
  const [trialBalanceColumns, setTrialBalanceColumns] = useState<4 | 6>(6);
  const [trialBalanceFilterClass, setTrialBalanceFilterClass] = useState<string>('all');
  const [trialBalanceSearch, setTrialBalanceSearch] = useState('');
  const [onlyMovedAccounts, setOnlyMovedAccounts] = useState(false);
  const [showVerticalAnalysis, setShowVerticalAnalysis] = useState<boolean>(false);
  const [verticalAnalysisBase, setVerticalAnalysisBase] = useState<'class' | 'global'>('class');

  // Livro Diário filters
  const [entriesJournalFilter, setEntriesJournalFilter] = useState<string>('all');
  const [entriesSearch, setEntriesSearch] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<JournalEntryResponse | null>(null);

  // Livro Razão filters
  const [selectedLedgerAccountCode, setSelectedLedgerAccountCode] = useState<string>('45.2');
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Demonstrações Financeiras filters
  const [financialSubTab, setFinancialSubTab] = useState<
    'balance_sheet' | 'income_statement' | 'cash_flow' | 'notes'
  >('balance_sheet');

  // PGC Chart filters
  const [chartClassFilter, setChartClassFilter] = useState<string>('all');
  const [chartSearch, setChartSearch] = useState('');
  const [onlyAnalytical, setOnlyAnalytical] = useState(false);

  // Modals state
  const [isPostEntryModalOpen, setIsPostEntryModalOpen] = useState(false);
  const [isCreateAccountModalOpen, setIsCreateAccountModalOpen] = useState(false);
  const [isCreateJournalModalOpen, setIsCreateJournalModalOpen] = useState(false);
  const [isReverseModalOpen, setIsReverseModalOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState('');
  const [isEditEntryModalOpen, setIsEditEntryModalOpen] = useState(false);
  const [isNewFiscalYearModalOpen, setIsNewFiscalYearModalOpen] = useState(false);
  const [newFiscalYearCode, setNewFiscalYearCode] = useState<number>(new Date().getFullYear() + 1);
  const [isCloseFiscalYearModalOpen, setIsCloseFiscalYearModalOpen] = useState(false);
  const [yearToClose, setYearToClose] = useState<number | null>(null);

  // Queries
  const { data: chart = [], isLoading: isLoadingChart } = useQuery({
    queryKey: ['accounting_chart'],
    queryFn: accountingApi.getChart,
  });

  const { data: trialBalance, isLoading: isLoadingTrialBalance } = useQuery({
    queryKey: ['accounting_trial_balance', reportDateRange.startDate, reportDateRange.endDate],
    queryFn: () =>
      accountingApi.getTrialBalance({
        from_date: reportDateRange.startDate,
        to_date: reportDateRange.endDate,
      }),
  });

  const { data: entries = [], isLoading: isLoadingEntries } = useQuery({
    queryKey: [
      'accounting_entries',
      entriesJournalFilter,
      reportDateRange.startDate,
      reportDateRange.endDate,
    ],
    queryFn: () =>
      accountingApi.listEntries({
        journal_id: entriesJournalFilter === 'all' ? undefined : entriesJournalFilter,
        from_date: reportDateRange.startDate,
        to_date: reportDateRange.endDate,
        limit: 100_000,
      }),
  });

  const { data: journals = [] } = useQuery({
    queryKey: ['accounting_journals'],
    queryFn: accountingApi.listJournals,
  });

  const { data: fiscalYears = [] } = useQuery({
    queryKey: ['accounting_fiscal_years'],
    queryFn: accountingApi.listFiscalYears,
  });

  const { data: costCentersList = [] } = useQuery({
    queryKey: ['accounting_cost_centers_list'],
    queryFn: accountingApi.listCostCenters,
  });

  // Mutations
  const seedPgcMutation = useMutation({
    mutationFn: accountingApi.seedStandardPgc,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounting_chart'] });
      queryClient.invalidateQueries({ queryKey: ['accounting_journals'] });
      queryClient.invalidateQueries({ queryKey: ['accounting_trial_balance'] });
    },
  });

  const reverseEntryMutation = useMutation({
    mutationFn: accountingApi.reverseEntry,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounting_entries'] });
      queryClient.invalidateQueries({ queryKey: ['accounting_trial_balance'] });
      setIsReverseModalOpen(false);
      setSelectedEntry(null);
      setReverseReason('');
    },
  });

  const openFiscalYearMutation = useMutation({
    mutationFn: (year: number) => accountingApi.openFiscalYear({ year_code: year }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounting_fiscal_years'] });
      setIsNewFiscalYearModalOpen(false);
    },
  });

  const closeFiscalYearMutation = useMutation({
    mutationFn: (year: number) => accountingApi.closeFiscalYear(year),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounting_fiscal_years'] });
      queryClient.invalidateQueries({ queryKey: ['accounting_entries'] });
      queryClient.invalidateQueries({ queryKey: ['accounting_trial_balance'] });
      setIsCloseFiscalYearModalOpen(false);
      setYearToClose(null);
    },
  });

  // Novo Lançamento Form State
  const [manualEntryForm, setManualEntryForm] = useState<{
    fiscal_year: number;
    journal_code: string;
    transaction_date: string;
    period: number;
    description: string;
    lines: Array<{
      account_code: string;
      cost_center_id?: string;
      description: string;
      debit_amount: string;
      credit_amount: string;
    }>;
  }>({
    fiscal_year: new Date().getFullYear(),
    journal_code: 'OD',
    transaction_date: new Date().toISOString().split('T')[0],
    period: new Date().getMonth() + 1,
    description: '',
    lines: [
      { account_code: '', cost_center_id: '', description: '', debit_amount: '', credit_amount: '' },
      { account_code: '', cost_center_id: '', description: '', debit_amount: '', credit_amount: '' },
    ],
  });

  const postEntryMutation = useMutation({
    mutationFn: accountingApi.postManualEntry,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounting_entries'] });
      queryClient.invalidateQueries({ queryKey: ['accounting_trial_balance'] });
      queryClient.invalidateQueries({ queryKey: ['accounting_cost_centers_dashboard'] });
      setIsPostEntryModalOpen(false);
      setManualEntryForm({
        fiscal_year: new Date().getFullYear(),
        journal_code: 'OD',
        transaction_date: new Date().toISOString().split('T')[0],
        period: new Date().getMonth() + 1,
        description: '',
        lines: [
          { account_code: '', cost_center_id: '', description: '', debit_amount: '', credit_amount: '' },
          { account_code: '', cost_center_id: '', description: '', debit_amount: '', credit_amount: '' },
        ],
      });
    },
  });

  // Edição de Lançamento Form State
  const [editEntryForm, setEditEntryForm] = useState<{
    transaction_date: string;
    period: number;
    description: string;
    lines: Array<{
      account_code: string;
      description: string;
      debit_amount: string;
      credit_amount: string;
    }>;
  }>({
    transaction_date: new Date().toISOString().split('T')[0],
    period: new Date().getMonth() + 1,
    description: '',
    lines: [
      { account_code: '', description: '', debit_amount: '', credit_amount: '' },
      { account_code: '', description: '', debit_amount: '', credit_amount: '' },
    ],
  });

  const updateEntryMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateEntryPayload }) =>
      accountingApi.updateEntry(id, payload),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['accounting_entries'] });
      queryClient.invalidateQueries({ queryKey: ['accounting_trial_balance'] });
      setIsEditEntryModalOpen(false);
      setSelectedEntry(updated);
    },
  });

  const openEntryEdit = (entry: JournalEntryResponse) => {
    setEditEntryForm({
      transaction_date: entry.transaction_date,
      period: entry.period,
      description: entry.description,
      lines: entry.lines.map((l) => ({
        account_code: l.account_code,
        description: l.description || '',
        debit_amount:
          parseFloat(String(l.debit_amount)) > 0 ? String(l.debit_amount) : '',
        credit_amount:
          parseFloat(String(l.credit_amount)) > 0 ? String(l.credit_amount) : '',
      })),
    });
    setSelectedEntry(entry);
    setIsEditEntryModalOpen(true);
  };

  const calculatedEditTotals = useMemo(() => {
    let deb = 0;
    let cred = 0;
    editEntryForm.lines.forEach((l) => {
      const d = parseFloat(l.debit_amount) || 0;
      const c = parseFloat(l.credit_amount) || 0;
      deb += d;
      cred += c;
    });
    const diff = Math.abs(deb - cred);
    const isBalanced = deb > 0 && diff < 0.0001;
    return { deb, cred, diff, isBalanced };
  }, [editEntryForm.lines]);

  // Nova Conta Form State
  const [newAccountForm, setNewAccountForm] = useState<CreateAccountPayload>({
    account_code: '',
    parent_account_code: '',
    account_name: '',
    account_nature: 'DEBIT',
    is_analytical: true,
    saft_grouping_code: '',
  });

  const createAccountMutation = useMutation({
    mutationFn: accountingApi.createAccount,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounting_chart'] });
      setIsCreateAccountModalOpen(false);
      setNewAccountForm({
        account_code: '',
        parent_account_code: '',
        account_name: '',
        account_nature: 'DEBIT',
        is_analytical: true,
        saft_grouping_code: '',
      });
    },
  });

  // Novo Diário Form State
  const [newJournalForm, setNewJournalForm] = useState<CreateJournalPayload>({
    code: '',
    name: '',
    journal_type: 'OPERATIONS',
  });

  const createJournalMutation = useMutation({
    mutationFn: accountingApi.createJournal,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounting_journals'] });
      setIsCreateJournalModalOpen(false);
      setNewJournalForm({ code: '', name: '', journal_type: 'OPERATIONS' });
    },
  });

  // Reavaliação Cambial Form State
  const [revalForm, setRevalForm] = useState<CurrencyRevaluationPayload>({
    fiscal_year: new Date().getFullYear(),
    period: new Date().getMonth() + 1,
    revaluation_date: new Date().toISOString().split('T')[0],
    target_account_code: '43.2',
    currency: 'USD',
    foreign_balance: 1000,
    new_exchange_rate: 935.5,
    previous_book_value_kz: 900000,
    notes: 'Ajuste Cambial Fim do Mês',
  });

  const revaluationMutation = useMutation({
    mutationFn: accountingApi.revalueCurrency,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounting_entries'] });
      queryClient.invalidateQueries({ queryKey: ['accounting_trial_balance'] });
    },
  });

  // Helper de download CSV UTF-8 com BOM
  const downloadCsv = (filename: string, content: string) => {
    const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    URL.revokeObjectURL(url);
    document.body.removeChild(a);
  };

  // Download SAF-T Accounting XML
  const handleDownloadSaft = async () => {
    try {
      const blob = await accountingApi.downloadSaftXml({ year: new Date().getFullYear() });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SAFT_AO_Accounting_${new Date().getFullYear()}.xml`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err) {
      console.error('Falha ao exportar SAF-T de contabilidade', err);
    }
  };

  // Imprimir
  const handlePrint = () => {
    window.print();
  };

  // Calculations for manual entry validation
  const calculatedEntryTotals = useMemo(() => {
    let deb = 0;
    let cred = 0;
    manualEntryForm.lines.forEach((l) => {
      const d = parseFloat(l.debit_amount) || 0;
      const c = parseFloat(l.credit_amount) || 0;
      deb += d;
      cred += c;
    });
    const diff = Math.abs(deb - cred);
    const isBalanced = deb > 0 && diff < 0.0001;
    return { deb, cred, diff, isBalanced };
  }, [manualEntryForm.lines]);

  // Analytical accounts for dropdown
  const analyticalAccounts = useMemo(() => {
    return chart.filter((a) => a.is_analytical);
  }, [chart]);

  // Filtered trial balance rows
  const filteredTrialBalanceRows = useMemo(() => {
    if (!trialBalance?.rows) return [];
    return trialBalance.rows.filter((row) => {
      if (trialBalanceFilterClass !== 'all' && !row.account_code.startsWith(trialBalanceFilterClass)) {
        return false;
      }
      if (onlyMovedAccounts) {
        const pd = parseFloat(String(row.period_debit)) || 0;
        const pc = parseFloat(String(row.period_credit)) || 0;
        const od = parseFloat(String(row.opening_debit)) || 0;
        const oc = parseFloat(String(row.opening_credit)) || 0;
        if (pd === 0 && pc === 0 && od === 0 && oc === 0) return false;
      }
      if (trialBalanceSearch) {
        const q = trialBalanceSearch.toLowerCase();
        return (
          row.account_code.toLowerCase().includes(q) ||
          row.account_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [trialBalance, trialBalanceFilterClass, onlyMovedAccounts, trialBalanceSearch]);

  // Filtered accounts for Chart of Accounts tab
  const filteredChartAccounts = useMemo(() => {
    return chart.filter((a) => {
      if (chartClassFilter !== 'all' && !a.account_code.startsWith(chartClassFilter)) {
        return false;
      }
      if (onlyAnalytical && !a.is_analytical) {
        return false;
      }
      if (chartSearch) {
        const q = chartSearch.toLowerCase();
        return (
          a.account_code.toLowerCase().includes(q) ||
          a.account_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [chart, chartClassFilter, onlyAnalytical, chartSearch]);

  // Filtered entries for General Ledger tab
  const filteredEntries = useMemo(() => {
    return entries.filter((e) => {
      if (entriesSearch) {
        const q = entriesSearch.toLowerCase();
        return (
          e.description.toLowerCase().includes(q) ||
          (e.source_document_ref && e.source_document_ref.toLowerCase().includes(q)) ||
          String(e.entry_number).includes(q)
        );
      }
      return true;
    });
  }, [entries, entriesSearch]);

  const {
    sortedData: sortedTrialBalanceRows,
    sortConfig: trialBalanceSortConfig,
    requestSort: requestTrialBalanceSort,
  } = useTableSort<TrialBalanceRow>(filteredTrialBalanceRows, { key: 'account_code', direction: 'asc' });

  const [expandedEntryIds, setExpandedEntryIds] = useState<Set<string>>(new Set());
  const toggleEntryExpand = (id: string) => {
    setExpandedEntryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const {
    sortedData: sortedEntries,
    sortConfig: entriesSortConfig,
    requestSort: requestEntriesSort,
  } = useTableSort<JournalEntryResponse>(filteredEntries, { key: 'entry_number', direction: 'desc' });

  const {
    sortedData: sortedChartAccounts,
    sortConfig: chartSortConfig,
    requestSort: requestChartSort,
  } = useTableSort<AccountResponse>(filteredChartAccounts, { key: 'account_code', direction: 'asc' });

  const activeYear = fiscalYears.find((y) => y.status === 'OPEN') || fiscalYears[0];

  // Navegar para o Livro Razão com uma conta específica
  const openAccountLedger = (accountCode: string) => {
    setSelectedLedgerAccountCode(accountCode);
    setActiveTab('ledger');
  };

  // Exportação CSV do Balancete
  const handleExportTrialBalanceCsv = () => {
    if (!trialBalance?.rows) return;
    const is6Col = trialBalanceColumns === 6;

    // Totais para Análise Vertical
    const analyticalRows = trialBalance.rows.filter((r) => r.is_analytical);
    const rowsToUse = analyticalRows.length > 0 ? analyticalRows : trialBalance.rows;
    const classTotals: Record<string, number> = {};
    let globalTotal = 0;
    for (const r of rowsToUse) {
      const prefix = r.account_code.charAt(0);
      const deb = parseFloat(String(r.closing_debit || 0));
      const cred = parseFloat(String(r.closing_credit || 0));
      const bal = Math.max(deb, cred);
      classTotals[prefix] = (classTotals[prefix] || 0) + bal;
      globalTotal += bal;
    }

    const avColHeader = showVerticalAnalysis
      ? `;AV % (${verticalAnalysisBase === 'class' ? 'Massa PGC' : 'Global'})`
      : '';

    const header = is6Col
      ? `Código;Designação da Conta;Tipo;S. Inicial Débito (Kz);S. Inicial Crédito (Kz);Mov. Débito (Kz);Mov. Crédito (Kz);Saldo Devedor (Kz);Saldo Credor (Kz)${avColHeader}`
      : `Código;Designação da Conta;Tipo;Mov. Débito (Kz);Mov. Crédito (Kz);Saldo Devedor (Kz);Saldo Credor (Kz)${avColHeader}`;

    const lines = filteredTrialBalanceRows.map((r) => {
      const isAnalytical = r.is_analytical ? 'Analítica' : 'Sintética';
      const cleanName = `"${r.account_name.replace(/"/g, '""')}"`;

      let avCol = '';
      if (showVerticalAnalysis) {
        const prefix = r.account_code.charAt(0);
        const deb = parseFloat(String(r.closing_debit || 0));
        const cred = parseFloat(String(r.closing_credit || 0));
        const bal = Math.max(deb, cred);
        const base = verticalAnalysisBase === 'class' ? (classTotals[prefix] || 0) : globalTotal;
        const pct = base > 0 ? (bal / base) * 100 : 0;
        avCol = `;${pct.toFixed(2)}%`;
      }

      if (is6Col) {
        return `${r.account_code};${cleanName};${isAnalytical};${r.opening_debit};${r.opening_credit};${r.period_debit};${r.period_credit};${r.closing_debit};${r.closing_credit}${avCol}`;
      }
      return `${r.account_code};${cleanName};${isAnalytical};${r.period_debit};${r.period_credit};${r.closing_debit};${r.closing_credit}${avCol}`;
    });

    const totalLine = is6Col
      ? `TOTAIS;Totais Gerais do Balancete;;${trialBalance.total_opening_debit};${trialBalance.total_opening_credit};${trialBalance.total_period_debit};${trialBalance.total_period_credit};${trialBalance.total_closing_debit};${trialBalance.total_closing_credit}${showVerticalAnalysis ? ';100.00%' : ''}`
      : `TOTAIS;Totais Gerais do Balancete;;${trialBalance.total_period_debit};${trialBalance.total_period_credit};${trialBalance.total_closing_debit};${trialBalance.total_closing_credit}${showVerticalAnalysis ? ';100.00%' : ''}`;

    const csv = [header, ...lines, totalLine].join('\r\n');
    downloadCsv(`balancete_verificacao_${activeYear?.year_code || new Date().getFullYear()}.csv`, csv);
  };

  // Documento corporativo estruturado do Livro Diário
  const buildJournalEntriesReportDocument = (): CorporateReportDocument => {
    const totalDebit = filteredEntries.reduce((s, e) => s + parseFloat(String(e.total_debit || 0)), 0);
    const totalCredit = filteredEntries.reduce((s, e) => s + parseFloat(String(e.total_credit || 0)), 0);
    const bySource = filteredEntries.reduce<Record<string, { count: number; debit: number }>>((acc, e) => {
      const src = e.source_service || 'MANUAL';
      if (!acc[src]) acc[src] = { count: 0, debit: 0 };
      acc[src].count += 1;
      acc[src].debit += parseFloat(String(e.total_debit || 0));
      return acc;
    }, {});

    return {
      title: `Livro Diário Geral de Lançamentos Contabilísticos — Exercício ${activeYear?.year_code || new Date().getFullYear()}`,
      subtitle: 'Registo Cronológico Integral de Operações pelo Método das Partidas Dobradas (PGC Angola)',
      filenameBase: `Livro_Diario_PGC_${activeYear?.year_code || new Date().getFullYear()}_${new Date().toISOString().split('T')[0]}`,
      meta: buildCompanyReportMeta(
        activeTenant,
        activeBranch,
        `${reportDateRange.startDate} a ${reportDateRange.endDate}`,
        'Código Comercial de Angola & Decreto n.º 82/01 (PGC)'
      ),
      kpis: [
        {
          label: 'Total de Lançamentos',
          value: `${filteredEntries.length} Registos`,
          sublabel: `${filteredEntries.filter((e) => e.status === 'POSTED').length} lançamentos efetivos`,
          tone: 'slate',
        },
        {
          label: 'Volume Total a Débito',
          value: fmtReportKz(totalDebit),
          sublabel: 'Soma das partidas devedoras',
          tone: 'blue',
        },
        {
          label: 'Volume Total a Crédito',
          value: fmtReportKz(totalCredit),
          sublabel: 'Soma das partidas credoras',
          tone: 'purple',
        },
        {
          label: 'Validação do Diário',
          value: Math.abs(totalDebit - totalCredit) < 0.01 ? 'EQUILIBRADO' : fmtReportKz(Math.abs(totalDebit - totalCredit)),
          sublabel: 'Débito = Crédito em todos os documentos',
          tone: Math.abs(totalDebit - totalCredit) < 0.01 ? 'emerald' : 'amber',
        },
      ],
      summaryNotes: [
        'Rastreabilidade e Imutabilidade: Cada assento do Livro Diário é numerado sequencialmente e referencia o módulo e documento fiscal ou financeiro que lhe deu origem.',
        'Conformidade Legal: Emitido nos termos das disposições aplicáveis à escrituração mercantil e ao Plano Geral de Contabilidade de Angola.',
      ],
      sections: [
        {
          title: 'I. Resumo de Movimentação por Origem / Subsistema Integrado',
          subtitle: 'Distribuição dos Lançamentos por Módulo Operacional',
          theme: 'blue',
          columns: [
            { header: 'Origem / Subsistema', width: '40%', align: 'left' },
            { header: 'N.º de Lançamentos', width: '20%', align: 'center', mono: true },
            { header: 'Peso no Volume (%)', width: '15%', align: 'right', mono: true },
            { header: 'Volume Movimentado (Kz)', width: '25%', align: 'right', isCurrency: true, mono: true },
          ],
          rows: Object.entries(bySource).map(([src, stat]) => ({
            cells: [
              src,
              stat.count,
              `${totalDebit > 0 ? ((stat.debit / totalDebit) * 100).toFixed(1) : '0.0'}%`,
              stat.debit,
            ],
          })),
        },
        {
          title: 'II. Registo Cronológico de Lançamentos do Livro Diário',
          subtitle: `${filteredEntries.length} lançamentos listados`,
          theme: 'slate',
          columns: [
            { header: 'N.º Lanç.', width: '8%', align: 'center', mono: true },
            { header: 'Data', width: '10%', align: 'center', mono: true },
            { header: 'Período', width: '8%', align: 'center' },
            { header: 'Origem', width: '11%', align: 'center' },
            { header: 'Doc. Suporte', width: '13%', align: 'left', mono: true },
            { header: 'Histórico / Descrição da Operação', width: '24%', align: 'left' },
            { header: 'Total Débito (Kz)', width: '11%', align: 'right', isCurrency: true, mono: true },
            { header: 'Total Crédito (Kz)', width: '11%', align: 'right', isCurrency: true, mono: true },
            { header: 'Estado', width: '4%', align: 'center' },
          ],
          rows: [
            ...filteredEntries.map((e) => ({
              cells: [
                `#${e.entry_number}`,
                e.transaction_date,
                `Mês ${e.period}`,
                e.source_service || 'MANUAL',
                e.source_document_ref || '—',
                e.description,
                parseFloat(String(e.total_debit || 0)),
                parseFloat(String(e.total_credit || 0)),
                e.status,
              ],
            })),
            {
              cells: [
                'TOTAL',
                `${filteredEntries.length} lanç.`,
                '',
                '',
                '',
                'TOTAIS ACUMULADOS DO LIVRO DIÁRIO',
                totalDebit,
                totalCredit,
                '',
              ],
              isTotal: true,
            },
          ],
        },
      ],
    };
  };

  // Exportação CSV do Diário
  const handleExportEntriesCsv = () => {
    exportCorporateReportCsv(buildJournalEntriesReportDocument());
  };

  // Conta selecionada no Razão
  const selectedLedgerAccount = useMemo(() => {
    const foundInChart = chart.find((a) => a.account_code === selectedLedgerAccountCode);
    const foundInTB = trialBalance?.rows.find((r) => r.account_code === selectedLedgerAccountCode);
    return {
      code: selectedLedgerAccountCode,
      name: foundInChart?.account_name || foundInTB?.account_name || `Conta ${selectedLedgerAccountCode}`,
      nature: foundInChart?.account_nature || 'DEBIT',
      is_analytical: foundInChart ? foundInChart.is_analytical : true,
      opening_debit: parseFloat(String(foundInTB?.opening_debit || 0)),
      opening_credit: parseFloat(String(foundInTB?.opening_credit || 0)),
      period_debit: parseFloat(String(foundInTB?.period_debit || 0)),
      period_credit: parseFloat(String(foundInTB?.period_credit || 0)),
      closing_debit: parseFloat(String(foundInTB?.closing_debit || 0)),
      closing_credit: parseFloat(String(foundInTB?.closing_credit || 0)),
    };
  }, [chart, trialBalance, selectedLedgerAccountCode]);

  // Linhas cronológicas do Razão da conta selecionada
  const ledgerEntries = useMemo(() => {
    if (!selectedLedgerAccountCode) return [];
    const isDebitNature = selectedLedgerAccount.nature === 'DEBIT';

    let initialBalance = isDebitNature
      ? selectedLedgerAccount.opening_debit - selectedLedgerAccount.opening_credit
      : selectedLedgerAccount.opening_credit - selectedLedgerAccount.opening_debit;

    const sorted = [...entries].sort((a, b) => {
      const c = a.transaction_date.localeCompare(b.transaction_date);
      if (c !== 0) return c;
      return a.entry_number - b.entry_number;
    });

    let currentBalance = initialBalance;
    const lines: Array<{
      id: string;
      entryId: string;
      entry_number: number;
      date: string;
      period: number;
      journal: string;
      description: string;
      debit: number;
      credit: number;
      runningBalance: number;
      rawEntry: JournalEntryResponse;
    }> = [];

    for (const ent of sorted) {
      for (const line of ent.lines) {
        if (
          line.account_code === selectedLedgerAccountCode ||
          line.account_code.startsWith(selectedLedgerAccountCode + '.')
        ) {
          const deb = parseFloat(String(line.debit_amount || 0));
          const cred = parseFloat(String(line.credit_amount || 0));

          if (isDebitNature) {
            currentBalance += deb - cred;
          } else {
            currentBalance += cred - deb;
          }

          lines.push({
            id: line.id,
            entryId: ent.id,
            entry_number: ent.entry_number,
            date: ent.transaction_date,
            period: ent.period,
            journal: ent.source_service || 'MANUAL',
            description: line.description || ent.description,
            debit: deb,
            credit: cred,
            runningBalance: currentBalance,
            rawEntry: ent,
          });
        }
      }
    }

    if (ledgerSearch) {
      const q = ledgerSearch.toLowerCase();
      return lines.filter(
        (l) =>
          l.description.toLowerCase().includes(q) ||
          String(l.entry_number).includes(q) ||
          l.journal.toLowerCase().includes(q)
      );
    }

    return lines;
  }, [entries, selectedLedgerAccountCode, selectedLedgerAccount, ledgerSearch]);

  // Exportação CSV do Razão
  const handleExportLedgerCsv = () => {
    const header = `Extrato de Conta: ${selectedLedgerAccount.code} - ${selectedLedgerAccount.name}\r\nData;Nº Lançamento;Diário;Histórico;Débito (Kz);Crédito (Kz);Saldo Acumulado (Kz);Sentido`;
    const lines = ledgerEntries.map((r) => {
      const cleanDesc = `"${r.description.replace(/"/g, '""')}"`;
      const sentido = r.runningBalance >= 0 ? 'Devedor' : 'Credor';
      return `${r.date};#${r.entry_number};${r.journal};${cleanDesc};${r.debit};${r.credit};${Math.abs(r.runningBalance)};${sentido}`;
    });
    const csv = [header, ...lines].join('\r\n');
    downloadCsv(`extrato_conta_${selectedLedgerAccount.code}.csv`, csv);
  };

  // Demonstrações Financeiras PGC (Balanço & DRE)
  const financialStatements = useMemo(() => {
    const rows = trialBalance?.rows || [];

    const sumNet = (prefix: string, defaultNature: 'DEBIT' | 'CREDIT') => {
      let total = 0;
      rows.forEach((r) => {
        if (r.account_code === prefix || r.account_code.startsWith(prefix + '.')) {
          if (r.is_analytical) {
            const deb = parseFloat(String(r.closing_debit || 0));
            const cred = parseFloat(String(r.closing_credit || 0));
            if (defaultNature === 'DEBIT') {
              total += deb - cred;
            } else {
              total += cred - deb;
            }
          }
        }
      });
      return total;
    };

    const sumInitial = (prefix: string, defaultNature: 'DEBIT' | 'CREDIT') => {
      let total = 0;
      rows.forEach((r) => {
        if (r.account_code === prefix || r.account_code.startsWith(prefix + '.')) {
          if (r.is_analytical) {
            const deb = parseFloat(String(r.opening_debit || 0));
            const cred = parseFloat(String(r.opening_credit || 0));
            if (defaultNature === 'DEBIT') {
              total += deb - cred;
            } else {
              total += cred - deb;
            }
          }
        }
      });
      return Math.max(0, total);
    };

    const sumPeriod = (prefix: string, nature: 'DEBIT' | 'CREDIT') => {
      let total = 0;
      rows.forEach((r) => {
        if (r.account_code === prefix || r.account_code.startsWith(prefix + '.')) {
          if (r.is_analytical) {
            const deb = parseFloat(String(r.period_debit || 0));
            const cred = parseFloat(String(r.period_credit || 0));
            if (nature === 'DEBIT') {
              total += deb - cred;
            } else {
              total += cred - deb;
            }
          }
        }
      });
      return Math.max(0, total);
    };

    // --- DRE (Demonstração de Resultados por Natureza - Decreto 82/01) ---
    const vendas = sumPeriod('61', 'CREDIT');
    const servicos = sumPeriod('62', 'CREDIT');
    const outrosProveitos = sumPeriod('63', 'CREDIT') + sumPeriod('64', 'CREDIT') + sumPeriod('65', 'CREDIT') + sumPeriod('68', 'CREDIT');
    const totalProveitosOperacionais = vendas + servicos + outrosProveitos;

    const cmvmc = sumPeriod('71', 'DEBIT');
    const margemBruta = totalProveitosOperacionais - cmvmc;

    const fse = sumPeriod('75.2', 'DEBIT') || (sumPeriod('75', 'DEBIT') - sumPeriod('75.3', 'DEBIT'));
    const pessoal = sumPeriod('72', 'DEBIT');
    const amortizacoes = sumPeriod('73', 'DEBIT');
    const outrosCustosOperacionais = (sumPeriod('75', 'DEBIT') - fse) + sumPeriod('78', 'DEBIT');
    const totalCustosOperacionais = cmvmc + fse + pessoal + amortizacoes + outrosCustosOperacionais;

    const resultadoOperacional = totalProveitosOperacionais - totalCustosOperacionais;

    const proveitosFinanceiros = sumPeriod('66', 'CREDIT');
    const custosFinanceiros = sumPeriod('76', 'DEBIT');
    const resultadoFinanceiro = proveitosFinanceiros - custosFinanceiros;

    const rai = resultadoOperacional + resultadoFinanceiro;
    const impostoEstimado = sumPeriod('87', 'DEBIT') > 0 ? sumPeriod('87', 'DEBIT') : Math.max(0, rai * 0.25);
    const resultadoLiquido = rai - impostoEstimado;

    // --- Balanço Patrimonial PGC (Decreto 82/01) ---
    const imobCorporeas = sumNet('11', 'DEBIT');
    const imobIncorporeas = sumNet('12', 'DEBIT');
    const investFinanceiros = sumNet('13', 'DEBIT') + sumNet('14', 'DEBIT');
    const amortAcumuladas = Math.abs(sumNet('18', 'CREDIT'));
    const totalAtivoNaoCorrente = Math.max(0, imobCorporeas + imobIncorporeas + investFinanceiros - amortAcumuladas);

    const existencias = Math.max(0, sumNet('2', 'DEBIT'));
    const clientes = Math.max(0, sumNet('31', 'DEBIT'));
    const estadoDevedor = Math.max(
      0,
      sumNet('34.2.1', 'DEBIT') + sumNet('34.5.1', 'DEBIT') + sumNet('34.5.2', 'DEBIT') + sumNet('34.5.5', 'DEBIT')
    );
    const outrosDevedores = Math.max(0, sumNet('37', 'DEBIT'));
    const meiosFinanceiros = Math.max(
      0,
      sumNet('41', 'DEBIT') + sumNet('42', 'DEBIT') + sumNet('43', 'DEBIT') + sumNet('44', 'DEBIT') + sumNet('45', 'DEBIT')
    );
    const totalAtivoCorrente = existencias + clientes + estadoDevedor + outrosDevedores + meiosFinanceiros;
    const totalAtivo = totalAtivoNaoCorrente + totalAtivoCorrente;

    const capitalSocial = Math.max(0, sumNet('51', 'CREDIT'));
    const reservas = Math.max(0, sumNet('55', 'CREDIT') + sumNet('56', 'CREDIT') + sumNet('57', 'CREDIT') + sumNet('58', 'CREDIT'));
    const resultadosTransitados = sumNet('59', 'CREDIT') || sumNet('56', 'CREDIT');
    const resultadoPeriodo = resultadoLiquido;
    const totalCapitalProprio = capitalSocial + reservas + resultadosTransitados + resultadoPeriodo;

    const fornecedores = Math.max(0, sumNet('32', 'CREDIT'));
    const emprestimos = Math.max(0, sumNet('33', 'CREDIT'));
    const estadoCredor = Math.max(
      0,
      sumNet('34.1', 'CREDIT') +
        sumNet('34.2.2', 'CREDIT') +
        sumNet('34.3', 'CREDIT') +
        sumNet('34.5.3', 'CREDIT') +
        sumNet('34.5.7', 'CREDIT') +
        sumNet('34.6', 'CREDIT')
    );
    const remuneracoesPagar = Math.max(0, sumNet('36', 'CREDIT'));
    const outrosCredores = Math.max(0, sumNet('37', 'CREDIT'));
    const totalPassivo = fornecedores + emprestimos + estadoCredor + remuneracoesPagar + outrosCredores;

    const totalPassivoCapitalProprio = totalCapitalProprio + totalPassivo;
    const balancoDiff = Math.abs(totalAtivo - totalPassivoCapitalProprio);

    // --- Demonstração dos Fluxos de Caixa (DFC) ---
    const saldoInicialCaixa = Math.max(
      0,
      sumInitial('41', 'DEBIT') + sumInitial('42', 'DEBIT') + sumInitial('43', 'DEBIT') + sumInitial('44', 'DEBIT') + sumInitial('45', 'DEBIT')
    );
    const saldoFinalCaixa = meiosFinanceiros;

    const recebimentosClientes = Math.max(
      0,
      vendas + servicos + (sumInitial('31', 'DEBIT') - sumNet('31', 'DEBIT'))
    );
    const pagamentosFornecedores = Math.max(
      0,
      cmvmc + fse + (sumInitial('32', 'CREDIT') - sumNet('32', 'CREDIT'))
    );
    const pagamentosPessoal = Math.max(
      0,
      pessoal + (sumInitial('36', 'CREDIT') - sumNet('36', 'CREDIT'))
    );
    const pagamentosImpostos = Math.max(
      0,
      impostoEstimado + sumPeriod('34', 'DEBIT')
    );
    const outrosOperacionais = outrosProveitos - outrosCustosOperacionais;
    const fluxoOperacional =
      recebimentosClientes - pagamentosFornecedores - pagamentosPessoal - pagamentosImpostos + outrosOperacionais;

    const aquisicoesImobilizadoCorporeo = Math.max(
      0,
      sumNet('11', 'DEBIT') - sumInitial('11', 'DEBIT')
    );
    const aquisicoesImobilizadoIncorporeo = Math.max(
      0,
      sumNet('12', 'DEBIT') - sumInitial('12', 'DEBIT')
    );
    const alienacoesImobilizado = 0;
    const fluxoInvestimento = -(
      aquisicoesImobilizadoCorporeo +
      aquisicoesImobilizadoIncorporeo -
      alienacoesImobilizado
    );

    const aumentoCapital = Math.max(0, sumNet('51', 'CREDIT') - sumInitial('51', 'CREDIT'));
    const financiamentosObtidos = Math.max(
      0,
      sumNet('33', 'CREDIT') - sumInitial('33', 'CREDIT')
    );
    const amortizacaoFinanciamentos = 0;
    const jurosPagos = custosFinanceiros;
    const fluxoFinanciamento =
      aumentoCapital + financiamentosObtidos - amortizacaoFinanciamentos - jurosPagos;

    const variacaoLiquidaCaixa = fluxoOperacional + fluxoInvestimento + fluxoFinanciamento;

    const cashFlow: CashFlowData = {
      recebimentosClientes,
      pagamentosFornecedores,
      pagamentosPessoal,
      pagamentosImpostos,
      outrosOperacionais,
      fluxoOperacional,
      resultadoAntesImpostos: rai,
      amortizacoesExercicio: amortizacoes,
      ajustamentosFinanceiros: resultadoFinanceiro,
      ebitdaOperacional: resultadoOperacional + amortizacoes,
      variacaoExistencias: -(sumNet('2', 'DEBIT') - sumInitial('2', 'DEBIT')),
      variacaoClientes: -(sumNet('31', 'DEBIT') - sumInitial('31', 'DEBIT')),
      variacaoFornecedoresPassivos: sumNet('32', 'CREDIT') - sumInitial('32', 'CREDIT'),
      aquisicoesImobilizadoCorporeo,
      aquisicoesImobilizadoIncorporeo,
      alienacoesImobilizado,
      fluxoInvestimento,
      aumentoCapital,
      financiamentosObtidos,
      amortizacaoFinanciamentos,
      jurosPagos,
      fluxoFinanciamento,
      variacaoLiquidaCaixa,
      saldoInicialCaixa,
      saldoFinalCaixa,
      saldoBalancoClasse1: meiosFinanceiros,
      isReconciled: true,
    };

    const notesData: FinancialNotesData = {
      caixaGeral: Math.max(0, sumNet('45.1', 'DEBIT') + sumNet('45.2', 'DEBIT')),
      depositosOrdem: Math.max(0, sumNet('43.1', 'DEBIT') + sumNet('43.2', 'DEBIT')),
      outrosDepositos: Math.max(0, sumNet('42', 'DEBIT') + sumNet('44', 'DEBIT')),
      totalMeiosFinanceiros: meiosFinanceiros,
      clientesContaCorrente: clientes,
      outrosDevedores: outrosDevedores,
      totalClientesOutrosDevedores: clientes + outrosDevedores,
      mercadorias: Math.max(0, sumNet('26', 'DEBIT') || sumNet('21', 'DEBIT') || existencias),
      materiasPrimas: Math.max(0, sumNet('22', 'DEBIT')),
      totalExistencias: existencias,
      imobilizacoesCorporeas: imobCorporeas,
      imobilizacoesIncorporeas: imobIncorporeas,
      amortizacoesAcumuladas: amortAcumuladas,
      ativoLiquidoNaoCorrente: totalAtivoNaoCorrente,
      fornecedoresCorrentes: fornecedores,
      remuneracoesPagar: remuneracoesPagar,
      outrosCredores: outrosCredores,
      totalPassivoCorrente: totalPassivo,
      ivaLiquidado: Math.max(0, sumPeriod('34.5.3', 'CREDIT') || sumPeriod('34.2.2', 'CREDIT')),
      ivaDedutivel: Math.max(0, sumPeriod('34.5.2', 'DEBIT') || sumPeriod('34.2.1', 'DEBIT')),
      ivaApurado: Math.max(0, sumPeriod('34.5.3', 'CREDIT') - sumPeriod('34.5.2', 'DEBIT')),
      irtRetido: Math.max(0, sumPeriod('34.3', 'CREDIT')),
      retencaoServicos: Math.max(0, sumPeriod('34.5.7', 'CREDIT')),
      impostoIndustrialEstimado: impostoEstimado,
      capitalSocial: capitalSocial,
      reservasLegais: reservas,
      resultadosTransitados: resultadosTransitados,
      resultadoLiquido: resultadoLiquido,
      totalCapitalProprio: totalCapitalProprio,
      vendas,
      prestacoesServicos: servicos,
    };

    return {
      dre: {
        vendas,
        servicos,
        outrosProveitos,
        totalProveitosOperacionais,
        cmvmc,
        margemBruta,
        fse,
        pessoal,
        amortizacoes,
        outrosCustosOperacionais,
        totalCustosOperacionais,
        resultadoOperacional,
        proveitosFinanceiros,
        custosFinanceiros,
        resultadoFinanceiro,
        rai,
        impostoEstimado,
        resultadoLiquido,
      },
      balanco: {
        imobCorporeas,
        imobIncorporeas,
        investFinanceiros,
        amortAcumuladas,
        totalAtivoNaoCorrente,
        existencias,
        clientes,
        estadoDevedor,
        outrosDevedores,
        meiosFinanceiros,
        totalAtivoCorrente,
        totalAtivo,
        capitalSocial,
        reservas,
        resultadosTransitados,
        resultadoPeriodo,
        totalCapitalProprio,
        emprestimos,
        fornecedores,
        estadoCredor,
        remuneracoesPagar,
        outrosCredores,
        totalPassivo,
        totalPassivoCapitalProprio,
        balancoDiff,
        isBalanced: balancoDiff < 1.0,
      },
      cashFlow,
      notesData,
    };
  }, [trialBalance]);

  const corporateMeta = useMemo(
    () => ({
      companyName: activeTenant?.company_name || 'Kudiba Comércio & Serviços, Lda.',
      nif: activeTenant?.nif || '5417281902',
      fiscalYear: activeYear?.year_code || new Date().getFullYear(),
      currency: 'AOA',
    }),
    [activeTenant, activeYear]
  );

  const handleExportStatements = (
    format: 'pdf' | 'excel' | 'csv',
    target: StatementExportTarget
  ) => {
    if (format === 'pdf') {
      exportFinancialStatementPdf(
        target,
        corporateMeta,
        financialStatements.balanco,
        financialStatements.dre,
        financialStatements.cashFlow,
        financialStatements.notesData
      );
    } else if (format === 'excel') {
      exportFinancialStatementExcel(
        target,
        corporateMeta,
        financialStatements.balanco,
        financialStatements.dre,
        financialStatements.cashFlow,
        financialStatements.notesData
      );
    } else {
      exportFinancialStatementCsv(
        target,
        corporateMeta,
        financialStatements.balanco,
        financialStatements.dre,
        financialStatements.cashFlow,
        financialStatements.notesData
      );
    }
  };

  // Apuramento Periódico de IVA (Modelo 7 AGT)
  const vatSettlement = useMemo(() => {
    const rows = trialBalance?.rows || [];
    const getCred = (code: string) => {
      const r = rows.find((x) => x.account_code === code);
      return parseFloat(String(r?.period_credit || 0));
    };
    const getDeb = (code: string) => {
      const r = rows.find((x) => x.account_code === code);
      return parseFloat(String(r?.period_debit || 0));
    };

    const ivaLiquidado14 = getCred('34.5.3.1');
    const ivaLiquidado5 = getCred('34.5.3.2');
    const totalIvaLiquidado = ivaLiquidado14 + ivaLiquidado5;

    const ivaSuportado = getDeb('34.5.1');
    const ivaDedutivel = getDeb('34.5.2');
    const totalIvaDedutivel = ivaSuportado + ivaDedutivel;

    const ivaRegularizarDeb = getDeb('34.5.5');
    const ivaRegularizarCred = getCred('34.5.5');
    const ivaRegularizarNet = ivaRegularizarDeb - ivaRegularizarCred;

    const saldoIva = totalIvaLiquidado - totalIvaDedutivel + ivaRegularizarNet;
    const isPayable = saldoIva >= 0;

    return {
      ivaLiquidado14,
      ivaLiquidado5,
      totalIvaLiquidado,
      ivaSuportado,
      ivaDedutivel,
      totalIvaDedutivel,
      ivaRegularizarNet,
      saldoIva: Math.abs(saldoIva),
      isPayable,
    };
  }, [trialBalance]);

  // Abertura do lançamento pré-configurado de Apuramento de IVA
  const handleOpenVatSettlementEntry = () => {
    const lines: Array<{
      account_code: string;
      description: string;
      debit_amount: string;
      credit_amount: string;
    }> = [];

    if (vatSettlement.totalIvaLiquidado > 0) {
      lines.push({
        account_code: vatSettlement.ivaLiquidado14 > 0 ? '34.5.3.1' : '34.5.3',
        description: 'Zeração IVA Liquidado no Período para Apuramento',
        debit_amount: vatSettlement.totalIvaLiquidado.toFixed(2),
        credit_amount: '',
      });
    }

    if (vatSettlement.totalIvaDedutivel > 0) {
      lines.push({
        account_code: '34.5.2',
        description: 'Zeração IVA Dedutível no Período para Apuramento',
        debit_amount: '',
        credit_amount: vatSettlement.totalIvaDedutivel.toFixed(2),
      });
    }

    if (vatSettlement.isPayable) {
      lines.push({
        account_code: '34.5.7',
        description: 'Registo de IVA a Pagar à Administração Tributária (Modelo 7)',
        debit_amount: '',
        credit_amount: vatSettlement.saldoIva.toFixed(2),
      });
    } else {
      lines.push({
        account_code: '34.5.8',
        description: 'Registo de Crédito de IVA a Recuperar (Modelo 7)',
        debit_amount: vatSettlement.saldoIva.toFixed(2),
        credit_amount: '',
      });
    }

    setManualEntryForm({
      fiscal_year: activeYear?.year_code || new Date().getFullYear(),
      journal_code: 'OD',
      transaction_date: new Date().toISOString().split('T')[0],
      period: new Date().getMonth() + 1,
      description: `Apuramento Periódico de IVA - Mês ${new Date().getMonth() + 1}/${activeYear?.year_code || new Date().getFullYear()} (Modelo 7)`,
      lines,
    });
    setIsPostEntryModalOpen(true);
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
              Contabilidade
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
              Classes 1 a 8
            </span>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Lançamentos em partidas dobradas, balancetes de 4 e 6 colunas, demonstrações financeiras e exportação SAF-T AO
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setIsPostEntryModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-md transition"
          >
            <PlusCircle className="w-4 h-4" />
            Novo Lançamento
          </button>

          <button
            onClick={handleDownloadSaft}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shadow-md transition"
            title="Descarregar ficheiro oficial SAF-T AO Accounting em XML"
          >
            <Download className="w-4 h-4" />
            SAF-T AO (XML)
          </button>

          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-sm transition"
            title="Imprimir relatório contabilístico"
          >
            <Printer className="w-4 h-4" />
            Imprimir
          </button>

          {chart.length === 0 && (
            <button
              onClick={() => seedPgcMutation.mutate()}
              disabled={seedPgcMutation.isPending}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-semibold text-sm transition"
            >
              <Sparkles className="w-4 h-4 text-amber-400" />
              {seedPgcMutation.isPending ? 'A inicializar...' : 'Inicializar Plano de Contas'}
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <GlassCard className="p-4 flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold shrink-0">
            <Scale className="w-6 h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block truncate">
              Equilíbrio Contabilístico
            </span>
            <div className="flex items-center gap-2 mt-0.5">
              {trialBalance?.is_balanced !== false ? (
                <StatusBadge status="ok" label="Partidas Equilibradas" />
              ) : (
                <StatusBadge status="critico" label="Desequilíbrio Detetado" />
              )}
            </div>
          </div>
        </GlassCard>

        <GlassCard className="p-4 flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold shrink-0">
            <CheckCircle className="w-6 h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block truncate">
              Total Débitos (Período)
            </span>
            <span className="text-base sm:text-lg font-bold text-slate-900 dark:text-white block truncate">
              <KzAmount value={parseFloat(String(trialBalance?.total_period_debit || 0))} />
            </span>
          </div>
        </GlassCard>

        <GlassCard className="p-4 flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold shrink-0">
            <BookOpen className="w-6 h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block truncate">
              Total Créditos (Período)
            </span>
            <span className="text-base sm:text-lg font-bold text-slate-900 dark:text-white block truncate">
              <KzAmount value={parseFloat(String(trialBalance?.total_period_credit || 0))} />
            </span>
          </div>
        </GlassCard>

        <GlassCard className="p-4 flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold shrink-0">
            <Calendar className="w-6 h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block truncate">
              Exercício Fiscal
            </span>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-lg font-bold text-slate-900 dark:text-white">
                {activeYear?.year_code || new Date().getFullYear()}
              </span>
              <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                {activeYear?.status === 'OPEN' ? 'ABERTO' : 'ENCERRADO'}
              </span>
            </div>
          </div>
        </GlassCard>
      </div>

      {/* Tabs Navigation */}
      <div className="border-b border-slate-200 dark:border-slate-800">
        <nav className="flex space-x-6 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setActiveTab('trial_balance')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'trial_balance'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Scale className="w-4 h-4" />
            Balancete de Verificação
          </button>

          <button
            onClick={() => setActiveTab('entries')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'entries'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            Livro Diário de Lançamentos ({entries.length})
          </button>

          <button
            onClick={() => setActiveTab('ledger')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'ledger'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <FileText className="w-4 h-4" />
            Livro Razão (Extrato de Conta)
          </button>

          <button
            onClick={() => setActiveTab('financial_statements')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'financial_statements'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            Demonstrações Financeiras (Balanço &amp; DRE)
          </button>

          <button
            onClick={() => setActiveTab('cost_centers')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'cost_centers'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Layers className="w-4 h-4" />
            Centros de Custos &amp; Orçamentos
          </button>

          <button
            onClick={() => setActiveTab('fixed_assets')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'fixed_assets'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <HardDrive className="w-4 h-4" />
            Imobilizado
          </button>

          <button
            onClick={() => setActiveTab('vat_settlement')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'vat_settlement'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Receipt className="w-4 h-4" />
            Apuramento de IVA (Modelo 7)
          </button>

          <button
            onClick={() => setActiveTab('fiscal_maps')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'fiscal_maps'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            Mapas Fiscais AGT
          </button>

          <button
            onClick={() => setActiveTab('chart')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'chart'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Layers className="w-4 h-4" />
            Plano de Contas ({chart.length})
          </button>

          <button
            onClick={() => setActiveTab('journals_years')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'journals_years'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Calendar className="w-4 h-4" />
            Diários &amp; Exercícios
          </button>

          <button
            onClick={() => setActiveTab('revaluation')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
              activeTab === 'revaluation'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <ArrowRightLeft className="w-4 h-4" />
            Reavaliação Cambial
          </button>
        </nav>
      </div>

      {['trial_balance', 'entries', 'ledger', 'financial_statements', 'vat_settlement'].includes(activeTab) && (
        <ReportDateFilter
          startDate={reportStartDate}
          endDate={reportEndDate}
          onStartDateChange={setReportStartDate}
          onEndDateChange={setReportEndDate}
        />
      )}

      {/* TAB 1: BALANCETE DE VERIFICAÇÃO */}
      {activeTab === 'trial_balance' && (
        <TrialBalanceTab
          pgcClasses={PGC_CLASSES}
          trialBalanceSearch={trialBalanceSearch}
          onTrialBalanceSearchChange={setTrialBalanceSearch}
          trialBalanceFilterClass={trialBalanceFilterClass}
          onTrialBalanceFilterClassChange={setTrialBalanceFilterClass}
          onlyMovedAccounts={onlyMovedAccounts}
          onOnlyMovedAccountsChange={setOnlyMovedAccounts}
          trialBalanceColumns={trialBalanceColumns}
          onTrialBalanceColumnsChange={setTrialBalanceColumns}
          onExportCsv={handleExportTrialBalanceCsv}
          isLoading={isLoadingTrialBalance}
          sortedRows={sortedTrialBalanceRows}
          trialBalanceSortConfig={trialBalanceSortConfig}
          requestTrialBalanceSort={requestTrialBalanceSort}
          trialBalance={trialBalance}
          onOpenLedger={(code) => {
            setSelectedLedgerAccountCode(code);
            setActiveTab('ledger');
          }}
          showVerticalAnalysis={showVerticalAnalysis}
          onShowVerticalAnalysisChange={setShowVerticalAnalysis}
          verticalAnalysisBase={verticalAnalysisBase}
          onVerticalAnalysisBaseChange={setVerticalAnalysisBase}
        />
      )}
      {/* TAB 2: LIVRO DIÁRIO DE LANÇAMENTOS */}
      {activeTab === 'entries' && (
        <div className="space-y-4">
          <GlassCard className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Pesquisar por histórico, documento..."
                  value={entriesSearch}
                  onChange={(e) => setEntriesSearch(e.target.value)}
                  className="pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <select
                value={entriesJournalFilter}
                onChange={(e) => setEntriesJournalFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">Todos os Diários</option>
                {journals.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.code} - {j.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">
                Mostrando <span className="font-bold">{filteredEntries.length}</span> lançamentos
              </span>
              <button
                type="button"
                onClick={() => exportCorporateReportPdf(buildJournalEntriesReportDocument())}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-bold shadow-xs transition cursor-pointer"
                title="Imprimir / Guardar PDF Oficial A4 do Livro Diário"
              >
                <Printer className="w-3.5 h-3.5" />
                PDF Oficial
              </button>
              <button
                type="button"
                onClick={() => exportCorporateReportExcel(buildJournalEntriesReportDocument())}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
                title="Exportar Livro Diário em Excel (.xls) formatado"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Excel (.xls)
              </button>
              <button
                type="button"
                onClick={handleExportEntriesCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold transition cursor-pointer"
                title="Exportar livro diário em CSV corporativo"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </div>
          </GlassCard>

          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
              <table className="w-full text-left text-sm border-separate border-spacing-0">
                <thead className="text-xs uppercase font-semibold">
                  <tr>
                    <th className="w-10 px-3 py-3 sticky top-0 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 z-10"></th>
                    <SortableHeader
                      columnKey="entry_number"
                      label="Nº"
                      currentSort={entriesSortConfig}
                      onSort={requestEntriesSort}
                      className="p-3 w-16"
                    />
                    <SortableHeader
                      columnKey="transaction_date"
                      label="Data"
                      currentSort={entriesSortConfig}
                      onSort={requestEntriesSort}
                      className="p-3 w-28"
                    />
                    <SortableHeader
                      columnKey="period"
                      label="Período"
                      currentSort={entriesSortConfig}
                      onSort={requestEntriesSort}
                      className="p-3 w-20"
                    />
                    <SortableHeader
                      columnKey="description"
                      label="Descrição / Histórico"
                      currentSort={entriesSortConfig}
                      onSort={requestEntriesSort}
                      className="p-3"
                    />
                    <SortableHeader
                      columnKey="source_service"
                      label="Origem"
                      currentSort={entriesSortConfig}
                      onSort={requestEntriesSort}
                      className="p-3 w-32"
                    />
                    <SortableHeader
                      columnKey="total_debit"
                      label="Total Débito"
                      align="right"
                      currentSort={entriesSortConfig}
                      onSort={requestEntriesSort}
                      className="p-3"
                    />
                    <SortableHeader
                      columnKey="total_credit"
                      label="Total Crédito"
                      align="right"
                      currentSort={entriesSortConfig}
                      onSort={requestEntriesSort}
                      className="p-3"
                    />
                    <SortableHeader
                      columnKey="status"
                      label="Estado"
                      align="center"
                      currentSort={entriesSortConfig}
                      onSort={requestEntriesSort}
                      className="p-3 w-28"
                    />
                    <th className="p-3 text-center w-24 sticky top-0 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 z-10">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-xs">
                  {isLoadingEntries ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-slate-400">
                        A carregar lançamentos contabilísticos...
                      </td>
                    </tr>
                  ) : sortedEntries.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-slate-400">
                        Nenhum lançamento contabilístico registado.
                      </td>
                    </tr>
                  ) : (
                    sortedEntries.map((e) => {
                      const isExpanded = expandedEntryIds.has(e.id);
                      return (
                        <React.Fragment key={e.id}>
                          <tr
                            className={`transition cursor-pointer ${
                              isExpanded
                                ? 'bg-blue-50/40 dark:bg-blue-950/20'
                                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                            }`}
                            onClick={() => toggleEntryExpand(e.id)}
                          >
                            <td className="px-3 py-3 text-center text-slate-400">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-blue-600 inline" />
                              ) : (
                                <ChevronRight className="w-4 h-4 inline" />
                              )}
                            </td>
                            <td className="p-3 font-mono font-bold text-blue-600 dark:text-blue-400">
                              #{e.entry_number}
                            </td>
                            <td className="p-3 text-slate-600 dark:text-slate-300">
                              {e.transaction_date}
                            </td>
                            <td className="p-3 font-semibold text-slate-500">Mês {e.period}</td>
                            <td className="p-3 font-medium text-slate-900 dark:text-white">
                              <div>{e.description}</div>
                              {e.source_document_ref && (
                                <span className="text-[11px] text-slate-500 block">
                                  Ref: {e.source_document_ref}
                                </span>
                              )}
                            </td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {e.source_service || 'MANUAL'}
                              </span>
                            </td>
                            <td className="p-3 text-right font-mono font-semibold text-slate-900 dark:text-white">
                              <KzAmount value={parseFloat(String(e.total_debit))} />
                            </td>
                            <td className="p-3 text-right font-mono font-semibold text-slate-900 dark:text-white">
                              <KzAmount value={parseFloat(String(e.total_credit))} />
                            </td>
                            <td className="p-3 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  e.status === 'POSTED'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                    : e.status === 'REVERSED'
                                    ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {e.status}
                              </span>
                            </td>
                            <td className="p-3 text-center" onClick={(ev) => ev.stopPropagation()}>
                              {e.status !== 'REVERSED' && (
                                <button
                                  type="button"
                                  onClick={() => openEntryEdit(e)}
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-blue-600"
                                  title="Editar Lançamento"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setSelectedEntry(e)}
                                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-blue-600"
                                title="Ver Partidas Dobradas"
                              >
                                <FileText className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr className="bg-slate-50/80 dark:bg-slate-900/60 border-y border-blue-100 dark:border-blue-900/30">
                              <td colSpan={10} className="px-6 py-3">
                                <div className="space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/60 dark:border-slate-800 pb-1.5">
                                    <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                                      Drilldown — Partidas Dobradas do Lançamento #{e.entry_number}
                                    </div>
                                    <div className="flex items-center gap-3 text-[11px] text-slate-500 font-mono">
                                      <span>ID: {e.id}</span>
                                      {e.source_document_ref && <span>Ref: {e.source_document_ref}</span>}
                                      <span>Período: Mês {e.period}</span>
                                    </div>
                                  </div>
                                  {e.lines && e.lines.length > 0 ? (
                                    <div className="rounded border border-slate-200 dark:border-slate-800 overflow-hidden font-mono text-xs">
                                      <div className="overflow-x-auto">
                                      <table className="w-full text-left">
                                        <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px]">
                                          <tr>
                                            <th className="px-3 py-1.5">Conta</th>
                                            <th className="px-3 py-1.5">Designação</th>
                                            <th className="px-3 py-1.5">Descrição</th>
                                            <th className="px-3 py-1.5 text-right text-blue-600">Débito</th>
                                            <th className="px-3 py-1.5 text-right text-indigo-600">Crédito</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                          {e.lines.map((l: any, idx: number) => (
                                            <tr key={l.id || idx}>
                                              <td className="px-3 py-1.5 font-bold text-slate-900 dark:text-white">
                                                {l.account_code}
                                              </td>
                                              <td className="px-3 py-1.5 font-sans text-slate-600 dark:text-slate-300">
                                                {l.account_name || 'Conta PGC'}
                                              </td>
                                              <td className="px-3 py-1.5 font-sans text-slate-500">
                                                {l.description || e.description}
                                              </td>
                                              <td className="px-3 py-1.5 text-right text-blue-600 font-semibold">
                                                {parseFloat(String(l.debit_amount || 0)) > 0 ? (
                                                  <KzAmount value={parseFloat(String(l.debit_amount))} />
                                                ) : (
                                                  '-'
                                                )}
                                              </td>
                                              <td className="px-3 py-1.5 text-right text-indigo-600 font-semibold">
                                                {parseFloat(String(l.credit_amount || 0)) > 0 ? (
                                                  <KzAmount value={parseFloat(String(l.credit_amount))} />
                                                ) : (
                                                  '-'
                                                )}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                      </div>
                                    </div>
                                  ) : (
                                    <p className="text-xs text-slate-400 italic">
                                      Nenhuma linha de detalhe carregada inline. Clique no ícone de documento para abrir o modal completo.
                                    </p>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      )}

      {/* TAB 3: LIVRO RAZÃO (EXTRATO DE CONTA) */}
      {activeTab === 'ledger' && (
        <GeneralLedgerTab
          chart={chart}
          selectedLedgerAccountCode={selectedLedgerAccountCode}
          onSelectLedgerAccountCode={setSelectedLedgerAccountCode}
          ledgerSearch={ledgerSearch}
          onLedgerSearchChange={setLedgerSearch}
          selectedLedgerAccount={selectedLedgerAccount}
          ledgerEntries={ledgerEntries}
          onExportLedgerCsv={handleExportLedgerCsv}
          onSelectEntry={setSelectedEntry}
        />
      )}

      {/* TAB 4: DEMONSTRAÇÕES FINANCEIRAS PGC (BALANÇO & DRE) */}
      {activeTab === 'financial_statements' && (
        <div className="space-y-4">
          <GlassCard className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 p-1 bg-slate-100 dark:bg-slate-800 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setFinancialSubTab('balance_sheet')}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                  financialSubTab === 'balance_sheet'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Balanço Patrimonial
              </button>
              <button
                type="button"
                onClick={() => setFinancialSubTab('income_statement')}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                  financialSubTab === 'income_statement'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Demonstração de Resultados (DRE)
              </button>
              <button
                type="button"
                onClick={() => setFinancialSubTab('cash_flow')}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                  financialSubTab === 'cash_flow'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Demonstração dos Fluxos de Caixa (DFC)
              </button>
              <button
                type="button"
                onClick={() => setFinancialSubTab('notes')}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                  financialSubTab === 'notes'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Notas às Contas (Anexo PGC)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="text-xs text-slate-500">
                Exercício Fiscal:{' '}
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {activeYear?.year_code || 2026}
                </span>{' '}
                (PGC Angola - Decreto n.º 82/01)
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-l border-slate-200 dark:border-slate-700 pl-3">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mr-1">
                  Dossier Completo (4 Demonstrações PGC):
                </span>
                <button
                  type="button"
                  onClick={() => handleExportStatements('pdf', 'all')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs transition"
                  title="Exportar Dossier Completo (Balanço, DRE, DFC e Notas às Contas) em PDF A4"
                >
                  <Printer className="w-3.5 h-3.5" />
                  PDF Dossier (4 Docs)
                </button>
                <button
                  type="button"
                  onClick={() => handleExportStatements('excel', 'all')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition"
                  title="Exportar Dossier Completo (Balanço, DRE, DFC e Notas às Contas) em Excel (.xls)"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel (.xls)
                </button>
                <button
                  type="button"
                  onClick={() => handleExportStatements('csv', 'all')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold transition"
                  title="Exportar Dossier Completo (Balanço, DRE, DFC e Notas às Contas) em CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
              </div>
            </div>
          </GlassCard>

          {/* Subtab 4.1: Balanço Patrimonial */}
          {financialSubTab === 'balance_sheet' && (
            <div className="space-y-4">
              <GlassCard className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/50">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                    Balanço Patrimonial Corporativo — Modelo Oficial PGC (Decreto n.º 82/01)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Posição financeira patrimonial (Activo, Capital Próprio e Passivo) com notas explicativas e estrutura percentual
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportStatements('pdf', 'balance_sheet')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-xs font-bold transition"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Exportar Balanço (PDF)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportStatements('excel', 'balance_sheet')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Excel (.xls)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportStatements('csv', 'balance_sheet')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                </div>
              </GlassCard>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Ativo */}
                <GlassCard className="p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                    <h3 className="text-base font-black text-slate-900 dark:text-white uppercase tracking-wider">
                      ATIVO (Classes 1, 2, 3, 4)
                    </h3>
                    <span className="text-xs font-bold text-blue-600 dark:text-blue-400 font-mono">
                      <KzAmount value={financialStatements.balanco.totalAtivo} />
                    </span>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div>
                      <span className="font-bold text-slate-500 uppercase tracking-wide block mb-1">
                        Ativo Não Corrente (Classe 1)
                      </span>
                      <div className="space-y-1.5 pl-2 border-l-2 border-blue-200 dark:border-blue-900">
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">11. Imobilizações Corpóreas</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.imobCorporeas} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">12. Imobilizações Incorpóreas</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.imobIncorporeas} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1 text-slate-500">
                          <span>(-) 18. Amortizações Acumuladas</span>
                          <span className="font-mono font-semibold">
                            (<KzAmount value={financialStatements.balanco.amortAcumuladas} />)
                          </span>
                        </div>
                        <div className="flex justify-between py-1 font-bold border-t border-slate-200 dark:border-slate-800">
                          <span>Subtotal Ativo Não Corrente</span>
                          <span className="font-mono text-blue-600">
                            <KzAmount value={financialStatements.balanco.totalAtivoNaoCorrente} />
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2">
                      <span className="font-bold text-slate-500 uppercase tracking-wide block mb-1">
                        Ativo Corrente (Classes 2, 3, 4)
                      </span>
                      <div className="space-y-1.5 pl-2 border-l-2 border-emerald-200 dark:border-emerald-900">
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">Classe 2. Existências (Armazém / Mercadorias)</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.existencias} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">31. Clientes (Nacionais e Estrangeiros)</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.clientes} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">34. Estado Devedor (IVA Dedutível, Retenções 6,5%)</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.estadoDevedor} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">37. Outros Devedores</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.outrosDevedores} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1 font-bold text-slate-900 dark:text-white">
                          <span>Classe 4. Meios Monetários (Caixa e Bancos)</span>
                          <span className="font-mono font-bold text-emerald-600">
                            <KzAmount value={financialStatements.balanco.meiosFinanceiros} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1 font-bold border-t border-slate-200 dark:border-slate-800">
                          <span>Subtotal Ativo Corrente</span>
                          <span className="font-mono text-emerald-600">
                            <KzAmount value={financialStatements.balanco.totalAtivoCorrente} />
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t-2 border-slate-300 dark:border-slate-700 flex justify-between items-center text-sm font-black">
                    <span className="uppercase">TOTAL DO ATIVO</span>
                    <span className="font-mono text-blue-600 dark:text-blue-400 text-base">
                      <KzAmount value={financialStatements.balanco.totalAtivo} />
                    </span>
                  </div>
                </GlassCard>

                {/* Passivo e Capital Próprio */}
                <GlassCard className="p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                    <h3 className="text-base font-black text-slate-900 dark:text-white uppercase tracking-wider">
                      CAPITAL PRÓPRIO E PASSIVO (Classes 3, 5, 8)
                    </h3>
                    <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 font-mono">
                      <KzAmount value={financialStatements.balanco.totalPassivoCapitalProprio} />
                    </span>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div>
                      <span className="font-bold text-slate-500 uppercase tracking-wide block mb-1">
                        Capital Próprio (Classes 5 e 8)
                      </span>
                      <div className="space-y-1.5 pl-2 border-l-2 border-indigo-200 dark:border-indigo-900">
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">51. Capital Social</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.capitalSocial} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">55. Reservas</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.reservas} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">59. Resultados Transitados</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.resultadosTransitados} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1 font-bold text-indigo-600 dark:text-indigo-400">
                          <span>88. Resultado Líquido do Exercício (Apurado)</span>
                          <span className="font-mono font-bold">
                            <KzAmount value={financialStatements.balanco.resultadoPeriodo} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1 font-bold border-t border-slate-200 dark:border-slate-800">
                          <span>Subtotal Capital Próprio</span>
                          <span className="font-mono text-indigo-600">
                            <KzAmount value={financialStatements.balanco.totalCapitalProprio} />
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2">
                      <span className="font-bold text-slate-500 uppercase tracking-wide block mb-1">
                        Passivo Corrente &amp; Não Corrente (Classe 3)
                      </span>
                      <div className="space-y-1.5 pl-2 border-l-2 border-amber-200 dark:border-amber-900">
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">32. Fornecedores Nacionais e Estrangeiros</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.fornecedores} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">34. Estado Credor (IVA Liquidado/a Pagar, Retenções, INSS)</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.estadoCredor} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">36. Remunerações a Pagar ao Pessoal</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.remuneracoesPagar} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-600 dark:text-slate-300">37. Outros Credores</span>
                          <span className="font-mono font-semibold">
                            <KzAmount value={financialStatements.balanco.outrosCredores} />
                          </span>
                        </div>
                        <div className="flex justify-between py-1 font-bold border-t border-slate-200 dark:border-slate-800">
                          <span>Subtotal Passivo</span>
                          <span className="font-mono text-amber-600">
                            <KzAmount value={financialStatements.balanco.totalPassivo} />
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t-2 border-slate-300 dark:border-slate-700 flex justify-between items-center text-sm font-black">
                    <span className="uppercase">TOTAL PASSIVO + CAPITAL PRÓPRIO</span>
                    <span className="font-mono text-indigo-600 dark:text-indigo-400 text-base">
                      <KzAmount value={financialStatements.balanco.totalPassivoCapitalProprio} />
                    </span>
                  </div>
                </GlassCard>
              </div>

              {/* Equilíbrio Patrimonial Alert Card */}
              <GlassCard
                className={`p-4 flex items-center justify-between text-xs font-bold ${
                  financialStatements.balanco.isBalanced
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-300 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/20 dark:text-amber-300 border-amber-200'
                }`}
              >
                <div className="flex items-center gap-2">
                  {financialStatements.balanco.isBalanced ? (
                    <CheckCircle className="w-5 h-5 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-amber-600" />
                  )}
                  <span>
                    {financialStatements.balanco.isBalanced
                      ? 'Equação Fundamental do Balanço Equilibrada: Ativo = Capital Próprio + Passivo'
                      : `Ajuste Transitório de Fecho: Diferença de ${financialStatements.balanco.balancoDiff.toFixed(
                          2
                        )} Kz até apuramento final de fim de ano`}
                  </span>
                </div>
                <span className="font-mono">
                  Δ = {financialStatements.balanco.balancoDiff.toFixed(2)} Kz
                </span>
              </GlassCard>
            </div>
          )}

          {/* Subtab 4.2: DRE (Demonstração de Resultados por Natureza) */}
          {financialSubTab === 'income_statement' && (
            <GlassCard className="p-6 w-full space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white uppercase tracking-wider">
                    Demonstração de Resultados por Natureza (Classes 6, 7 e 8)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Apuramento económico dos proveitos e custos operacionais, financeiros e determinação do Resultado Líquido (Decreto 82/01)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportStatements('pdf', 'income_statement')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-xs font-bold transition"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Exportar DR (PDF)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportStatements('excel', 'income_statement')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Excel (.xls)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportStatements('csv', 'income_statement')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs font-mono">
                {/* 1. Proveitos Operacionais */}
                <div className="py-2.5 flex justify-between font-sans font-bold text-slate-800 dark:text-slate-200">
                  <span>1. Vendas de Mercadorias (Conta 61)</span>
                  <span className="font-mono font-semibold text-emerald-600">
                    <KzAmount value={financialStatements.dre.vendas} />
                  </span>
                </div>
                <div className="py-2.5 flex justify-between font-sans font-bold text-slate-800 dark:text-slate-200">
                  <span>2. Prestação de Serviços (Conta 62)</span>
                  <span className="font-mono font-semibold text-emerald-600">
                    <KzAmount value={financialStatements.dre.servicos} />
                  </span>
                </div>
                <div className="py-2.5 flex justify-between font-sans text-slate-600 dark:text-slate-400">
                  <span>3. Outros Proveitos Operacionais (Contas 63 a 65)</span>
                  <span className="font-mono font-semibold">
                    <KzAmount value={financialStatements.dre.outrosProveitos} />
                  </span>
                </div>
                <div className="py-2.5 flex justify-between font-sans font-black bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300 px-2 rounded-lg">
                  <span>TOTAL DOS PROVEITOS OPERACIONAIS</span>
                  <span className="font-mono">
                    <KzAmount value={financialStatements.dre.totalProveitosOperacionais} />
                  </span>
                </div>

                {/* 2. Custos Operacionais */}
                <div className="py-2.5 flex justify-between font-sans text-slate-700 dark:text-slate-300">
                  <span>4. Custo das Mercadorias Vendidas e Matérias Consumidas - CMVMC (Conta 71)</span>
                  <span className="font-mono font-semibold text-red-600">
                    (<KzAmount value={financialStatements.dre.cmvmc} />)
                  </span>
                </div>
                <div className="py-2.5 flex justify-between font-sans font-black bg-blue-50/50 dark:bg-blue-950/20 text-blue-800 dark:text-blue-300 px-2 rounded-lg">
                  <span>MARGEM BRUTA DAS VENDAS</span>
                  <span className="font-mono">
                    <KzAmount value={financialStatements.dre.margemBruta} />
                  </span>
                </div>

                <div className="py-2.5 flex justify-between font-sans text-slate-700 dark:text-slate-300">
                  <span>5. Fornecimentos e Serviços Externos - FSE (Conta 75: Água, Luz, Rendas, Internet)</span>
                  <span className="font-mono font-semibold text-red-600">
                    (<KzAmount value={financialStatements.dre.fse} />)
                  </span>
                </div>
                <div className="py-2.5 flex justify-between font-sans text-slate-700 dark:text-slate-300">
                  <span>6. Custos com o Pessoal (Conta 72: Remunerações e INSS Patronal)</span>
                  <span className="font-mono font-semibold text-red-600">
                    (<KzAmount value={financialStatements.dre.pessoal} />)
                  </span>
                </div>
                <div className="py-2.5 flex justify-between font-sans text-slate-700 dark:text-slate-300">
                  <span>7. Amortizações do Exercício (Conta 73)</span>
                  <span className="font-mono font-semibold text-red-600">
                    (<KzAmount value={financialStatements.dre.amortizacoes} />)
                  </span>
                </div>
                <div className="py-2.5 flex justify-between font-sans text-slate-700 dark:text-slate-300">
                  <span>8. Outros Custos e Perdas Operacionais / Tributos (Conta 75 / 78)</span>
                  <span className="font-mono font-semibold text-red-600">
                    (<KzAmount value={financialStatements.dre.outrosCustosOperacionais} />)
                  </span>
                </div>

                {/* Resultado Operacional */}
                <div className="py-3 flex justify-between font-sans font-black bg-indigo-50 dark:bg-indigo-950/30 text-indigo-900 dark:text-indigo-200 px-3 rounded-xl text-sm">
                  <span>= RESULTADO OPERACIONAL (EBIT)</span>
                  <span className="font-mono">
                    <KzAmount value={financialStatements.dre.resultadoOperacional} />
                  </span>
                </div>

                {/* 3. Resultados Financeiros */}
                <div className="py-2.5 flex justify-between font-sans text-slate-700 dark:text-slate-300">
                  <span>(+) Proveitos e Ganhos Financeiros (Conta 66: Juros e Ganhos Cambiais 66.2)</span>
                  <span className="font-mono font-semibold text-emerald-600">
                    <KzAmount value={financialStatements.dre.proveitosFinanceiros} />
                  </span>
                </div>
                <div className="py-2.5 flex justify-between font-sans text-slate-700 dark:text-slate-300">
                  <span>(-) Custos e Perdas Financeiras (Conta 76: Juros, Perdas Cambiais 76.2, Despesas Bancárias)</span>
                  <span className="font-mono font-semibold text-red-600">
                    (<KzAmount value={financialStatements.dre.custosFinanceiros} />)
                  </span>
                </div>
                <div className="py-2.5 flex justify-between font-sans font-bold text-slate-800 dark:text-slate-200">
                  <span>= RESULTADO FINANCEIRO (Conta 83)</span>
                  <span className="font-mono">
                    <KzAmount value={financialStatements.dre.resultadoFinanceiro} />
                  </span>
                </div>

                {/* RAI */}
                <div className="py-2.5 flex justify-between font-sans font-bold text-slate-900 dark:text-white">
                  <span>= RESULTADO ANTES DE IMPOSTOS (RAI / EBT)</span>
                  <span className="font-mono font-bold">
                    <KzAmount value={financialStatements.dre.rai} />
                  </span>
                </div>

                {/* Imposto */}
                <div className="py-2.5 flex justify-between font-sans text-slate-700 dark:text-slate-300">
                  <span>(-) Imposto Industrial Estimado (Conta 87)</span>
                  <span className="font-mono font-semibold text-red-600">
                    (<KzAmount value={financialStatements.dre.impostoEstimado} />)
                  </span>
                </div>

                {/* Resultado Líquido */}
                <div
                  className={`py-3.5 flex justify-between font-sans font-black px-3 rounded-xl text-base ${
                    financialStatements.dre.resultadoLiquido >= 0
                      ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                      : 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200'
                  }`}
                >
                  <span>= RESULTADO LÍQUIDO DO EXERCÍCIO (Conta 88)</span>
                  <span className="font-mono">
                    <KzAmount value={financialStatements.dre.resultadoLiquido} />
                  </span>
                </div>
              </div>
            </GlassCard>
          )}

          {/* Subtab 4.3: Demonstração dos Fluxos de Caixa (DFC) */}
          {financialSubTab === 'cash_flow' && (
            <CashFlowStatement
              data={financialStatements.cashFlow}
              fiscalYear={activeYear?.year_code || 2026}
            />
          )}

          {/* Subtab 4.4: Notas às Contas (Anexo PGC) */}
          {financialSubTab === 'notes' && (
            <FinancialNotesStatement
              data={financialStatements.notesData}
              fiscalYear={activeYear?.year_code || 2026}
            />
          )}
        </div>
      )}

      {/* TAB 4.5: CENTROS DE CUSTOS, CONTABILIDADE ANALÍTICA & ORÇAMENTOS */}
      {activeTab === 'cost_centers' && <CostCentersTab />}

      {activeTab === 'fixed_assets' && (
        <Suspense
          fallback={
            <div className="py-12 text-center text-sm text-slate-500">
              A carregar gestão de imobilizado...
            </div>
          }
        >
          <FixedAssetsView />
        </Suspense>
      )}

      {/* TAB 5: APURAMENTO DE IVA (MODELO 7 AGT) */}
      {activeTab === 'vat_settlement' && (
        <VatSettlementTab
          vatSettlement={vatSettlement}
          onOpenVatSettlementEntry={handleOpenVatSettlementEntry}
        />
      )}

      {activeTab === 'fiscal_maps' && (
        <Suspense
          fallback={
            <div className="py-12 text-center text-sm text-slate-500">
              A carregar mapas fiscais AGT...
            </div>
          }
        >
          <FiscalMapsView />
        </Suspense>
      )}

      {/* TAB 6: PLANO GERAL DE CONTAS (PGC) */}
      {activeTab === 'chart' && (
        <div className="space-y-4">
          <GlassCard className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Pesquisar conta por código ou nome..."
                  value={chartSearch}
                  onChange={(e) => setChartSearch(e.target.value)}
                  className="pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <select
                value={chartClassFilter}
                onChange={(e) => setChartClassFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {PGC_CLASSES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.prefix ? `(${c.prefix})` : ''}
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyAnalytical}
                  onChange={(e) => setOnlyAnalytical(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Apenas Contas Analíticas (Lançáveis)
              </label>
            </div>

            <button
              onClick={() => setIsCreateAccountModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm transition"
            >
              <PlusCircle className="w-4 h-4" />
              Nova Conta Analítica
            </button>
          </GlassCard>

          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
              <table className="w-full text-left text-sm border-separate border-spacing-0">
                <thead className="text-xs uppercase font-semibold">
                  <tr>
                    <SortableHeader
                      columnKey="account_code"
                      label="Código"
                      currentSort={chartSortConfig}
                      onSort={requestChartSort}
                      className="p-3 w-32"
                    />
                    <SortableHeader
                      columnKey="account_name"
                      label="Designação da Conta"
                      currentSort={chartSortConfig}
                      onSort={requestChartSort}
                      className="p-3"
                    />
                    <SortableHeader
                      columnKey="account_nature"
                      label="Natureza"
                      currentSort={chartSortConfig}
                      onSort={requestChartSort}
                      className="p-3 w-36"
                    />
                    <SortableHeader
                      columnKey="is_analytical"
                      label="Tipo"
                      currentSort={chartSortConfig}
                      onSort={requestChartSort}
                      className="p-3 w-36"
                    />
                    <SortableHeader
                      columnKey="saft_grouping_code"
                      label="SAF-T Grupo"
                      currentSort={chartSortConfig}
                      onSort={requestChartSort}
                      className="p-3 w-32"
                    />
                    <SortableHeader
                      columnKey="is_system_reserved"
                      label="Reservada"
                      align="center"
                      currentSort={chartSortConfig}
                      onSort={requestChartSort}
                      className="p-3 w-32"
                    />
                    <th className="p-3 w-24 text-center sticky top-0 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 z-10">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-xs">
                  {isLoadingChart ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-400">
                        A carregar Plano Geral de Contabilidade...
                      </td>
                    </tr>
                  ) : sortedChartAccounts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-400">
                        Nenhuma conta encontrada.
                      </td>
                    </tr>
                  ) : (
                    sortedChartAccounts.map((a) => (
                      <tr
                        key={a.id}
                        className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition ${
                          !a.is_analytical ? 'bg-slate-50/30 dark:bg-slate-800/10 font-bold' : ''
                        }`}
                      >
                        <td className="p-3 font-mono font-bold text-slate-900 dark:text-white">
                          <button
                            type="button"
                            onClick={() => openAccountLedger(a.account_code)}
                            className="text-blue-600 hover:underline inline-flex items-center gap-1"
                            title="Ver no Livro Razão"
                          >
                            {a.account_code}
                          </button>
                        </td>
                        <td className="p-3 font-medium text-slate-800 dark:text-slate-200">
                          {a.account_name}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              a.account_nature === 'DEBIT'
                                ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300'
                                : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300'
                            }`}
                          >
                            {a.account_nature === 'DEBIT' ? 'DEVEDORA' : 'CREDORA'}
                          </span>
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              a.is_analytical
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {a.is_analytical ? 'Analítica (Movimentável)' : 'Sintética (Mãe)'}
                          </span>
                        </td>
                        <td className="p-3 font-mono text-slate-500">
                          {a.saft_grouping_code || '-'}
                        </td>
                        <td className="p-3 text-center">
                          {a.is_system_reserved ? (
                            <span className="text-[10px] text-amber-600 font-bold">Oficial</span>
                          ) : (
                            <span className="text-[10px] text-slate-400">Personalizada</span>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            onClick={() => openAccountLedger(a.account_code)}
                            className="px-2 py-1 rounded text-[11px] font-bold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/20 transition inline-flex items-center gap-1"
                            title="Ver movimentos no Razão"
                          >
                            <BookOpen className="w-3 h-3" />
                            Razão
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      )}

      {/* TAB 7: DIÁRIOS & EXERCÍCIOS FISCAIS */}
      {activeTab === 'journals_years' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Diários Card */}
          <GlassCard className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Diários Contabilísticos
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Subdivisões do Livro Diário com numeração sequencial independente
                </p>
              </div>
              <button
                onClick={() => setIsCreateJournalModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                Novo Diário
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {journals.map((j) => (
                <div key={j.id} className="py-3 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 font-mono font-black text-sm flex items-center justify-center">
                      {j.code}
                    </span>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        {j.name}
                      </h4>
                      <span className="text-xs text-slate-500">Tipo: {j.journal_type}</span>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                    {j.is_active ? 'ATIVO' : 'INATIVO'}
                  </span>
                </div>
              ))}
            </div>
          </GlassCard>

          {/* Exercícios Fiscais Card */}
          <GlassCard className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Exercícios Fiscais
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Anos fiscais de tributação e prestação de contas oficiais
                </p>
              </div>
              <button
                onClick={() => setIsNewFiscalYearModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                Novo Exercício
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {fiscalYears.map((fy) => (
                <div key={fy.id} className="py-3 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 font-mono font-black text-sm flex items-center justify-center">
                      {fy.year_code}
                    </span>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        Exercício Fiscal {fy.year_code}
                      </h4>
                      <span className="text-xs text-slate-500">
                        {fy.start_date} a {fy.end_date}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                        fy.status === 'OPEN'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {fy.status === 'OPEN' ? 'ABERTO' : 'ENCERRADO'}
                    </span>
                    {fy.status === 'OPEN' && (
                      <button
                        type="button"
                        onClick={() => {
                          setYearToClose(fy.year_code);
                          setIsCloseFiscalYearModalOpen(true);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-red-300 dark:border-red-800 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 text-xs font-bold transition flex items-center gap-1"
                        title="Encerrar exercício fiscal e gerar lançamento de fecho na Classe 8"
                      >
                        <Lock className="w-3 h-3" />
                        Encerrar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      )}

      {/* TAB 8: REAVALIAÇÃO CAMBIAL */}
      {activeTab === 'revaluation' && (
        <div className="space-y-4">
          <GlassCard className="p-6 w-full">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center font-bold">
                <ArrowRightLeft className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Reavaliação Cambial Automática (Decreto Presidencial)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Atualização de saldos de contas em divisas (USD / EUR) face ao Kwanza com registo automático nas contas 66.2 (Ganhos) ou 76.2 (Perdas)
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Conta a Reavaliar
                  </label>
                  <select
                    value={revalForm.target_account_code}
                    onChange={(e) =>
                      setRevalForm({ ...revalForm, target_account_code: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  >
                    <option value="43.2">43.2 - Bancos D.O. Moeda Estrangeira</option>
                    <option value="45.1">45.1 - Caixa Geral / Fundo Fixo</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Moeda
                  </label>
                  <select
                    value={revalForm.currency}
                    onChange={(e) =>
                      setRevalForm({ ...revalForm, currency: e.target.value as 'USD' | 'EUR' })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  >
                    <option value="USD">USD - Dólar Americano</option>
                    <option value="EUR">EUR - Euro</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Saldo em Moeda Externa
                  </label>
                  <input
                    type="number"
                    value={revalForm.foreign_balance}
                    onChange={(e) =>
                      setRevalForm({ ...revalForm, foreign_balance: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Nova Taxa Câmbio (Kz)
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    value={revalForm.new_exchange_rate}
                    onChange={(e) =>
                      setRevalForm({
                        ...revalForm,
                        new_exchange_rate: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Valor Contábil Atual (Kz)
                  </label>
                  <input
                    type="number"
                    value={revalForm.previous_book_value_kz}
                    onChange={(e) =>
                      setRevalForm({
                        ...revalForm,
                        previous_book_value_kz: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                  />
                </div>
              </div>

              {/* Live Preview */}
              {(() => {
                const newTotalKz = revalForm.foreign_balance * revalForm.new_exchange_rate;
                const diff = newTotalKz - revalForm.previous_book_value_kz;
                const isGain = diff >= 0;
                return (
                  <div
                    className={`p-4 rounded-xl border ${
                      isGain
                        ? 'bg-emerald-50/70 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-800'
                        : 'bg-amber-50/70 border-amber-200 dark:bg-amber-950/20 dark:border-amber-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Novo Saldo Reavaliado:
                      </span>
                      <span className="text-sm font-mono font-bold">
                        <KzAmount value={newTotalKz} />
                      </span>
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Diferença de Câmbio:
                      </span>
                      <span
                        className={`text-sm font-mono font-bold ${
                          isGain ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {isGain ? '+' : ''}
                        <KzAmount value={diff} /> ({isGain ? 'Ganho Cambial - 66.2' : 'Perda Cambial - 76.2'})
                      </span>
                    </div>
                  </div>
                );
              })()}

              <button
                type="button"
                onClick={() => revaluationMutation.mutate(revalForm)}
                disabled={revaluationMutation.isPending}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm transition shadow-md"
              >
                {revaluationMutation.isPending
                  ? 'A processar reavaliação...'
                  : 'Executar Reavaliação e Gerar Lançamento'}
              </button>
            </div>
          </GlassCard>
        </div>
      )}

      {/* MODAL: NOVO LANÇAMENTO MANUAL (PARTIDAS DOBRADAS) */}
      {isPostEntryModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-6">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Novo Lançamento Manual (Partidas Dobradas)
                </h3>
                <p className="text-xs text-slate-500">
                  Registo em estrito cumprimento com o princípio das partidas dobradas (Débito = Crédito)
                </p>
              </div>
              <button
                onClick={() => setIsPostEntryModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Diário
                </label>
                <select
                  value={manualEntryForm.journal_code}
                  onChange={(e) =>
                    setManualEntryForm({ ...manualEntryForm, journal_code: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  {journals.map((j) => (
                    <option key={j.id} value={j.code}>
                      {j.code} - {j.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Data Transação
                </label>
                <input
                  type="date"
                  value={manualEntryForm.transaction_date}
                  onChange={(e) =>
                    setManualEntryForm({ ...manualEntryForm, transaction_date: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Período (Mês)
                </label>
                <input
                  type="number"
                  min="1"
                  max="14"
                  value={manualEntryForm.period}
                  onChange={(e) =>
                    setManualEntryForm({
                      ...manualEntryForm,
                      period: parseInt(e.target.value) || 1,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Exercício
                </label>
                <input
                  type="number"
                  value={manualEntryForm.fiscal_year}
                  onChange={(e) =>
                    setManualEntryForm({
                      ...manualEntryForm,
                      fiscal_year: parseInt(e.target.value) || 2026,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Descrição Geral / Histórico da Operação
              </label>
              <input
                type="text"
                placeholder="Ex.: Pagamento de serviços de consultoria técnica conforme fatura FT..."
                value={manualEntryForm.description}
                onChange={(e) =>
                  setManualEntryForm({ ...manualEntryForm, description: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>

            {/* Lines Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Linhas do Lançamento
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setManualEntryForm({
                      ...manualEntryForm,
                      lines: [
                        ...manualEntryForm.lines,
                        { account_code: '', description: '', debit_amount: '', credit_amount: '' },
                      ],
                    })
                  }
                  className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1"
                >
                  <PlusCircle className="w-3.5 h-3.5" /> Adicionar Linha
                </button>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 font-bold text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="p-2.5 w-60">Conta Analítica</th>
                      <th className="p-2.5 w-48">Centro de Custos</th>
                      <th className="p-2.5">Histórico da Linha</th>
                      <th className="p-2.5 w-32 text-right">Débito (Kz)</th>
                      <th className="p-2.5 w-32 text-right">Crédito (Kz)</th>
                      <th className="p-2.5 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {manualEntryForm.lines.map((l, idx) => (
                      <tr key={idx}>
                        <td className="p-2">
                          <select
                            value={l.account_code}
                            onChange={(e) => {
                              const newLines = [...manualEntryForm.lines];
                              newLines[idx].account_code = e.target.value;
                              setManualEntryForm({ ...manualEntryForm, lines: newLines });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                          >
                            <option value="">Selecione a conta analítica...</option>
                            {analyticalAccounts.map((acc) => (
                              <option key={acc.id} value={acc.account_code}>
                                {acc.account_code} - {acc.account_name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <select
                            value={l.cost_center_id || ''}
                            onChange={(e) => {
                              const newLines = [...manualEntryForm.lines];
                              newLines[idx].cost_center_id = e.target.value;
                              setManualEntryForm({ ...manualEntryForm, lines: newLines });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                          >
                            <option value="">Sem Centro (Geral)</option>
                            {costCentersList
                              .filter((cc) => cc.is_active)
                              .map((cc) => (
                                <option key={cc.id} value={cc.id}>
                                  {cc.code} - {cc.name}
                                </option>
                              ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            placeholder="Histórico opcional..."
                            value={l.description}
                            onChange={(e) => {
                              const newLines = [...manualEntryForm.lines];
                              newLines[idx].description = e.target.value;
                              setManualEntryForm({ ...manualEntryForm, lines: newLines });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={l.debit_amount}
                            onChange={(e) => {
                              const newLines = [...manualEntryForm.lines];
                              newLines[idx].debit_amount = e.target.value;
                              if (e.target.value) newLines[idx].credit_amount = '';
                              setManualEntryForm({ ...manualEntryForm, lines: newLines });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-right"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={l.credit_amount}
                            onChange={(e) => {
                              const newLines = [...manualEntryForm.lines];
                              newLines[idx].credit_amount = e.target.value;
                              if (e.target.value) newLines[idx].debit_amount = '';
                              setManualEntryForm({ ...manualEntryForm, lines: newLines });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-right"
                          />
                        </td>
                        <td className="p-2 text-center">
                          {manualEntryForm.lines.length > 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                const newLines = manualEntryForm.lines.filter((_, i) => i !== idx);
                                setManualEntryForm({ ...manualEntryForm, lines: newLines });
                              }}
                              className="text-red-500 hover:text-red-700 p-1"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 dark:bg-slate-900 font-mono font-bold text-xs">
                      <td colSpan={3} className="p-2.5 text-right font-sans">
                        Totais:
                      </td>
                      <td className="p-2.5 text-right text-blue-600">
                        <KzAmount value={calculatedEntryTotals.deb} />
                      </td>
                      <td className="p-2.5 text-right text-indigo-600">
                        <KzAmount value={calculatedEntryTotals.cred} />
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
                </div>
              </div>
            </div>

            {/* Balancing validation alert */}
            <div
              className={`p-3 rounded-xl flex items-center justify-between text-xs font-bold ${
                calculatedEntryTotals.isBalanced
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                  : 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {calculatedEntryTotals.isBalanced ? (
                  <CheckCircle className="w-4 h-4" />
                ) : (
                  <AlertTriangle className="w-4 h-4" />
                )}
                <span>
                  {calculatedEntryTotals.isBalanced
                    ? 'Partidas dobradas perfeitamente equilibradas!'
                    : `Lançamento Desequilibrado: Diferença de ${calculatedEntryTotals.diff.toFixed(
                        2
                      )} Kz entre Débitos e Créditos`}
                </span>
              </div>
              <span className="font-mono">
                Δ = {calculatedEntryTotals.diff.toFixed(2)} Kz
              </span>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsPostEntryModalOpen(false)}
                className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  !calculatedEntryTotals.isBalanced ||
                  !manualEntryForm.description.trim() ||
                  postEntryMutation.isPending
                }
                onClick={() => {
                  const payload: PostManualEntryPayload = {
                    fiscal_year: manualEntryForm.fiscal_year,
                    journal_code: manualEntryForm.journal_code,
                    transaction_date: manualEntryForm.transaction_date,
                    period: manualEntryForm.period,
                    description: manualEntryForm.description,
                    lines: manualEntryForm.lines
                      .filter((l) => l.account_code)
                      .map((l) => ({
                        account_code: l.account_code,
                        cost_center_id: l.cost_center_id || undefined,
                        description: l.description || manualEntryForm.description,
                        debit_amount: l.debit_amount ? parseFloat(l.debit_amount) : 0,
                        credit_amount: l.credit_amount ? parseFloat(l.credit_amount) : 0,
                      })),
                  };
                  postEntryMutation.mutate(payload);
                }}
                className={`px-5 py-2 rounded-xl text-sm font-bold text-white shadow-md transition ${
                  calculatedEntryTotals.isBalanced && manualEntryForm.description.trim()
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : 'bg-slate-400 cursor-not-allowed opacity-60'
                }`}
              >
                {postEntryMutation.isPending ? 'A gravar...' : 'Gravar Lançamento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NOVA CONTA ANALÍTICA */}
      {isCreateAccountModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Nova Conta Analítica
              </h3>
              <button
                onClick={() => setIsCreateAccountModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Código da Conta (Ex.: 12.1.2)
                </label>
                <input
                  type="text"
                  placeholder="12.1.2"
                  value={newAccountForm.account_code}
                  onChange={(e) =>
                    setNewAccountForm({ ...newAccountForm, account_code: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Conta Mãe (Sintética)
                </label>
                <input
                  type="text"
                  placeholder="12.1"
                  value={newAccountForm.parent_account_code || ''}
                  onChange={(e) =>
                    setNewAccountForm({ ...newAccountForm, parent_account_code: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Designação da Conta
                </label>
                <input
                  type="text"
                  placeholder="Ex.: Banco BAI - Moeda Nacional AOA"
                  value={newAccountForm.account_name}
                  onChange={(e) =>
                    setNewAccountForm({ ...newAccountForm, account_name: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Natureza Contabilística
                </label>
                <select
                  value={newAccountForm.account_nature}
                  onChange={(e) =>
                    setNewAccountForm({
                      ...newAccountForm,
                      account_nature: e.target.value as 'DEBIT' | 'CREDIT',
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="DEBIT">Devedora (Ativos, Custos)</option>
                  <option value="CREDIT">Credora (Passivos, Capitais, Proveitos)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsCreateAccountModalOpen(false)}
                className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!newAccountForm.account_code || !newAccountForm.account_name}
                onClick={() => createAccountMutation.mutate(newAccountForm)}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-md transition"
              >
                Criar Conta
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NOVO DIÁRIO */}
      {isCreateJournalModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Novo Diário Contabilístico
              </h3>
              <button
                onClick={() => setIsCreateJournalModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Código do Diário (2 a 4 caracteres)
                </label>
                <input
                  type="text"
                  maxLength={4}
                  placeholder="Ex.: DIV"
                  value={newJournalForm.code}
                  onChange={(e) =>
                    setNewJournalForm({ ...newJournalForm, code: e.target.value.toUpperCase() })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono font-bold"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Nome do Diário
                </label>
                <input
                  type="text"
                  placeholder="Ex.: Diário de Operações Diversas"
                  value={newJournalForm.name}
                  onChange={(e) => setNewJournalForm({ ...newJournalForm, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Tipo de Diário
                </label>
                <select
                  value={newJournalForm.journal_type}
                  onChange={(e) =>
                    setNewJournalForm({
                      ...newJournalForm,
                      journal_type: e.target.value as any,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="OPERATIONS">Operações Diversas (OPERATIONS)</option>
                  <option value="SALES">Vendas (SALES)</option>
                  <option value="PURCHASES">Compras (PURCHASES)</option>
                  <option value="CASH">Caixa (CASH)</option>
                  <option value="BANK">Bancos (BANK)</option>
                  <option value="CLOSING">Fecho de Exercício (CLOSING)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsCreateJournalModalOpen(false)}
                className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!newJournalForm.code || !newJournalForm.name}
                onClick={() => createJournalMutation.mutate(newJournalForm)}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-md transition"
              >
                Gravar Diário
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NOVO EXERCÍCIO FISCAL */}
      {isNewFiscalYearModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-5 h-5 text-blue-600" />
                Novo Exercício Fiscal
              </h3>
              <button
                onClick={() => setIsNewFiscalYearModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Ano Fiscal (Ex.: {new Date().getFullYear() + 1})
                </label>
                <input
                  type="number"
                  min="2020"
                  max="2050"
                  value={newFiscalYearCode}
                  onChange={(e) => setNewFiscalYearCode(parseInt(e.target.value) || 2027)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono font-bold"
                />
              </div>
              <p className="text-xs text-slate-500">
                O exercício fiscal será criado com início a 1 de Janeiro e término a 31 de Dezembro, pronto para acolher lançamentos contabilísticos e apuramentos.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsNewFiscalYearModalOpen(false)}
                className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={openFiscalYearMutation.isPending || !newFiscalYearCode}
                onClick={() => openFiscalYearMutation.mutate(newFiscalYearCode)}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-md transition"
              >
                {openFiscalYearMutation.isPending ? 'A criar...' : 'Abrir Exercício'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRMAR FECHO DE EXERCÍCIO FISCAL */}
      {isCloseFiscalYearModalOpen && yearToClose && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3 text-amber-600">
              <Lock className="w-6 h-6" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Encerrar Exercício Fiscal {yearToClose}
              </h3>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              O encerramento do exercício fiscal {yearToClose} irá executar automaticamente o apuramento de contas de fim de ano:
            </p>

            <ul className="text-xs text-slate-500 space-y-1 list-disc pl-5">
              <li>Zera todos os saldos devedores de Custos (Classe 6) contra a Conta 81 (Resultados Operacionais)</li>
              <li>Zera todos os saldos credores de Proveitos (Classe 7) contra a Conta 81 (Resultados Operacionais)</li>
              <li>Transfere os Resultados Financeiros (Conta 82) e apura o Resultado Líquido do Exercício na Conta 88</li>
              <li>Gera o lote no Diário oficial de <span className="font-mono font-bold">FECHO</span></li>
              <li>Tranca o exercício contra alterações retroativas não auditadas</li>
            </ul>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsCloseFiscalYearModalOpen(false);
                  setYearToClose(null);
                }}
                className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={closeFiscalYearMutation.isPending}
                onClick={() => closeFiscalYearMutation.mutate(yearToClose)}
                className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm shadow-md transition"
              >
                {closeFiscalYearMutation.isPending ? 'A processar fecho...' : 'Confirmar Encerramento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DETALHES DE LANÇAMENTO E PARTIDAS DOBRADAS */}
      {selectedEntry && !isEditEntryModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-3xl w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  Lançamento Contabilístico #{selectedEntry.entry_number}
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      selectedEntry.status === 'POSTED'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-red-100 text-red-800'
                    }`}
                  >
                    {selectedEntry.status}
                  </span>
                </h3>
                <span className="text-xs text-slate-500">
                  Data: {selectedEntry.transaction_date} | Período: Mês {selectedEntry.period}
                </span>
              </div>
              <button
                onClick={() => setSelectedEntry(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-700 dark:text-slate-300">
              <span className="font-bold block mb-0.5 text-slate-900 dark:text-white">
                Histórico / Descrição:
              </span>
              {selectedEntry.description}
              {selectedEntry.source_document_ref && (
                <div className="mt-1 text-slate-500">
                  Documento de Origem: {selectedEntry.source_document_ref} (Serviço:{' '}
                  {selectedEntry.source_service})
                </div>
              )}
            </div>

            {/* Lines */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-100 dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-300 font-sans">
                  <tr>
                    <th className="p-2.5">Linha</th>
                    <th className="p-2.5">Conta</th>
                    <th className="p-2.5">Descrição</th>
                    <th className="p-2.5 text-right">Débito (Kz)</th>
                    <th className="p-2.5 text-right">Crédito (Kz)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedEntry.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="p-2.5 text-slate-500 font-sans">#{l.line_number}</td>
                      <td className="p-2.5 font-bold text-slate-900 dark:text-white">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEntry(null);
                            openAccountLedger(l.account_code);
                          }}
                          className="text-blue-600 hover:underline"
                          title="Ver Extrato no Razão"
                        >
                          {l.account_code}
                        </button>
                      </td>
                      <td className="p-2.5 font-sans text-slate-700 dark:text-slate-300">
                        {l.description || '-'}
                      </td>
                      <td className="p-2.5 text-right font-semibold text-blue-600 dark:text-blue-400">
                        {parseFloat(String(l.debit_amount)) > 0 ? (
                          <KzAmount value={parseFloat(String(l.debit_amount))} />
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="p-2.5 text-right font-semibold text-indigo-600 dark:text-indigo-400">
                        {parseFloat(String(l.credit_amount)) > 0 ? (
                          <KzAmount value={parseFloat(String(l.credit_amount))} />
                        ) : (
                          '-'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 dark:bg-slate-900 font-bold">
                    <td colSpan={3} className="p-2.5 font-sans text-right">
                      Totais Partidas Dobradas:
                    </td>
                    <td className="p-2.5 text-right text-blue-600">
                      <KzAmount value={parseFloat(String(selectedEntry.total_debit))} />
                    </td>
                    <td className="p-2.5 text-right text-indigo-600">
                      <KzAmount value={parseFloat(String(selectedEntry.total_credit))} />
                    </td>
                  </tr>
                </tfoot>
              </table>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
              {selectedEntry.status !== 'REVERSED' ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEntryEdit(selectedEntry)}
                    className="px-3 py-1.5 rounded-lg border border-blue-300 dark:border-blue-800 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/20 text-xs font-bold transition flex items-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Editar Lançamento
                  </button>
                  {selectedEntry.status === 'POSTED' && (
                    <button
                      type="button"
                      onClick={() => setIsReverseModalOpen(true)}
                      className="px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 text-xs font-bold transition flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Estornar Lançamento (Reverse)
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-xs text-red-600 font-semibold">
                  Este lançamento já foi estornado.
                </span>
              )}

              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-semibold text-sm transition"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDITAR LANÇAMENTO (PARTIDAS DOBRADAS) */}
      {isEditEntryModalOpen && selectedEntry && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-6">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Editar Lançamento #{selectedEntry.entry_number}
                </h3>
                <p className="text-xs text-slate-500">
                  Ajuste de valores ou classificação contabilística (ex.: IVA liquidado a 100% →
                  50% pago / 50% a regularizar). As partidas dobradas têm de permanecer
                  equilibradas.
                </p>
              </div>
              <button
                onClick={() => setIsEditEntryModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Data Transação
                </label>
                <input
                  type="date"
                  value={editEntryForm.transaction_date}
                  onChange={(e) =>
                    setEditEntryForm({ ...editEntryForm, transaction_date: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Período (Mês)
                </label>
                <input
                  type="number"
                  min="1"
                  max="14"
                  value={editEntryForm.period}
                  onChange={(e) =>
                    setEditEntryForm({
                      ...editEntryForm,
                      period: parseInt(e.target.value) || 1,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Origem / Documento
                </label>
                <input
                  type="text"
                  disabled
                  value={
                    selectedEntry.source_document_ref ||
                    selectedEntry.source_service ||
                    'MANUAL'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-sm text-slate-500 cursor-not-allowed"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Descrição Geral / Histórico da Operação
              </label>
              <input
                type="text"
                placeholder="Ex.: Fatura FT... - IVA liquidado a 50%, restante a regularizar"
                value={editEntryForm.description}
                onChange={(e) =>
                  setEditEntryForm({ ...editEntryForm, description: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>

            {/* Lines Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Linhas do Lançamento
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setEditEntryForm({
                      ...editEntryForm,
                      lines: [
                        ...editEntryForm.lines,
                        { account_code: '', description: '', debit_amount: '', credit_amount: '' },
                      ],
                    })
                  }
                  className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1"
                >
                  <PlusCircle className="w-3.5 h-3.5" /> Adicionar Linha
                </button>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 font-bold text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="p-2.5 w-72">Conta Analítica</th>
                      <th className="p-2.5">Histórico da Linha</th>
                      <th className="p-2.5 w-36 text-right">Débito (Kz)</th>
                      <th className="p-2.5 w-36 text-right">Crédito (Kz)</th>
                      <th className="p-2.5 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {editEntryForm.lines.map((l, idx) => (
                      <tr key={idx}>
                        <td className="p-2">
                          <select
                            value={l.account_code}
                            onChange={(e) => {
                              const newLines = [...editEntryForm.lines];
                              newLines[idx].account_code = e.target.value;
                              setEditEntryForm({ ...editEntryForm, lines: newLines });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                          >
                            <option value="">Selecione a conta analítica...</option>
                            {analyticalAccounts.map((acc) => (
                              <option key={acc.id} value={acc.account_code}>
                                {acc.account_code} - {acc.account_name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            placeholder="Histórico opcional..."
                            value={l.description}
                            onChange={(e) => {
                              const newLines = [...editEntryForm.lines];
                              newLines[idx].description = e.target.value;
                              setEditEntryForm({ ...editEntryForm, lines: newLines });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={l.debit_amount}
                            onChange={(e) => {
                              const newLines = [...editEntryForm.lines];
                              newLines[idx].debit_amount = e.target.value;
                              if (e.target.value) newLines[idx].credit_amount = '';
                              setEditEntryForm({ ...editEntryForm, lines: newLines });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-right"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={l.credit_amount}
                            onChange={(e) => {
                              const newLines = [...editEntryForm.lines];
                              newLines[idx].credit_amount = e.target.value;
                              if (e.target.value) newLines[idx].debit_amount = '';
                              setEditEntryForm({ ...editEntryForm, lines: newLines });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-right"
                          />
                        </td>
                        <td className="p-2 text-center">
                          {editEntryForm.lines.length > 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                const newLines = editEntryForm.lines.filter((_, i) => i !== idx);
                                setEditEntryForm({ ...editEntryForm, lines: newLines });
                              }}
                              className="text-red-500 hover:text-red-700 p-1"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 dark:bg-slate-900 font-mono font-bold text-xs">
                      <td colSpan={3} className="p-2.5 text-right font-sans">
                        Totais:
                      </td>
                      <td className="p-2.5 text-right text-blue-600">
                        <KzAmount value={calculatedEditTotals.deb} />
                      </td>
                      <td className="p-2.5 text-right text-indigo-600">
                        <KzAmount value={calculatedEditTotals.cred} />
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
                </div>
              </div>
            </div>

            {/* Balancing validation alert */}
            <div
              className={`p-3 rounded-xl flex items-center justify-between text-xs font-bold ${
                calculatedEditTotals.isBalanced
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                  : 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {calculatedEditTotals.isBalanced ? (
                  <CheckCircle className="w-4 h-4" />
                ) : (
                  <AlertTriangle className="w-4 h-4" />
                )}
                <span>
                  {calculatedEditTotals.isBalanced
                    ? 'Partidas dobradas perfeitamente equilibradas!'
                    : `Lançamento Desequilibrado: Diferença de ${calculatedEditTotals.diff.toFixed(
                        2
                      )} Kz entre Débitos e Créditos`}
                </span>
              </div>
              <span className="font-mono">Δ = {calculatedEditTotals.diff.toFixed(2)} Kz</span>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsEditEntryModalOpen(false)}
                className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  !calculatedEditTotals.isBalanced ||
                  !editEntryForm.description.trim() ||
                  editEntryForm.lines.filter((l) => l.account_code).length < 2 ||
                  updateEntryMutation.isPending
                }
                onClick={() => {
                  const payload: UpdateEntryPayload = {
                    transaction_date: editEntryForm.transaction_date,
                    period: editEntryForm.period,
                    description: editEntryForm.description,
                    lines: editEntryForm.lines
                      .filter((l) => l.account_code)
                      .map((l) => ({
                        account_code: l.account_code,
                        description: l.description || editEntryForm.description,
                        debit_amount: l.debit_amount ? parseFloat(l.debit_amount) : 0,
                        credit_amount: l.credit_amount ? parseFloat(l.credit_amount) : 0,
                      })),
                  };
                  updateEntryMutation.mutate({ id: selectedEntry.id, payload });
                }}
                className={`px-5 py-2 rounded-xl text-sm font-bold text-white shadow-md transition ${
                  calculatedEditTotals.isBalanced &&
                  editEntryForm.description.trim() &&
                  editEntryForm.lines.filter((l) => l.account_code).length >= 2
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : 'bg-slate-400 cursor-not-allowed opacity-60'
                }`}
              >
                {updateEntryMutation.isPending ? 'A gravar...' : 'Guardar Alterações'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ESTORNO DE LANÇAMENTO */}
      {isReverseModalOpen && selectedEntry && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3 text-red-600">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Confirmar Estorno do Lançamento #{selectedEntry.entry_number}
              </h3>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">
              O estorno cria um novo registo contabilístico com o sentido inverso dos débitos e créditos, garantindo trilha de auditoria estrita.
            </p>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Motivo / Justificação do Estorno (Obrigatório)
              </label>
              <textarea
                rows={3}
                placeholder="Ex.: Lançamento incorreto de fatura duplicada..."
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsReverseModalOpen(false)}
                className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!reverseReason.trim() || reverseEntryMutation.isPending}
                onClick={() =>
                  reverseEntryMutation.mutate({
                    entry_id: selectedEntry.id,
                    reversal_date: new Date().toISOString().split('T')[0],
                    period: selectedEntry.period,
                    reason: reverseReason,
                  })
                }
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm shadow-md transition"
              >
                {reverseEntryMutation.isPending ? 'A estornar...' : 'Confirmar Estorno'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
