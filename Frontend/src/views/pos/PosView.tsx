import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ShoppingCart,
  Trash2,
  Printer,
  CheckCircle2,
  X,
  Search,
  Plus,
  Minus,
  AlertCircle,
  AlertTriangle,
  Clock,
  Loader2,
  Unlock,
  Lock,
  ArrowDownCircle,
  LayoutDashboard,
  FileText,
  Store,
  RefreshCw,
  Users,
  UserPlus,
  Coins,
  Banknote,
  WifiOff,
  CloudUpload,
  Sparkles,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';
import { GlassCard } from '../../components/common/GlassCard';
import {
  getLocalDateString,
  ReportDateFilter,
  resolveReportDateRange,
} from '../../components/common/ReportDateFilter';
import { KzAmount } from '../../components/common/KzAmount';
import { inventoryApi, Product } from '../../api/inventory';
import { invoicingApi, Invoice, PosDailyReportResult, PosZReportSummary } from '../../api/invoicing';
import { treasuryApi, MovementType, PosPanelResponse } from '../../api/treasury';
import { authApi, TenantMember } from '../../api/auth';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import {
  CustomerLookupOption,
  isGenericCustomerInput,
  normalizeLookupText,
  useCustomerLookup,
} from '../../hooks/useCustomerLookup';
import { validateInvoiceCustomerNif } from '../../utils/validators';
import {
  bridgeCatalog,
  bridgeStatus,
  openCashDrawer,
  pairBridge,
  pairBridgeCloud,
  printText,
  requestBridgeChallenge,
  revokeBridgeToken,
  rotateBridgeToken,
  submitBridgeBarcode,
  submitPrintJob,
  type BridgeCatalog,
  type BridgePrintJob,
  type BridgePrintResult,
  type BridgeSkipped,
} from '../../services/hardwareBridge';
import {
  cachePosProducts,
  getCachedPosProducts,
  saveOfflineSale,
  type CachedPosProduct,
  type OfflinePosSale,
} from '../../services/posOfflineDb';

interface CartItem {
  productId: string;
  code: string;
  name: string;
  unitPrice: number;
  qty: number;
  taxRate: number;
  isService: boolean;
  exemptionCode?: string | null;
}

