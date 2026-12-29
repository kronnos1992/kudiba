import React, { Suspense, lazy, useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FileText,
  FileSignature,
  PlusCircle,
  Eye,
  Printer,
  Download,
  Ban,
  ShieldCheck,
  CheckCircle2,
  Layers,
  FileCheck2,
  AlertCircle,
  X,
  Trash2,
  Search,
  RefreshCw,
  Calendar,
  RotateCcw,
  PackageMinus,
  Percent,
  UserPlus,
  Loader2,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';
import { confirmDialog } from '../../stores/confirmDialogStore';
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
import {
  CustomerLookupOption,
  isGenericCustomerInput,
  normalizeLookupText,
  useCustomerLookup,
} from '../../hooks/useCustomerLookup';
import { validateInvoiceCustomerNif } from '../../utils/validators';
import {
  invoicingApi,
  Invoice,
  IssueInvoicePayload,
  Proforma,
  RecordedInvoicePayment,
} from '../../api/invoicing';
import { CommercialEntity, inventoryApi, StockBalance } from '../../api/inventory';
import { exportProformaPdf } from './proformaPdfExporter';
import { AgtElectronicInvoicingTab } from './AgtElectronicInvoicingTab';

const SERVICE_TYPE_OPTIONS: Array<{
  code: string;
  label: string;
  exemptByLaw: boolean;
}> = [
  { code: 'SG', label: 'SG — Prestação de serviço (geral - outros)', exemptByLaw: false },
  { code: 'SE', label: 'SE — Prestação de serviços de educação (Art. 67.º n.º 13 a)', exemptByLaw: true },
  { code: 'SS', label: 'SS — Prestação de serviços de saúde (Art. 67.º n.º 13 b)', exemptByLaw: true },
  { code: 'STP', label: 'STP — Transporte de passageiros (Art. 67.º n.º 13 d)', exemptByLaw: true },
  { code: 'SR', label: 'SR — Serviços sujeitos a royalties (Art. 67.º n.º 13 e)', exemptByLaw: true },
  { code: 'SIF', label: 'SIF — Intermediação financeira ou seguradora (Art. 67.º n.º 13 f)', exemptByLaw: true },
  { code: 'SHS', label: 'SHS — Hotelaria e similares (Art. 67.º n.º 13 g)', exemptByLaw: true },
  { code: 'ST', label: 'ST — Telecomunicações (Art. 67.º n.º 13 h)', exemptByLaw: true },
  { code: 'AS', label: 'AS — Arrendamento e subarrendamento', exemptByLaw: true },
  { code: 'QT', label: 'QT — Quotas', exemptByLaw: true },
  { code: 'RD', label: 'RD — Repasse de despesas', exemptByLaw: true },
];

const EXEMPT_SERVICE_TYPES = new Set(
  SERVICE_TYPE_OPTIONS.filter((opt) => opt.exemptByLaw).map((opt) => opt.code)
);

const roundCurrency = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

const ContractsView = lazy(() =>
  import('../contracts/ContractsView').then((m) => ({ default: m.ContractsView }))
);

type ActiveTab = 'invoices' | 'proformas' | 'contracts' | 'new_invoice' | 'series' | 'saft' | 'agt';

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

interface InvoicingViewProps {
  onNavigate?: (module: string) => void;
}

export const InvoicingView: React.FC<InvoicingViewProps> = ({ onNavigate }) => {
  const { activeTenant } = useAuthStore();
  const queryClient = useQueryClient();

  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [activeTab, setActiveTab] = useState<ActiveTab>('invoices');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');

  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [selectedProforma, setSelectedProforma] = useState<Proforma | null>(null);
  const [proformaToConvert, setProformaToConvert] = useState<Proforma | null>(null);
  const [proformaSeries, setProformaSeries] = useState<string>('');
  const [proformaDocumentType, setProformaDocumentType] = useState<'FT' | 'FR'>('FT');
  const [proformaPaymentMethod, setProformaPaymentMethod] = useState<string>('CREDITO');
  const [proformaApplyStampDuty, setProformaApplyStampDuty] = useState(false);
  const [proformaStampDutyRate, setProformaStampDutyRate] = useState('');
  const [existingPaymentAmount, setExistingPaymentAmount] = useState('');
  const [existingPaymentMethod, setExistingPaymentMethod] = useState('NUMERARIO');
  const [existingPaymentProof, setExistingPaymentProof] = useState<File | null>(null);
  const [cashReceiptPayment, setCashReceiptPayment] = useState<RecordedInvoicePayment | null>(null);
  const [cancelModalInvoice, setCancelModalInvoice] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [thermalTicketText, setThermalTicketText] = useState<string | null>(null);

  interface NCAdjustmentLine {
    productCode: string;
    description: string;
    originalQty: number;
    originalUnitPrice: number;
    taxRate: number;
    taxExemptionCode?: string | null;
    isService?: boolean;
    selected: boolean;
    returnQty: number;
    differentialPrice: number;
  }

  const [ncMode, setNcMode] = useState<'full' | 'partial_qty' | 'price_adjustment'>('full');
  const [ncLines, setNcLines] = useState<NCAdjustmentLine[]>([]);

  const NC_REASON_PRESETS = [
    { label: 'Anulação integral por mútuo acordo', text: 'Anulação integral do documento fiscal nos termos do Dec. Presidencial 71/25' },
    { label: 'Devolução parcial de artigos avariados', text: 'Devolução parcial de artigos por avaria física ou inconformidade' },
    { label: 'Retificação por erro de quantidade faturada', text: 'Retificação por erro de contagem na quantidade faturada de artigos' },
    { label: 'Acerto de preço unitário / Desconto concedido', text: 'Acerto de preço unitário e desconto comercial concedido à posteriori' },
    { label: 'Anulação para correção de NIF/dados do cliente', text: 'Anulação para correção de NIF e identificação da entidade adquirente' },
    { label: 'Cancelamento de serviços não executados', text: 'Retificação por não execução parcial ou total da prestação de serviços' },
  ];

  // Queries
  const {
    data: invoices = [],
    isLoading: invoicesLoading,
    refetch: refetchInvoices,
  } = useQuery({
    queryKey: ['invoices', activeTenant?.id, selectedYear],
    queryFn: () => invoicingApi.listInvoices({ fiscalYear: selectedYear, limit: 150 }),
    enabled: Boolean(activeTenant?.id),
  });

  const { data: seriesList = [] } = useQuery({
    queryKey: ['series', activeTenant?.id],
    queryFn: () => invoicingApi.listSeries(),
    enabled: Boolean(activeTenant?.id),
  });

  const { data: proformas = [], refetch: refetchProformas } = useQuery({
    queryKey: ['proformas', activeTenant?.id],
    queryFn: () => invoicingApi.listProformas(),
    enabled: Boolean(activeTenant?.id),
  });

  const { data: invoicePayments = [] } = useQuery({
    queryKey: ['invoice-payments', activeTenant?.id, selectedInvoice?.id],
    queryFn: () => invoicingApi.listInvoicePayments(selectedInvoice!.id),
    enabled: Boolean(activeTenant?.id && selectedInvoice?.id),
  });

  const { data: taxRegimesData } = useQuery({
    queryKey: ['taxRegimes', activeTenant?.id],
    queryFn: () => invoicingApi.listTaxRegimes(),
    enabled: Boolean(activeTenant?.id),
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products', activeTenant?.id],
    queryFn: () => invoicingApi.getProducts(),
    enabled: Boolean(activeTenant?.id),
  });

  const { data: stockBalances = [] } = useQuery<StockBalance[]>({
    queryKey: ['stock_balances', activeTenant?.id],
    queryFn: () => inventoryApi.listAllStockBalances(),
    enabled: Boolean(activeTenant?.id),
  });

  const productStockMap = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const b of stockBalances) {
      const current = map.get(b.product_id) || 0;
      map.set(b.product_id, current + (Number(b.quantity_on_hand) || 0));
    }
    return map;
  }, [stockBalances]);

  const getProductByCode = (code: string) => products.find((p) => p.code === code);

  const getStockByCode = (code: string) => {
    const prod = getProductByCode(code);
    if (!prod) return 0;
    return productStockMap.get(prod.id) ?? 0;
  };

  // Formulário de Novo Documento
  const [docType, setDocType] = useState<'FT' | 'FR' | 'FP' | 'RC' | 'NC' | 'ND' | 'GT' | 'GR'>('FT');
  const [seriesCode, setSeriesCode] = useState<string>('2026A');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerNif, setCustomerNif] = useState<string>('');
  const [customerAddress, setCustomerAddress] = useState<string>('');
  const [customerCity, setCustomerCity] = useState<string>('');
  const [customerCountry, setCustomerCountry] = useState<string>('AO');
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState<boolean>(false);
  const [highlightedCustomerIdx, setHighlightedCustomerIdx] = useState<number>(-1);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerLookupOption | null>(null);
  const customerDropdownRef = useRef<HTMLDivElement | null>(null);
  const customerNifInputRef = useRef<HTMLInputElement | null>(null);

  const { data: catalogEntities = [] } = useQuery<CommercialEntity[]>({
    queryKey: ['invoicing_customer_entities', activeTenant?.id],
    queryFn: () => inventoryApi.listEntities({ limit: 150 }).catch(() => []),
    enabled: Boolean(activeTenant?.id) && activeTab === 'new_invoice',
    staleTime: 60_000,
    retry: false,
  });

  const {
    suggestions: customerSuggestions,
    isSearching: isSearchingCustomers,
    isSearchable: isCustomerSearchable,
    hasExactNameMatch: hasExactCustomerNameMatch,
    findByNif: findCustomerByNif,
  } = useCustomerLookup({
    tenantId: activeTenant?.id,
    searchText: customerName,
    entities: catalogEntities,
    invoices,
    proformas,
    enabled: activeTab === 'new_invoice',
  });

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        customerDropdownRef.current &&
        !customerDropdownRef.current.contains(event.target as Node)
      ) {
        setShowCustomerSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    setHighlightedCustomerIdx(-1);
  }, [customerName, showCustomerSuggestions]);

  const handleSelectCustomerSuggestion = (option: CustomerLookupOption) => {
    setCustomerName(option.name);
    setCustomerNif(option.nif);
    setCustomerAddress(option.address || '');
    setCustomerCity(option.city || '');
    setCustomerCountry(option.country || 'AO');
    setSelectedCustomer(option);
    setShowCustomerSuggestions(false);
    setHighlightedCustomerIdx(-1);
  };

  const handleStartNewCustomerRegistration = () => {
    if (selectedCustomer && customerNif.trim().toUpperCase() === selectedCustomer.nif) {
      setCustomerNif('');
      setCustomerAddress('');
      setCustomerCity('');
      setCustomerCountry('AO');
    }
    setSelectedCustomer(null);
    setShowCustomerSuggestions(false);
    setHighlightedCustomerIdx(-1);
    customerNifInputRef.current?.focus();
  };

  const matchedExistingCustomer = React.useMemo(() => {
    if (isGenericCustomerInput(customerName, customerNif)) return null;
    if (
      selectedCustomer &&
      normalizeLookupText(selectedCustomer.name) === normalizeLookupText(customerName)
    ) {
      return selectedCustomer;
    }
    return findCustomerByNif(customerNif) || null;
  }, [customerName, customerNif, selectedCustomer, findCustomerByNif]);
  const [paymentMethod, setPaymentMethod] = useState<string>('NUMERARIO');
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [paymentProofFile, setPaymentProofFile] = useState<File | null>(null);
  const [applyStampDuty, setApplyStampDuty] = useState<boolean>(false);
  const [stampDutyRate, setStampDutyRate] = useState<string>('');
  const [receiptAmount, setReceiptAmount] = useState<string>('');
  const [sourceDocNumber, setSourceDocNumber] = useState<string>('');

  // Dados de Transporte (GT / GR)
  const [vehiclePlateNumber, setVehiclePlateNumber] = useState<string>('LD-45-89-AO');
  const [loadingAddress, setLoadingAddress] = useState<string>('Armazém Central Luanda');
  const [loadingCity, setLoadingCity] = useState<string>('Luanda');
  const [loadingDateTime, setLoadingDateTime] = useState<string>(new Date().toISOString().slice(0, 16));
  const [unloadingAddress, setUnloadingAddress] = useState<string>('Armazém Destino Viana');
  const [unloadingCity, setUnloadingCity] = useState<string>('Luanda');
  const [unloadingDateTime, setUnloadingDateTime] = useState<string>(new Date(Date.now() + 86400000).toISOString().slice(0, 16));

  const [saftValidationResult, setSaftValidationResult] = useState<{ isValid: boolean; errors?: string[] } | null>(null);
  const [isValidatingSaft, setIsValidatingSaft] = useState<boolean>(false);

  const defaultWithholdingRate = activeTenant?.default_withholding_rate ?? 6.5;

  const [lines, setLines] = useState<
    Array<{
      productCode: string;
      description: string;
      quantity: number;
      unitPrice: number;
      taxRate: number;
      isService: boolean;
      serviceType: string;
      subjectToWithholding: boolean;
      withholdingRate: number;
    }>
  >([
    {
      productCode: 'SERV-001',
      description: 'Consultoria e Suporte Técnico TI',
      quantity: 1,
      unitPrice: 150000,
      taxRate: 14,
      isService: true,
      serviceType: 'SG',
      subjectToWithholding: true,
      withholdingRate: 6.5,
    },
  ]);

  const calcLineBase = (l: { quantity: number; unitPrice: number }) =>
    roundCurrency((Number(l.quantity) || 0) * (Number(l.unitPrice) || 0));
  const calcLineTax = (l: { quantity: number; unitPrice: number; taxRate: number }) =>
    roundCurrency(calcLineBase(l) * ((Number(l.taxRate) || 0) / 100));
  const calcLineWithholding = (l: {
    quantity: number;
    unitPrice: number;
    isService: boolean;
    subjectToWithholding: boolean;
    withholdingRate: number;
  }) =>
    docType !== 'RC' && l.isService && l.subjectToWithholding
      ? roundCurrency(calcLineBase(l) * ((Number(l.withholdingRate) || 0) / 100))
      : 0;

  // Cálculos do formulário (IVA e Retenção linha a linha)
  const enteredStampDutyRate = Number(stampDutyRate) || 0;
  const enteredReceiptAmount = Number(receiptAmount) || 0;
  let receiptNetAmount = enteredReceiptAmount;
  if (applyStampDuty && docType === 'RC') {
    for (let i = 0; i < 4; i += 1) {
      const stamp = Math.round(receiptNetAmount * (enteredStampDutyRate / 100) * 100) / 100;
      receiptNetAmount = Math.max(0, Math.round((enteredReceiptAmount - stamp) * 100) / 100);
    }
  }
  const netSubtotal =
    docType === 'RC'
      ? receiptNetAmount
      : roundCurrency(lines.reduce((acc, l) => acc + calcLineBase(l), 0));
  const taxSubtotal =
    docType === 'RC'
      ? 0
      : roundCurrency(lines.reduce((acc, l) => acc + calcLineTax(l), 0));
  const withheldLinesCount =
    docType === 'RC'
      ? 0
      : lines.filter((l) => l.isService && l.subjectToWithholding).length;
  const withholdingSubtotal =
    docType === 'RC'
      ? 0
      : roundCurrency(lines.reduce((acc, l) => acc + calcLineWithholding(l), 0));
  const stampDutySubtotal = applyStampDuty
    ? roundCurrency(netSubtotal * (enteredStampDutyRate / 100))
    : 0;
  const totalAmount = roundCurrency(
    netSubtotal + taxSubtotal + stampDutySubtotal - withholdingSubtotal
  );

  const stockErrors = React.useMemo(() => {
    if (['NC', 'ND', 'FP', 'RC'].includes(docType)) return [];
    const errors: string[] = [];
    const requestedByCode: Record<string, number> = {};
    for (const l of lines) {
      const prod = getProductByCode(l.productCode);
      const isService = l.isService || prod?.product_type === 'S' || prod?.is_stockable === false;
      if (!isService && l.productCode) {
        requestedByCode[l.productCode] =
          (requestedByCode[l.productCode] || 0) + (Number(l.quantity) || 0);
      }
    }
    for (const [code, qty] of Object.entries(requestedByCode)) {
      const prod = getProductByCode(code);
      const available = getStockByCode(code);
      if (qty > available) {
        errors.push(
          `Artigo "${prod?.name || code}" (${code}): solicitado ${qty} un., disponível em armazém apenas ${available} un.`
        );
      }
    }
    return errors;
  }, [lines, docType, products, productStockMap]);

  const serviceTransportErrors = React.useMemo(() => {
    if (docType !== 'GT' && docType !== 'GR') return [];
    const errors: string[] = [];
    for (const l of lines) {
      const prod = getProductByCode(l.productCode);
      const isService = l.isService || prod?.product_type === 'S' || prod?.is_stockable === false;
      if (isService) {
        errors.push(
          `O artigo "${l.description}" é um serviço. A legislação fiscal proíbe a inclusão de serviços em Guias de Transporte ou Remessa.`
        );
      }
    }
    return errors;
  }, [lines, docType, products]);

  const invoicePriceErrors =
    docType === 'RC'
      ? []
      : lines
          .filter((line) => line.unitPrice <= 0)
          .map((line) => `Indique um preço unitário maior que zero para "${line.description}".`);

  const canSubmitInvoice =
    stockErrors.length === 0 &&
    serviceTransportErrors.length === 0 &&
    invoicePriceErrors.length === 0 &&
    (!applyStampDuty || (enteredStampDutyRate > 0 && enteredStampDutyRate <= 100)) &&
    (docType === 'FP' ||
      paymentMethod === 'CREDITO' ||
      (docType === 'RC'
        ? enteredReceiptAmount <= totalAmount + 0.01
        : (Number(paymentAmount) || 0) <= totalAmount + 0.01)) &&
    (!paymentProofFile ||
      (paymentProofFile.size <= 2 * 1024 * 1024 &&
        ['application/pdf', 'image/jpeg', 'image/png'].includes(paymentProofFile.type))) &&
    (!paymentProofFile ||
      docType === 'RC' ||
      paymentMethod === 'CREDITO' ||
      (Number(paymentAmount) || 0) > 0) &&
    (docType === 'RC' ? enteredReceiptAmount > 0 : lines.length > 0);

  // Mutations
  const issueMutation = useMutation({
    mutationFn: async (payload: IssueInvoicePayload) => {
      if (payload.documentType === 'FP') {
        return {
          kind: 'proforma' as const,
          proforma: await invoicingApi.createProforma(payload),
        };
      }

      const receivedAmount =
        docType === 'RC' ? enteredReceiptAmount : Number(paymentAmount) || 0;
      let proofBase64: string | undefined;
      if (paymentProofFile) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Não foi possível ler o comprovativo selecionado.'));
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(paymentProofFile);
        });
        proofBase64 = dataUrl.split(',')[1];
      }

      const issued = await invoicingApi.issueInvoice(payload);
      const id = issued.invoiceId || issued.id;
      let payment: RecordedInvoicePayment | undefined;
      let paymentError: string | undefined;
      if (id && receivedAmount > 0 && paymentMethod !== 'CREDITO') {
        try {
          payment = await invoicingApi.recordInvoicePayment(id, {
            amount: receivedAmount,
            paymentMethod,
            payerName: customerName.trim() || 'Consumidor Final',
            proofFileName: paymentProofFile?.name,
            proofContentType: paymentProofFile?.type,
            proofBase64,
          });
        } catch (error: any) {
          paymentError =
            error?.response?.data?.error ||
            error?.response?.data?.detail ||
            'A factura foi emitida, mas o registo do pagamento falhou. Não volte a emitir a factura.';
        }
      }
      if (id) {
        try {
          return {
            kind: 'invoice' as const,
            invoice: await invoicingApi.getInvoice(id),
            payment,
            paymentError,
          };
        } catch {
          return {
            kind: 'invoice' as const,
            invoice: issued as unknown as Invoice,
            payment,
            paymentError,
          };
        }
      }
      return {
        kind: 'invoice' as const,
        invoice: issued as unknown as Invoice,
        payment,
        paymentError,
      };
    },
    onSuccess: (data) => {
      const registerNewCustomerIfMissing = () => {
        const trimmedNif = customerNif.trim();
        const trimmedName = customerName.trim();
        if (!trimmedNif || trimmedNif === '999999999' || !trimmedName || trimmedName === 'Consumidor Final') {
          return;
        }
        inventoryApi
          .getEntityByTaxId(trimmedNif)
          .catch((err: any) => {
            if (err?.response?.status !== 404) return;
            return inventoryApi
              .registerEntity({
                entity_type: 'CUSTOMER',
                tax_id_kind:
                  trimmedNif.length === 10
                    ? 'LEGAL_ENTITY'
                    : /^\d{9}[A-Z]{2}\d{3}$/i.test(trimmedNif)
                    ? 'NATURAL_PERSON_BI'
                    : 'FOREIGN',
                tax_id: trimmedNif,
                name: trimmedName,
                address_detail: customerAddress.trim() || undefined,
                city: customerCity.trim() || 'Luanda',
                province: customerCity.trim() || 'Luanda',
                country_code: customerCountry || 'AO',
              })
              .then(() => {
                queryClient.invalidateQueries({ queryKey: ['inventory_entities'] });
                queryClient.invalidateQueries({ queryKey: ['invoicing_customer_entities'] });
                queryClient.invalidateQueries({ queryKey: ['pos_customer_entities'] });
              })
              .catch(() => {});
          });
      };

      queryClient.invalidateQueries({ queryKey: ['fiscal_customers'] });

      if (data.kind === 'proforma') {
        queryClient.invalidateQueries({ queryKey: ['proformas'] });
        setSelectedProforma(data.proforma);
        setActiveTab('proformas');
        registerNewCustomerIfMissing();
        return;
      }
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['series'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_audit_trail'] });
      queryClient.invalidateQueries({ queryKey: ['inventory_all_stock_balances'] });
      queryClient.invalidateQueries({ queryKey: ['inventory_products'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard_invoicing_summary'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_map_withholding'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_map_stamp_duty'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_map_vat_customers'] });
      setSelectedInvoice(data.invoice);
      setActiveTab('invoices');
      setPaymentAmount('');
      setPaymentProofFile(null);
      if (data.payment?.paymentMethod === 'NUMERARIO') {
        setCashReceiptPayment(data.payment);
      }
      if (data.paymentError) {
        void confirmDialog.alert({
          title: 'Pagamento não registado',
          description: data.paymentError,
          variant: 'warning',
        });
      }

      registerNewCustomerIfMissing();
    },
  });

  const recordExistingPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!selectedInvoice) {
        throw new Error('Factura não seleccionada.');
      }
      let proofBase64: string | undefined;
      if (existingPaymentProof) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Não foi possível ler o comprovativo selecionado.'));
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(existingPaymentProof);
        });
        proofBase64 = dataUrl.split(',')[1];
      }
      return invoicingApi.recordInvoicePayment(selectedInvoice.id, {
        amount: Number(existingPaymentAmount),
        paymentMethod: existingPaymentMethod,
        payerName: selectedInvoice.customerName || 'Consumidor Final',
        proofFileName: existingPaymentProof?.name,
        proofContentType: existingPaymentProof?.type,
        proofBase64,
      });
    },
    onSuccess: (payment) => {
      queryClient.invalidateQueries({
        queryKey: ['invoice-payments', activeTenant?.id, selectedInvoice?.id],
      });
      setExistingPaymentAmount('');
      setExistingPaymentProof(null);
      if (payment.paymentMethod === 'NUMERARIO') {
        setCashReceiptPayment(payment);
      }
    },
  });

  const convertProformaMutation = useMutation({
    mutationFn: async () => {
      if (!proformaToConvert || !activeTenant?.id) {
        throw new Error('Proforma ou empresa activa não identificada.');
      }
      return invoicingApi.convertProforma(proformaToConvert.id, {
        tenantId: activeTenant.id,
        seriesCode: proformaSeries,
        fiscalYear: currentYear,
        documentType: proformaDocumentType,
        applyStampDuty: proformaApplyStampDuty,
        stampDutyRate: proformaApplyStampDuty ? Number(proformaStampDutyRate) : undefined,
        paymentMethods: [proformaPaymentMethod],
      });
    },
    onSuccess: async (result) => {
      queryClient.invalidateQueries({ queryKey: ['proformas'] });
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['series'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard_invoicing_summary'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_map_withholding'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_map_stamp_duty'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_map_vat_customers'] });
      setProformaToConvert(null);
      setSelectedProforma(null);
      setActiveTab('invoices');
      try {
        setSelectedInvoice(await invoicingApi.getInvoice(result.invoiceId));
      } catch {
        setSelectedInvoice(result as unknown as Invoice);
      }
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({
      id,
      reason,
      lines,
    }: {
      id: string;
      reason: string;
      lines?: any[];
    }) => {
      const activeNcSeries =
        seriesList.find((s) => s.documentType === 'NC' && s.isActive)?.seriesCode ||
        cancelModalInvoice?.documentNumber.split(' ')[1]?.split('/')[0] ||
        '2026A';
      return invoicingApi.cancelInvoice(id, {
        tenantId: activeTenant!.id,
        reason,
        seriesCode: activeNcSeries,
        lines,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_audit_trail'] });
      queryClient.invalidateQueries({ queryKey: ['inventory_all_stock_balances'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard_invoicing_summary'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_map_withholding'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_map_stamp_duty'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_map_vat_customers'] });
      setCancelModalInvoice(null);
      setCancelReason('');
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        'Erro ao emitir Nota de Crédito para retificar o documento.';
      toast.error(msg);
    },
  });

  useEffect(() => {
    if (!cancelModalInvoice) {
      setNcLines([]);
      return;
    }
    setNcMode('full');
    setCancelReason('Anulação integral do documento fiscal nos termos do Dec. Presidencial 71/25');

    const setupLines = (linesData: any[]) => {
      setNcLines(
        linesData.map((l) => ({
          productCode: l.productCode,
          description: l.description,
          originalQty: Number(l.quantity) || 1,
          originalUnitPrice: Number(l.unitPrice) || 0,
          taxRate: Number(l.taxRate) || 0,
          taxExemptionCode: l.taxExemptionCode,
          isService: Boolean(l.isService),
          selected: true,
          returnQty: Number(l.quantity) || 1,
          differentialPrice: 0,
        }))
      );
    };

    if (cancelModalInvoice.lines && cancelModalInvoice.lines.length > 0) {
      setupLines(cancelModalInvoice.lines);
    } else {
      invoicingApi
        .getInvoice(cancelModalInvoice.id)
        .then((full) => {
          if (full?.lines && full.lines.length > 0) {
            setupLines(full.lines);
          }
        })
        .catch(console.error);
    }
  }, [cancelModalInvoice]);

  const calculatedNcTotals = React.useMemo(() => {
    if (!cancelModalInvoice) return { net: 0, tax: 0, total: 0 };
    if (ncMode === 'full') {
      return {
        net: cancelModalInvoice.netTotal,
        tax: cancelModalInvoice.taxTotal,
        total: cancelModalInvoice.grossTotal,
      };
    }
    if (ncMode === 'partial_qty') {
      const active = ncLines.filter((l) => l.selected && l.returnQty > 0);
      const net = active.reduce((acc, l) => acc + l.returnQty * l.originalUnitPrice, 0);
      const tax = active.reduce(
        (acc, l) => acc + l.returnQty * l.originalUnitPrice * (l.taxRate / 100),
        0
      );
      return { net, tax, total: net + tax };
    }
    // price_adjustment
    const active = ncLines.filter((l) => l.selected && l.differentialPrice > 0);
    const net = active.reduce((acc, l) => acc + l.originalQty * l.differentialPrice, 0);
    const tax = active.reduce(
      (acc, l) => acc + l.originalQty * l.differentialPrice * (l.taxRate / 100),
      0
    );
    return { net, tax, total: net + tax };
  }, [ncMode, ncLines, cancelModalInvoice]);

  const isNcValid = React.useMemo(() => {
    if (!cancelModalInvoice || !cancelReason.trim()) return false;
    if (ncMode === 'full') return true;
    if (ncMode === 'partial_qty') {
      const active = ncLines.filter((l) => l.selected && l.returnQty > 0);
      if (active.length === 0) return false;
      const anyInvalid = active.some((l) => l.returnQty <= 0 || l.returnQty > l.originalQty);
      return !anyInvalid && calculatedNcTotals.total > 0;
    }
    if (ncMode === 'price_adjustment') {
      const active = ncLines.filter((l) => l.selected && l.differentialPrice > 0);
      if (active.length === 0) return false;
      const anyInvalid = active.some(
        (l) => l.differentialPrice <= 0 || l.differentialPrice > l.originalUnitPrice
      );
      return !anyInvalid && calculatedNcTotals.total > 0;
    }
    return false;
  }, [cancelModalInvoice, cancelReason, ncMode, ncLines, calculatedNcTotals]);

  const handleConfirmNc = () => {
    if (!cancelModalInvoice || !isNcValid) return;

    let linesPayload: any[] | undefined = undefined;

    if (ncMode === 'partial_qty') {
      const active = ncLines.filter((l) => l.selected && l.returnQty > 0);
      linesPayload = active.map((l, idx) => ({
        lineNumber: idx + 1,
        productCode: l.productCode,
        description: `[Devolução Qtd] ${l.description}`,
        quantity: l.returnQty,
        unitPrice: l.originalUnitPrice,
        taxRate: l.taxRate,
        taxExemptionCode: l.taxExemptionCode || undefined,
        isService: l.isService,
      }));
    } else if (ncMode === 'price_adjustment') {
      const active = ncLines.filter((l) => l.selected && l.differentialPrice > 0);
      linesPayload = active.map((l, idx) => ({
        lineNumber: idx + 1,
        productCode: l.productCode,
        description: `[Abatimento de Preço] ${l.description}`,
        quantity: l.originalQty,
        unitPrice: l.differentialPrice,
        taxRate: l.taxRate,
        taxExemptionCode: l.taxExemptionCode || undefined,
        isService: l.isService,
      }));
    }

    cancelMutation.mutate({
      id: cancelModalInvoice.id,
      reason: cancelReason,
      lines: linesPayload,
    });
  };

  // Ações de SAF-T
  const [saftYear, setSaftYear] = useState(currentYear);
  const [saftMonth, setSaftMonth] = useState<number | ''>('');
  const [saftLoading, setSaftLoading] = useState(false);
  const [taxReportStartDate, setTaxReportStartDate] = useState(getLocalDateString);
  const [taxReportEndDate, setTaxReportEndDate] = useState(getLocalDateString);
  const taxReportDateRange = resolveReportDateRange(taxReportStartDate, taxReportEndDate);

  const saftParams = () => {
    if (!activeTenant?.id) {
      throw new Error('Empresa activa não identificada.');
    }
    return {
      tenantId: activeTenant.id,
      year: saftYear,
      ...(saftMonth !== '' ? { month: Number(saftMonth) } : {}),
    };
  };

  const handleDownloadSaft = async () => {
    try {
      setSaftLoading(true);
      const blob = await invoicingApi.exportSaftXml(saftParams());
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SAFT_AO_${saftYear}${saftMonth !== '' ? `_${String(saftMonth).padStart(2, '0')}` : ''}_${activeTenant?.taxId || 'Kudiba'}.xml`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error('Erro ao exportar SAF-T XML. Verifique os dados fiscais.');
    } finally {
      setSaftLoading(false);
    }
  };

  const handleViewThermal = async (inv: Invoice) => {
    try {
      const text = await invoicingApi.getInvoiceThermal(inv.id);
      setThermalTicketText(text);
      setSelectedInvoice(inv);
    } catch {
      toast.error('Erro ao carregar layout térmico.');
    }
  };

  const handleDownloadPdf = async (inv: Invoice) => {
    try {
      const blob = await invoicingApi.getInvoicePdf(inv.id);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${inv.documentNumber.replace('/', '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error('Erro ao transferir PDF.');
    }
  };

  const handlePrintProforma = () => {
    if (!selectedProforma) return;
    exportProformaPdf(selectedProforma, activeTenant);
  };

  const handleAddLine = () => {
    setLines((prev) => [
      ...prev,
      {
        productCode: `PROD-${Date.now().toString().slice(-4)}`,
        description: 'Artigo / Serviço Comercial',
        quantity: 1,
        unitPrice: 5000,
        taxRate: 14,
        isService: false,
        serviceType: 'SG',
        subjectToWithholding: false,
        withholdingRate: defaultWithholdingRate,
      },
    ]);
  };

  const handleRemoveLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSelectProduct = (idx: number, prodCode: string) => {
    const prod = products.find((p) => p.code === prodCode);
    if (!prod) return;
    const isService = prod.product_type === 'S' || !prod.is_stockable;
    const unitPrice = parseFloat(String(prod.sale_price)) || 0;
    setLines((prev) =>
      prev.map((l, i) =>
        i === idx
          ? {
              ...l,
              productCode: prod.code,
              description: prod.name,
              unitPrice,
              taxRate: parseFloat(String(prod.tax_percentage)) || 14,
              isService,
              serviceType: isService ? l.serviceType || 'SG' : 'TB',
              subjectToWithholding:
                isService && !EXEMPT_SERVICE_TYPES.has(l.serviceType || 'SG') && unitPrice > 20000,
              withholdingRate: l.withholdingRate || defaultWithholdingRate,
            }
          : l
      )
    );
  };

  const handleValidateSaft = async () => {
    try {
      setIsValidatingSaft(true);
      setSaftValidationResult(null);
      const blob = await invoicingApi.exportSaftXml(saftParams());
      const text = await blob.text();
      const res = await invoicingApi.validateSaftXml(text);
      setSaftValidationResult(res);
    } catch (err: any) {
      setSaftValidationResult({
        isValid: false,
        errors: [err?.response?.data?.detail || 'Erro ao comunicar com validador XSD oficial.'],
      });
    } finally {
      setIsValidatingSaft(false);
    }
  };

  const handleDownloadTaxPdf = async () => {
    try {
      if (!activeTenant?.id) {
        throw new Error('Empresa activa não identificada.');
      }
      const blob = await invoicingApi.getTaxReportPdf({
        tenantId: activeTenant.id,
        year: Number(taxReportDateRange.startDate.slice(0, 4)),
        from_date: taxReportDateRange.startDate,
        to_date: taxReportDateRange.endDate,
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Mapa_IVA_${taxReportDateRange.startDate}_${taxReportDateRange.endDate}_${activeTenant.taxId || 'Kudiba'}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error('Erro ao transferir Mapa de Impostos em PDF.');
    }
  };

  const handleDownloadTaxExcel = async () => {
    try {
      if (!activeTenant?.id) {
        throw new Error('Empresa activa não identificada.');
      }
      const blob = await invoicingApi.getTaxReportExcel({
        tenantId: activeTenant.id,
        year: Number(taxReportDateRange.startDate.slice(0, 4)),
        from_date: taxReportDateRange.startDate,
        to_date: taxReportDateRange.endDate,
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Mapa_IVA_${taxReportDateRange.startDate}_${taxReportDateRange.endDate}_${activeTenant.taxId || 'Kudiba'}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error('Erro ao transferir Mapa de Impostos em Excel.');
    }
  };

  const handleIssueSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant?.id) return;

    if (stockErrors.length > 0) {
      void confirmDialog.alert({
        title: 'Emissão bloqueada — Stock insuficiente',
        description: 'Existem artigos com stock insuficiente em armazém para concluir esta emissão:',
        details: stockErrors,
        variant: 'warning',
      });
      return;
    }

    if (serviceTransportErrors.length > 0) {
      void confirmDialog.alert({
        title: 'Emissão bloqueada — Regras de transporte',
        description: 'Os documentos de transporte devem cumprir as seguintes validações fiscais:',
        details: serviceTransportErrors,
        variant: 'warning',
      });
      return;
    }

    if ((docType === 'NC' || docType === 'ND') && !sourceDocNumber.trim()) {
      void confirmDialog.alert({
        title: 'Referência obrigatória em falta',
        description: 'Notas de Crédito e Notas de Débito exigem referência ao documento fiscal retificado.',
        variant: 'warning',
      });
      return;
    }

    if ((docType === 'GT' || docType === 'GR') && !vehiclePlateNumber.trim()) {
      void confirmDialog.alert({
        title: 'Matrícula da viatura obrigatória',
        description: 'Guias de Transporte e Remessa exigem a matrícula da viatura conforme as regras fiscais.',
        variant: 'warning',
      });
      return;
    }

    const trimmedNif = customerNif.trim();
    const trimmedName = customerName.trim();
    const isGenericCustomer = trimmedNif === '999999999' || trimmedName === 'Consumidor Final';

    const payload: IssueInvoicePayload = {
      tenantId: activeTenant.id,
      documentType: docType,
      seriesCode,
      fiscalYear: 2026,
      customerName: trimmedName || 'Consumidor Final',
      customerNif: trimmedNif || undefined,
      customerAddress: isGenericCustomer ? undefined : (customerAddress.trim() || undefined),
      customerCity: isGenericCustomer ? undefined : (customerCity.trim() || 'Luanda'),
      customerCountry: customerCountry || 'AO',
      sourceDocumentNumber: sourceDocNumber || undefined,
      paymentMethods: [paymentMethod],
      applyWithholding: docType !== 'RC' && withheldLinesCount > 0,
      applyStampDuty,
      stampDutyRate: applyStampDuty ? enteredStampDutyRate : undefined,
      vehiclePlateNumber: (docType === 'GT' || docType === 'GR') ? vehiclePlateNumber : undefined,
      loadingAddress: (docType === 'GT' || docType === 'GR') ? loadingAddress : undefined,
      loadingCity: (docType === 'GT' || docType === 'GR') ? loadingCity : undefined,
      loadingDateTime: (docType === 'GT' || docType === 'GR') ? loadingDateTime : undefined,
      unloadingAddress: (docType === 'GT' || docType === 'GR') ? unloadingAddress : undefined,
      unloadingCity: (docType === 'GT' || docType === 'GR') ? unloadingCity : undefined,
      unloadingDateTime: (docType === 'GT' || docType === 'GR') ? unloadingDateTime : undefined,
      lines: docType === 'RC'
        ? [{
            productCode: 'RECIBO',
            description: 'Valor recebido do cliente',
            quantity: 1,
            unitPrice: receiptNetAmount,
            taxRate: 0,
            taxExemptionCode: 'M02',
          }]
        : lines.map((l) => ({
            productCode: l.productCode,
            description: l.description,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            taxRate: l.taxRate,
            isService: l.isService,
            serviceType: l.isService ? l.serviceType || 'SG' : 'TB',
            subjectToWithholding: l.isService ? l.subjectToWithholding : false,
            withholdingRate:
              l.isService && l.subjectToWithholding ? Number(l.withholdingRate) || defaultWithholdingRate : undefined,
            taxExemptionCode: l.taxRate === 0 ? 'M02' : undefined,
          })),
    };

    issueMutation.mutate(payload);
  };

  const filteredInvoices = invoices.filter((inv) => {
    const matchesType = filterType === 'ALL' || inv.documentType === filterType;
    const matchesSearch =
      searchTerm === '' ||
      inv.documentNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inv.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (inv.customerNif && inv.customerNif.includes(searchTerm));
    return matchesType && matchesSearch;
  });

  const { sortedItems: sortedInvoices, sortConfig: invoicesSort, requestSort: requestInvoicesSort } = useTableSort(filteredInvoices, 'issuedAt', 'desc');

  const summaryTotals = filteredInvoices.reduce(
    (acc, inv) => {
      const isNC = inv.documentType === 'NC';
      const gross = Number(inv.grossTotal) || 0;
      const net = Number(inv.netTotal) || 0;
      const tax = Number(inv.taxTotal) || 0;

      if (isNC) {
        acc.creditNotesGross += gross;
        acc.creditNotesCount += 1;
        acc.netEffective -= net;
        acc.taxEffective -= tax;
      } else {
        acc.grossInvoiced += gross;
        acc.invoicesCount += 1;
        acc.netEffective += net;
        acc.taxEffective += tax;
      }
      return acc;
    },
    {
      grossInvoiced: 0,
      creditNotesGross: 0,
      netEffective: 0,
      taxEffective: 0,
      invoicesCount: 0,
      creditNotesCount: 0,
    }
  );
  const selectedInvoiceBalance = selectedInvoice
    ? Math.max(
        0,
        selectedInvoice.amountDue -
          invoicePayments.reduce((total, payment) => total + payment.amount, 0)
      )
    : 0;

  return (
    <div className="space-y-6">
      {/* Header com Abas */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Facturação
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Emissão certificada (Dec. Pres. n.º 71/25 &amp; 385/20) • Chave RSA-2048 ativa
          </p>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
          <button
            onClick={() => setActiveTab('invoices')}
            className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'invoices'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Documentos ({invoices.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('new_invoice')}
            className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'new_invoice'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
            }`}
          >
            <PlusCircle className="w-4 h-4" />
            <span>Emitir Documento</span>
          </button>

          <button
            onClick={() => setActiveTab('proformas')}
            className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'proformas'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Proformas ({proformas.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('contracts')}
            className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'contracts'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
            }`}
          >
            <FileSignature className="w-4 h-4" />
            <span>Contratos &amp; Recorrência</span>
          </button>

          <button
            onClick={() => setActiveTab('series')}
            className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'series'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Séries Fiscais</span>
          </button>

          <button
            onClick={() => setActiveTab('saft')}
            className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'saft'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
            }`}
          >
            <FileCheck2 className="w-4 h-4" />
            <span>SAF-T (AO)</span>
          </button>

          <button
            onClick={() => setActiveTab('agt')}
            className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'agt'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Facturação Electrónica AGT</span>
          </button>
        </div>
      </div>

      {/* ABA 1: LISTA DE DOCUMENTOS */}
      {activeTab === 'invoices' && (
        <div className="space-y-4 no-print">
          {/* Barra de Resumo Fiscal da Listagem Filtrada */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <GlassCard className="p-3.5">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                Faturação Bruta
              </span>
              <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white mt-1">
                <KzAmount value={summaryTotals.grossInvoiced} />
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                {summaryTotals.invoicesCount} documento{summaryTotals.invoicesCount !== 1 ? 's' : ''} emitido{summaryTotals.invoicesCount !== 1 ? 's' : ''}
              </span>
            </GlassCard>

            <GlassCard className="p-3.5">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                Notas de Crédito (NC)
              </span>
              <div className="text-base sm:text-lg font-extrabold text-rose-600 dark:text-rose-400 mt-1">
                {summaryTotals.creditNotesGross > 0 ? '-' : ''}
                <KzAmount value={summaryTotals.creditNotesGross} />
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                {summaryTotals.creditNotesCount} estorno{summaryTotals.creditNotesCount !== 1 ? 's' : ''} abatido{summaryTotals.creditNotesCount !== 1 ? 's' : ''}
              </span>
            </GlassCard>

            <GlassCard className="p-3.5">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                Receita Líquida Efetiva
              </span>
              <div className="text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
                <KzAmount value={summaryTotals.netEffective} />
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                Receita apurada após devoluções
              </span>
            </GlassCard>

            <GlassCard className="p-3.5">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                IVA Total Liquidado
              </span>
              <div className="text-base sm:text-lg font-extrabold text-amber-600 dark:text-amber-400 mt-1">
                <KzAmount value={summaryTotals.taxEffective} />
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                Imposto devido ao Estado
              </span>
            </GlassCard>
          </div>

          <GlassCard className="p-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1 max-w-md">
                <div className="relative w-full">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Pesquisar por número, cliente ou NIF..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-800 text-xs font-semibold">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>Ano:</span>
                  <select
                    aria-label="Ano Fiscal"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="bg-transparent font-bold text-emerald-700 dark:text-emerald-400 focus:outline-hidden cursor-pointer"
                  >
                    <option value={currentYear}>{currentYear}</option>
                    <option value={currentYear - 1}>{currentYear - 1}</option>
                    <option value={currentYear - 2}>{currentYear - 2}</option>
                  </select>
                </div>

                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="ALL">Todos os Tipos</option>
                  <option value="FT">FT — Faturas</option>
                  <option value="FR">FR — Faturas-Recibo</option>
                  <option value="FP">FP — Factura Proforma</option>
                  <option value="RC">RC — Recibo</option>
                  <option value="NC">NC — Notas de Crédito</option>
                  <option value="ND">ND — Notas de Débito</option>
                </select>

                <button
                  onClick={() => refetchInvoices()}
                  title="Atualizar"
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>
          </GlassCard>

          <GlassCard className="p-4">
            {invoicesLoading ? (
              <div className="py-12 text-center text-sm text-slate-500">
                A carregar documentos fiscais certificados...
              </div>
            ) : filteredInvoices.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500 space-y-2">
                <p>Nenhum documento fiscal encontrado com os filtros aplicados.</p>
                <button
                  onClick={() => setActiveTab('new_invoice')}
                  className="text-xs font-bold text-emerald-700 hover:underline inline-flex items-center gap-1"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Emitir Primeira Fatura
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[calc(100vh-280px)] overflow-y-auto rounded-xl border border-slate-200/80 dark:border-slate-800/80 shadow-xs">
                <table className="w-full text-left text-sm border-separate border-spacing-0">
                  <thead className="sticky top-0 z-20 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-md shadow-xs">
                    <tr className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
                      <SortableHeader field="documentType" currentSortField={invoicesSort?.key} sortDirection={invoicesSort?.direction} onSort={requestInvoicesSort} className="py-2.5 px-3 border-b border-slate-200 dark:border-slate-800">
                        Tipo
                      </SortableHeader>
                      <SortableHeader field="documentNumber" currentSortField={invoicesSort?.key} sortDirection={invoicesSort?.direction} onSort={requestInvoicesSort} className="py-2.5 px-3 border-b border-slate-200 dark:border-slate-800">
                        Nº Documento
                      </SortableHeader>
                      <SortableHeader field="customerName" currentSortField={invoicesSort?.key} sortDirection={invoicesSort?.direction} onSort={requestInvoicesSort} className="py-2.5 px-3 border-b border-slate-200 dark:border-slate-800">
                        Cliente
                      </SortableHeader>
                      <SortableHeader field="issuedAt" currentSortField={invoicesSort?.key} sortDirection={invoicesSort?.direction} onSort={requestInvoicesSort} className="py-2.5 px-3 border-b border-slate-200 dark:border-slate-800">
                        Data
                      </SortableHeader>
                      <SortableHeader field="netTotal" currentSortField={invoicesSort?.key} sortDirection={invoicesSort?.direction} onSort={requestInvoicesSort} align="right" className="py-2.5 px-3 border-b border-slate-200 dark:border-slate-800">
                        Incidência
                      </SortableHeader>
                      <SortableHeader
                        field="taxTotal"
                        currentSortField={invoicesSort?.key}
                        sortDirection={invoicesSort?.direction}
                        onSort={requestInvoicesSort}
                        align="right"
                        className="py-2.5 px-3 border-b border-slate-200 dark:border-slate-800"
                        title="Imposto liquidado (taxas 14%, 5% ou isenção 0%)"
                      >
                        IVA Liquidado
                      </SortableHeader>
                      <SortableHeader field="grossTotal" currentSortField={invoicesSort?.key} sortDirection={invoicesSort?.direction} onSort={requestInvoicesSort} align="right" className="py-2.5 px-3 border-b border-slate-200 dark:border-slate-800">
                        Total (Kz)
                      </SortableHeader>
                      <SortableHeader field="status" currentSortField={invoicesSort?.key} sortDirection={invoicesSort?.direction} onSort={requestInvoicesSort} align="center" className="py-2.5 px-3 border-b border-slate-200 dark:border-slate-800">
                        Estado
                      </SortableHeader>
                      <th
                        className="sticky top-0 py-2.5 px-3 text-center bg-slate-50/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800"
                        title="4 Caracteres de Validação do Hash J-1 (Decreto Executivo 385/20)"
                      >
                        Validação J-1
                      </th>
                      <th className="sticky top-0 py-2.5 px-3 text-center bg-slate-50/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {sortedInvoices.map((inv) => {
                      const isNC = inv.documentType === 'NC';
                      const linkedNcs = invoices.filter(
                        (n) => n.documentType === 'NC' && n.sourceDocumentNumber === inv.documentNumber
                      );
                      const totalCreditApplied = linkedNcs.reduce(
                        (acc, n) => acc + (Number(n.grossTotal) || 0),
                        0
                      );
                      const isFullyRectified =
                        inv.documentType === 'FT' && totalCreditApplied >= inv.grossTotal - 0.01;
                      const isPartiallyRectified =
                        inv.documentType === 'FT' && linkedNcs.length > 0 && !isFullyRectified;

                      return (
                        <tr
                          key={inv.id}
                          onClick={() => setSelectedInvoice(inv)}
                          title="Clique para abrir detalhes do documento (Drill-down)"
                          className={`cursor-pointer group transition-colors hover:bg-emerald-50/50 dark:hover:bg-slate-800/60 ${
                            isNC ? 'bg-rose-50/20 dark:bg-rose-950/10' : ''
                          }`}
                        >
                          <td className="py-3 px-3">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md text-xs font-extrabold ${
                                isNC
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400'
                                  : inv.documentType === 'FR'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400'
                                  : 'bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-400'
                              }`}
                            >
                              {inv.documentType}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono font-bold whitespace-nowrap">
                            <div className="text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 group-hover:underline transition-colors flex items-center gap-1.5">
                              <span>{inv.documentNumber}</span>
                            </div>
                            {inv.sourceDocumentNumber && (
                              <span className="text-[10px] text-rose-600 dark:text-rose-400 font-mono block">
                                Retifica: {inv.sourceDocumentNumber}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-semibold text-slate-800 dark:text-slate-200">
                              {inv.customerName}
                            </p>
                            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                              NIF: {inv.customerNif || 'Consumidor Final'}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {inv.issuedAt ? new Date(inv.issuedAt).toLocaleDateString('pt-AO') : '—'}
                          </td>
                          <td
                            className={`py-3 px-3 text-right whitespace-nowrap ${
                              isNC ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''
                            }`}
                          >
                            {isNC ? '-' : ''}
                            <KzAmount value={inv.netTotal} />
                          </td>
                          <td
                            className={`py-3 px-3 text-right whitespace-nowrap ${
                              isNC ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''
                            }`}
                          >
                            {isNC ? '-' : ''}
                            <KzAmount value={inv.taxTotal} />
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-bold whitespace-nowrap ${
                              isNC ? 'text-rose-600 dark:text-rose-400' : ''
                            }`}
                          >
                            {isNC ? '-' : ''}
                            <KzAmount value={inv.grossTotal} />
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            {isNC ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-500/20">
                                Estorno NC
                              </span>
                            ) : inv.documentType === 'FR' ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-500/20">
                                Liquidada
                              </span>
                            ) : isFullyRectified ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400 border border-rose-300 line-through">
                                Anulada por NC
                              </span>
                            ) : isPartiallyRectified ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-500/30">
                                Retificada Parcial
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-500/20">
                                Crédito C/C
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center">
                            <span
                              className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-emerald-800 dark:text-emerald-300 font-bold border border-emerald-500/20"
                              title={`Caracteres de Validação J-1: ${inv.validationChars}`}
                            >
                              {inv.validationChars || '—'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedInvoice(inv);
                                }}
                                title="Visualizar A4 (Drill-down)"
                                className="p-1.5 rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleViewThermal(inv);
                                }}
                                title="Talão Térmico 80mm"
                                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Printer className="w-4 h-4" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDownloadPdf(inv);
                                }}
                                title="Download PDF"
                                className="p-1.5 rounded-lg text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30"
                              >
                                <Download className="w-4 h-4" />
                              </button>
                              {!isNC && !isFullyRectified && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCancelModalInvoice(inv);
                                  }}
                                  title={
                                    isPartiallyRectified
                                      ? 'Emitir Nova Nota de Crédito (Retificação Parcial)'
                                      : 'Retificar / Emitir Nota de Crédito (NC)'
                                  }
                                  className={`p-1.5 rounded-lg transition-colors ${
                                    isPartiallyRectified
                                      ? 'text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                                      : 'text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                                  }`}
                                >
                                  <Ban className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {activeTab === 'proformas' && (
        <GlassCard className="space-y-4 p-4 no-print">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Facturas Proforma</h3>
              <p className="text-xs text-slate-500">Documentos comerciais não fiscais; não consomem série nem entram no SAF-T.</p>
            </div>
            <button
              onClick={() => refetchProformas()}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              title="Atualizar proformas"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
          {proformas.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Ainda não existem proformas. Crie uma escolhendo FP em “Emitir Documento”.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-900">
                  <tr>
                    <th className="px-3 py-2">Número</th>
                    <th className="px-3 py-2">Cliente</th>
                    <th className="px-3 py-2 text-right">Total estimado</th>
                    <th className="px-3 py-2">Estado</th>
                    <th className="px-3 py-2 text-right">Acções</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {proformas.map((proforma) => (
                    <tr key={proforma.id}>
                      <td className="px-3 py-3 font-mono font-bold">{proforma.documentNumber}</td>
                      <td className="px-3 py-3">{proforma.customerName}</td>
                      <td className="px-3 py-3 text-right"><KzAmount value={proforma.grossTotal} /></td>
                      <td className="px-3 py-3">{proforma.status === 'CONVERTED' ? 'Convertida' : proforma.status === 'CONVERTING' ? 'A converter' : 'Aberta'}</td>
                      <td className="px-3 py-3">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => setSelectedProforma(proforma)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
                          >
                            Ver / Imprimir
                          </button>
                          {proforma.status === 'OPEN' && (
                            <button
                              onClick={() => {
                                const activeSeries = seriesList.find((series) => series.documentType === 'FT' && series.isActive);
                                setProformaSeries(activeSeries?.seriesCode || '2026A');
                                setProformaDocumentType('FT');
                                setProformaPaymentMethod('CREDITO');
                                setProformaApplyStampDuty(false);
                                setProformaStampDutyRate('');
                                setProformaToConvert(proforma);
                              }}
                              className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                            >
                              Converter em factura
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      )}

      {activeTab === 'contracts' && (
        <Suspense
          fallback={
            <div className="py-12 text-center text-sm text-slate-500">
              A carregar contratos comerciais...
            </div>
          }
        >
          <ContractsView />
        </Suspense>
      )}

      {/* ABA 2: EMISSÃO DE NOVO DOCUMENTO FISCAL */}
      {activeTab === 'new_invoice' && (
        <form onSubmit={handleIssueSubmit} className="space-y-6 no-print">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <GlassCard className="lg:col-span-2 p-4 sm:p-6 space-y-6 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-600" />
                  Dados do Documento Fiscal
                </h3>
                <StatusBadge status="ok" label="Motor Fiscal Conforme" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Tipo de Documento
                  </label>
                  <select
                    value={docType}
                    onChange={(e) => {
                      setDocType(e.target.value as typeof docType);
                      setApplyStampDuty(false);
                      setStampDutyRate('');
                      setReceiptAmount('');
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="FT">FT — Fatura Comercial</option>
                    <option value="FR">FR — Fatura-Recibo</option>
                    <option value="FP">FP — Factura Proforma</option>
                    <option value="RC">RC — Recibo</option>
                    <option value="NC">NC — Nota de Crédito</option>
                    <option value="ND">ND — Nota de Débito</option>
                    <option value="GT">GT — Guia de Transporte</option>
                    <option value="GR">GR — Guia de Remessa</option>
                  </select>
                </div>

                {docType !== 'FP' && <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Série Fiscal
                  </label>
                  <select
                    value={seriesCode}
                    onChange={(e) => setSeriesCode(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {seriesList
                      .filter((s) => s.documentType === docType)
                      .map((s) => (
                        <option key={s.id} value={s.seriesCode}>
                          {s.seriesCode} (Seq: {s.currentSequence})
                        </option>
                      ))}
                    {seriesList.filter((s) => s.documentType === docType).length === 0 && (
                      <option value="2026A">2026A (Padrão)</option>
                    )}
                  </select>
                </div>}

                {docType !== 'FP' && <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Meio de Pagamento
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => {
                      setPaymentMethod(e.target.value);
                      if (e.target.value === 'CREDITO') {
                        setPaymentAmount('');
                        setPaymentProofFile(null);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="NUMERARIO">Numerário (Dinheiro)</option>
                    <option value="MULTICAIXA">Multicaixa (TPA)</option>
                    <option value="TRANSFERENCIA">Transferência Bancária</option>
                    {docType !== 'RC' && <option value="CREDITO">A Prazo (Crédito)</option>}
                  </select>
                </div>}
              </div>

              {docType !== 'FP' && paymentMethod !== 'CREDITO' && docType !== 'RC' && (
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900 dark:bg-emerald-950/20 md:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Valor recebido agora (Kz)
                    <input
                      type="number"
                      min="0"
                      max={totalAmount}
                      step="0.01"
                      value={paymentAmount}
                      onChange={(e) => setPaymentAmount(e.target.value)}
                      placeholder="Vazio se ainda não recebeu"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Comprovativo (opcional, PDF/JPG/PNG até 2 MB)
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png"
                      onChange={(e) => setPaymentProofFile(e.target.files?.[0] || null)}
                      className="mt-1 block w-full text-xs"
                    />
                  </label>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 md:col-span-2">
                    O comprovativo é opcional. Se registar uma entrada em numerário, será criado um recibo interno para impressão e assinatura do caixa.
                  </p>
                </div>
              )}

              {(docType === 'GT' || docType === 'GR') && (
                <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-900 dark:text-blue-300">
                    <Layers className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>Dados Obrigatórios de Transporte (Decreto Presidencial 71/25)</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Matrícula da Viatura
                      </label>
                      <input
                        type="text"
                        required
                        value={vehiclePlateNumber}
                        onChange={(e) => setVehiclePlateNumber(e.target.value.toUpperCase())}
                        placeholder="Ex: LD-01-23-AA"
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 font-mono text-sm uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Local de Carga
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={loadingAddress}
                          onChange={(e) => setLoadingAddress(e.target.value)}
                          placeholder="Endereço de partida"
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 text-sm"
                        />
                        <input
                          type="text"
                          required
                          value={loadingCity}
                          onChange={(e) => setLoadingCity(e.target.value)}
                          placeholder="Cidade"
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Local de Descarga
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={unloadingAddress}
                          onChange={(e) => setUnloadingAddress(e.target.value)}
                          placeholder="Endereço de destino"
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 text-sm"
                        />
                        <input
                          type="text"
                          required
                          value={unloadingCity}
                          onChange={(e) => setUnloadingCity(e.target.value)}
                          placeholder="Cidade"
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Data e Hora de Início do Transporte
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={loadingDateTime}
                        onChange={(e) => setLoadingDateTime(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Previsão de Chegada
                      </label>
                      <input
                        type="datetime-local"
                        value={unloadingDateTime}
                        onChange={(e) => setUnloadingDateTime(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 text-sm font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              {(docType === 'NC' || docType === 'ND') && (
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                  <label className="block text-xs font-bold text-amber-800 dark:text-amber-300 mb-1">
                    Documento de Origem Retificado (Obrigatório por lei)
                  </label>
                  <input
                    type="text"
                    required
                    value={sourceDocNumber}
                    onChange={(e) => setSourceDocNumber(e.target.value)}
                    placeholder="Ex: FT 2026A/000001"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 font-mono text-sm"
                  />
                </div>
              )}

              {/* Dados do Cliente */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Dados do Adquirente / Cliente
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerName('Consumidor Final');
                      setCustomerNif('999999999');
                      setCustomerAddress('Luanda');
                      setCustomerCity('Luanda');
                      setCustomerCountry('AO');
                      setSelectedCustomer(null);
                      setShowCustomerSuggestions(false);
                    }}
                    className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline font-bold"
                  >
                    + Consumidor Final
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 relative" ref={customerDropdownRef}>
                    <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                      Nome / Razão Social
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        required
                        autoComplete="off"
                        value={customerName}
                        onChange={(e) => {
                          const nextValue = e.target.value;
                          setCustomerName(nextValue);
                          setShowCustomerSuggestions(true);
                          if (
                            selectedCustomer &&
                            normalizeLookupText(nextValue) !== normalizeLookupText(selectedCustomer.name)
                          ) {
                            setSelectedCustomer(null);
                          }
                        }}
                        onFocus={() => {
                          if (customerName.trim().length > 0) {
                            setShowCustomerSuggestions(true);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (!showCustomerSuggestions || !isCustomerSearchable) return;
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setHighlightedCustomerIdx((prev) =>
                              customerSuggestions.length === 0
                                ? -1
                                : (prev + 1) % customerSuggestions.length
                            );
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setHighlightedCustomerIdx((prev) =>
                              customerSuggestions.length === 0
                                ? -1
                                : prev <= 0
                                  ? customerSuggestions.length - 1
                                  : prev - 1
                            );
                          } else if (e.key === 'Enter' && highlightedCustomerIdx >= 0) {
                            e.preventDefault();
                            const chosen = customerSuggestions[highlightedCustomerIdx];
                            if (chosen) {
                              handleSelectCustomerSuggestion(chosen);
                            }
                          } else if (e.key === 'Escape') {
                            setShowCustomerSuggestions(false);
                          }
                        }}
                        placeholder="Escreva o nome ou NIF para pesquisar ou registar novo..."
                        className="w-full px-3 py-2 pr-8 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      {isSearchingCustomers && (
                        <Loader2 className="w-4 h-4 text-slate-400 animate-spin absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      )}
                    </div>

                    {showCustomerSuggestions && isCustomerSearchable && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {isSearchingCustomers && customerSuggestions.length === 0 && (
                          <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            A pesquisar clientes em facturas anteriores...
                          </div>
                        )}

                        {customerSuggestions.map((option, idx) => (
                          <button
                            key={option.nif}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleSelectCustomerSuggestion(option)}
                            className={`w-full text-left px-3 py-2 text-xs transition-colors flex items-start justify-between gap-3 ${
                              idx === highlightedCustomerIdx
                                ? 'bg-emerald-50 dark:bg-emerald-950/50'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-white truncate">
                                {option.name}
                              </p>
                              {(option.address || option.city) && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {[option.address, option.city].filter(Boolean).join(' · ')}
                                </p>
                              )}
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 block">
                                {option.nif}
                              </span>
                              <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                                {option.invoicesCount > 0
                                  ? `${option.invoicesCount} doc${option.invoicesCount === 1 ? '' : 's'}`
                                  : 'Catálogo'}
                              </span>
                            </div>
                          </button>
                        ))}

                        {!isSearchingCustomers && customerSuggestions.length === 0 && (
                          <div className="p-3 space-y-2">
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Nenhum cliente encontrado com &ldquo;{customerName.trim()}&rdquo;.
                            </p>
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={handleStartNewCustomerRegistration}
                              className="w-full px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              Fazer novo registo (preencher NIF e morada)
                            </button>
                          </div>
                        )}

                        {!isSearchingCustomers && customerSuggestions.length > 0 && !hasExactCustomerNameMatch && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={handleStartNewCustomerRegistration}
                            className="w-full text-left px-3 py-2 bg-slate-50/80 dark:bg-slate-800/60 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                          >
                            <UserPlus className="w-3.5 h-3.5 flex-shrink-0" />
                            <span className="truncate">
                              Novo registo: &ldquo;{customerName.trim()}&rdquo;
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                      NIF / BI (Angola) *
                    </label>
                    <input
                      ref={customerNifInputRef}
                      type="text"
                      required
                      value={customerNif}
                      onChange={(e) => setCustomerNif(e.target.value.trim())}
                      placeholder="5000123456 ou 001234567LA012"
                      className={`w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border text-sm font-mono focus:outline-none focus:ring-2 transition-colors ${
                        customerNif.length > 0
                          ? validateInvoiceCustomerNif(customerNif).isValid
                            ? 'border-emerald-500 focus:ring-emerald-500'
                            : 'border-rose-400 focus:ring-rose-500'
                          : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500'
                      }`}
                    />
                    {customerNif.length > 0 && (
                      validateInvoiceCustomerNif(customerNif).isValid ? (
                        <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1 font-medium font-sans">
                          <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" /> NIF/BI válido (AGT)
                        </p>
                      ) : (
                        <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1 flex items-center gap-1 font-medium font-sans">
                          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                          {validateInvoiceCustomerNif(customerNif).error}
                        </p>
                      )
                    )}
                  </div>
                </div>

                {!isGenericCustomerInput(customerName, customerNif) && customerName.trim().length > 0 && (
                  matchedExistingCustomer ? (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                      Cliente existente ({matchedExistingCustomer.nif}) — dados preenchidos automaticamente.
                    </p>
                  ) : !isSearchingCustomers ? (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium flex items-center gap-1.5">
                      <UserPlus className="w-3.5 h-3.5 flex-shrink-0" />
                      Novo registo de cliente: preencha o NIF e a morada — será guardado automaticamente ao emitir o documento.
                    </p>
                  ) : null
                )}

                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                    Morada Completa
                  </label>
                  <input
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="Rua, Bairro, Município"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {docType === 'RC' ? (
                <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-900 dark:bg-blue-950/20">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Valor recebido do cliente (Kz) *
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={receiptAmount}
                      onChange={(e) => setReceiptAmount(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Comprovativo (opcional, PDF/JPG/PNG até 2 MB)
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png"
                      onChange={(e) => setPaymentProofFile(e.target.files?.[0] || null)}
                      className="mt-1 block w-full text-xs"
                    />
                  </label>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    O recibo será emitido pelo valor indicado e associado ao pagamento registado, sem saída de stock.
                  </p>
                </div>
              ) : (
              /* Linhas de Artigos */
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Linhas de Artigos e Serviços
                  </h4>
                  <button
                    type="button"
                    onClick={handleAddLine}
                    className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    Adicionar Linha
                  </button>
                </div>

                <div className="space-y-3">
                  {lines.map((line, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-6 xl:grid-cols-12 gap-2.5 items-center">
                        <div className="sm:col-span-2 xl:col-span-3">
                          <label className="block text-[11px] text-slate-500 mb-1">
                            Artigo / Código
                          </label>
                          <select
                            value={line.productCode}
                            onChange={(e) => handleSelectProduct(idx, e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono font-semibold"
                          >
                            <option value={line.productCode}>{line.productCode}</option>
                            {products.map((p) => {
                              const isSrv = p.product_type === 'S' || !p.is_stockable;
                              const stock = getStockByCode(p.code);
                              return (
                                <option key={p.id} value={p.code}>
                                  {p.code} — {p.name} ({isSrv ? 'Serviço' : `Stock: ${stock} un.`})
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        <div className="sm:col-span-4 xl:col-span-4">
                          <label className="block text-[11px] text-slate-500 mb-1">
                            Descrição
                          </label>
                          <input
                            type="text"
                            required
                            value={line.description}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx ? { ...l, description: e.target.value } : l
                                )
                              )
                            }
                            className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                          />
                        </div>

                        <div className="sm:col-span-2 xl:col-span-2">
                          <label className="block text-[11px] text-slate-500 mb-1">
                            Preço Unitário (Kz / unidade)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            value={line.unitPrice}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, unitPrice: parseFloat(e.target.value) || 0 }
                                    : l
                                )
                              )
                            }
                            className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-right"
                          />
                        </div>

                        <div className="sm:col-span-2 xl:col-span-1">
                          <label className="block text-[11px] text-slate-500 mb-1">
                            Qtd. ({getProductByCode(line.productCode)?.unit_of_measure || 'UN'})
                          </label>
                          <input
                            type="number"
                            min="1"
                            required
                            value={line.quantity}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, quantity: parseFloat(e.target.value) || 1 }
                                    : l
                                )
                              )
                            }
                            className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-center font-bold"
                          />
                        </div>

                        <div className="sm:col-span-1 xl:col-span-1">
                          <label className="block text-[11px] text-slate-500 mb-1">IVA</label>
                          <select
                            value={line.taxRate}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx ? { ...l, taxRate: parseFloat(e.target.value) } : l
                                )
                              )
                            }
                            className="w-full px-1.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                          >
                            <option value="14">14%</option>
                            <option value="7">7%</option>
                            <option value="5">5%</option>
                            <option value="0">0%</option>
                          </select>
                        </div>

                        <div className="sm:col-span-1 xl:col-span-1 flex justify-end sm:justify-center sm:pt-4">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveLine(idx)}
                              className="text-rose-600 hover:text-rose-800 p-1"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="space-y-2 pt-1.5 border-t border-slate-200/50 dark:border-slate-700/50 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-600 dark:text-slate-400">
                            <input
                              type="checkbox"
                              checked={line.isService}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setLines((prev) =>
                                  prev.map((l, i) => {
                                    if (i !== idx) return l;
                                    const base = calcLineBase(l);
                                    const nextServiceType =
                                      l.serviceType && l.serviceType !== 'TB' ? l.serviceType : 'SG';
                                    return {
                                      ...l,
                                      isService: checked,
                                      serviceType: checked ? nextServiceType : 'TB',
                                      subjectToWithholding:
                                        checked && !EXEMPT_SERVICE_TYPES.has(nextServiceType) && base > 20000,
                                      withholdingRate: l.withholdingRate || defaultWithholdingRate,
                                    };
                                  })
                                );
                              }}
                              className="rounded text-emerald-600"
                            />
                            <span className="font-semibold">
                              {line.isService
                                ? 'Prestação de Serviços (Sem dedução de stock)'
                                : 'Marcar como Serviço (Sem dedução de stock)'}
                            </span>
                          </label>

                          {line.isService ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                              Serviço (Isento de Stock)
                            </span>
                          ) : (
                            (() => {
                              const avail = getStockByCode(line.productCode);
                              if (avail <= 0) {
                                return (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                                    <AlertCircle className="w-3 h-3" /> Esgotado em armazém (0 un.)
                                  </span>
                                );
                              }
                              if (line.quantity > avail) {
                                return (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                                    <AlertCircle className="w-3 h-3" /> Stock insuficiente (Disp: {avail} un.)
                                  </span>
                                );
                              }
                              return (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                  <CheckCircle2 className="w-3 h-3" /> Em Stock ({avail} un.)
                                </span>
                              );
                            })()
                          )}
                        </div>

                        {line.isService && (
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-lg bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200/60 dark:border-blue-900/60">
                            <div className="sm:col-span-5">
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                                Tipo de Operação AGT (operationType)
                              </label>
                              <select
                                value={line.serviceType}
                                onChange={(e) => {
                                  const nextType = e.target.value;
                                  const isExempt = EXEMPT_SERVICE_TYPES.has(nextType);
                                  setLines((prev) =>
                                    prev.map((l, i) =>
                                      i === idx
                                        ? {
                                            ...l,
                                            serviceType: nextType,
                                            subjectToWithholding: !isExempt && calcLineBase(l) > 20000,
                                          }
                                        : l
                                    )
                                  );
                                }}
                                className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                              >
                                {SERVICE_TYPE_OPTIONS.map((opt) => (
                                  <option key={opt.code} value={opt.code}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="sm:col-span-3 flex items-center pt-3 sm:pt-4">
                              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                <input
                                  type="checkbox"
                                  checked={line.subjectToWithholding}
                                  onChange={(e) =>
                                    setLines((prev) =>
                                      prev.map((l, i) =>
                                        i === idx
                                          ? { ...l, subjectToWithholding: e.target.checked }
                                          : l
                                      )
                                    )
                                  }
                                  className="rounded text-rose-600"
                                />
                                <span>Sujeito a Retenção</span>
                              </label>
                            </div>

                            <div className="sm:col-span-2">
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                                Taxa (%)
                              </label>
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                max="100"
                                disabled={!line.subjectToWithholding}
                                value={line.subjectToWithholding ? line.withholdingRate : 0}
                                onChange={(e) =>
                                  setLines((prev) =>
                                    prev.map((l, i) =>
                                      i === idx
                                        ? { ...l, withholdingRate: parseFloat(e.target.value) || 0 }
                                        : l
                                    )
                                  )
                                }
                                className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-bold disabled:opacity-50"
                              />
                            </div>

                            <div className="sm:col-span-2 text-right pt-2 sm:pt-4">
                              {line.subjectToWithholding ? (
                                <span className="font-mono font-bold text-[11px] text-rose-600 dark:text-rose-400">
                                  - <KzAmount value={calcLineWithholding(line)} />
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold text-slate-400">
                                  Isento (0 Kz)
                                </span>
                              )}
                            </div>

                            {line.subjectToWithholding && calcLineBase(line) <= 20000 && (
                              <div className="sm:col-span-12 text-[10px] text-amber-700 dark:text-amber-300 flex items-center gap-1">
                                <AlertCircle className="w-3 h-3 shrink-0" />
                                <span>
                                  Nota CII (Art. 67.º n.º 13 c): serviços até Kz 20.000,00 estão excluídos de retenção na fonte.
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              )}
            </GlassCard>

            {/* Painel Lateral de Resumo e Emissão */}
            <div className="space-y-4">
              <GlassCard className="p-6 space-y-4">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Apuramento Tributário
                </h3>

                <div className="space-y-2.5 text-xs">
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>Incidência Líquida:</span>
                    <KzAmount value={netSubtotal} />
                  </div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>IVA Liquidado:</span>
                    <KzAmount value={taxSubtotal} />
                  </div>

                  {['FT', 'FR', 'RC'].includes(docType) && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={applyStampDuty}
                          onChange={(e) => setApplyStampDuty(e.target.checked)}
                          className="rounded text-emerald-600"
                        />
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          Aplicar imposto de selo
                        </span>
                      </label>
                      {applyStampDuty && (
                        <div className="mt-2 space-y-2">
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                            Taxa aplicável (%)
                            <input
                              type="number"
                              min="0.01"
                              max="100"
                              step="0.01"
                              value={stampDutyRate}
                              onChange={(e) => setStampDutyRate(e.target.value)}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                              required
                            />
                          </label>
                          <p className="text-[11px] text-slate-500">
                            Confirme a incidência e a taxa aplicável para este documento.
                          </p>
                          <div className="flex justify-between font-semibold text-amber-700 dark:text-amber-400">
                            <span>Imposto de selo:</span>
                            <KzAmount value={stampDutySubtotal} />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {docType !== 'RC' && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                      <div className="flex justify-between font-semibold text-rose-600">
                        <span>
                          Retenção na Fonte ({withheldLinesCount} linha{withheldLinesCount === 1 ? '' : 's'} de serviço):
                        </span>
                        <span>
                          {withholdingSubtotal > 0 ? (
                            <>- <KzAmount value={withholdingSubtotal} /></>
                          ) : (
                            <KzAmount value={0} />
                          )}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Calculada linha a linha nos serviços sujeitos (Art. 67.º CII).
                      </p>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-sm font-extrabold text-slate-900 dark:text-white">
                    <span>TOTAL A PAGAR:</span>
                    <span className="text-xl text-emerald-700 dark:text-emerald-400">
                      <KzAmount value={totalAmount} />
                    </span>
                  </div>
                </div>

                {stockErrors.length > 0 && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-bold text-rose-900 dark:text-rose-100">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>Emissão Bloqueada por Ruptura de Stock</span>
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {stockErrors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                    <p className="text-[10px] text-rose-600 dark:text-rose-400">
                      Dê entrada de mercadoria no módulo de <strong>Gestão de Stock</strong> ou ajuste as quantidades antes de faturar.
                    </p>
                  </div>
                )}

                {serviceTransportErrors.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Serviços em Documentos de Transporte</span>
                    </div>
                    <p className="text-[11px]">
                      A legislação fiscal proíbe estritamente a emissão de Guias de Transporte (GT) ou Remessa (GR) para serviços.
                    </p>
                  </div>
                )}

                {invoicePriceErrors.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                    {invoicePriceErrors.map((error) => (
                      <p key={error}>{error}</p>
                    ))}
                    <p className="mt-1">Defina o preço unitário no momento da venda antes de emitir.</p>
                  </div>
                )}

                {issueMutation.isError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                    Erro ao emitir: {(issueMutation.error as any)?.response?.data?.error || (issueMutation.error as any)?.response?.data?.detail || 'Falha na validação'}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={issueMutation.isPending || !canSubmitInvoice}
                  className="w-full py-3.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-700/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  <ShieldCheck className="w-5 h-5" />
                  <span>
                    {issueMutation.isPending
                      ? 'A assinar criptograficamente...'
                      : !canSubmitInvoice && stockErrors.length > 0
                      ? 'Stock Insuficiente (Bloqueado)'
                      : !canSubmitInvoice && serviceTransportErrors.length > 0
                      ? 'Serviços Inválidos em GT (Bloqueado)'
                      : !canSubmitInvoice && invoicePriceErrors.length > 0
                      ? 'Preço Unitário em Falta (Bloqueado)'
                      : 'Emitir & Assinar Fiscalmente'}
                  </span>
                </button>
              </GlassCard>

              <GlassCard className="p-4 space-y-2 text-xs text-slate-500">
                <div className="flex items-center gap-2 text-emerald-700 font-bold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Cadeia de Hash J-1 Criptografada</span>
                </div>
                <p>
                  O documento será assinado com chave privada RSA-2048, gerando os 4 caracteres de
                  controlo e o registo na tabela sequencial imutável.
                </p>
              </GlassCard>
            </div>
          </div>
        </form>
      )}

      {/* ABA 3: CONSULTA DE SÉRIES FISCAIS */}
      {activeTab === 'series' && (
        <div className="space-y-6 no-print">
          <GlassCard className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-600" />
                  Séries Fiscais Ativas
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  A criação e solicitação de novas séries fiscais (incluindo séries oficiais AGT) é gerida exclusivamente em{' '}
                  <strong>Configurações → Séries Fiscais</strong>.
                </p>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  Gerir Séries em Configurações →
                </button>
              )}
            </div>

            <div className="overflow-x-auto max-h-[420px] overflow-y-auto rounded-xl border border-slate-200/80 dark:border-slate-800/80">
              <table className="w-full text-left text-sm border-separate border-spacing-0">
                <thead className="sticky top-0 z-10 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-md">
                  <tr className="text-xs font-bold uppercase text-slate-500">
                    <th className="sticky top-0 py-2.5 px-3 bg-slate-50/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800">Tipo Doc</th>
                    <th className="sticky top-0 py-2.5 px-3 bg-slate-50/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800">Código Série</th>
                    <th className="sticky top-0 py-2.5 px-3 bg-slate-50/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800">Ano Fiscal</th>
                    <th className="sticky top-0 py-2.5 px-3 text-right bg-slate-50/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800">Última Sequência</th>
                    <th className="sticky top-0 py-2.5 px-3 text-center bg-slate-50/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {seriesList.filter((s) => s.documentType !== 'FP').length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 px-3 text-center text-xs text-slate-400">
                        Nenhuma série fiscal ativa. Configure em Configurações → Séries Fiscais.
                      </td>
                    </tr>
                  ) : (
                    seriesList.filter((s) => s.documentType !== 'FP').map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-3 font-bold text-emerald-700">{s.documentType}</td>
                        <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">
                          {s.seriesCode}
                        </td>
                        <td className="py-3 px-3 font-mono">{s.fiscalYear}</td>
                        <td className="py-3 px-3 text-right font-mono font-bold">
                          {s.currentSequence}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <StatusBadge status="ok" label="Ativa / Emissão Aberta" />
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

      {/* ABA 4: SAF-T (AO) & REGIMES */}
      {activeTab === 'saft' && (
        <div className="space-y-6 no-print">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <GlassCard className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileCheck2 className="w-5 h-5 text-emerald-600" />
                  Exportação do SAF-T (AO)
                </h3>
                <span className="text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                  Dec. 385/20
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Gere o ficheiro XML oficial de auditoria fiscal em conformidade com as regras da
                Administração Geral Tributária.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Exercício Fiscal
                  </label>
                  <input
                    type="number"
                    min="2000"
                    max="2100"
                    value={saftYear}
                    onChange={(e) => setSaftYear(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Mês (opcional)
                  </label>
                  <select
                    value={saftMonth}
                    onChange={(e) =>
                      setSaftMonth(e.target.value === '' ? '' : Number(e.target.value))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 text-xs font-mono"
                  >
                    <option value="">Ano completo</option>
                    {MONTHS.map((label, idx) => (
                      <option key={label} value={idx + 1}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                <button
                  onClick={handleDownloadSaft}
                  disabled={saftLoading}
                  className="py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <Download className="w-4 h-4" />
                  <span>{saftLoading ? 'A gerar SAF-T...' : 'Exportar SAF-T XML'}</span>
                </button>

                <button
                  onClick={handleValidateSaft}
                  disabled={isValidatingSaft || saftLoading}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-900 text-white dark:bg-slate-700 dark:hover:bg-slate-600 font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>{isValidatingSaft ? 'A validar...' : 'Validar Schema'}</span>
                </button>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Mapas Oficiais de Apuramento de IVA
                </p>
                <ReportDateFilter
                  startDate={taxReportStartDate}
                  endDate={taxReportEndDate}
                  onStartDateChange={setTaxReportStartDate}
                  onEndDateChange={setTaxReportEndDate}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    onClick={handleDownloadTaxPdf}
                    className="py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-center gap-1.5"
                  >
                    <FileText className="w-4 h-4 text-rose-500" />
                    <span>Mapa de Impostos (PDF)</span>
                  </button>

                  <button
                    onClick={handleDownloadTaxExcel}
                    className="py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-4 h-4 text-emerald-600" />
                    <span>Mapa de Impostos (Excel)</span>
                  </button>
                </div>
              </div>

              {saftValidationResult && (
                <div
                  className={`p-3 rounded-xl border text-xs space-y-1 ${
                    saftValidationResult.isValid
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    {saftValidationResult.isValid ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <span>Ficheiro SAF-T válido contra o Schema XSD oficial.</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                        <span>Erros de conformidade detetados no SAF-T:</span>
                      </>
                    )}
                  </div>
                  {saftValidationResult.errors && saftValidationResult.errors.length > 0 && (
                    <ul className="list-disc list-inside text-[11px] pl-1 space-y-0.5">
                      {saftValidationResult.errors.map((err, idx) => (
                        <li key={idx}>{err}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </GlassCard>

            <GlassCard className="p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                Enquadramento Fiscal de IVA em Angola
              </h3>
              <p className="text-xs text-slate-500">
                Tabela oficial de regimes e taxas permitidas conforme Lei do IVA:
              </p>

              <div className="space-y-2">
                {taxRegimesData?.regimes?.map((r) => (
                  <div
                    key={r.regimeCode}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap justify-between items-center gap-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        {r.displayName}
                      </span>
                      <span className="font-mono font-bold text-emerald-700">
                        Taxa Padrão: {r.standardRate}%
                      </span>
                    </div>
                    <div className="flex flex-wrap justify-between text-slate-500 text-[11px] gap-1">
                      <span>Taxas Permitidas: {r.allowedRates.join('%, ')}%</span>
                      <span>Crédito Fiscal: {r.allowsInputVatCredit ? 'Sim' : 'Não'}</span>
                    </div>
                  </div>
                ))}
              </div>
            </GlassCard>
          </div>
        </div>
      )}

      {activeTab === 'agt' && activeTenant?.id && (
        <AgtElectronicInvoicingTab
          tenantId={activeTenant.id}
          onOpenSaft={() => setActiveTab('saft')}
          onOpenSettings={onNavigate ? () => onNavigate('settings') : undefined}
        />
      )}

      {/* MODAL OFICIAL A4 AGT */}
      {selectedInvoice && !thermalTicketText && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
          <div className="bg-slate-100 dark:bg-slate-900 rounded-2xl shadow-2xl max-w-2xl w-full p-3 sm:p-6 relative my-4 sm:my-8 max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setSelectedInvoice(null)}
              className="no-print absolute top-3 right-3 sm:top-4 sm:right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="invoice-a4 bg-white text-slate-900 p-4 sm:p-8 rounded-lg shadow-sm border border-slate-200">
              <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-6">
                <div className="flex items-start gap-3">
                  {activeTenant?.logo_data_url && (
                    <img
                      src={activeTenant.logo_data_url}
                      alt="Logótipo"
                      className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg object-contain border border-slate-200 bg-white p-1 shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-extrabold text-emerald-800">
                      {activeTenant?.trade_name || activeTenant?.name || 'KUDIBA COMÉRCIO GERAL, LDA'}
                    </h3>
                    {activeTenant?.trade_name &&
                      activeTenant?.name &&
                      activeTenant.trade_name !== activeTenant.name && (
                        <p className="text-xs font-semibold text-slate-700">{activeTenant.name}</p>
                      )}
                    <p className="text-xs text-slate-600">
                      {activeTenant?.address_detail || selectedInvoice.issuerAddress}
                    </p>
                    <p className="text-xs text-slate-600">
                      {activeTenant?.city || selectedInvoice.issuerCity}
                      {activeTenant?.province ? ` — ${activeTenant.province}` : ''},{' '}
                      {activeTenant?.country === 'AO' || !activeTenant?.country
                        ? 'Angola'
                        : activeTenant.country}
                    </p>
                    <p className="text-xs font-mono text-slate-700 font-bold mt-1">
                      NIF: {activeTenant?.nif || selectedInvoice.issuerNif}
                      {activeTenant?.commercial_registry
                        ? ` | Reg. Com.: ${activeTenant.commercial_registry}`
                        : ''}
                    </p>
                    {activeTenant?.share_capital && (
                      <p className="text-[11px] text-slate-500">
                        Capital Social: {activeTenant.share_capital}
                      </p>
                    )}
                    {(activeTenant?.phone || activeTenant?.email || activeTenant?.website) && (
                      <p className="text-[11px] text-slate-500 mt-0.5 break-words">
                        {[activeTenant?.phone, activeTenant?.email, activeTenant?.website]
                          .filter(Boolean)
                          .join(' • ')}
                      </p>
                    )}
                  </div>
                </div>
                <div className="sm:text-right shrink-0">
                  <h4 className="text-base sm:text-lg font-extrabold text-slate-900">
                    {selectedInvoice.documentNumber}
                  </h4>
                  <p className="text-xs text-slate-600">
                    Data:{' '}
                    {selectedInvoice.issuedAt
                      ? new Date(selectedInvoice.issuedAt).toLocaleDateString('pt-AO')
                      : '—'}
                  </p>
                  <span className="inline-block mt-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    ORIGINAL
                  </span>
                </div>
              </div>

              <div className="border-t border-slate-200 my-4" />

              <div className="mb-6">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Dados do Adquirente
                </span>
                <p className="font-bold text-sm text-slate-900">{selectedInvoice.customerName}</p>
                <p className="text-xs font-mono text-slate-600">
                  NIF: {selectedInvoice.customerNif || 'Consumidor Final'}
                </p>
                {selectedInvoice.customerAddress && (
                  <p className="text-xs text-slate-600">{selectedInvoice.customerAddress}</p>
                )}
                {selectedInvoice.sourceDocumentNumber && (
                  <p className="text-xs text-amber-700 font-semibold mt-1">
                    Retifica o documento: {selectedInvoice.sourceDocumentNumber}
                  </p>
                )}
              </div>

              <div className="overflow-x-auto mb-6">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 font-bold text-slate-700">
                      <th className="py-2 px-3">Código</th>
                      <th className="py-2 px-3">Descrição</th>
                      <th className="py-2 px-3 text-center">Qtd</th>
                      <th className="py-2 px-3 text-right">Preço Unit.</th>
                      <th className="py-2 px-3 text-right">Taxa IVA</th>
                      <th className="py-2 px-3 text-right">Total (Kz)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedInvoice.lines?.map((line, i) => (
                      <tr key={i}>
                        <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">{line.productCode}</td>
                        <td className="py-2.5 px-3 font-semibold">{line.description}</td>
                        <td className="py-2.5 px-3 text-center font-mono">{line.quantity}</td>
                        <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                          <KzAmount value={line.unitPrice} />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">{line.taxRate}%</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                          <KzAmount value={line.lineTotal || line.quantity * line.unitPrice} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end mb-6">
                <div className="w-full sm:w-64 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Incidência Líquida:</span>
                    <KzAmount value={selectedInvoice.netTotal} />
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Total IVA:</span>
                    <KzAmount value={selectedInvoice.taxTotal} />
                  </div>
                  {selectedInvoice.withholdingTotal > 0 && (
                    <div className="flex justify-between text-rose-600">
                      <span>
                        Retenção na Fonte ({defaultWithholdingRate.toString().replace('.', ',')}%):
                      </span>
                      <KzAmount value={selectedInvoice.withholdingTotal} />
                    </div>
                  )}
                  <div className="border-t border-slate-200 pt-1.5 flex justify-between font-bold text-sm text-slate-900">
                    <span>Total Documento:</span>
                    <KzAmount value={selectedInvoice.grossTotal} />
                  </div>
                </div>
              </div>

              {invoicePayments.length > 0 && (
                <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
                  <h4 className="mb-2 text-xs font-bold uppercase text-emerald-800 dark:text-emerald-300">Pagamentos registados</h4>
                  <div className="space-y-2">
                    {invoicePayments.map((payment) => (
                      <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>
                          {new Date(payment.receivedAt).toLocaleString('pt-AO')} · {payment.paymentMethod} · {payment.payerName} · <strong><KzAmount value={payment.amount} /></strong>
                          {payment.proofSha256 && <span className="block font-mono text-[10px] text-slate-500">SHA-256: {payment.proofSha256}</span>}
                        </span>
                        {payment.proofFileName && (
                          <button
                            type="button"
                            onClick={async () => {
                              const blob = await invoicingApi.downloadPaymentProof(selectedInvoice.id, payment.id);
                              const url = window.URL.createObjectURL(blob);
                              const anchor = document.createElement('a');
                              anchor.href = url;
                              anchor.download = payment.proofFileName || 'comprovativo';
                              anchor.click();
                              window.URL.revokeObjectURL(url);
                            }}
                            className="font-bold text-emerald-700 hover:underline"
                          >
                            Descarregar comprovativo
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedInvoiceBalance > 0 && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    recordExistingPaymentMutation.mutate();
                  }}
                  className="mb-6 space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-900 dark:bg-blue-950/20"
                >
                  <h4 className="text-xs font-bold uppercase text-blue-800 dark:text-blue-300">
                    Registar recebimento posterior — saldo <KzAmount value={selectedInvoiceBalance} />
                  </h4>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-semibold">
                      Valor recebido (Kz)
                      <input
                        type="number"
                        min="0.01"
                        max={selectedInvoiceBalance}
                        step="0.01"
                        required
                        value={existingPaymentAmount}
                        onChange={(event) => setExistingPaymentAmount(event.target.value)}
                        className="mt-1 w-full rounded-lg border px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                    <label className="text-xs font-semibold">
                      Meio de pagamento
                      <select
                        value={existingPaymentMethod}
                        onChange={(event) => setExistingPaymentMethod(event.target.value)}
                        className="mt-1 w-full rounded-lg border px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="NUMERARIO">Numerário</option>
                        <option value="MULTICAIXA">Multicaixa</option>
                        <option value="TRANSFERENCIA">Transferência</option>
                        <option value="MULTICAIXA_EXPRESS">Multicaixa Express</option>
                        <option value="CHEQUE">Cheque</option>
                        <option value="GPO_REFERENCE">Referência GPO</option>
                      </select>
                    </label>
                  </div>
                  <label className="block text-xs font-semibold">
                    Comprovativo (opcional; PDF, JPG ou PNG até 2 MB)
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png"
                      onChange={(event) => setExistingPaymentProof(event.target.files?.[0] || null)}
                      className="mt-1 block w-full text-xs"
                    />
                  </label>
                  {recordExistingPaymentMutation.isError && (
                    <p className="text-xs text-rose-700">
                      {(recordExistingPaymentMutation.error as any)?.response?.data?.error ||
                        (recordExistingPaymentMutation.error as Error).message ||
                        'Falha ao registar o recebimento.'}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={
                      recordExistingPaymentMutation.isPending ||
                      !Number.isFinite(Number(existingPaymentAmount)) ||
                      Number(existingPaymentAmount) <= 0 ||
                      Number(existingPaymentAmount) > selectedInvoiceBalance + 0.001 ||
                      (existingPaymentProof !== null &&
                        (existingPaymentProof.size > 2 * 1024 * 1024 ||
                          !['application/pdf', 'image/jpeg', 'image/png'].includes(existingPaymentProof.type)))
                    }
                    className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {recordExistingPaymentMutation.isPending ? 'A registar...' : 'Registar recebimento'}
                  </button>
                </form>
              )}

              {activeTenant?.bank_accounts && activeTenant.bank_accounts.length > 0 && (
                <div className="border-t border-slate-200 pt-3 mb-3 text-[11px] text-slate-600">
                  <p className="font-bold uppercase tracking-wider text-[10px] text-slate-400 mb-1">
                    Coordenadas Bancárias para Pagamento
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {activeTenant.bank_accounts.map((acc, idx) => (
                      <div key={idx} className="font-mono text-[11px] break-all">
                        <span className="font-bold text-slate-700">{acc.bank_name}:</span>{' '}
                        {acc.iban} ({acc.currency || 'AOA'})
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="border-t border-slate-200 pt-4 text-center text-[10px] text-slate-500 space-y-1">
                <p className="font-mono font-bold text-slate-700">
                  {selectedInvoice.validationChars}-Processado por programa validado nº{' '}
                  {activeTenant?.agt_cert_number || 'FE/528/AGT/2026'} Kudiba ERP
                </p>
                <p>
                  {activeTenant?.invoice_footer_notes ||
                    'Os bens/serviços foram colocados à disposição do adquirente na data do documento.'}
                </p>
              </div>
            </div>

            <div className="no-print flex flex-wrap items-center justify-end gap-2 sm:gap-3 mt-4">
              <button
                onClick={() => setSelectedInvoice(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 transition-colors"
              >
                Fechar
              </button>
              {selectedInvoice.documentType !== 'NC' && (
                <button
                  onClick={() => {
                    setCancelModalInvoice(selectedInvoice);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 dark:text-rose-300 text-sm font-bold border border-rose-200 dark:border-rose-800 transition-colors"
                >
                  <Ban className="w-4 h-4" />
                  <span>Retificar / Emitir NC</span>
                </button>
              )}
              <button
                onClick={() => handleDownloadPdf(selectedInvoice)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-bold hover:bg-slate-100"
              >
                <Download className="w-4 h-4" />
                <span>Download PDF</span>
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold shadow-xs transition-colors"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir A4</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL TALÃO TÉRMICO 80mm */}
      {selectedInvoice && thermalTicketText && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-slate-900 relative">
            <button
              onClick={() => {
                setThermalTicketText(null);
                setSelectedInvoice(null);
              }}
              className="no-print absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="no-print text-sm font-bold mb-2">Talão Térmico 80mm ESC/POS</h3>

            <pre className="ticket-80mm font-mono text-xs whitespace-pre-wrap p-4 bg-slate-50 border border-slate-200 rounded-lg max-h-[70vh] overflow-y-auto">
              {thermalTicketText}
            </pre>

            <div className="no-print flex items-center justify-end gap-3 mt-4">
              <button
                onClick={() => {
                  setThermalTicketText(null);
                  setSelectedInvoice(null);
                }}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600"
              >
                Fechar
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir 80mm</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE EMISSÃO DE NOTA DE CRÉDITO (NC) E RETIFICAÇÃO FISCAL */}
      {cancelModalInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-4xl w-full p-6 relative border border-slate-200 dark:border-slate-800 my-8">
            <button
              onClick={() => setCancelModalInvoice(null)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Cabeçalho */}
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/50 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Retificação Fiscal & Emissão de Nota de Crédito (NC)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Decreto Presidencial n.º 71/25 (Regime Jurídico das Faturas) — Estorno, Devolução de Quantidades ou Abatimento de Preço
                </p>
              </div>
            </div>

            {/* Resumo do Documento Original */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 mb-5 text-xs">
              <div>
                <span className="text-slate-400 block font-medium">Documento de Origem:</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-200 text-sm">
                  {cancelModalInvoice.documentNumber}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block font-medium">Adquirente / Cliente:</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200 truncate block">
                  {cancelModalInvoice.customerName}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  NIF: {cancelModalInvoice.customerNif || 'Consumidor Final'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block font-medium">Data de Emissão:</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {cancelModalInvoice.issuedAt ? new Date(cancelModalInvoice.issuedAt).toLocaleDateString('pt-AO') : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block font-medium">Total Original da Fatura:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400 text-sm">
                  <KzAmount value={cancelModalInvoice.grossTotal} />
                </span>
              </div>
            </div>

            {/* Seletor de Modalidade de Retificação */}
            <div className="mb-5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-2">
                1. Modalidade de Ajuste Fiscal
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setNcMode('full')}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    ncMode === 'full'
                      ? 'border-rose-500 bg-rose-50/60 dark:bg-rose-950/30 ring-2 ring-rose-500/20'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <RotateCcw className={`w-4 h-4 ${ncMode === 'full' ? 'text-rose-600' : 'text-slate-400'}`} />
                    <span className="font-bold text-xs text-slate-900 dark:text-white">
                      Anulação Integral (100%)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-tight">
                    Estorno integral da fatura, anulando todos os artigos e regularizando a totalidade do IVA.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setNcMode('partial_qty')}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    ncMode === 'partial_qty'
                      ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-950/30 ring-2 ring-amber-500/20'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <PackageMinus className={`w-4 h-4 ${ncMode === 'partial_qty' ? 'text-amber-600' : 'text-slate-400'}`} />
                    <span className="font-bold text-xs text-slate-900 dark:text-white">
                      Devolução / Redução de Qtd
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-tight">
                    Devolução física ou correção de contagem de unidades faturadas em excesso.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setNcMode('price_adjustment')}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    ncMode === 'price_adjustment'
                      ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30 ring-2 ring-blue-500/20'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <Percent className={`w-4 h-4 ${ncMode === 'price_adjustment' ? 'text-blue-600' : 'text-slate-400'}`} />
                    <span className="font-bold text-xs text-slate-900 dark:text-white">
                      Acerto de Preço / Abatimento
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-tight">
                    Desconto financeiro a posteriori ou retificação do preço unitário sem alterar quantidades.
                  </p>
                </button>
              </div>
            </div>

            {/* Tabela de Linhas Interativa (Ajuste Parcial) */}
            {ncMode !== 'full' && (
              <div className="mb-5 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    2. Seleção de Artigos e Valores a Retificar
                  </label>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setNcLines((prev) =>
                          prev.map((l) => ({ ...l, selected: true, returnQty: l.originalQty, differentialPrice: 0 }))
                        )
                      }
                      className="text-emerald-600 hover:underline"
                    >
                      Selecionar Todos
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        setNcLines((prev) =>
                          prev.map((l) => ({ ...l, selected: false, returnQty: 0, differentialPrice: 0 }))
                        )
                      }
                      className="text-slate-500 hover:underline"
                    >
                      Desmarcar Todos
                    </button>
                  </div>
                </div>

                {ncLines.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                    A carregar artigos da fatura...
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto max-h-56 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 sticky top-0">
                        <tr>
                          <th className="py-2 px-3 w-10 text-center">Sel.</th>
                          <th className="py-2 px-3">Artigo / Descrição</th>
                          <th className="py-2 px-3 text-right">Qtd Orig.</th>
                          <th className="py-2 px-3 text-right">P. Unit. Orig.</th>
                          <th className="py-2 px-3 text-center">IVA</th>
                          <th className="py-2 px-3 text-right">
                            {ncMode === 'partial_qty' ? 'Qtd a Retificar / Devolver' : 'Abatimento Unitário (Kz)'}
                          </th>
                          <th className="py-2 px-3 text-right">Subtotal Crédito</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                        {ncLines.map((line, idx) => {
                          const lineNet =
                            ncMode === 'partial_qty'
                              ? line.returnQty * line.originalUnitPrice
                              : line.originalQty * line.differentialPrice;
                          const lineTax = lineNet * (line.taxRate / 100);
                          const lineGross = lineNet + lineTax;

                          return (
                            <tr
                              key={line.productCode + idx}
                              className={`transition-colors ${
                                line.selected
                                  ? 'bg-rose-50/30 dark:bg-rose-950/10'
                                  : 'opacity-50 bg-slate-50/50 dark:bg-slate-900/50'
                              }`}
                            >
                              <td className="py-2 px-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={line.selected}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setNcLines((prev) =>
                                      prev.map((l, i) =>
                                        i === idx
                                          ? {
                                              ...l,
                                              selected: checked,
                                              returnQty: checked ? l.returnQty || l.originalQty : 0,
                                              differentialPrice: checked ? l.differentialPrice : 0,
                                            }
                                          : l
                                      )
                                    );
                                  }}
                                  className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-semibold text-slate-800 dark:text-slate-200">
                                  {line.description}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400 flex items-center gap-1.5">
                                  <span>{line.productCode}</span>
                                  {line.isService && (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-sans">
                                      Serviço
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono">{line.originalQty}</td>
                              <td className="py-2 px-3 text-right font-mono">
                                <KzAmount value={line.originalUnitPrice} />
                              </td>
                              <td className="py-2 px-3 text-center font-mono">
                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 dark:bg-slate-800">
                                  {line.taxRate}%
                                </span>
                              </td>
                              <td className="py-2 px-3 text-right">
                                {ncMode === 'partial_qty' ? (
                                  <input
                                    type="number"
                                    min={0}
                                    max={line.originalQty}
                                    step="any"
                                    disabled={!line.selected}
                                    value={line.returnQty}
                                    onChange={(e) => {
                                      const val = Math.max(
                                        0,
                                        Math.min(line.originalQty, parseFloat(e.target.value) || 0)
                                      );
                                      setNcLines((prev) =>
                                        prev.map((l, i) => (i === idx ? { ...l, returnQty: val } : l))
                                      );
                                    }}
                                    className="w-24 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-right font-mono font-bold text-xs focus:ring-2 focus:ring-amber-500"
                                  />
                                ) : (
                                  <input
                                    type="number"
                                    min={0}
                                    max={line.originalUnitPrice}
                                    step="any"
                                    disabled={!line.selected}
                                    value={line.differentialPrice}
                                    onChange={(e) => {
                                      const val = Math.max(
                                        0,
                                        Math.min(line.originalUnitPrice, parseFloat(e.target.value) || 0)
                                      );
                                      setNcLines((prev) =>
                                        prev.map((l, i) => (i === idx ? { ...l, differentialPrice: val } : l))
                                      );
                                    }}
                                    className="w-28 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-right font-mono font-bold text-xs focus:ring-2 focus:ring-blue-500"
                                  />
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400">
                                <KzAmount value={lineGross} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Motivo Legal AGT */}
            <div className="mb-5 space-y-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                {ncMode === 'full' ? '2' : '3'}. Motivo Legal da Retificação (Obrigatório AGT)
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {NC_REASON_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setCancelReason(p.text)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <textarea
                required
                rows={2}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Indique a fundamentação legal ou comercial da emissão desta Nota de Crédito..."
                className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            {/* Simulação do Crédito Fiscal */}
            <div className="p-4 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 mb-5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  Simulação do Impacto Fiscal (NC a Emitir)
                </span>
                <span className="text-[11px] text-slate-500">
                  Assinatura RSA-2048 com Chaves Certificadas AGT
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200/60 dark:border-slate-700/60">
                  <span className="text-[11px] text-slate-500 block">Incidência (Net)</span>
                  <span className="font-mono font-bold text-sm text-slate-800 dark:text-slate-200">
                    <KzAmount value={calculatedNcTotals.net} />
                  </span>
                </div>
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200/60 dark:border-slate-700/60">
                  <span className="text-[11px] text-slate-500 block">IVA Regularizado</span>
                  <span className="font-mono font-bold text-sm text-amber-600 dark:text-amber-400">
                    <KzAmount value={calculatedNcTotals.tax} />
                  </span>
                </div>
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-rose-300 dark:border-rose-900/60 bg-rose-50/30">
                  <span className="text-[11px] text-rose-600 dark:text-rose-400 font-bold block">
                    Total Nota de Crédito
                  </span>
                  <span className="font-mono font-extrabold text-sm text-rose-600 dark:text-rose-400">
                    <KzAmount value={calculatedNcTotals.total} />
                  </span>
                </div>
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200/60 dark:border-slate-700/60">
                  <span className="text-[11px] text-slate-500 block">Saldo Restante FT</span>
                  <span className="font-mono font-bold text-sm text-slate-700 dark:text-slate-300">
                    <KzAmount value={Math.max(0, cancelModalInvoice.grossTotal - calculatedNcTotals.total)} />
                  </span>
                </div>
              </div>
            </div>

            {/* Ações */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">
                {ncMode === 'full' && 'A fatura será marcada como retificada integralmente.'}
                {ncMode === 'partial_qty' && 'Os artigos selecionados serão devolvidos ao stock do armazém.'}
                {ncMode === 'price_adjustment' && 'Será gerado crédito financeiro em conta corrente sem movimentação de stock.'}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setCancelModalInvoice(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!isNcValid || cancelMutation.isPending}
                  onClick={handleConfirmNc}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 transition-all"
                >
                  <FileCheck2 className="w-4 h-4" />
                  <span>
                    {cancelMutation.isPending
                      ? 'A certificar e emitir NC...'
                      : `Emitir Nota de Crédito (${
                          ncMode === 'full'
                            ? '100% Anulação'
                            : ncMode === 'partial_qty'
                            ? 'Devolução Parcial'
                            : 'Abatimento'
                        })`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Ver / Imprimir Proforma com Estilo Oficial Idêntico às Facturas A4 */}
      {selectedProforma && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
          <style>{`@media print { @page { size: A4 portrait; margin: 8mm 10mm; } html, body { background: #ffffff !important; margin: 0 !important; padding: 0 !important; overflow: visible !important; } body * { visibility: hidden !important; } #proforma-modal-a4, #proforma-modal-a4 * { visibility: visible !important; } #proforma-modal-a4 { position: fixed !important; left: 0 !important; top: 0 !important; width: 100% !important; margin: 0 !important; padding: 0 !important; border: none !important; box-shadow: none !important; background: #FFFFFF !important; } .no-print { display: none !important; } }`}</style>
          <div className="bg-slate-100 dark:bg-slate-900 rounded-2xl shadow-2xl max-w-2xl w-full p-3 sm:p-6 relative my-4 sm:my-8 max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setSelectedProforma(null)}
              className="no-print absolute top-3 right-3 sm:top-4 sm:right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div id="proforma-modal-a4" className="invoice-a4 bg-white text-slate-900 p-4 sm:p-8 rounded-lg shadow-sm border border-slate-200">
              {/* Cabeçalho da Empresa e do Documento */}
              <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-6">
                <div className="flex items-start gap-3">
                  {activeTenant?.logo_data_url && (
                    <img
                      src={activeTenant.logo_data_url}
                      alt="Logótipo"
                      className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg object-contain border border-slate-200 bg-white p-1 shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-extrabold text-emerald-800">
                      {activeTenant?.trade_name || activeTenant?.name || 'KUDIBA COMÉRCIO GERAL, LDA'}
                    </h3>
                    {activeTenant?.trade_name &&
                      activeTenant?.name &&
                      activeTenant.trade_name !== activeTenant.name && (
                        <p className="text-xs font-semibold text-slate-700">{activeTenant.name}</p>
                      )}
                    <p className="text-xs text-slate-600">
                      {activeTenant?.address_detail || '—'}
                    </p>
                    <p className="text-xs text-slate-600">
                      {activeTenant?.city || 'Luanda'}
                      {activeTenant?.province ? ` — ${activeTenant.province}` : ''},{' '}
                      {activeTenant?.country === 'AO' || !activeTenant?.country
                        ? 'Angola'
                        : activeTenant.country}
                    </p>
                    <p className="text-xs font-mono text-slate-700 font-bold mt-1">
                      NIF: {activeTenant?.nif || '—'}
                      {activeTenant?.commercial_registry
                        ? ` | Reg. Com.: ${activeTenant.commercial_registry}`
                        : ''}
                    </p>
                    {activeTenant?.share_capital && (
                      <p className="text-[11px] text-slate-500">
                        Capital Social: {activeTenant.share_capital}
                      </p>
                    )}
                    {(activeTenant?.phone || activeTenant?.email || activeTenant?.website) && (
                      <p className="text-[11px] text-slate-500 mt-0.5 break-words">
                        {[activeTenant?.phone, activeTenant?.email, activeTenant?.website]
                          .filter(Boolean)
                          .join(' • ')}
                      </p>
                    )}
                  </div>
                </div>
                <div className="sm:text-right shrink-0">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 block">
                    FACTURA PROFORMA
                  </span>
                  <h4 className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
                    {selectedProforma.documentNumber}
                  </h4>
                  <p className="text-xs text-slate-600 mt-1">
                    Data: {new Date(selectedProforma.createdAt).toLocaleDateString('pt-AO')}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1 sm:justify-end">
                    <span className="inline-block text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                      PROFORMA
                    </span>
                    <span className="inline-block text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                      DOCUMENTO NÃO FISCAL
                    </span>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 my-4" />

              {/* Caixas de Dados do Adquirente e Operação */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Exmo.(s) Sr.(s) / Adquirente
                  </span>
                  <p className="font-bold text-sm text-slate-900">{selectedProforma.customerName}</p>
                  <p className="text-xs font-mono text-slate-600 mt-0.5">
                    NIF: {selectedProforma.customerNif || 'Consumidor Final'}
                  </p>
                  {selectedProforma.customerAddress && (
                    <p className="text-xs text-slate-600 mt-0.5">{selectedProforma.customerAddress}</p>
                  )}
                  {(selectedProforma.customerCity || selectedProforma.customerCountry) && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      {[selectedProforma.customerCity, selectedProforma.customerCountry].filter(Boolean).join(' — ')}
                    </p>
                  )}
                </div>
                <div className="sm:text-right">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Dados da Operação Comercial
                  </span>
                  <p className="text-xs text-slate-600">
                    <span className="text-slate-400">Moeda:</span> {selectedProforma.currency || 'AOA'}
                  </p>
                  <p className="text-xs text-slate-600">
                    <span className="text-slate-400">Estado:</span>{' '}
                    <span className="font-semibold text-slate-800">
                      {selectedProforma.status === 'CONVERTED'
                        ? 'Convertida em Factura'
                        : selectedProforma.status === 'CONVERTING'
                        ? 'A Converter'
                        : 'Aberta / Aguarda Adjudicação'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-600">
                    <span className="text-slate-400">Validade da Proposta:</span> 30 dias a contar da emissão
                  </p>
                </div>
              </div>

              {/* Tabela de Artigos e Serviços */}
              <div className="overflow-x-auto mb-6">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 font-bold text-slate-700">
                      <th className="py-2 px-3 text-center w-10">N.º</th>
                      <th className="py-2 px-3">Código</th>
                      <th className="py-2 px-3">Descrição do Artigo / Serviço</th>
                      <th className="py-2 px-3 text-center">Qtd</th>
                      <th className="py-2 px-3 text-right">Preço Unit.</th>
                      <th className="py-2 px-3 text-right">Taxa IVA</th>
                      <th className="py-2 px-3 text-right">Total Líquido</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedProforma.lines?.map((line, i) => {
                      const net = line.quantity * line.unitPrice - (line.discountAmount || 0);
                      const lineTotal = net * (1 + line.taxRate / 100);
                      return (
                        <tr key={i}>
                          <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                            {String(i + 1).padStart(2, '0')}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                            {line.productCode}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-800">
                            {line.description}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono">{line.quantity}</td>
                          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                            <KzAmount value={line.unitPrice} />
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            {line.taxRate}%
                            {line.taxRate === 0 && line.taxExemptionCode ? ` (${line.taxExemptionCode})` : ''}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap text-slate-900">
                            <KzAmount value={line.lineTotal || lineTotal} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Resumo de Incidência de IVA e Totais */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-6">
                <div className="text-xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
                    Resumo de Incidência de IVA
                  </span>
                  <div className="rounded-lg border border-slate-200 overflow-hidden">
                    <div className="overflow-x-auto">
                    <table className="w-full text-[11px] text-left">
                      <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-1.5 px-2">Taxa</th>
                          <th className="py-1.5 px-2 text-right">Incidência</th>
                          <th className="py-1.5 px-2 text-right">Valor IVA</th>
                          <th className="py-1.5 px-2">Motivo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(() => {
                          const groups: Record<number, { base: number; tax: number; exemption?: string }> = {};
                          for (const line of selectedProforma.lines || []) {
                            const net = line.quantity * line.unitPrice - (line.discountAmount || 0);
                            const tax = net * (line.taxRate / 100);
                            if (!groups[line.taxRate]) {
                              groups[line.taxRate] = {
                                base: 0,
                                tax: 0,
                                exemption: line.taxExemptionCode || (line.taxRate === 0 ? 'M02' : undefined),
                              };
                            }
                            groups[line.taxRate].base += net;
                            groups[line.taxRate].tax += tax;
                          }
                          return Object.entries(groups).map(([rate, g]) => (
                            <tr key={rate}>
                              <td className="py-1.5 px-2 font-mono">{rate}%</td>
                              <td className="py-1.5 px-2 text-right font-mono">
                                <KzAmount value={g.base} />
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono">
                                <KzAmount value={g.tax} />
                              </td>
                              <td className="py-1.5 px-2 text-slate-500">{g.exemption || '—'}</td>
                            </tr>
                          ));
                        })()}
                      </tbody>
                    </table>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end items-end">
                  <div className="w-full space-y-1.5 text-xs bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <div className="flex justify-between text-slate-600">
                      <span>Total Ilíquido:</span>
                      <KzAmount value={selectedProforma.netTotal} />
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Total Base Tributável:</span>
                      <KzAmount value={selectedProforma.netTotal} />
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Total de IVA:</span>
                      <KzAmount value={selectedProforma.taxTotal} />
                    </div>
                    <div className="border-t border-slate-300 pt-1.5 flex justify-between font-extrabold text-sm text-slate-900">
                      <span>TOTAL ESTIMADO:</span>
                      <span className="text-emerald-800">
                        <KzAmount value={selectedProforma.grossTotal} />
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Coordenadas Bancárias */}
              {activeTenant?.bank_accounts && activeTenant.bank_accounts.length > 0 && (
                <div className="border-t border-slate-200 pt-3 mb-4 text-[11px] text-slate-600">
                  <p className="font-bold uppercase tracking-wider text-[10px] text-slate-400 mb-1">
                    Coordenadas Bancárias para Pagamento / Adjudicação
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {activeTenant.bank_accounts.map((acc, idx) => (
                      <div key={idx} className="font-mono text-[11px] break-all bg-slate-50 p-1.5 rounded border border-slate-100">
                        <span className="font-bold text-slate-700">{acc.bank_name}:</span>{' '}
                        {acc.iban} ({acc.currency || 'AOA'})
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Rodapé Oficial */}
              <div className="border-t border-slate-200 pt-3 text-center text-[10px] text-slate-500 space-y-1">
                <p className="font-semibold text-slate-600">
                  Este documento tem carácter meramente informativo e não possui valor fiscal nem serve de quitação de pagamento.
                </p>
                <p className="text-slate-400">
                  Os valores e disponibilidade de stock serão confirmados na emissão da respectiva Factura definitiva · Processado por Kudiba ERP
                </p>
              </div>
            </div>

            {/* Barra de Ações */}
            <div className="no-print flex flex-wrap items-center justify-end gap-2 sm:gap-3 mt-4">
              <button
                onClick={() => setSelectedProforma(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 transition-colors"
              >
                Fechar
              </button>
              {selectedProforma.status === 'OPEN' && (
                <button
                  onClick={() => {
                    const activeSeries = seriesList.find((series) => series.documentType === 'FT' && series.isActive);
                    setProformaSeries(activeSeries?.seriesCode || '2026A');
                    setProformaDocumentType('FT');
                    setProformaPaymentMethod('CREDITO');
                    setProformaApplyStampDuty(false);
                    setProformaStampDutyRate('');
                    setProformaToConvert(selectedProforma);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold shadow-xs transition-colors"
                >
                  <FileText className="w-4 h-4" />
                  <span>Converter em Factura</span>
                </button>
              )}
              <button
                onClick={handlePrintProforma}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-sm font-bold shadow-xs transition-colors"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir / Guardar PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Converter Proforma */}
      {proformaToConvert && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Converter proforma</h3>
              <p className="mt-1 text-xs text-slate-500">{proformaToConvert.documentNumber} será associada ao novo documento fiscal.</p>
            </div>
            <label className="block text-xs font-semibold">
              Tipo de documento
              <select
                value={proformaDocumentType}
                onChange={(e) => {
                  const type = e.target.value as 'FT' | 'FR';
                  setProformaDocumentType(type);
                  if (type === 'FR' && proformaPaymentMethod === 'CREDITO') {
                    setProformaPaymentMethod('NUMERARIO');
                  }
                  setProformaSeries(seriesList.find((series) => series.documentType === type && series.isActive)?.seriesCode || '2026A');
                }}
                className="mt-1 w-full rounded-lg border px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="FT">FT — Factura</option>
                <option value="FR">FR — Factura-Recibo</option>
              </select>
            </label>
            <label className="block text-xs font-semibold">
              Série fiscal
              <select value={proformaSeries} onChange={(e) => setProformaSeries(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
                {seriesList.filter((series) => series.documentType === proformaDocumentType && series.isActive).map((series) => (
                  <option key={series.id} value={series.seriesCode}>{series.seriesCode} (sequência {series.currentSequence})</option>
                ))}
                {!seriesList.some((series) => series.documentType === proformaDocumentType && series.isActive) && (
                  <option value="2026A">2026A (padrão)</option>
                )}
              </select>
            </label>
            <label className="block text-xs font-semibold">
              Meio de pagamento
              <select
                value={proformaPaymentMethod}
                onChange={(e) => setProformaPaymentMethod(e.target.value)}
                className="mt-1 w-full rounded-lg border px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                {proformaDocumentType === 'FT' && (
                  <option value="CREDITO">A crédito (A Prazo)</option>
                )}
                <option value="NUMERARIO">Numerário (Dinheiro)</option>
                <option value="MULTICAIXA">Multicaixa (TPA)</option>
                <option value="TRANSFERENCIA">Transferência Bancária</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={proformaApplyStampDuty}
                onChange={(e) => setProformaApplyStampDuty(e.target.checked)}
                className="rounded border-slate-300"
              />
              Aplicar imposto de selo (quando aplicável)
            </label>
            {proformaApplyStampDuty && (
              <label className="block text-xs font-semibold">
                Taxa de imposto de selo (%)
                <input
                  type="number"
                  min="0.01"
                  max="100"
                  step="0.01"
                  required
                  value={proformaStampDutyRate}
                  onChange={(e) => setProformaStampDutyRate(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
            )}
            {convertProformaMutation.isError && <p className="text-xs text-rose-600">{(convertProformaMutation.error as any)?.response?.data?.error || (convertProformaMutation.error as Error).message}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setProformaToConvert(null)} className="rounded-lg border px-3 py-2 text-xs font-semibold">Cancelar</button>
              <button
                disabled={
                  convertProformaMutation.isPending ||
                  (proformaApplyStampDuty &&
                    (!Number.isFinite(Number(proformaStampDutyRate)) ||
                      Number(proformaStampDutyRate) <= 0 ||
                      Number(proformaStampDutyRate) > 100))
                }
                onClick={() => convertProformaMutation.mutate()}
                className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {convertProformaMutation.isPending ? 'A emitir...' : 'Emitir documento fiscal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Comprovativo Interno de Recebimento */}
      {cashReceiptPayment && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
          <style>{`@media print { body * { visibility: hidden !important; } #cash-receipt-print, #cash-receipt-print * { visibility: visible !important; } #cash-receipt-print { position: absolute; inset: 0; width: 100%; padding: 24px; } .no-print { display: none !important; } }`}</style>
          <div className="w-full max-w-xl rounded-2xl bg-white p-5 text-slate-900 shadow-2xl">
            <div className="no-print mb-4 flex justify-end gap-2">
              <button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">
                <Printer className="h-4 w-4" /> Imprimir recibo
              </button>
              <button onClick={() => setCashReceiptPayment(null)} className="rounded-lg border px-3 py-2 text-xs font-semibold">Fechar</button>
            </div>
            <div id="cash-receipt-print" className="space-y-5">
              <header className="border-b-2 border-slate-800 pb-3 text-center">
                <h2 className="text-lg font-extrabold uppercase">Comprovativo Interno de Recebimento</h2>
                <p className="text-xs">Documento interno — não substitui recibo fiscal</p>
              </header>
              <div className="space-y-3 text-sm">
                <p><strong>N.º interno:</strong> CX-{cashReceiptPayment.id.slice(0, 8).toUpperCase()}</p>
                <p><strong>Cliente:</strong> {cashReceiptPayment.customerName}</p>
                <p><strong>Factura associada:</strong> {cashReceiptPayment.documentNumber}</p>
                <p><strong>Valor recebido:</strong> <KzAmount value={cashReceiptPayment.amount} /></p>
                <p><strong>Meio:</strong> Numerário</p>
                <p><strong>Data/hora:</strong> {new Date(cashReceiptPayment.receivedAt).toLocaleString('pt-AO')}</p>
                <p><strong>Responsável de caixa:</strong> {cashReceiptPayment.cashierUserId}</p>
              </div>
              <div className="grid grid-cols-2 gap-8 pt-10 text-center text-xs">
                <div className="border-t border-slate-700 pt-2">Assinatura do responsável de caixa</div>
                <div className="border-t border-slate-700 pt-2">Assinatura do cliente</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