export const PosView: React.FC = () => {
  const { activeTenant, user } = useAuthStore();
  const queryClient = useQueryClient();

  const {
    isContingencyMode,
    isBackendReachable,
    pendingOfflineCount,
    isSyncing,
    syncPendingSales,
    refreshPendingCount,
  } = useNetworkStatus();

  const [offlineCatalog, setOfflineCatalog] = useState<CachedPosProduct[]>([]);
  const [offlineReceipt, setOfflineReceipt] = useState<OfflinePosSale | null>(null);
  const [offlineTicketModalOpen, setOfflineTicketModalOpen] = useState(false);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [scannerInput, setScannerInput] = useState('');
  const scannerInputRef = React.useRef<HTMLInputElement | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('NUMERARIO');
  const [amountTendered, setAmountTendered] = useState<string>('');
  const [extraPayments, setExtraPayments] = useState<
    Array<{ method: string; amount: string }>
  >([]);
  const [lastPaymentSummary, setLastPaymentSummary] = useState<{
    method: string;
    tendered: number;
    change: number;
  } | null>(null);
  const [customerName, setCustomerName] = useState<string>('Consumidor Final');
  const [customerNif, setCustomerNif] = useState<string>('999999999');
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  const [highlightedCustomerIdx, setHighlightedCustomerIdx] = useState<number>(-1);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerLookupOption | null>(null);
  const customerDropdownRef = useRef<HTMLDivElement | null>(null);
  const customerNifInputRef = useRef<HTMLInputElement | null>(null);
  const [seriesCode, setSeriesCode] = useState<string>('2026A');
  const [selectedRegisterId, setSelectedRegisterId] = useState<string>('');

  // Modais de Gestão de Caixa no POS
  const [openSessionModal, setOpenSessionModal] = useState(false);
  const [openingBalanceInput, setOpeningBalanceInput] = useState('50000.00');
  const [closeSessionModal, setCloseSessionModal] = useState(false);
  const [closingCountedInput, setClosingCountedInput] = useState('');
  const [closingNotesInput, setClosingNotesInput] = useState('');
  const [movementModalOpen, setMovementModalOpen] = useState(false);
  const [movementTypeInput, setMovementTypeInput] = useState<MovementType>('SUPPLY');
  const [movementAmountInput, setMovementAmountInput] = useState('');
  const [movementReasonInput, setMovementReasonInput] = useState('');

  // Modais de Relatórios POS
  const [issuedInvoice, setIssuedInvoice] = useState<Invoice | null>(null);
  const [issuedPrintJob, setIssuedPrintJob] = useState<BridgePrintJob | null>(null);
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [bridgeActionBusy, setBridgeActionBusy] = useState(false);
  const [leituraXText, setLeituraXText] = useState<string | null>(null);
  const [fechoZResult, setFechoZResult] = useState<PosDailyReportResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Painel POS, abas e sessão do gestor
  const [posTab, setPosTab] = useState<'venda' | 'painel' | 'relatorios'>('venda');
  const [panelDate, setPanelDate] = useState<string>(getLocalDateString);
  const [posOpenModal, setPosOpenModal] = useState(false);
  const [posCloseModal, setPosCloseModal] = useState(false);
  const [posNotesInput, setPosNotesInput] = useState('');
  const [zReports, setZReports] = useState<PosZReportSummary[]>([]);
  const [loadingZReports, setLoadingZReports] = useState(false);
  const [zReportStartDate, setZReportStartDate] = useState(getLocalDateString);
  const [zReportEndDate, setZReportEndDate] = useState(getLocalDateString);
  const zReportDateRange = resolveReportDateRange(zReportStartDate, zReportEndDate);

  const [bridgeCode, setBridgeCode] = useState('');
  const [activationToken, setActivationToken] = useState('');
  const [bridgePaired, setBridgePaired] = useState<boolean | null>(null);
  const [bridgeAwaitingCode, setBridgeAwaitingCode] = useState(false);
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const [bridgeMessage, setBridgeMessage] = useState<string | null>(null);
  const [bridgeSeedVersion, setBridgeSeedVersion] = useState<number | null>(null);
  const [bridgeCatalogData, setBridgeCatalogData] = useState<BridgeCatalog | null>(null);

  const roles = (user?.roles ?? []).map((r) => r.toUpperCase());
  const isManager = roles.some((r) => ['ADMIN', 'SYSADMIN', 'SUPER_ADMIN'].includes(r));

  const focusScanner = React.useCallback(() => {
    window.setTimeout(() => scannerInputRef.current?.focus(), 0);
  }, []);

  const refreshBridgeStatus = React.useCallback(async () => {
    try {
      const status = await bridgeStatus();
      setBridgePaired(status.paired);
      setBridgeAwaitingCode(status.awaitingCode);
      setBridgeSeedVersion(status.seedVersion ?? null);
      setBridgeMessage(
        status.locked
          ? 'Emparelhamento temporariamente bloqueado; aguarde a expiração ou peça um novo código.'
          : null
      );
    } catch {
      setBridgePaired(null);
      setBridgeAwaitingCode(false);
      setBridgeSeedVersion(null);
      setBridgeMessage('Agente local indisponível. Confirme que o serviço está a correr neste posto.');
    }
  }, []);

  React.useEffect(() => {
    void refreshBridgeStatus();
  }, [activeTenant?.id, refreshBridgeStatus]);

  React.useEffect(() => {
    if (bridgePaired !== true) {
      setBridgeCatalogData(null);
      return;
    }
    let active = true;
    bridgeCatalog()
      .then((catalog) => {
        if (active) setBridgeCatalogData(catalog);
      })
      .catch(() => {
        if (active) setBridgeCatalogData(null);
      });
    return () => {
      active = false;
    };
  }, [bridgePaired, activeTenant?.id]);

  // Queries
  const {
    data: products = [],
    isLoading: isLoadingProducts,
    isError: productsQueryFailed,
    isSuccess: productsQuerySucceeded,
    refetch: refetchProducts,
  } = useQuery({
    queryKey: ['pos_products', activeTenant?.id],
    queryFn: () => inventoryApi.listAllProducts(),
    enabled: Boolean(activeTenant?.id),
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: isBackendReachable ? 30_000 : false,
    refetchIntervalInBackground: false,
  });

  // Catálogo de contingência: espelha produtos em IndexedDB para permitir venda offline.
  React.useEffect(() => {
    if (!activeTenant?.id || !productsQuerySucceeded) return;
    cachePosProducts(activeTenant.id,
      products.map((p) => ({
        id: p.id,
        tenant_id: p.tenant_id,
        code: p.code,
        ref_id: p.ref_id,
        barcode: p.barcode,
        name: p.name,
        description: p.description,
        product_type: p.product_type,
        is_stockable: p.is_stockable,
        track_lots: p.track_lots,
        unit_of_measure: p.unit_of_measure,
        sale_price: p.sale_price,
        cost_price: p.cost_price,
        current_cmp: p.current_cmp,
        tax_type: p.tax_type,
        tax_code: p.tax_code,
        tax_percentage: p.tax_percentage,
        exemption_reason_code: p.exemption_reason_code,
        exemption_reason_text: p.exemption_reason_text,
        has_withholding_tax: p.has_withholding_tax,
        is_active: p.is_active,
        created_at: p.created_at,
        updated_at: p.updated_at,
      }))
    ).catch(() => {
      toast.warning('Não foi possível sincronizar o catálogo offline deste dispositivo.');
    });
  }, [products, productsQuerySucceeded, activeTenant?.id]);

  // Carrega o catálogo local quando o serviço central está inacessível.
  React.useEffect(() => {
    setOfflineCatalog([]);
    if (!activeTenant?.id || !productsQueryFailed || !isContingencyMode) return;
    let active = true;
    getCachedPosProducts(activeTenant.id)
      .then((cached) => {
        if (active && cached.length) setOfflineCatalog(cached);
      })
      .catch(() => {
        if (active) toast.warning('Não foi possível carregar o catálogo offline deste dispositivo.');
      });
    return () => {
      active = false;
    };
  }, [activeTenant?.id, productsQueryFailed, isContingencyMode]);

  const previousBackendReachable = React.useRef(isBackendReachable);
  React.useEffect(() => {
    if (!previousBackendReachable.current && isBackendReachable && activeTenant?.id) {
      void refetchProducts();
    }
    previousBackendReachable.current = isBackendReachable;
  }, [activeTenant?.id, isBackendReachable, refetchProducts]);

  const bridgeProducts: Product[] = React.useMemo(
    () =>
      (bridgeCatalogData?.products ?? []).map((product, index) => ({
        id: `bridge:${product.code}:${index}`,
        tenant_id: activeTenant?.id ?? '',
        code: product.code,
        ref_id: null,
        barcode: product.barcode || null,
        name: product.description,
        description: null,
        product_type: 'P',
        is_stockable: true,
        track_lots: false,
        unit_of_measure: 'UN',
        sale_price: product.price,
        cost_price: 0,
        current_cmp: 0,
        tax_type: 'IVA',
        tax_code: 'IVA',
        tax_percentage: product.taxRate,
        exemption_reason_code: null,
        exemption_reason_text: null,
        has_withholding_tax: false,
        is_active: true,
        created_at: bridgeCatalogData?.expiresAt ?? '',
        updated_at: bridgeCatalogData?.expiresAt ?? '',
      })),
    [bridgeCatalogData, activeTenant?.id]
  );

  const usingBridgeCatalog = bridgeCatalogData !== null && bridgeProducts.length > 0;

  const catalogProducts: Product[] = usingBridgeCatalog
    ? bridgeProducts
    : productsQueryFailed
      ? (offlineCatalog as unknown as Product[])
      : products;
  const isCatalogLoading =
    !usingBridgeCatalog && isLoadingProducts && catalogProducts.length === 0;

  const { data: stockBalances = [] } = useQuery({
    queryKey: ['pos_stock_balances', activeTenant?.id],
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

  const getProductStock = (productId: string) => productStockMap.get(productId) ?? 0;

  const { data: seriesList = [] } = useQuery({
    queryKey: ['pos_series', activeTenant?.id],
    queryFn: () => invoicingApi.listSeries(),
    enabled: Boolean(activeTenant?.id),
  });

  const { data: registers = [] } = useQuery({
    queryKey: ['pos_registers', activeTenant?.id],
    queryFn: () => treasuryApi.listRegisters(),
    enabled: Boolean(activeTenant?.id),
  });

  const activeRegister =
    registers.find((r) => r.id === selectedRegisterId) ||
    registers.find((r) => r.is_active) ||
    registers[0];

  const { data: currentSession } = useQuery({
    queryKey: ['pos_current_session', activeRegister?.id],
    queryFn: () => treasuryApi.getCurrentSession(activeRegister!.id),
    enabled: Boolean(activeRegister?.id),
  });

  const { data: currentPosSession } = useQuery({
    queryKey: ['pos_session_current', activeRegister?.id],
    queryFn: () => treasuryApi.getCurrentPosSession(activeRegister!.id),
    enabled: Boolean(activeRegister?.id),
  });

  const isCashSessionOpen = currentSession?.status === 'OPEN';

  const { data: posPanel, isLoading: isLoadingPanel, refetch: refetchPanel } = useQuery<PosPanelResponse>({
    queryKey: ['pos_panel', activeTenant?.id, activeRegister?.id, panelDate],
    queryFn: () =>
      treasuryApi.getPosPanel({
        register_id: isManager ? undefined : activeRegister?.id,
        date: panelDate,
      }),
    enabled: Boolean(activeTenant?.id) && posTab === 'painel',
  });

  const { data: members = [] } = useQuery<TenantMember[]>({
    queryKey: ['tenant_members', activeTenant?.id],
    queryFn: () => authApi.listMembers(),
    enabled: Boolean(activeTenant?.id) && Boolean(isManager),
    retry: false,
  });

  const { data: customerEntities = [] } = useQuery({
    queryKey: ['pos_customer_entities', activeTenant?.id],
    queryFn: () => inventoryApi.listEntities({ limit: 150 }).catch(() => []),
    enabled: Boolean(activeTenant?.id),
    staleTime: 60_000,
    retry: false,
  });

  const {
    suggestions: matchingCustomers,
    isSearching: isSearchingCustomers,
    isSearchable: isCustomerSearchable,
    hasExactNameMatch: hasExactCustomerNameMatch,
    findByNif: findCustomerByNif,
  } = useCustomerLookup({
    tenantId: activeTenant?.id,
    searchText: customerName,
    entities: customerEntities,
    enabled: Boolean(activeTenant?.id),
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

  const handleSelectPosCustomer = (option: CustomerLookupOption) => {
    setCustomerName(option.name);
    setCustomerNif(option.nif);
    setSelectedCustomer(option);
    setShowCustomerSuggestions(false);
    setHighlightedCustomerIdx(-1);
  };

  const handleStartNewPosCustomer = () => {
    const trimmedNif = customerNif.trim().toUpperCase();
    if (
      trimmedNif === '999999999' ||
      (selectedCustomer && trimmedNif === selectedCustomer.nif)
    ) {
      setCustomerNif('');
    }
    setSelectedCustomer(null);
    setShowCustomerSuggestions(false);
    setHighlightedCustomerIdx(-1);
    customerNifInputRef.current?.focus();
  };

  const matchedExistingPosCustomer = React.useMemo(() => {
    if (isGenericCustomerInput(customerName, customerNif)) return null;
    if (
      selectedCustomer &&
      normalizeLookupText(selectedCustomer.name) === normalizeLookupText(customerName)
    ) {
      return selectedCustomer;
    }
    return findCustomerByNif(customerNif) || null;
  }, [customerName, customerNif, selectedCustomer, findCustomerByNif]);

  const getOperatorDisplayName = (operatorId?: string | null) => {
    if (!operatorId) return '—';
    if (user && (user.id === operatorId || user.email === operatorId)) {
      return user.fullName || user.full_name || user.email || operatorId;
    }
    const member = members.find((m) => m.user_id === operatorId || m.email === operatorId);
    if (member) {
      return member.full_name || member.email || operatorId;
    }
    return operatorId;
  };

  // Totais do carrinho
  const subtotal = cart.reduce((acc, item) => acc + item.unitPrice * item.qty, 0);
  const totalTax = cart.reduce((acc, item) => acc + item.unitPrice * item.qty * (item.taxRate / 100), 0);
  const totalGross = subtotal + totalTax;

  const tenderedNum = Number(amountTendered) || 0;

  const paymentAllocations = React.useMemo(() => {
    const extras = extraPayments.map((payment) => ({
      method: payment.method,
      amount: Number(payment.amount) || 0,
    }));
    const allocatedExtras = extras.reduce((sum, payment) => sum + payment.amount, 0);
    const primary = Math.max(0, Number((totalGross - allocatedExtras).toFixed(2)));
    return [{ method: selectedPaymentMethod, amount: primary }, ...extras];
  }, [extraPayments, selectedPaymentMethod, totalGross]);

  const cashAllocated = paymentAllocations
    .filter((payment) => ['NUMERARIO', 'CASH', 'DINHEIRO'].includes(payment.method))
    .reduce((sum, payment) => sum + payment.amount, 0);
  const changeDue = cashAllocated > 0 && tenderedNum > cashAllocated ? tenderedNum - cashAllocated : 0;

  React.useEffect(() => {
    if (cashAllocated <= 0 && amountTendered !== '') {
      setAmountTendered('');
    }
  }, [cashAllocated, amountTendered]);
  const paymentAmounts = paymentAllocations.map((payment) => ({
    paymentMethod: payment.method,
    amount: Number(payment.amount.toFixed(2)),
  }));
  const paymentMethods = [...new Set(paymentAllocations.map((payment) => payment.method))];
  const paymentAllocationsValid =
    paymentAllocations.every((payment) => payment.amount > 0) &&
    Math.abs(paymentAllocations.reduce((sum, payment) => sum + payment.amount, 0) - totalGross) < 0.01;

  const cartStockErrors = React.useMemo(() => {
    if (isContingencyMode || usingBridgeCatalog) return [];
    const errors: string[] = [];
    for (const item of cart) {
      if (!item.isService) {
        const available = getProductStock(item.productId);
        if (item.qty > available) {
          errors.push(
            `"${item.name}": disponível ${available} un., solicitado ${item.qty} un.`
          );
        }
      }
    }
    return errors;
  }, [cart, productStockMap, isContingencyMode, usingBridgeCatalog]);

  // Filtragem de catálogo
  const filteredProducts = catalogProducts.filter(
    (p) =>
      p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
      p.code.toLowerCase().includes(productSearch.toLowerCase()) ||
      (p.ref_id && p.ref_id.toLowerCase().includes(productSearch.toLowerCase())) ||
      (p.barcode && p.barcode.includes(productSearch))
  );

  const findExactProduct = (query: string): Product | null => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return null;
    return (
      catalogProducts.find(
        (p) =>
          (p.barcode && p.barcode.toLowerCase() === normalized) ||
          p.code.toLowerCase() === normalized ||
          (p.ref_id && p.ref_id.toLowerCase() === normalized)
      ) ?? null
    );
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const query = productSearch.trim().toLowerCase();
      if (!query) return;

      const exactMatch =
        findExactProduct(query) || (filteredProducts.length === 1 ? filteredProducts[0] : null);

      if (exactMatch) {
        handleAddToCart(exactMatch);
        setProductSearch('');
      }
    }
  };

  const addScannedProduct = (rawValue: string) => {
    const value = rawValue.split(/[\r\n\t]/)[0].trim();
    if (!value) return;
    void submitBridgeBarcode(value).catch(() => undefined);
    const exactMatch =
      findExactProduct(value) || (filteredProducts.length === 1 ? filteredProducts[0] : null);
    if (exactMatch) {
      handleAddToCart(exactMatch);
      setScannerInput('');
    } else {
      toast.warning(`Artigo não encontrado para o código lido: ${value}`);
    }
    focusScanner();
  };

  const handleScannerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      addScannedProduct(scannerInput);
    }
  };

  const handleAddToCart = (product: Product) => {
    const isService = product.product_type === 'S' || !product.is_stockable;
    const available = getProductStock(product.id);
    const existing = cart.find((item) => item.productId === product.id);
    const requested = (existing?.qty || 0) + 1;

    if (!isService && !isContingencyMode && !usingBridgeCatalog && requested > available) {
      toast.error(
        available <= 0
          ? `Artigo "${product.name}" sem stock em armazém (0 un. disponível).`
          : `Stock insuficiente para "${product.name}". Disponível: ${available} un., Solicitado: ${requested} un.`
      );
      return;
    }

    setCart((prev) => {
      const price = Number(product.sale_price) || 0;
      const taxRate =
        product.tax_percentage !== undefined && product.tax_percentage !== null
          ? Number(product.tax_percentage)
          : 14;

      if (existing) {
        return prev.map((item) =>
          item.productId === product.id ? { ...item, qty: item.qty + 1 } : item
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          code: product.code,
          name: product.name,
          unitPrice: price,
          qty: 1,
          taxRate,
          isService,
          exemptionCode: product.exemption_reason_code,
        },
      ];
    });
  };

  const handleUpdateQty = (productId: string, delta: number) => {
    const item = cart.find((i) => i.productId === productId);
    if (!item) return;
    const isService = item.isService;
    const available = getProductStock(productId);
    if (
      delta > 0 &&
      !isService &&
      !isContingencyMode &&
      !usingBridgeCatalog &&
      item.qty + delta > available
    ) {
      toast.error(`Stock máximo disponível para "${item.name}": ${available} un.`);
      return;
    }

    setCart((prev) =>
      prev
        .map((it) => {
          if (it.productId === productId) {
            const newQty = it.qty + delta;
            return newQty > 0 ? { ...it, qty: newQty } : null;
          }
          return it;
        })
        .filter(Boolean) as CartItem[]
    );
  };

  const handleRemoveItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  };

  // Mutações de Sessão de Caixa (Tesouraria)
  const openSessionMutation = useMutation({
    mutationFn: async () => {
      if (!activeRegister) {
        throw new Error('Nenhum posto de caixa selecionado.');
      }
      const existing = await treasuryApi.getCurrentSession(activeRegister.id);
      if (existing && existing.status === 'OPEN') {
        throw new Error('Este caixa já possui uma sessão aberta. Feche o turno atual antes de abrir outro.');
      }
      return await treasuryApi.openSession({
        register_id: activeRegister.id,
        opening_balance: openingBalanceInput || '0.00',
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos_current_session'] });
      queryClient.invalidateQueries({ queryKey: ['treasury_registers'] });
      queryClient.invalidateQueries({ queryKey: ['treasury_register_sessions'] });
      setOpenSessionModal(false);
    },
    onError: (err: any) => {
      queryClient.invalidateQueries({ queryKey: ['pos_current_session'] });
      queryClient.invalidateQueries({ queryKey: ['treasury_register_sessions'] });
      setOpenSessionModal(false);
      setErrorMessage(
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
          err?.message ||
          'Este caixa já possui uma sessão aberta. Feche o turno atual antes de abrir outro.'
      );
    },
  });

  const closeSessionMutation = useMutation({
    mutationFn: async () => {
      if (!currentSession) {
        throw new Error('Não existe sessão aberta para encerrar.');
      }
      return await treasuryApi.closeSession(currentSession.id, {
        closing_balance_counted: closingCountedInput || '0.00',
        notes: closingNotesInput || undefined,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos_current_session'] });
      queryClient.invalidateQueries({ queryKey: ['treasury_registers'] });
      queryClient.invalidateQueries({ queryKey: ['treasury_register_sessions'] });
      setCloseSessionModal(false);
      setClosingCountedInput('');
      setClosingNotesInput('');
    },
    onError: (err: any) => {
      setErrorMessage(
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
          'Erro ao fechar sessão de caixa.'
      );
    },
  });

  const recordMovementMutation = useMutation({
    mutationFn: async () => {
      if (!currentSession) {
        throw new Error('Abra uma sessão de caixa antes de registar movimentos.');
      }
      return await treasuryApi.recordMovement({
        session_id: currentSession.id,
        movement_type: movementTypeInput,
        amount: movementAmountInput,
        reason: movementReasonInput || 'Movimento de caixa POS',
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos_current_session'] });
      setMovementModalOpen(false);
      setMovementAmountInput('');
      setMovementReasonInput('');
    },
    onError: (err: any) => {
      setErrorMessage(err?.response?.data?.detail || 'Erro ao registar movimento de caixa.');
    },
  });

  // Mutação para Emissão de Fatura-Recibo (FR) + Integração Tesouraria & Inventário
  const issueFrMutation = useMutation({
    mutationFn: async () => {
      setErrorMessage(null);
      if (!isCashSessionOpen && !isContingencyMode) {
        const msg = 'Não é possível emitir faturas com o turno de caixa fechado. Abra o turno de caixa primeiro.';
        setErrorMessage(msg);
        throw new Error(msg);
      }
      if (!paymentAllocationsValid) {
        const msg = 'A soma dos meios de pagamento tem de coincidir com o total da venda.';
        setErrorMessage(msg);
        toast.error(msg);
        throw new Error(msg);
      }
      const currentYear = new Date().getFullYear();
      const activeSeries =
        seriesList.find((s) => s.documentType === 'FR' && s.isActive)?.seriesCode ||
        seriesCode ||
        '2026A';

      const cartSnapshot = [...cart];
      if (!isContingencyMode) {
        for (const item of cartSnapshot) {
          if (!item.isService) {
            const available = getProductStock(item.productId);
            if (item.qty > available) {
              const msg = `Stock insuficiente: "${item.name}" tem apenas ${available} un. em stock (solicitado: ${item.qty} un.).`;
              setErrorMessage(msg);
              toast.error(msg);
              throw new Error(msg);
            }
          }
        }
      }
      const customerNameVal = customerName.trim() || 'Consumidor Final';
      const customerNifVal = customerNif.trim() || '999999999';
      const isGenericCustomer = customerNifVal === '999999999' || customerNameVal === 'Consumidor Final';
      const matchedEntity = !isGenericCustomer ? customerEntities.find((e) => e.tax_id === customerNifVal) : undefined;
      const matchedLookup = !isGenericCustomer
        ? (selectedCustomer?.nif === customerNifVal.toUpperCase() ? selectedCustomer : findCustomerByNif(customerNifVal))
        : undefined;

      const payload = {
        tenantId: activeTenant!.id,
        documentType: 'FR',
        seriesCode: activeSeries,
        fiscalYear: currentYear,
        cashSessionId: currentSession?.id,
        customerName: customerNameVal,
        customerNif: customerNifVal,
        customerAddress: isGenericCustomer ? undefined : (matchedEntity?.address_detail || matchedLookup?.address || undefined),
        customerCity: isGenericCustomer ? undefined : (matchedEntity?.city || matchedLookup?.city || undefined),
        customerCountry: isGenericCustomer ? 'AO' : (matchedEntity?.country_code || matchedLookup?.country || 'AO'),
        paymentMethods,
        paymentAmounts,
        lines: cartSnapshot.map((item) => ({
          productCode: item.code,
          description: item.name,
          quantity: item.qty,
          unitPrice: item.unitPrice,
          taxRate: item.taxRate,
          taxExemptionCode: item.taxRate === 0 ? item.exemptionCode || 'M02' : undefined,
          isService: item.isService,
        })),
      };

      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `pos-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      // Trigger Automático: Regista o cliente no catálogo de entidades se não existir
      if (customerNifVal !== '999999999' && customerNameVal !== 'Consumidor Final') {
        const alreadyExists = customerEntities.some((e) => e.tax_id === customerNifVal);
        if (!alreadyExists) {
          inventoryApi
            .registerEntity({
              entity_type: 'CUSTOMER',
              tax_id_kind:
                customerNifVal.length === 10
                  ? 'LEGAL_ENTITY'
                  : /^\d{9}[A-Z]{2}\d{3}$/i.test(customerNifVal)
                  ? 'NATURAL_PERSON_BI'
                  : 'FOREIGN',
              tax_id: customerNifVal,
              name: customerNameVal,
              city: activeTenant?.city || 'Luanda',
              province: activeTenant?.province || 'Luanda',
              country_code: 'AO',
            })
            .then(() => {
              queryClient.invalidateQueries({ queryKey: ['pos_customer_entities'] });
              queryClient.invalidateQueries({ queryKey: ['inventory_entities'] });
              toast.success(`Cliente "${customerNameVal}" (NIF: ${customerNifVal}) adicionado automaticamente ao catálogo!`);
            })
            .catch((err) => {
              console.warn('Auto-save cliente no POS:', err);
            });
        }
      }

      const persistOfflineSale = async (saleId?: string): Promise<OfflinePosSale> => {
        return saveOfflineSale({
          id: saleId || idempotencyKey,
          seriesCode: activeSeries,
          fiscalYear: currentYear,
          createdAt: new Date().toISOString(),
          tenantId: activeTenant!.id,
          cashSessionId: currentSession?.id,
          cashierName:
            user?.fullName || user?.full_name || user?.email || 'Operador de Caixa',
          posTerminalCode: activeRegister?.code || 'POS-01',
          customerName: customerNameVal,
          customerNif: customerNifVal,
          paymentMethod: selectedPaymentMethod,
          paymentAmounts,
          amountTendered: cashAllocated > 0 && tenderedNum > 0 ? tenderedNum : totalGross,
          changeDue: Number(changeDue.toFixed(2)),
          netTotal: Number(subtotal.toFixed(2)),
          taxTotal: Number(totalTax.toFixed(2)),
          grossTotal: Number(totalGross.toFixed(2)),
          lines: cartSnapshot.map((item, idx) => ({
            lineNumber: idx + 1,
            productCode: item.code,
            description: item.name,
            quantity: item.qty,
            unitPrice: item.unitPrice,
            taxRate: item.taxRate,
            taxExemptionCode: item.taxRate === 0 ? item.exemptionCode || 'M02' : undefined,
            isService: item.isService,
            lineTotal: Number(
              (item.unitPrice * item.qty * (1 + item.taxRate / 100)).toFixed(2)
            ),
          })),
        }, activeSeries, currentYear);
      };

      if (isContingencyMode) {
        const offlineSale = await persistOfflineSale();
        await refreshPendingCount();
        return { kind: 'offline' as const, sale: offlineSale };
      }

      try {
        const checkout = await invoicingApi.posCheckout({
          ...payload,
          idempotencyKey,
        });
        const issued = checkout.invoice;
        const invoiceId = checkout.invoiceId || issued?.invoiceId || issued?.id;
        if (!invoiceId || !issued) {
          throw new Error('O checkout fiscal não devolveu o documento emitido.');
        }

        try {
          const printResult = await submitPrintJob(checkout.printJob, activeTenant!.id);
          if ('skipped' in printResult) {
            toast.warning(`Impressão local não enviada: ${printResult.reason}`);
          } else if (printResult.state === 'TRANSPORT_ACCEPTED') {
            toast.success(
              printResult.replay
                ? 'Impressão já tinha sido entregue ao agente local.'
                : 'Envelope fiscal entregue ao agente local (saída física não confirmada).'
            );
          } else {
            toast.warning(`Estado da impressão: ${printResult.state}. Verifique a impressora.`);
          }
        } catch (printError: any) {
          toast.warning(printError?.message || 'Falha ao entregar impressão ao agente local.');
        }

        let fullInvoice: Invoice;
        try {
          fullInvoice = await invoicingApi.getInvoice(invoiceId);
        } catch (loadError) {
          console.warn(
            'Comprovativo fiscal completo indisponível; a mostrar dados do checkout.',
            loadError
          );
          fullInvoice = {
            id: invoiceId,
            tenantId: activeTenant!.id,
            issuerNif: activeTenant?.taxId || '',
            issuerAddress: activeTenant?.address_detail || 'Luanda, Angola',
            issuerCity: activeTenant?.city || 'Luanda',
            issuerCountry: activeTenant?.country || 'AO',
            seriesId: '',
            documentNumber: issued.documentNumber,
            sequenceNumber: issued.sequenceNumber,
            documentType: 'FR',
            customerName: customerNameVal,
            customerNif: customerNifVal,
            paymentMethods: [selectedPaymentMethod],
            currency: 'AOA',
            netTotal: issued.netTotal,
            taxTotal: issued.taxTotal,
            grossTotal: issued.grossTotal,
            withholdingTotal: issued.withholdingTotal,
            stampDutyTotal: issued.stampDutyTotal,
            amountDue: issued.amountDue,
            hashSha256: issued.hashSha256,
            signatureRsaBase64: issued.signatureRsaBase64,
            validationChars: issued.validationChars,
            keyVersion: '1',
            isContingency: issued.isContingency,
            taxRegimeCode: 'GERAL',
            issuedAt: issued.issuedAt,
            systemEntryDate: issued.systemEntryDate,
            createdAt: issued.issuedAt,
            lines: cartSnapshot.map((item, idx) => ({
              lineNumber: idx + 1,
              productCode: item.code,
              description: item.name,
              quantity: item.qty,
              unitPrice: item.unitPrice,
              taxRate: item.taxRate,
              lineTotal: item.unitPrice * item.qty * (1 + item.taxRate / 100),
            })),
          };
        }

        return { kind: 'online' as const, invoice: fullInvoice, printJob: checkout.printJob ?? null };
      } catch (err: any) {
        const isNetworkFailure =
          !err?.response || [502, 503, 504].includes(Number(err?.response?.status));
        if (!isNetworkFailure) throw err;

        // A resposta perdeu-se após o envio: reutilizar a mesma chave garante replay
        // idempotente caso o documento já tenha sido assinado no servidor.
        const offlineSale = await persistOfflineSale(idempotencyKey);
        await refreshPendingCount();
        return { kind: 'offline' as const, sale: offlineSale };
      }
    },
    onSuccess: (result) => {
      const gross =
        result.kind === 'online'
          ? Number(result.invoice.grossTotal || totalGross)
          : Number(result.sale.grossTotal || totalGross);
      const tenderedForSummary =
        cashAllocated > 0 ? (tenderedNum >= cashAllocated ? tenderedNum : cashAllocated) : gross;
      const changeForSummary =
        cashAllocated > 0 && tenderedNum > cashAllocated ? tenderedNum - cashAllocated : 0;
      setLastPaymentSummary({
        method: paymentMethods.join(' + '),
        tendered: tenderedForSummary,
        change: changeForSummary,
      });

      if (result.kind === 'online') {
        setIssuedInvoice(result.invoice);
        setIssuedPrintJob(result.printJob);
        setTicketModalOpen(true);
      } else {
        setOfflineReceipt(result.sale);
        setOfflineTicketModalOpen(true);
        toast.warning(
          `Venda registada em contingência: ${result.sale.offlineDocumentNumber}. Será sincronizada quando a rede regressar.`
        );
      }

      setCart([]);
      setAmountTendered('');
      setExtraPayments([]);
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_customers'] });
      queryClient.invalidateQueries({ queryKey: ['fiscal_audit_trail'] });
      queryClient.invalidateQueries({ queryKey: ['pos_products'] });
      queryClient.invalidateQueries({ queryKey: ['pos_current_session'] });
      queryClient.invalidateQueries({ queryKey: ['pos_stock_balances'] });
      queryClient.invalidateQueries({ queryKey: ['inventory_all_stock_balances'] });
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        'Erro ao emitir Fatura-Recibo fiscal.';
      setErrorMessage(msg);
    },
  });

  // Sessão POS (turno do gestor)
  const openPosSessionMutation = useMutation({
    mutationFn: async () => {
      if (!activeRegister) {
        throw new Error('Nenhum posto de caixa selecionado.');
      }
      return await treasuryApi.openPosSession({
        register_id: activeRegister.id,
        notes: posNotesInput || undefined,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos_session_current'] });
      setPosOpenModal(false);
      setPosNotesInput('');
      focusScanner();
    },
    onError: (err: any) => {
      setPosOpenModal(false);
      focusScanner();
      setErrorMessage(
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
          'Erro ao abrir a sessão POS.'
      );
    },
  });

  const closePosSessionMutation = useMutation({
    mutationFn: async () => {
      if (!currentPosSession) {
        throw new Error('Não existe sessão POS aberta.');
      }
      return await treasuryApi.closePosSession(currentPosSession.id, {
        notes: posNotesInput || undefined,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos_session_current'] });
      setPosCloseModal(false);
      setPosNotesInput('');
      focusScanner();
    },
    onError: (err: any) => {
      setPosCloseModal(false);
      focusScanner();
      setErrorMessage(
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
          'Erro ao fechar a sessão POS.'
      );
    },
  });

  const handleLoadZReports = async () => {
    try {
      setLoadingZReports(true);
      setErrorMessage(null);
      const terminalId = activeRegister?.code || undefined;
      const reports = await invoicingApi.getZReports({
        posTerminalId: terminalId,
        from_date: zReportDateRange.startDate,
        to_date: zReportDateRange.endDate,
      });
      setZReports(reports);
    } catch (err: any) {
      setErrorMessage(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          'Erro ao carregar o histórico de Fechos Z.'
      );
    } finally {
      setLoadingZReports(false);
    }
  };

  // Leitura X (Relatório Térmico 80mm)
  const handleLeituraX = async () => {
    try {
      setErrorMessage(null);
      const terminalId = activeRegister?.code || seriesCode || 'POS-01';
      const text = await invoicingApi.getLeituraX(terminalId);
      setLeituraXText(text);
    } catch (err: any) {
      setErrorMessage(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          'Erro ao gerar relatório de Leitura X.'
      );
    }
  };

  // Mutação para Fecho Z Diário
  const fechoZMutation = useMutation({
    mutationFn: async () => {
      setErrorMessage(null);
      const terminalId = activeRegister?.code || seriesCode || 'POS-01';
      return await invoicingApi.postFechoZ({ posTerminalId: terminalId });
    },
    onSuccess: (data) => {
      setFechoZResult(data);
    },
    onError: (err: any) => {
      setErrorMessage(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          'Erro ao processar Fecho Z fiscal.'
      );
    },
  });

  const handlePairBridge = async () => {
    if (!activeTenant?.id) {
      toast.error('Selecione uma empresa antes de emparelhar o agente local.');
      return;
    }
    if (!/^\d{6}$/.test(bridgeCode.trim())) {
      toast.error('Introduza o código de 6 dígitos mostrado no arranque do agente.');
      return;
    }
    setBridgeBusy(true);
    setBridgeMessage(null);
    try {
      await pairBridge(
        bridgeCode.trim(),
        activeTenant.id,
        `POS ${activeRegister?.code || '01'}`
      );
      setBridgePaired(true);
      setBridgeAwaitingCode(false);
      setBridgeCode('');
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

  const handlePairBridgeCloud = async () => {
    if (!activeTenant?.id) {
      toast.error('Selecione uma empresa antes de emparelhar o agente local.');
      return;
    }
    const token = activationToken.trim();
    if (!token) {
      toast.error('Introduza o token de ativação gerado no backend.');
      return;
    }
    setBridgeBusy(true);
    setBridgeMessage(null);
    try {
      const result = await pairBridgeCloud(token, `POS ${activeRegister?.code || '01'}`);
      setBridgePaired(result.paired);
      setBridgeAwaitingCode(false);
      setActivationToken('');
      await refreshBridgeStatus();
      toast.success(
        `Agente emparelhado com a cloud no terminal ${result.terminalId} (credencial ${result.credentialEpoch}).`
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

  const handleRequestBridgeChallenge = async () => {
    setBridgeBusy(true);
    setBridgeMessage(null);
    try {
      await requestBridgeChallenge();
      await refreshBridgeStatus();
      toast.success('Novo código emitido. Consulte o log do agente local.');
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
      setBridgePaired(false);
      setBridgeAwaitingCode(true);
      toast.success('Credencial revogada. Use o novo código do agente para voltar a emparelhar.');
    } catch (error: any) {
      const detail = error?.message || 'Não foi possível revogar o token local.';
      setBridgeMessage(detail);
      toast.error(detail);
    } finally {
      setBridgeBusy(false);
    }
  };

  const formatBridgeAmount = (value: number | string | null | undefined) =>
    Number(value || 0).toLocaleString('pt-AO', { minimumFractionDigits: 2 });

  const reportBridgePrintResult = (
    result: BridgePrintResult | BridgeSkipped,
    label: string
  ) => {
    if ('skipped' in result) {
      toast.warning(`${label} não enviado: ${result.reason}`);
    } else {
      toast.success(
        `${label} entregue ao agente local (${result.state}, tentativa ${result.attempts}${result.replay ? ', replay' : ''}).`
      );
    }
  };

  const handleOpenDrawer = async () => {
    if (!activeTenant?.id || !issuedPrintJob) return;
    if (
      !window.confirm(
        'Confirmar a abertura da gaveta? Esta ação fica registada na auditoria do agente local.'
      )
    ) {
      focusScanner();
      return;
    }
    setBridgeActionBusy(true);
    try {
      await openCashDrawer(
        issuedPrintJob.printJobId,
        activeTenant.id,
        `Abertura após emissão de ${issuedInvoice?.documentNumber || issuedPrintJob.documentNumber}`
      );
      toast.success('Comando de abertura da gaveta entregue ao agente local.');
    } catch (error: any) {
      toast.warning(error?.message || 'Não foi possível abrir a gaveta.');
    } finally {
      setBridgeActionBusy(false);
      focusScanner();
    }
  };

  const sendAuditedCopy = async () => {
    if (!activeTenant?.id || !issuedPrintJob) return;
    setBridgeActionBusy(true);
    try {
      const copyJob: BridgePrintJob = {
        ...issuedPrintJob,
        copyType: 'COPY',
        copyId: crypto.randomUUID(),
      };
      const result = await submitPrintJob(copyJob, activeTenant.id);
      reportBridgePrintResult(result, 'Cópia auditada');
    } catch (error: any) {
      toast.warning(error?.message || 'Não foi possível reimprimir a cópia.');
    } finally {
      setBridgeActionBusy(false);
      focusScanner();
    }
  };

  const handleCopyReprint = async () => {
    if (!window.confirm('Emitir uma cópia auditada deste talão? A gaveta não será aberta.')) {
      focusScanner();
      return;
    }
    await sendAuditedCopy();
  };

  const handleReprintFiscalReceipt = async () => {
    await sendAuditedCopy();
  };

  const handlePrintOfflineReceipt = async () => {
    if (!offlineReceipt) return;
    const lines = [
      `Comprovativo: ${offlineReceipt.offlineDocumentNumber}`,
      `Data: ${new Date(offlineReceipt.createdAt).toLocaleString()}`,
      `Cliente: ${offlineReceipt.customerName}`,
      `NIF: ${offlineReceipt.customerNif || '999999999'}`,
      `Operador: ${offlineReceipt.cashierName}`,
      '---',
      ...offlineReceipt.lines.map(
        (line) =>
          `${line.quantity}x ${line.description} — ${formatBridgeAmount(Number(line.unitPrice) * Number(line.quantity))} Kz`
      ),
      '---',
      `Total Líquido: ${formatBridgeAmount(offlineReceipt.netTotal)} Kz`,
      `IVA Total: ${formatBridgeAmount(offlineReceipt.taxTotal)} Kz`,
      `TOTAL AOA: ${formatBridgeAmount(offlineReceipt.grossTotal)} Kz`,
      `Meio Pagamento: ${offlineReceipt.paymentMethod}`,
      `Valor Entregue: ${formatBridgeAmount(offlineReceipt.amountTendered)} Kz`,
      `Troco Devolvido: ${formatBridgeAmount(offlineReceipt.changeDue)} Kz`,
      'COMPROVATIVO PROVISÓRIO — NÃO É DOCUMENTO FISCAL',
      `Ref. local: ${offlineReceipt.id.substring(0, 18)}...`,
    ];
    setBridgeActionBusy(true);
    try {
      const result = await printText(
        `offline-receipt:${offlineReceipt.id}`,
        'COMPROVATIVO PROVISÓRIO — NÃO É DOCUMENTO FISCAL',
        lines,
        'CONTINGENCY'
      );
      reportBridgePrintResult(result, 'Comprovativo');
    } catch (error: any) {
      toast.error(error?.message || 'Não foi possível imprimir o comprovativo provisório.');
    } finally {
      setBridgeActionBusy(false);
    }
  };

  const handlePrintLeituraX = async () => {
    if (!leituraXText) return;
    const terminalId = activeRegister?.code || seriesCode || 'POS-01';
    setBridgeActionBusy(true);
    try {
      const result = await printText(
        `leitura-x:${terminalId}:${Date.now()}`,
        'LEITURA X',
        leituraXText.split('\n'),
        'REPORT'
      );
      reportBridgePrintResult(result, 'Leitura X');
    } catch (error: any) {
      toast.error(error?.message || 'Não foi possível imprimir a Leitura X.');
    } finally {
      setBridgeActionBusy(false);
    }
  };

  const handlePrintFechoZ = async () => {
    if (!fechoZResult) return;
    const terminalId = activeRegister?.code || seriesCode || 'POS-01';
    const reportNumber =
      fechoZResult.zReportNumber ||
      `Z ${new Date().getFullYear()}/${String(fechoZResult.zReportSequence || 1).padStart(6, '0')}`;
    const lines = [
      `Fecho Z Nº: ${reportNumber}`,
      `Data Fiscal: ${fechoZResult.date}`,
      `Terminal / Série: ${fechoZResult.posTerminalId || seriesCode}`,
      `Documentos Emitidos: ${fechoZResult.invoicesCount} Faturas | ${fechoZResult.creditNotesCount} NCs`,
      `Vendas Brutas: ${formatBridgeAmount(fechoZResult.grossSalesTotal)} Kz`,
      `Total IVA Liquidado: ${formatBridgeAmount(fechoZResult.vatTotal)} Kz`,
      `Total Líquido Encerrado: ${formatBridgeAmount(fechoZResult.finalTotal)} Kz`,
    ];
    setBridgeActionBusy(true);
    try {
      const result = await printText(
        `fecho-z:${terminalId}:${Date.now()}`,
        'FECHO Z',
        lines,
        'REPORT'
      );
      reportBridgePrintResult(result, 'Fecho Z');
    } catch (error: any) {
      toast.error(error?.message || 'Não foi possível imprimir o Fecho Z.');
    } finally {
      setBridgeActionBusy(false);
    }
  };

  const closeTicketModal = () => {
    setTicketModalOpen(false);
    setIssuedPrintJob(null);
    focusScanner();
  };

  const closeOfflineTicketModal = () => {
    setOfflineTicketModalOpen(false);
    focusScanner();
  };

  const closeLeituraXModal = () => {
    setLeituraXText(null);
    focusScanner();
  };

  const closeFechoZModal = () => {
    setFechoZResult(null);
    focusScanner();
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Cabeçalho */}
      <div className="no-print flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Terminal de Ponto de Venda (POS Balcão)
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Emissão direta de Fatura-Recibo (FR) com certificação fiscal em tempo real e integração de caixa
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Seletor de Posto / Caixa */}
          {registers.length > 0 && (
            <select
              value={activeRegister?.id || ''}
              onChange={(e) => setSelectedRegisterId(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 max-w-full"
            >
              {registers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.code})
                </option>
              ))}
            </select>
          )}

          {/* Estado do Turno de Caixa */}
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold ${
              currentSession?.status === 'OPEN'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
            }`}
          >
            {currentSession?.status === 'OPEN' ? (
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            ) : (
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <span className="truncate">
              Turno de Caixa:{' '}
              {currentSession?.status === 'OPEN' ? (
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  Aberto ({user?.fullName || user?.full_name || 'Operador'})
                </span>
              ) : (
                <span className="text-amber-600 font-bold">Fechado</span>
              )}
            </span>
          </div>

          {/* Estado da Sessão Mestre do Terminal POS */}
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold ${
              currentPosSession?.status === 'OPEN'
                ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border border-blue-500/20'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <Store className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            <span className="truncate">
              Terminal POS:{' '}
              {currentPosSession?.status === 'OPEN' ? (
                <span className="font-bold text-blue-700 dark:text-blue-400">Habilitado</span>
              ) : (
                <span className="text-slate-500 font-medium">Aguardando Gestor</span>
              )}
            </span>
          </div>

          {/* Controlo da Sessão POS (apenas gestão) */}
          {isManager &&
            (currentPosSession?.status === 'OPEN' ? (
              <button
                onClick={() => setPosCloseModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-400 text-xs font-bold transition-all cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Encerrar Sessão POS</span>
              </button>
            ) : (
              activeRegister && (
                <button
                  onClick={() => setPosOpenModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 dark:text-slate-900 text-white text-xs font-bold transition-all cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5 shrink-0" />
                  <span>Abrir Sessão POS</span>
                </button>
              )
            ))}

          {currentSession?.status === 'OPEN' ? (
            <>
              <button
                onClick={() => setMovementModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
              >
                <ArrowDownCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Reforço / Sangria</span>
              </button>
              <button
                onClick={() => setCloseSessionModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-300 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-700 dark:text-rose-400 text-xs font-bold transition-all cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Fechar Turno</span>
              </button>
            </>
          ) : (
            activeRegister && (
              <button
                onClick={() => {
                  if (!currentPosSession || currentPosSession.status !== 'OPEN') {
                    setErrorMessage(
                      'Peça ao gestor para abrir a Sessão POS antes de abrir o turno de caixa.'
                    );
                    return;
                  }
                  setOpenSessionModal(true);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  currentPosSession?.status === 'OPEN'
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-400 cursor-not-allowed'
                }`}
              >
                <Unlock className="w-3.5 h-3.5 shrink-0" />
                <span>Abrir Turno</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* Abas do POS */}
      <div className="no-print flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/70 w-full sm:w-auto overflow-x-auto">
        {(
          [
            { id: 'venda', label: 'Venda', icon: ShoppingCart },
            { id: 'painel', label: 'Painel dos POS', icon: LayoutDashboard },
            { id: 'relatorios', label: 'Relatórios X/Z', icon: FileText },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = posTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => {
                setPosTab(tab.id);
                focusScanner();
              }}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex-1 sm:flex-none ${
                active
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {errorMessage && (
        <div className="no-print p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-rose-700 dark:text-rose-400 text-sm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span className="break-words">{errorMessage}</span>
          </div>
          <button onClick={() => setErrorMessage(null)} className="shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {(isContingencyMode || pendingOfflineCount > 0) && (
        <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 text-xs">
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <WifiOff className="w-4 h-4 flex-shrink-0 text-amber-600" />
            <div className="min-w-0">
              <span className="font-bold block">
                {isContingencyMode
                  ? 'Modo de Contingência Ativo — vendas guardadas localmente'
                  : 'Existem vendas de contingência por sincronizar'}
              </span>
              <span className="text-[11px] opacity-90">
                {pendingOfflineCount > 0
                  ? `${pendingOfflineCount} venda(s) pendente(s). A referência local não é um número fiscal reservado; o documento será emitido pelo servidor durante a sincronização.`
                  : 'Sem ligação ao servidor central. As vendas serão guardadas como comprovativos provisórios até poderem ser sincronizadas.'}
              </span>
            </div>
          </div>
          {pendingOfflineCount > 0 && (
            <button
              onClick={() => syncPendingSales()}
              disabled={isSyncing || !isBackendReachable}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'A sincronizar...' : 'Sincronizar agora'}</span>
            </button>
          )}
        </div>
      )}

      {/* Grid Principal do POS */}
      {posTab === 'venda' && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 no-print">
        {/* Catálogo de Produtos (7 colunas) */}
        <div className="lg:col-span-7 space-y-3 sm:space-y-4 min-w-0">
          <GlassCard className="p-3 sm:p-4">
            <div className="relative">
              <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Pesquisar por nome, código ou código de barras... (Enter para bipar)"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                className="w-full pl-10 pr-24 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all"
              />
              <span className="absolute right-3 top-3 text-[10px] font-mono text-slate-400 pointer-events-none hidden sm:inline">
                [Enter] Leitor Barcode
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase text-slate-500 shrink-0">
                Leitor
              </span>
              <input
                ref={scannerInputRef}
                type="text"
                autoComplete="off"
                autoFocus
                placeholder="Bipar código (Enter ou sufixo do leitor)"
                value={scannerInput}
                onChange={(event) => {
                  const value = event.target.value;
                  if (/[\r\n\t]/.test(value)) addScannedProduct(value);
                  else setScannerInput(value);
                }}
                onKeyDown={handleScannerKeyDown}
                className="min-w-0 flex-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </GlassCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3 max-h-[380px] sm:max-h-[480px] lg:max-h-[580px] overflow-y-auto pr-1">
            {isCatalogLoading ? (
              <div className="col-span-full py-16 text-center text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                <span>A carregar catálogo de artigos...</span>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="col-span-full py-16 text-center text-slate-400">
                Nenhum artigo encontrado.
              </div>
            ) : (
              filteredProducts.map((prod) => {
                const isSrv = prod.product_type === 'S' || !prod.is_stockable;
                const avail = getProductStock(prod.id);
                const isOutOfStock = !usingBridgeCatalog && !isSrv && avail <= 0;

                return (
                  <button
                    key={prod.id}
                    onClick={() => handleAddToCart(prod)}
                    className={`p-3.5 rounded-2xl bg-white dark:bg-slate-800/80 border ${
                      isOutOfStock
                        ? 'border-rose-300 dark:border-rose-900/60 opacity-80 hover:border-rose-400'
                        : 'border-slate-200 dark:border-slate-700/60 hover:border-emerald-500 hover:shadow-md'
                    } transition-all text-left flex flex-col justify-between group cursor-pointer min-w-0`}
                  >
                    <div>
                      <div className="flex items-center justify-between text-[10px] font-mono font-bold text-slate-400 group-hover:text-emerald-600 transition-colors">
                        <span>{prod.code}</span>
                        <span className="text-slate-400 font-normal">
                          Ref: {prod.ref_id || `REF-${prod.code}`}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2 mt-0.5">
                        {prod.name}
                      </h4>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {usingBridgeCatalog ? (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-500/20">
                            Catálogo agente
                          </span>
                        ) : isSrv ? (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-500/20">
                            Serviço
                          </span>
                        ) : isOutOfStock ? (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-500/20">
                            Esgotado (0 un)
                          </span>
                        ) : (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-500/20">
                            Stock: {avail} un
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 truncate">
                        <KzAmount value={Number(prod.sale_price) || 0} />
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-bold shrink-0">
                        +{prod.tax_percentage}%
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Carrinho & Checkout (5 colunas) */}
        <div className="lg:col-span-5 space-y-4 min-w-0">
          <GlassCard className="p-4 sm:p-5 flex flex-col justify-between lg:min-h-[580px]">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  <h3 className="font-extrabold text-slate-900 dark:text-white">Talão Atual</h3>
                </div>
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                  {cart.length} artigo{cart.length !== 1 ? 's' : ''}
                </span>
              </div>

              {/* Lista do Carrinho */}
              <div className="max-h-[260px] overflow-y-auto space-y-2 pr-1">
                {cart.length === 0 ? (
                  <div className="py-8 sm:py-12 text-center text-slate-400 text-sm">
                    O carrinho está vazio. Selecione artigos no catálogo.
                  </div>
                ) : (
                  cart.map((item) => (
                    <div
                      key={item.productId}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/50 flex items-center justify-between gap-2 sm:gap-3"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {item.name}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono truncate">
                          <KzAmount value={item.unitPrice} /> × {item.qty}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                        <button
                          onClick={() => handleUpdateQty(item.productId, -1)}
                          className="w-6 h-6 rounded-lg bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-300 transition-colors"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold text-slate-900 dark:text-white">
                          {item.qty}
                        </span>
                        <button
                          onClick={() => handleUpdateQty(item.productId, 1)}
                          className="w-6 h-6 rounded-lg bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-300 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => handleRemoveItem(item.productId)}
                          className="ml-0.5 sm:ml-1 p-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Dados do Cliente e Pagamento */}
              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-slate-500 uppercase">Série FR</label>
                    <select
                      value={seriesCode}
                      onChange={(e) => setSeriesCode(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold"
                    >
                      {seriesList
                        .filter((s) => s.documentType === 'FR')
                        .map((s) => (
                          <option key={s.id} value={s.seriesCode}>
                            {s.seriesCode}
                          </option>
                        ))}
                      {seriesList.filter((s) => s.documentType === 'FR').length === 0 && (
                        <option value="2026A">2026A</option>
                      )}
                    </select>
                  </div>
                  <div className="relative" ref={customerDropdownRef}>
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-slate-500 uppercase">Cliente</label>
                      {customerNif !== '999999999' && (
                        <button
                          type="button"
                          onClick={() => {
                            setCustomerName('Consumidor Final');
                            setCustomerNif('999999999');
                            setSelectedCustomer(null);
                            setShowCustomerSuggestions(false);
                          }}
                          className="text-[10px] text-emerald-600 hover:underline font-semibold"
                        >
                          Consumidor Final
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        autoComplete="off"
                        value={customerName}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setCustomerName(nextVal);
                          setShowCustomerSuggestions(true);
                          if (
                            selectedCustomer &&
                            normalizeLookupText(nextVal) !== normalizeLookupText(selectedCustomer.name)
                          ) {
                            setSelectedCustomer(null);
                          }
                        }}
                        onFocus={() => setShowCustomerSuggestions(true)}
                        onKeyDown={(e) => {
                          if (!showCustomerSuggestions || !isCustomerSearchable) return;
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setHighlightedCustomerIdx((prev) =>
                              matchingCustomers.length === 0
                                ? -1
                                : (prev + 1) % matchingCustomers.length
                            );
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setHighlightedCustomerIdx((prev) =>
                              matchingCustomers.length === 0
                                ? -1
                                : prev <= 0
                                  ? matchingCustomers.length - 1
                                  : prev - 1
                            );
                          } else if (e.key === 'Enter' && highlightedCustomerIdx >= 0) {
                            e.preventDefault();
                            const chosen = matchingCustomers[highlightedCustomerIdx];
                            if (chosen) {
                              handleSelectPosCustomer(chosen);
                            }
                          } else if (e.key === 'Escape') {
                            setShowCustomerSuggestions(false);
                          }
                        }}
                        placeholder="Pesquisar ou digitar cliente..."
                        className="w-full px-2.5 py-1.5 pr-6 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium"
                      />
                      {isSearchingCustomers && (
                        <Loader2 className="w-3.5 h-3.5 text-slate-400 animate-spin absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                      )}
                    </div>
                    {showCustomerSuggestions && isCustomerSearchable && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {isSearchingCustomers && matchingCustomers.length === 0 && (
                          <div className="px-2.5 py-2 text-[11px] text-slate-500 flex items-center gap-1.5">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            A pesquisar clientes...
                          </div>
                        )}
                        {matchingCustomers.slice(0, 6).map((c, idx) => (
                          <button
                            key={c.nif}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleSelectPosCustomer(c)}
                            className={`w-full text-left px-2.5 py-1.5 text-xs transition-colors flex items-center justify-between gap-2 ${
                              idx === highlightedCustomerIdx
                                ? 'bg-emerald-50 dark:bg-emerald-950/50'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="font-semibold text-slate-900 dark:text-white truncate">{c.name}</span>
                            <span className="font-mono text-[10px] text-slate-500 shrink-0">{c.nif}</span>
                          </button>
                        ))}
                        {!isSearchingCustomers && matchingCustomers.length === 0 && (
                          <div className="p-2 space-y-1.5">
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Cliente não encontrado.
                            </p>
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={handleStartNewPosCustomer}
                              className="w-full px-2 py-1.5 rounded bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold flex items-center justify-center gap-1"
                            >
                              <UserPlus className="w-3 h-3" />
                              Novo registo (inserir NIF)
                            </button>
                          </div>
                        )}
                        {!isSearchingCustomers && matchingCustomers.length > 0 && !hasExactCustomerNameMatch && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={handleStartNewPosCustomer}
                            className="w-full text-left px-2.5 py-1.5 bg-slate-50/80 dark:bg-slate-800/60 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold flex items-center gap-1"
                          >
                            <UserPlus className="w-3 h-3 shrink-0" />
                            <span className="truncate">Novo registo: &ldquo;{customerName.trim()}&rdquo;</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-500 uppercase">NIF</label>
                    <input
                      ref={customerNifInputRef}
                      type="text"
                      value={customerNif}
                      onChange={(e) => setCustomerNif(e.target.value.trim())}
                      placeholder="999999999"
                      className={`w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border text-xs font-medium font-mono ${
                        customerNif.length > 0 && !validateInvoiceCustomerNif(customerNif).isValid
                          ? 'border-rose-400 focus:ring-rose-500'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    />
                  </div>
                </div>

                {!isGenericCustomerInput(customerName, customerNif) && customerName.trim().length > 0 && (
                  matchedExistingPosCustomer ? (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5 pt-0.5">
                      <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                      Cliente existente ({matchedExistingPosCustomer.nif}) selecionado.
                    </p>
                  ) : !isSearchingCustomers ? (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5 pt-0.5">
                      <Sparkles className="w-3.5 h-3.5 flex-shrink-0" />
                      Novo cliente: será guardado automaticamente após a venda.
                    </p>
                  ) : null
                )}

                <div>
                  <label className="text-[11px] font-bold text-slate-500 uppercase mb-1 block">
                    Meio de Pagamento
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {['NUMERARIO', 'MULTICAIXA', 'TRANSFERENCIA'].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setSelectedPaymentMethod(m)}
                        className={`py-1.5 px-1 text-[11px] sm:text-xs font-bold rounded-lg border transition-all cursor-pointer truncate ${
                          selectedPaymentMethod === m
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500 uppercase">
                      Pagamento misto
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setExtraPayments((current) => [
                          ...current,
                          { method: current.length === 0 ? 'MULTICAIXA' : 'TRANSFERENCIA', amount: '' },
                        ])
                      }
                      className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      + Adicionar meio
                    </button>
                  </div>
                  {extraPayments.map((payment, index) => (
                    <div key={index} className="grid grid-cols-[1fr_110px_auto] gap-1.5">
                      <select
                        value={payment.method}
                        onChange={(event) =>
                          setExtraPayments((current) =>
                            current.map((item, i) =>
                              i === index ? { ...item, method: event.target.value } : item
                            )
                          )
                        }
                        className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white"
                      >
                        {['NUMERARIO', 'MULTICAIXA', 'TRANSFERENCIA'].map((method) => (
                          <option key={method} value={method}>
                            {method}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={payment.amount}
                        onChange={(event) =>
                          setExtraPayments((current) =>
                            current.map((item, i) =>
                              i === index ? { ...item, amount: event.target.value } : item
                            )
                          )
                        }
                        className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setExtraPayments((current) => current.filter((_, i) => i !== index))
                        }
                        className="px-2 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {extraPayments.length > 0 && (
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Restante no meio principal: <KzAmount value={paymentAllocations[0].amount} />
                    </p>
                  )}
                </div>

                {/* Cálculo de Troco em Numerário */}
                {cashAllocated > 0 && totalGross > 0 && (
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Banknote className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Valor Entregue (Kz)</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setAmountTendered(cashAllocated.toFixed(2))}
                        className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Valor Exato
                      </button>
                    </div>

                    <input
                      type="number"
                      step="100"
                      placeholder={totalGross.toFixed(2)}
                      value={amountTendered}
                      onChange={(e) => setAmountTendered(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono font-bold text-slate-900 dark:text-white"
                    />

                    {/* Botões de notas rápidas Kz */}
                    <div className="grid grid-cols-5 gap-1 text-[10px] font-bold font-mono">
                      {[500, 1000, 2000, 5000, 10000].map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => {
                            const cur = Number(amountTendered) || 0;
                            setAmountTendered((cur + val).toString());
                          }}
                          className="py-1 rounded-md bg-slate-200/70 dark:bg-slate-700/70 hover:bg-emerald-100 dark:hover:bg-emerald-950 text-slate-700 dark:text-slate-200 cursor-pointer text-center"
                        >
                          +{val >= 1000 ? `${val / 1000}k` : val}
                        </button>
                      ))}
                    </div>

                    {/* Mostrador de Troco */}
                    {tenderedNum > 0 && (
                      <div
                        className={`p-2 rounded-lg flex items-center justify-between text-xs font-bold ${
                          tenderedNum >= cashAllocated
                            ? 'bg-emerald-100/70 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-500/30'
                            : 'bg-amber-100/70 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-500/30'
                        }`}
                      >
                        <span className="flex items-center gap-1">
                          <Coins className="w-3.5 h-3.5" />
                          {tenderedNum >= cashAllocated ? 'Troco a Devolver:' : 'Falta Receber:'}
                        </span>
                        <span className="font-mono text-sm">
                          {tenderedNum >= cashAllocated ? (
                            <KzAmount value={changeDue} />
                          ) : (
                            <KzAmount value={cashAllocated - tenderedNum} />
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="no-print">
              <GlassCard className="p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Unlock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-[11px] font-bold uppercase text-slate-500">
                      Agente local de impressão
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                      bridgePaired === true
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                        : bridgeAwaitingCode
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {bridgePaired === null
                      ? 'A verificar'
                      : bridgePaired
                        ? 'Emparelhado'
                        : bridgeAwaitingCode
                          ? 'Código pendente'
                          : 'Indisponível'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                  Token de ativação gerado no backend, ou código de 6 dígitos do arranque do agente
                  (válido 5 minutos, apenas para desenvolvimento). Nunca os partilhe.
                </p>
                {bridgeSeedVersion !== null && (
                  <p className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-1">
                    Seed do catálogo no agente: v{bridgeSeedVersion}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <input
                    type="password"
                    autoComplete="off"
                    value={activationToken}
                    onChange={(event) => setActivationToken(event.target.value)}
                    placeholder="Token de ativação (cloud)"
                    className="min-w-0 flex-1 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={bridgeBusy || bridgePaired === true}
                    onClick={handlePairBridgeCloud}
                    className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                  >
                    Emparelhar com a cloud
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={bridgeCode}
                    onChange={(event) => setBridgeCode(event.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-24 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold tracking-widest text-center text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={bridgeBusy || bridgePaired === true}
                    onClick={handlePairBridge}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                  >
                    Emparelhar
                  </button>
                  {bridgePaired !== true && (
                    <button
                      type="button"
                      disabled={bridgeBusy}
                      onClick={handleRequestBridgeChallenge}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      Novo código
                    </button>
                  )}
                  {bridgePaired === true && (
                    <>
                      <button
                        type="button"
                        disabled={bridgeBusy}
                        onClick={handleRotateBridgeToken}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        Rodar token
                      </button>
                      <button
                        type="button"
                        disabled={bridgeBusy}
                        onClick={handleRevokeBridgeToken}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-[11px] font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 cursor-pointer"
                      >
                        Revogar
                      </button>
                    </>
                  )}
                </div>
                {bridgeMessage && (
                  <p className="text-[10px] text-rose-600 dark:text-rose-400 mt-1.5 flex items-start gap-1">
                    <AlertCircle className="w-3 h-3 flex-shrink-0 mt-0.5" />
                    {bridgeMessage}
                  </p>
                )}
              </GlassCard>
            </div>

            {/* Totais e Botão de Emissão */}
            <div className="pt-4 mt-4 lg:mt-0 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-500">
                  <span>Subtotal Líquido</span>
                  <KzAmount value={subtotal} />
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>IVA Total</span>
                  <KzAmount value={totalTax} />
                </div>
                <div className="flex justify-between items-center text-sm font-extrabold text-slate-900 dark:text-white pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span>Total a Pagar</span>
                  <span className="text-lg sm:text-xl text-emerald-700 dark:text-emerald-400">
                    <KzAmount value={totalGross} />
                  </span>
                </div>
              </div>

              {!isCashSessionOpen && !isContingencyMode && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 space-y-2">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Turno de Caixa Fechado</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-900/80 dark:text-amber-300/80">
                    Para assegurar a reconciliação financeira do dinheiro e a integridade de auditoria, é obrigatório abrir o turno com o fundo de troco antes de finalizar vendas.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentPosSession || currentPosSession.status !== 'OPEN') {
                        setErrorMessage('Peça ao gestor para abrir a Sessão POS antes de abrir o turno de caixa.');
                        return;
                      }
                      setOpenSessionModal(true);
                    }}
                    className="w-full py-1.5 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm shadow-amber-600/20"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Abrir Turno de Caixa</span>
                  </button>
                </div>
              )}

              {cartStockErrors.length > 0 && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-rose-900 dark:text-rose-100">
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    <span>Venda Bloqueada por Ruptura de Stock</span>
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {cartStockErrors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                disabled={
                  cart.length === 0 ||
                  issueFrMutation.isPending ||
                  (!isCashSessionOpen && !isContingencyMode) ||
                  cartStockErrors.length > 0 ||
                  !paymentAllocationsValid ||
                  (cashAllocated > 0 && tenderedNum > 0 && tenderedNum < cashAllocated)
                }
                onClick={() => issueFrMutation.mutate()}
                className="w-full py-3 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-700/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                {issueFrMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{isContingencyMode ? 'A Guardar em Contingência...' : 'A Certificar...'}</span>
                  </>
                ) : isContingencyMode ? (
                  <>
                    <CloudUpload className="w-4 h-4" />
                    <span>Emitir FR em Contingência &amp; Finalizar</span>
                  </>
                ) : !isCashSessionOpen ? (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Abra o Turno para Vender</span>
                  </>
                ) : cartStockErrors.length > 0 ? (
                  <>
                    <AlertCircle className="w-4 h-4 text-amber-300" />
                    <span>Stock Insuficiente no Carrinho</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Emitir FR &amp; Finalizar Venda</span>
                  </>
                )}
              </button>
            </div>
            </GlassCard>
          </div>
        </div>
      )}

      {/* Painel dos POS */}
      {posTab === 'painel' && (
        <div className="no-print space-y-4 sm:space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">Painel dos POS</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Faturação por caixa e por usuário — movimentos de tesouraria do dia
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={panelDate}
                onChange={(e) => setPanelDate(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
              />
              <button
                onClick={() => refetchPanel()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Atualizar</span>
              </button>
            </div>
          </div>

          {isLoadingPanel ? (
            <div className="py-16 text-center text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
              <span>A carregar painel dos POS...</span>
            </div>
          ) : !posPanel ? (
            <div className="py-16 text-center text-slate-400">Sem dados do painel.</div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <GlassCard className="p-4">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Vendas do Dia</p>
                  <p className="text-lg sm:text-xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
                    <KzAmount value={Number(posPanel.totals.sales_total) || 0} />
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {posPanel.totals.sales_count} venda{posPanel.totals.sales_count !== 1 ? 's' : ''}
                  </p>
                </GlassCard>
                <GlassCard className="p-4">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Caixas Abertos</p>
                  <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white mt-1">
                    {posPanel.totals.open_cash_sessions}/{posPanel.totals.active_registers}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">postos ativos</p>
                </GlassCard>
                <GlassCard className="p-4">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Sessões POS Abertas</p>
                  <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white mt-1">
                    {posPanel.totals.open_pos_sessions}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">turnos de gestor</p>
                </GlassCard>
                <GlassCard className="p-4">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Reforços / Sangrias</p>
                  <p className="text-sm font-extrabold text-slate-900 dark:text-white mt-1">
                    <KzAmount value={Number(posPanel.totals.supplies_total) || 0} />
                  </p>
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5">
                    <KzAmount value={Number(posPanel.totals.bleeds_total) || 0} /> em sangrias
                  </p>
                </GlassCard>
              </div>

              <GlassCard className="p-4 sm:p-5">
                <div className="flex items-center gap-2 mb-3">
                  <Store className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <h4 className="font-extrabold text-slate-900 dark:text-white text-sm">Faturação por Caixa</h4>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                        <th className="py-2 pr-3 font-bold">Caixa</th>
                        <th className="py-2 pr-3 font-bold">Estado</th>
                        <th className="py-2 pr-3 font-bold">Operador</th>
                        <th className="py-2 pr-3 text-right font-bold">Nº Vendas</th>
                        <th className="py-2 pr-2 text-right font-bold">Vendas</th>
                        <th className="py-2 text-right font-bold">Estimado em Gaveta</th>
                      </tr>
                    </thead>
                    <tbody>
                      {posPanel.registers.map((r) => (
                        <tr key={r.register_id} className="border-b border-slate-100 dark:border-slate-800/60">
                          <td className="py-2 pr-2">
                            <span className="font-bold text-slate-900 dark:text-white">{r.code}</span>
                            <span className="block text-[11px] text-slate-500 truncate">{r.name}</span>
                          </td>
                          <td className="py-2 pr-2">
                            {r.cash_session ? (
                              <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-bold">
                                Aberto
                              </span>
                            ) : r.pos_session ? (
                              <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold">
                                Sessão POS
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 font-bold">
                                Fechado
                              </span>
                            )}
                          </td>
                          <td className="py-2 pr-2 text-slate-700 dark:text-slate-300 truncate max-w-[160px]">
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {getOperatorDisplayName(r.cash_session?.operator_user_id)}
                            </span>
                          </td>
                          <td className="py-2 pr-2 text-right font-bold text-slate-900 dark:text-white">
                            {Number(r.sales_count) || 0}
                          </td>
                          <td className="py-2 pr-2 text-right font-bold text-emerald-700 dark:text-emerald-400">
                            <KzAmount value={Number(r.sales_total) || 0} />
                          </td>
                          <td className="py-2 text-right font-bold text-slate-900 dark:text-white">
                            <KzAmount value={Number(r.expected_cash) || 0} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </GlassCard>

              <GlassCard className="p-4 sm:p-5">
                <div className="flex items-center gap-2 mb-3">
                  <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <h4 className="font-extrabold text-slate-900 dark:text-white text-sm">
                    Faturação por Usuário
                  </h4>
                </div>
                {posPanel.operators.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    Sem movimentos registados nesta data.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                          <th className="py-2 pr-2">Operador</th>
                          <th className="py-2 pr-2 text-right">Nº Vendas</th>
                          <th className="py-2 pr-2 text-right">Total Vendas</th>
                          <th className="py-2 pr-2 text-right">Reforços</th>
                          <th className="py-2 pr-2 text-right">Sangrias</th>
                          <th className="py-2 text-right">Líquido em Caixa</th>
                        </tr>
                      </thead>
                      <tbody>
                        {posPanel.operators.map((op) => (
                          <tr
                            key={op.operator_user_id}
                            className="border-b border-slate-100 dark:border-slate-800/60"
                          >
                            <td className="py-2 pr-2 text-slate-700 dark:text-slate-300 truncate max-w-[200px]">
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {getOperatorDisplayName(op.operator_user_id)}
                              </span>
                            </td>
                            <td className="py-2 pr-2 text-right font-bold text-slate-900 dark:text-white">
                              {Number(op.sales_count) || 0}
                            </td>
                            <td className="py-2 pr-2 text-right font-bold text-emerald-700 dark:text-emerald-400">
                              <KzAmount value={Number(op.sales_total) || 0} />
                            </td>
                            <td className="py-2 pr-2 text-right text-slate-600 dark:text-slate-300">
                              <KzAmount value={Number(op.supplies_total) || 0} />
                            </td>
                            <td className="py-2 pr-2 text-right text-rose-600 dark:text-rose-400">
                              <KzAmount value={Number(op.bleeds_total) || 0} />
                            </td>
                            <td className="py-2 text-right font-extrabold text-slate-900 dark:text-white">
                              <KzAmount value={Number(op.net_cash_total) || 0} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </GlassCard>
            </>
          )}
        </div>
      )}

      {/* Relatórios X/Z */}
      {posTab === 'relatorios' && (
        <div className="no-print space-y-4 sm:space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <GlassCard className="p-5 space-y-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="font-extrabold text-slate-900 dark:text-white text-sm">Leitura X</h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Relatório parcial de vendas do dia, sem encerrar o período fiscal.
              </p>
              <button
                onClick={handleLeituraX}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Gerar Leitura X</span>
              </button>
            </GlassCard>

            <GlassCard className="p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-600" />
                <h3 className="font-extrabold text-slate-900 dark:text-white text-sm">Fecho Z Diário</h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Encerramento fiscal do dia (memória imutável). Requer perfil de gestão.
              </p>
              <button
                onClick={() => fechoZMutation.mutate()}
                disabled={fechoZMutation.isPending || !isManager}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {fechoZMutation.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>Processar Fecho Z</span>
              </button>
            </GlassCard>
          </div>

          <GlassCard className="p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h4 className="font-extrabold text-slate-900 dark:text-white text-sm">
                Histórico de Fechos Z
              </h4>
              <button
                onClick={handleLoadZReports}
                disabled={loadingZReports}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {loadingZReports ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Carregar</span>
              </button>
            </div>
            <ReportDateFilter
              startDate={zReportStartDate}
              endDate={zReportEndDate}
              onStartDateChange={setZReportStartDate}
              onEndDateChange={setZReportEndDate}
            />
            {zReports.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                {loadingZReports ? 'A carregar...' : 'Sem Fechos Z gravados. Clique em Carregar.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2 pr-2">Fecho Z</th>
                      <th className="py-2 pr-2">Data</th>
                      <th className="py-2 pr-2">Terminal</th>
                      <th className="py-2 pr-2 text-right">Faturas</th>
                      <th className="py-2 pr-2 text-right">Vendas Brutas</th>
                      <th className="py-2 pr-2 text-right">IVA</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {zReports.map((z) => (
                      <tr key={z.id} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-2 pr-2 font-mono font-bold text-slate-900 dark:text-white">
                          {z.zNumber}
                        </td>
                        <td className="py-2 pr-2 text-slate-600 dark:text-slate-300">
                          {z.closingDate}
                        </td>
                        <td className="py-2 pr-2 text-slate-600 dark:text-slate-300">
                          {z.posTerminalId || '—'}
                        </td>
                        <td className="py-2 pr-2 text-right">{z.invoicesCount}</td>
                        <td className="py-2 pr-2 text-right">
                          <KzAmount value={Number(z.grossSalesTotal) || 0} />
                        </td>
                        <td className="py-2 pr-2 text-right">
                          <KzAmount value={Number(z.vatTotal) || 0} />
                        </td>
                        <td className="py-2 text-right font-bold text-slate-900 dark:text-white">
                          <KzAmount value={Number(z.finalTotal) || 0} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* Modal de Abertura de Turno / Sessão de Caixa */}
      {openSessionModal && activeRegister && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-6 text-slate-900 dark:text-white relative">
            <button
              onClick={() => setOpenSessionModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-base font-extrabold mb-1">Abrir Turno de Caixa</h3>
            <p className="text-xs text-slate-500 mb-4">
              Posto: {activeRegister.name} ({activeRegister.code})
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Fundo de Maneio Inicial (AOA)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={openingBalanceInput}
                  onChange={(e) => setOpeningBalanceInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setOpenSessionModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => openSessionMutation.mutate()}
                  disabled={openSessionMutation.isPending}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                >
                  Confirmar Abertura
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Fecho Cego de Turno */}
      {closeSessionModal && currentSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-6 text-slate-900 dark:text-white relative">
            <button
              onClick={() => setCloseSessionModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-base font-extrabold mb-1">Fecho Cego de Sessão</h3>
            <p className="text-xs text-slate-500 mb-3">
              Declare o valor físico contado em gaveta para reconciliação automática.
            </p>
            <div className="mb-4 p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
              <span className="font-bold">Controlo de Auditoria:</span> Por segurança (Fecho Cego), o sistema não pré-preenche o saldo teórico para exigir a contagem física real do dinheiro em gaveta. O cálculo de quebras ou sobras é processado automaticamente após a confirmação.
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Saldo Físico Contado (AOA)
                </label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={closingCountedInput}
                  onChange={(e) => setClosingCountedInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Observações / Justificação
                </label>
                <input
                  type="text"
                  placeholder="Opcional..."
                  value={closingNotesInput}
                  onChange={(e) => setClosingNotesInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setCloseSessionModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => closeSessionMutation.mutate()}
                  disabled={closeSessionMutation.isPending || !closingCountedInput}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  Encerrar Turno
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Reforço / Sangria de Caixa */}
      {movementModalOpen && currentSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-6 text-slate-900 dark:text-white relative">
            <button
              onClick={() => setMovementModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-base font-extrabold mb-3">Movimento de Caixa (Reforço / Sangria)</h3>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMovementTypeInput('SUPPLY')}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    movementTypeInput === 'SUPPLY'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Reforço (Entrada)
                </button>
                <button
                  type="button"
                  onClick={() => setMovementTypeInput('BLEED')}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    movementTypeInput === 'BLEED'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Sangria (Saída)
                </button>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Montante (AOA)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={movementAmountInput}
                  onChange={(e) => setMovementAmountInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Motivo
                </label>
                <input
                  type="text"
                  placeholder="Ex: Trocos para gaveta / Recolha para cofre"
                  value={movementReasonInput}
                  onChange={(e) => setMovementReasonInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setMovementModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => recordMovementMutation.mutate()}
                  disabled={recordMovementMutation.isPending || !movementAmountInput}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50"
                >
                  Registar Movimento
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Abertura de Sessão POS (gestor) */}
      {posOpenModal && activeRegister && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-6 text-slate-900 dark:text-white relative">
            <button
              onClick={() => {
                setPosOpenModal(false);
                focusScanner();
              }}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-base font-extrabold mb-1">Abrir Sessão POS</h3>
            <p className="text-xs text-slate-500 mb-4">
              Posto: {activeRegister.name} ({activeRegister.code}). Habilita a abertura de caixas pelos operadores.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Observações
                </label>
                <input
                  type="text"
                  placeholder="Opcional..."
                  value={posNotesInput}
                  onChange={(e) => setPosNotesInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => {
                    setPosOpenModal(false);
                    focusScanner();
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => openPosSessionMutation.mutate()}
                  disabled={openPosSessionMutation.isPending}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white dark:text-slate-900 text-white text-xs font-bold disabled:opacity-50"
                >
                  Confirmar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Fecho de Sessão POS (gestor) */}
      {posCloseModal && currentPosSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-6 text-slate-900 dark:text-white relative">
            <button
              onClick={() => {
                setPosCloseModal(false);
                focusScanner();
              }}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-base font-extrabold mb-1">Fechar Sessão POS</h3>
            <p className="text-xs text-slate-500 mb-4">
              Só é possível fechar quando todos os caixas do posto estiverem encerrados.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Observações de Fecho
                </label>
                <input
                  type="text"
                  placeholder="Opcional..."
                  value={posNotesInput}
                  onChange={(e) => setPosNotesInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => {
                    setPosCloseModal(false);
                    focusScanner();
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => closePosSessionMutation.mutate()}
                  disabled={closePosSessionMutation.isPending}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  Encerrar Sessão
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Talão Fiscal Emitido (80mm) */}
      {ticketModalOpen && issuedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-slate-900 relative">
            <button
              onClick={closeTicketModal}
              disabled={bridgeActionBusy}
              className="no-print absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="ticket-80mm font-mono text-xs text-black border border-dashed border-slate-300 p-4 rounded-lg bg-white my-2">
              <div className="text-center mb-3">
                <p className="font-extrabold text-sm uppercase">
                  {activeTenant?.trade_name || activeTenant?.name || 'KUDIBA COMÉRCIO GERAL'}
                </p>
                <p>NIF: {issuedInvoice.issuerNif || activeTenant?.taxId}</p>
                <p className="text-[10px] text-slate-600">
                  {issuedInvoice.issuerAddress || activeTenant?.address_detail}
                </p>
                <p className="font-bold text-xs mt-2 text-emerald-800">
                  FATURA-RECIBO: {issuedInvoice.documentNumber}
                </p>
                <p className="text-[10px]">Data: {new Date(issuedInvoice.issuedAt).toLocaleString()}</p>
              </div>

              <div className="border-t border-dashed border-black my-2" />

              <div className="text-[11px] mb-2">
                <p>Cliente: {issuedInvoice.customerName || 'Consumidor Final'}</p>
                <p>NIF: {issuedInvoice.customerNif || '999999999'}</p>
              </div>

              <div className="border-t border-dashed border-black my-2" />

              <div className="space-y-1 text-[11px]">
                {issuedInvoice.lines?.map((line, idx) => (
                  <div key={idx} className="flex justify-between">
                    <span className="truncate pr-2">
                      {line.quantity}x {line.description}
                    </span>
                    <span>
                      {(Number(line.unitPrice) * Number(line.quantity)).toLocaleString('pt-AO', {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                ))}
              </div>

              <div className="border-t border-dashed border-black my-2" />

              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span>Total Líquido:</span>
                  <span>
                    {Number(issuedInvoice.netTotal).toLocaleString('pt-AO', { minimumFractionDigits: 2 })} Kz
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>IVA Total:</span>
                  <span>
                    {Number(issuedInvoice.taxTotal).toLocaleString('pt-AO', { minimumFractionDigits: 2 })} Kz
                  </span>
                </div>
                <div className="flex justify-between font-extrabold text-sm pt-1 border-t border-dashed border-black">
                  <span>TOTAL AOA:</span>
                  <span>
                    {Number(issuedInvoice.grossTotal).toLocaleString('pt-AO', { minimumFractionDigits: 2 })} Kz
                  </span>
                </div>
                {lastPaymentSummary && (
                  <div className="pt-1.5 border-t border-dashed border-slate-400 text-[11px] space-y-0.5 text-slate-800">
                    <div className="flex justify-between">
                      <span>Meio Pagamento:</span>
                      <span className="font-bold">{lastPaymentSummary.method}</span>
                    </div>
                    {lastPaymentSummary.method === 'NUMERARIO' && (
                      <>
                        <div className="flex justify-between">
                          <span>Valor Entregue:</span>
                          <span>
                            {lastPaymentSummary.tendered.toLocaleString('pt-AO', {
                              minimumFractionDigits: 2,
                            })}{' '}
                            Kz
                          </span>
                        </div>
                        <div className="flex justify-between font-extrabold text-black">
                          <span>Troco Devolvido:</span>
                          <span>
                            {lastPaymentSummary.change.toLocaleString('pt-AO', {
                              minimumFractionDigits: 2,
                            })}{' '}
                            Kz
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="border-t border-dashed border-black my-2" />

              <div className="text-center text-[10px] space-y-0.5">
                <p className="font-bold">Validação: {issuedInvoice.validationChars}-Processado por</p>
                <p>Software Certificado nº FE/528/AGT/2026 Kudiba</p>
                <p className="font-mono text-[9px] text-slate-500 break-all">
                  Hash: {issuedInvoice.hashSha256?.substring(0, 32)}...
                </p>
              </div>
            </div>

            <div className="no-print flex flex-wrap items-center justify-end gap-2 mt-4">
              <button
                onClick={closeTicketModal}
                disabled={bridgeActionBusy}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Fechar
              </button>
              <button
                onClick={handleCopyReprint}
                disabled={!issuedPrintJob || bridgePaired !== true || bridgeActionBusy}
                title="Reimpressão auditada (COPY); não abre a gaveta"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-emerald-700 text-emerald-700 hover:bg-emerald-50 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Cópia Auditada</span>
              </button>
              <button
                onClick={handleOpenDrawer}
                disabled={!issuedPrintJob || bridgePaired !== true || bridgeActionBusy}
                title="Abre a gaveta apenas para o original com saída concluída"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Unlock className="w-4 h-4" />
                <span>Abrir Gaveta</span>
              </button>
              <button
                onClick={handleReprintFiscalReceipt}
                disabled={!issuedPrintJob || bridgePaired !== true || bridgeActionBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Printer className="w-4 h-4" />
                <span>Reimprimir Talão (Cópia Auditada)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Talão de Contingência (POS Offline) */}
      {offlineTicketModalOpen && offlineReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-slate-900 relative">
            <button
              onClick={closeOfflineTicketModal}
              disabled={bridgeActionBusy}
              className="no-print absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="ticket-80mm font-mono text-xs text-black border border-dashed border-slate-300 p-4 rounded-lg bg-white my-2">
              <div className="text-center mb-3">
                <p className="font-extrabold text-sm uppercase">
                  {activeTenant?.trade_name || activeTenant?.name || 'KUDIBA COMÉRCIO GERAL'}
                </p>
                <p>NIF: {activeTenant?.taxId || activeTenant?.nif}</p>
                <p className="font-bold text-xs mt-2 text-amber-700">
                  COMPROVATIVO OFFLINE (NÃO FISCAL): {offlineReceipt.offlineDocumentNumber}
                </p>
                <p className="text-[10px]">
                  Data: {new Date(offlineReceipt.createdAt).toLocaleString()}
                </p>
              </div>

              <div className="border-t border-dashed border-black my-2" />

              <div className="text-[11px] mb-2">
                <p>Cliente: {offlineReceipt.customerName}</p>
                <p>NIF: {offlineReceipt.customerNif || '999999999'}</p>
                <p>Operador: {offlineReceipt.cashierName}</p>
              </div>

              <div className="border-t border-dashed border-black my-2" />

              <div className="space-y-1 text-[11px]">
                {offlineReceipt.lines.map((line, idx) => (
                  <div key={idx} className="flex justify-between">
                    <span className="truncate pr-2">
                      {line.quantity}x {line.description}
                    </span>
                    <span>
                      {(Number(line.unitPrice) * Number(line.quantity)).toLocaleString('pt-AO', {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                ))}
              </div>

              <div className="border-t border-dashed border-black my-2" />

              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span>Total Líquido:</span>
                  <span>{Number(offlineReceipt.netTotal).toLocaleString('pt-AO', { minimumFractionDigits: 2 })} Kz</span>
                </div>
                <div className="flex justify-between">
                  <span>IVA Total:</span>
                  <span>{Number(offlineReceipt.taxTotal).toLocaleString('pt-AO', { minimumFractionDigits: 2 })} Kz</span>
                </div>
                <div className="flex justify-between font-extrabold text-sm pt-1 border-t border-dashed border-black">
                  <span>TOTAL AOA:</span>
                  <span>{Number(offlineReceipt.grossTotal).toLocaleString('pt-AO', { minimumFractionDigits: 2 })} Kz</span>
                </div>
                <div className="pt-1.5 border-t border-dashed border-slate-400 text-[11px] space-y-0.5">
                  <div className="flex justify-between">
                    <span>Meio Pagamento:</span>
                    <span className="font-bold">{offlineReceipt.paymentMethod}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Valor Entregue:</span>
                    <span>{Number(offlineReceipt.amountTendered).toLocaleString('pt-AO', { minimumFractionDigits: 2 })} Kz</span>
                  </div>
                  <div className="flex justify-between font-extrabold">
                    <span>Troco Devolvido:</span>
                    <span>{Number(offlineReceipt.changeDue).toLocaleString('pt-AO', { minimumFractionDigits: 2 })} Kz</span>
                  </div>
                </div>
              </div>

              <div className="border-t border-dashed border-black my-2" />

              <div className="text-center text-[10px] space-y-1">
                <p className="font-bold text-amber-700">COMPROVATIVO PROVISÓRIO — NÃO É DOCUMENTO FISCAL</p>
                <p>O servidor emitirá o documento fiscal após a sincronização. Esta referência local não reserva numeração fiscal.</p>
                <p className="font-mono text-[9px] text-slate-500 break-all">
                  Ref. local: {offlineReceipt.id.substring(0, 18)}...
                </p>
              </div>
            </div>

            <div className="no-print flex items-center justify-end gap-2 mt-4">
              <button
                onClick={closeOfflineTicketModal}
                disabled={bridgeActionBusy}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Fechar
              </button>
              <button
                onClick={handlePrintOfflineReceipt}
                disabled={bridgePaired !== true || bridgeActionBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Comprovativo</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Leitura X */}
      {leituraXText && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 text-slate-900 relative">
            <button
              onClick={closeLeituraXModal}
              disabled={bridgeActionBusy}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-base font-extrabold mb-3">Relatório Fiscal - Leitura X</h3>
            <pre className="p-4 rounded-xl bg-slate-900 text-emerald-400 text-xs font-mono overflow-x-auto whitespace-pre-wrap max-h-96">
              {leituraXText}
            </pre>
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={closeLeituraXModal}
                disabled={bridgeActionBusy}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Fechar
              </button>
              <button
                onClick={handlePrintLeituraX}
                disabled={bridgePaired !== true || bridgeActionBusy}
                className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Imprimir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Fecho Z */}
      {fechoZResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 text-slate-900 relative">
            <button
              onClick={closeFechoZModal}
              disabled={bridgeActionBusy}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-base font-extrabold mb-3 text-amber-700">
              Fecho Z Diário Processado com Sucesso
            </h3>
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2 font-mono">
              <p>
                Fecho Z Nº:{' '}
                {fechoZResult.zReportNumber ||
                  `Z ${new Date().getFullYear()}/${String(fechoZResult.zReportSequence || 1).padStart(6, '0')}`}
              </p>
              <p>Data Fiscal: {fechoZResult.date}</p>
              <p>Terminal / Série: {fechoZResult.posTerminalId || seriesCode}</p>
              <p>
                Documentos Emitidos: {fechoZResult.invoicesCount} Faturas | {fechoZResult.creditNotesCount} NCs
              </p>
              <p>
                Vendas Brutas:{' '}
                {Number(fechoZResult.grossSalesTotal || 0).toLocaleString('pt-AO', {
                  minimumFractionDigits: 2,
                })}{' '}
                Kz
              </p>
              <p>
                Total IVA Liquidado:{' '}
                {Number(fechoZResult.vatTotal || 0).toLocaleString('pt-AO', {
                  minimumFractionDigits: 2,
                })}{' '}
                Kz
              </p>
              <p className="font-bold pt-1 border-t border-amber-300">
                Total Líquido Encerrado:{' '}
                {Number(fechoZResult.finalTotal || 0).toLocaleString('pt-AO', {
                  minimumFractionDigits: 2,
                })}{' '}
                Kz
              </p>
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={handlePrintFechoZ}
                disabled={bridgePaired !== true || bridgeActionBusy}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Imprimir
              </button>
              <button
                onClick={closeFechoZModal}
                disabled={bridgeActionBusy}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-50"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
