import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ShoppingCart,
  ClipboardList,
  FileSpreadsheet,
  PackageCheck,
  Receipt,
  PlusCircle,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Truck,
  X,
  Trash2,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge, StatusType } from '../../components/common/StatusBadge';
import { inventoryApi } from '../../api/inventory';
import {
  PurchaseOrder,
  PurchaseQuote,
  PurchaseRequisition,
  GoodsReceipt,
  purchasesApi,
} from '../../api/purchases';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';

type PurchasesTab = 'requisitions' | 'quotes' | 'orders' | 'receipts' | 'invoices';

function statusMeta(status: string): { type: StatusType; label: string } {
  switch (status) {
    case 'APPROVED':
    case 'SELECTED':
    case 'RECEIVED':
    case 'POSTED':
      return {
        type: 'ok',
        label:
          status === 'APPROVED'
            ? 'Aprovada'
            : status === 'SELECTED'
              ? 'Selecionada'
              : status === 'RECEIVED'
                ? 'Recebida'
                : 'Contabilizada',
      };
    case 'PARTIALLY_RECEIVED':
    case 'SUBMITTED':
    case 'SENT':
    case 'REQUESTED':
    case 'RECEIVED_QUOTE':
      return {
        type: 'acompanhar',
        label:
          status === 'PARTIALLY_RECEIVED'
            ? 'Parcial'
            : status === 'SUBMITTED'
              ? 'Submetida'
              : status === 'SENT'
                ? 'Enviada'
                : 'Pendente',
      };
    case 'CONVERTED':
      return { type: 'ok', label: 'Convertida em OC' };
    case 'DRAFT':
      return { type: 'medio', label: 'Rascunho' };
    case 'REJECTED':
    case 'CANCELLED':
      return { type: 'critico', label: status === 'REJECTED' ? 'Rejeitada' : 'Cancelada' };
    default:
      return { type: 'acompanhar', label: status };
  }
}

interface LineDraft {
  product_id: string;
  description: string;
  quantity: string;
  unit_cost: string;
  tax_rate: string;
  order_item_id?: string;
  batch_number?: string;
  expiry_date?: string;
}

const emptyLine = (): LineDraft => ({
  product_id: '',
  description: '',
  quantity: '1',
  unit_cost: '0',
  tax_rate: '14',
});

export const PurchasesView: React.FC = () => {
  const { activeTenant, user } = useAuthStore();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<PurchasesTab>('orders');

  const [showReqModal, setShowReqModal] = useState(false);
  const [showQuoteModal, setShowQuoteModal] = useState(false);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);

  const [reqForm, setReqForm] = useState({
    department: 'Operações',
    cost_center_ref: '',
    requester_name: user?.full_name || user?.email || 'Gestor de Compras',
    needed_by_date: '',
    notes: '',
    items: [emptyLine()],
  });

  const [quoteForm, setQuoteForm] = useState({
    requisition_id: '',
    supplier_id: '',
    supplier_name: '',
    supplier_nif: '',
    valid_until: '',
    notes: '',
    items: [emptyLine()],
  });

  const [orderForm, setOrderForm] = useState({
    requisition_id: '',
    quote_id: '',
    supplier_id: '',
    supplier_name: '',
    supplier_nif: '',
    warehouse_id: '',
    expected_delivery_date: '',
    notes: '',
    items: [emptyLine()],
  });

  const [receiptForm, setReceiptForm] = useState({
    purchase_order_id: '',
    supplier_id: '',
    supplier_name: '',
    warehouse_id: '',
    supplier_delivery_note: '',
    notes: '',
    items: [emptyLine()],
  });

  const [invoiceForm, setInvoiceForm] = useState({
    supplier_invoice_number: '',
    purchase_order_id: '',
    goods_receipt_id: '',
    supplier_id: '',
    supplier_name: '',
    supplier_nif: '',
    issue_date: new Date().toISOString().slice(0, 10),
    due_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    apply_withholding: false,
    withholding_rate: '6.5',
    expense_account_code: '21.1',
    cost_center_ref: '',
    auto_post: true,
    notes: '',
    items: [emptyLine()],
  });

  const summaryQuery = useQuery({
    queryKey: ['purchases_summary', activeTenant?.id],
    queryFn: purchasesApi.getSummary,
    enabled: Boolean(activeTenant?.id),
  });

  const requisitionsQuery = useQuery({
    queryKey: ['purchases_requisitions', activeTenant?.id],
    queryFn: purchasesApi.listRequisitions,
    enabled: Boolean(activeTenant?.id),
  });

  const quotesQuery = useQuery({
    queryKey: ['purchases_quotes', activeTenant?.id],
    queryFn: purchasesApi.listQuotes,
    enabled: Boolean(activeTenant?.id),
  });

  const ordersQuery = useQuery({
    queryKey: ['purchases_orders', activeTenant?.id],
    queryFn: purchasesApi.listOrders,
    enabled: Boolean(activeTenant?.id),
  });

  const receiptsQuery = useQuery({
    queryKey: ['purchases_receipts', activeTenant?.id],
    queryFn: purchasesApi.listReceipts,
    enabled: Boolean(activeTenant?.id),
  });

  const invoicesQuery = useQuery({
    queryKey: ['purchases_invoices', activeTenant?.id],
    queryFn: purchasesApi.listSupplierInvoices,
    enabled: Boolean(activeTenant?.id),
  });

  const productsQuery = useQuery({
    queryKey: ['inventory_products', activeTenant?.id],
    queryFn: () => inventoryApi.listProducts(),
    enabled: Boolean(activeTenant?.id),
  });

  const warehousesQuery = useQuery({
    queryKey: ['inventory_warehouses', activeTenant?.id],
    queryFn: () => inventoryApi.listWarehouses(),
    enabled: Boolean(activeTenant?.id),
  });

  const entitiesQuery = useQuery({
    queryKey: ['inventory_entities', activeTenant?.id],
    queryFn: () => inventoryApi.listEntities(),
    enabled: Boolean(activeTenant?.id),
  });

  const suppliers = useMemo(
    () =>
      (entitiesQuery.data || []).filter(
        (e) => e.entity_type === 'SUPPLIER' || e.entity_type === 'BOTH'
      ),
    [entitiesQuery.data]
  );

  const products = productsQuery.data || [];
  const warehouses = warehousesQuery.data || [];
  const defaultWarehouseId = warehouses.find((w) => w.is_default)?.id || warehouses[0]?.id || '';

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['purchases_summary'] });
    queryClient.invalidateQueries({ queryKey: ['purchases_requisitions'] });
    queryClient.invalidateQueries({ queryKey: ['purchases_quotes'] });
    queryClient.invalidateQueries({ queryKey: ['purchases_orders'] });
    queryClient.invalidateQueries({ queryKey: ['purchases_receipts'] });
    queryClient.invalidateQueries({ queryKey: ['purchases_invoices'] });
    queryClient.invalidateQueries({ queryKey: ['inventory_all_stock_balances'] });
    queryClient.invalidateQueries({ queryKey: ['pos_stock_balances'] });
    queryClient.invalidateQueries({ queryKey: ['inventory_stock'] });
    queryClient.invalidateQueries({ queryKey: ['inventory_movements'] });
    queryClient.invalidateQueries({ queryKey: ['inventory_products'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard_inventory_summary'] });
    queryClient.invalidateQueries({ queryKey: ['treasury_payables'] });
    queryClient.invalidateQueries({ queryKey: ['fiscal_map_vat_suppliers'] });
    queryClient.invalidateQueries({ queryKey: ['mobile_purchase_reqs'] });
    queryClient.invalidateQueries({ queryKey: ['mobile_purchase_orders'] });
  };

  const createReqMutation = useMutation({
    mutationFn: () =>
      purchasesApi.createRequisition({
        department: reqForm.department,
        cost_center_ref: reqForm.cost_center_ref || null,
        requester_name: reqForm.requester_name,
        needed_by_date: reqForm.needed_by_date || null,
        notes: reqForm.notes || null,
        items: reqForm.items
          .filter((i) => i.description.trim())
          .map((i) => ({
            product_id: i.product_id || null,
            description: i.description,
            quantity: i.quantity || '1',
            estimated_unit_cost: i.unit_cost || '0',
            unit_of_measure: 'UN',
          })),
      }),
    onSuccess: () => {
      invalidateAll();
      setShowReqModal(false);
      setReqForm({
        department: 'Operações',
        cost_center_ref: '',
        requester_name: user?.full_name || user?.email || 'Gestor de Compras',
        needed_by_date: '',
        notes: '',
        items: [emptyLine()],
      });
      toast.success('Requisição interna registada com sucesso.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao criar requisição.'),
  });

  const reqStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      purchasesApi.updateRequisitionStatus(id, status),
    onSuccess: () => {
      invalidateAll();
      toast.success('Estado da requisição atualizado.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao atualizar estado.'),
  });

  const createQuoteMutation = useMutation({
    mutationFn: () =>
      purchasesApi.createQuote({
        requisition_id: quoteForm.requisition_id || null,
        supplier_id: quoteForm.supplier_id || null,
        supplier_name: quoteForm.supplier_name,
        supplier_nif: quoteForm.supplier_nif || null,
        valid_until: quoteForm.valid_until || null,
        notes: quoteForm.notes || null,
        items: quoteForm.items
          .filter((i) => i.description.trim())
          .map((i) => ({
            product_id: i.product_id || null,
            description: i.description,
            quantity: i.quantity || '1',
            unit_price: i.unit_cost || '0',
            tax_rate: i.tax_rate || '14',
          })),
      }),
    onSuccess: () => {
      invalidateAll();
      setShowQuoteModal(false);
      toast.success('Cotação de fornecedor registada.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao registar cotação.'),
  });

  const selectQuoteMutation = useMutation({
    mutationFn: (id: string) => purchasesApi.selectQuote(id),
    onSuccess: () => {
      invalidateAll();
      toast.success('Cotação selecionada como vencedora.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao selecionar cotação.'),
  });

  const createOrderMutation = useMutation({
    mutationFn: () =>
      purchasesApi.createOrder({
        requisition_id: orderForm.requisition_id || null,
        quote_id: orderForm.quote_id || null,
        supplier_id: orderForm.supplier_id || null,
        supplier_name: orderForm.supplier_name,
        supplier_nif: orderForm.supplier_nif || null,
        warehouse_id: orderForm.warehouse_id || defaultWarehouseId || null,
        expected_delivery_date: orderForm.expected_delivery_date || null,
        notes: orderForm.notes || null,
        items: orderForm.items
          .filter((i) => i.description.trim())
          .map((i) => ({
            product_id: i.product_id || null,
            description: i.description,
            quantity_ordered: i.quantity || '1',
            unit_of_measure: 'UN',
            unit_cost: i.unit_cost || '0',
            tax_rate: i.tax_rate || '14',
          })),
      }),
    onSuccess: () => {
      invalidateAll();
      setShowOrderModal(false);
      setActiveTab('orders');
      toast.success('Ordem de Compra emitida com sucesso.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao emitir ordem de compra.'),
  });

  const createReceiptMutation = useMutation({
    mutationFn: () =>
      purchasesApi.createReceipt({
        purchase_order_id: receiptForm.purchase_order_id || null,
        supplier_id: receiptForm.supplier_id || null,
        supplier_name: receiptForm.supplier_name,
        warehouse_id: receiptForm.warehouse_id || defaultWarehouseId,
        supplier_delivery_note: receiptForm.supplier_delivery_note || null,
        notes: receiptForm.notes || null,
        items: receiptForm.items
          .filter((i) => i.description.trim())
          .map((i) => ({
            order_item_id: i.order_item_id || null,
            product_id: i.product_id || null,
            description: i.description,
            quantity_received: i.quantity || '1',
            unit_cost: i.unit_cost || '0',
            batch_number: i.batch_number || null,
            expiry_date: i.expiry_date || null,
          })),
      }),
    onSuccess: () => {
      invalidateAll();
      setShowReceiptModal(false);
      setActiveTab('receipts');
      toast.success('Receção confirmada: stock e custo médio ponderado (CMP) atualizados!');
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || 'Erro ao registar receção de mercadoria.'),
  });

  const createInvoiceMutation = useMutation({
    mutationFn: () =>
      purchasesApi.createSupplierInvoice({
        supplier_invoice_number: invoiceForm.supplier_invoice_number,
        purchase_order_id: invoiceForm.purchase_order_id || null,
        goods_receipt_id: invoiceForm.goods_receipt_id || null,
        supplier_id: invoiceForm.supplier_id || null,
        supplier_name: invoiceForm.supplier_name,
        supplier_nif: invoiceForm.supplier_nif || null,
        issue_date: invoiceForm.issue_date || null,
        due_date: invoiceForm.due_date || null,
        apply_withholding: invoiceForm.apply_withholding,
        withholding_rate: invoiceForm.withholding_rate || '6.5',
        expense_account_code: invoiceForm.expense_account_code || '21.1',
        cost_center_ref: invoiceForm.cost_center_ref || null,
        auto_post: invoiceForm.auto_post,
        notes: invoiceForm.notes || null,
        items: invoiceForm.items
          .filter((i) => i.description.trim())
          .map((i) => ({
            product_id: i.product_id || null,
            description: i.description,
            quantity: i.quantity || '1',
            unit_cost: i.unit_cost || '0',
            tax_rate: i.tax_rate || '14',
          })),
      }),
    onSuccess: () => {
      invalidateAll();
      setShowInvoiceModal(false);
      setActiveTab('invoices');
      toast.success(
        'Fatura de fornecedor registada e integrada com Contas a Pagar (Tesouraria) e Diário CP (Contabilidade)!'
      );
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || 'Erro ao registar fatura de fornecedor.'),
  });

  const postInvoiceMutation = useMutation({
    mutationFn: (id: string) => purchasesApi.postSupplierInvoice(id),
    onSuccess: () => {
      invalidateAll();
      toast.success('Fatura contabilizada e enviada para Contas a Pagar.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao contabilizar fatura.'),
  });

  const openQuoteFromRequisition = (req: PurchaseRequisition) => {
    setQuoteForm({
      requisition_id: req.id,
      supplier_id: '',
      supplier_name: '',
      supplier_nif: '',
      valid_until: '',
      notes: `Cotação ref. ${req.requisition_number}`,
      items: req.items.map((i) => ({
        product_id: i.product_id || '',
        description: i.description,
        quantity: String(i.quantity),
        unit_cost: String(i.estimated_unit_cost || '0'),
        tax_rate: '14',
      })),
    });
    setShowQuoteModal(true);
  };

  const openOrderFromRequisition = (req: PurchaseRequisition) => {
    setOrderForm({
      requisition_id: req.id,
      quote_id: '',
      supplier_id: '',
      supplier_name: '',
      supplier_nif: '',
      warehouse_id: defaultWarehouseId,
      expected_delivery_date: req.needed_by_date || '',
      notes: `Convertida de ${req.requisition_number}`,
      items: req.items.map((i) => ({
        product_id: i.product_id || '',
        description: i.description,
        quantity: String(i.quantity),
        unit_cost: String(i.estimated_unit_cost || '0'),
        tax_rate: '14',
      })),
    });
    setShowOrderModal(true);
  };

  const openOrderFromQuote = (quote: PurchaseQuote) => {
    setOrderForm({
      requisition_id: quote.requisition_id || '',
      quote_id: quote.id,
      supplier_id: quote.supplier_id || '',
      supplier_name: quote.supplier_name,
      supplier_nif: quote.supplier_nif || '',
      warehouse_id: defaultWarehouseId,
      expected_delivery_date: '',
      notes: `Baseada na cotação ${quote.quote_number}`,
      items: quote.items.map((i) => ({
        product_id: i.product_id || '',
        description: i.description,
        quantity: String(i.quantity),
        unit_cost: String(i.unit_price),
        tax_rate: String(i.tax_rate),
      })),
    });
    setShowOrderModal(true);
  };

  const openReceiptFromOrder = (order: PurchaseOrder) => {
    const remainingItems = order.items
      .map((i) => {
        const remaining = Number(i.quantity_ordered) - Number(i.quantity_received);
        return { item: i, remaining };
      })
      .filter((x) => x.remaining > 0);

    setReceiptForm({
      purchase_order_id: order.id,
      supplier_id: order.supplier_id || '',
      supplier_name: order.supplier_name,
      warehouse_id: order.warehouse_id || defaultWarehouseId,
      supplier_delivery_note: '',
      notes: `Receção da OC ${order.order_number}`,
      items: (remainingItems.length > 0
        ? remainingItems.map((x) => x.item)
        : order.items
      ).map((i) => ({
        order_item_id: i.id,
        product_id: i.product_id || '',
        description: i.description,
        quantity: String(
          Math.max(1, Number(i.quantity_ordered) - Number(i.quantity_received))
        ),
        unit_cost: String(i.unit_cost),
        tax_rate: String(i.tax_rate),
        batch_number: '',
        expiry_date: '',
      })),
    });
    setShowReceiptModal(true);
  };

  const openInvoiceFromReceipt = (receipt: GoodsReceipt) => {
    const linkedOrder = (ordersQuery.data || []).find((o) => o.id === receipt.purchase_order_id);
    setInvoiceForm({
      supplier_invoice_number: '',
      purchase_order_id: receipt.purchase_order_id || '',
      goods_receipt_id: receipt.id,
      supplier_id: receipt.supplier_id || '',
      supplier_name: receipt.supplier_name,
      supplier_nif: linkedOrder?.supplier_nif || '',
      issue_date: new Date().toISOString().slice(0, 10),
      due_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      apply_withholding: false,
      withholding_rate: '6.5',
      expense_account_code: '21.1',
      cost_center_ref: '',
      auto_post: true,
      notes: `Fatura referente à receção ${receipt.receipt_number}`,
      items: receipt.items.map((i) => ({
        product_id: i.product_id || '',
        description: i.description,
        quantity: String(i.quantity_received),
        unit_cost: String(i.unit_cost),
        tax_rate: '14',
      })),
    });
    setShowInvoiceModal(true);
  };

  const bindSupplierSelect = (
    supplierId: string,
    updater: (id: string, name: string, nif: string) => void
  ) => {
    const found = suppliers.find((s) => s.id === supplierId);
    if (found) {
      updater(found.id, found.name, found.tax_id);
    } else {
      updater('', '', '');
    }
  };

  const renderLinesEditor = (
    items: LineDraft[],
    setItems: (next: LineDraft[]) => void,
    options?: { showTax?: boolean; showBatch?: boolean }
  ) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
          Artigos / Linhas
        </span>
        <button
          type="button"
          onClick={() => setItems([...items, emptyLine()])}
          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
        >
          <PlusCircle className="w-3.5 h-3.5" />
          Adicionar Linha
        </button>
      </div>
      {items.map((line, idx) => (
        <div
          key={idx}
          className="grid grid-cols-12 gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40"
        >
          <div className="col-span-12 sm:col-span-4">
            <select
              value={line.product_id}
              onChange={(e) => {
                const pid = e.target.value;
                const prod = products.find((p) => p.id === pid);
                const next = [...items];
                next[idx] = {
                  ...line,
                  product_id: pid,
                  description: prod ? prod.name : line.description,
                  unit_cost: prod
                    ? String(prod.current_cmp || prod.cost_price || line.unit_cost)
                    : line.unit_cost,
                };
                setItems(next);
              }}
              className="input-field text-xs py-1.5"
            >
              <option value="">Artigo avulso / selecionar...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-12 sm:col-span-3">
            <input
              type="text"
              placeholder="Descrição *"
              value={line.description}
              onChange={(e) => {
                const next = [...items];
                next[idx] = { ...line, description: e.target.value };
                setItems(next);
              }}
              className="input-field text-xs py-1.5"
              required
            />
          </div>
          <div className="col-span-4 sm:col-span-2">
            <input
              type="number"
              step="0.01"
              min="0.01"
              placeholder="Qtd"
              value={line.quantity}
              onChange={(e) => {
                const next = [...items];
                next[idx] = { ...line, quantity: e.target.value };
                setItems(next);
              }}
              className="input-field text-xs py-1.5 font-mono"
              required
            />
          </div>
          <div className={options?.showTax ? 'col-span-4 sm:col-span-2' : 'col-span-6 sm:col-span-2'}>
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="Custo Un."
              value={line.unit_cost}
              onChange={(e) => {
                const next = [...items];
                next[idx] = { ...line, unit_cost: e.target.value };
                setItems(next);
              }}
              className="input-field text-xs py-1.5 font-mono"
              required
            />
          </div>
          <div className="col-span-2 sm:col-span-1 flex items-center justify-end gap-1">
            {options?.showTax && (
              <input
                type="number"
                step="1"
                min="0"
                max="100"
                title="IVA %"
                value={line.tax_rate}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = { ...line, tax_rate: e.target.value };
                  setItems(next);
                }}
                className="input-field text-xs py-1.5 font-mono px-1.5 text-center"
              />
            )}
            {items.length > 1 && (
              <button
                type="button"
                onClick={() => setItems(items.filter((_, i) => i !== idx))}
                className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {options?.showBatch && (
            <>
              <div className="col-span-6">
                <input
                  type="text"
                  placeholder="N.º Lote (opcional)"
                  value={line.batch_number || ''}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...line, batch_number: e.target.value };
                    setItems(next);
                  }}
                  className="input-field text-xs py-1.5 font-mono"
                />
              </div>
              <div className="col-span-6">
                <input
                  type="date"
                  value={line.expiry_date || ''}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...line, expiry_date: e.target.value };
                    setItems(next);
                  }}
                  className="input-field text-xs py-1.5 font-mono"
                />
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );

  const summary = summaryQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <ShoppingCart className="w-6 h-6 text-emerald-600 shrink-0" />
            Compras &amp; Aprovisionamento
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Requisições → Cotações → Ordens de Compra → Receção em Stock (CMP) → Fatura de Fornecedor (Contas a Pagar &amp; Diário CP)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'requisitions' && (
            <button type="button" onClick={() => setShowReqModal(true)} className="btn-primary text-xs">
              <PlusCircle className="w-4 h-4" />
              Nova Requisição
            </button>
          )}
          {activeTab === 'quotes' && (
            <button type="button" onClick={() => setShowQuoteModal(true)} className="btn-primary text-xs">
              <PlusCircle className="w-4 h-4" />
              Registar Cotação
            </button>
          )}
          {activeTab === 'orders' && (
            <button
              type="button"
              onClick={() => {
                setOrderForm((f) => ({ ...f, warehouse_id: f.warehouse_id || defaultWarehouseId }));
                setShowOrderModal(true);
              }}
              className="btn-primary text-xs"
            >
              <PlusCircle className="w-4 h-4" />
              Nova Ordem de Compra
            </button>
          )}
          {activeTab === 'receipts' && (
            <button
              type="button"
              onClick={() => {
                setReceiptForm((f) => ({ ...f, warehouse_id: f.warehouse_id || defaultWarehouseId }));
                setShowReceiptModal(true);
              }}
              className="btn-primary text-xs"
            >
              <PackageCheck className="w-4 h-4" />
              Nova Receção (Guia de Entrada)
            </button>
          )}
          {activeTab === 'invoices' && (
            <button type="button" onClick={() => setShowInvoiceModal(true)} className="btn-primary text-xs">
              <Receipt className="w-4 h-4" />
              Registar Fatura de Fornecedor
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <GlassCard className="p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Requisições / Cotações</span>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
            {summary?.pending_requisitions ?? 0}{' '}
            <span className="text-sm font-medium text-slate-400">
              / {summary?.open_quotes ?? 0} cot.
            </span>
          </div>
          <span className="text-xs text-slate-400">Em circuito de aprovação</span>
        </GlassCard>

        <GlassCard className="p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Ordens de Compra</span>
          <div className="mt-2 text-xl font-extrabold text-emerald-700 dark:text-emerald-400">
            <KzAmount value={summary?.total_orders_amount ?? 0} />
          </div>
          <span className="text-xs text-slate-400">{summary?.active_orders ?? 0} encomenda(s) ativa(s)</span>
        </GlassCard>

        <GlassCard className="p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Guias de Entrada</span>
          <div className="mt-2 text-2xl font-extrabold text-blue-600 dark:text-blue-400">
            {summary?.receipts_count ?? 0}
          </div>
          <span className="text-xs text-slate-400">Receções com atualização CMP</span>
        </GlassCard>

        <GlassCard className="p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Faturas Contabilizadas</span>
          <div className="mt-2 text-xl font-extrabold text-slate-900 dark:text-white">
            <KzAmount value={summary?.total_invoiced_amount ?? 0} />
          </div>
          <span className="text-xs text-slate-400">
            {summary?.posted_invoices_count ?? 0} fatura(s) em Tesouraria &amp; PGC
          </span>
        </GlassCard>
      </div>

      <div className="border-b border-slate-200 dark:border-slate-800">
        <nav className="flex space-x-2 overflow-x-auto no-scrollbar">
          {(
            [
              ['requisitions', '1. Requisições', ClipboardList, requisitionsQuery.data?.length ?? 0],
              ['quotes', '2. Cotações', FileSpreadsheet, quotesQuery.data?.length ?? 0],
              ['orders', '3. Ordens de Compra', ShoppingCart, ordersQuery.data?.length ?? 0],
              ['receipts', '4. Receções / Entrada', Truck, receiptsQuery.data?.length ?? 0],
              ['invoices', '5. Faturas Fornecedor', Receipt, invoicesQuery.data?.length ?? 0],
            ] as const
          ).map(([key, label, Icon, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors ${
                activeTab === key
                  ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>
                {label} ({count})
              </span>
            </button>
          ))}
        </nav>
      </div>

      {activeTab === 'requisitions' && (
        <GlassCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">N.º Requisição</th>
                  <th className="px-4 py-3">Departamento / Requisitante</th>
                  <th className="px-4 py-3">Centro Custo</th>
                  <th className="px-4 py-3">Linhas</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(requisitionsQuery.data || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      Nenhuma requisição interna registada.
                    </td>
                  </tr>
                ) : (
                  (requisitionsQuery.data || []).map((req) => {
                    const meta = statusMeta(req.status);
                    return (
                      <tr key={req.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                          {req.requisition_number}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{req.department}</div>
                          <div className="text-[11px] text-slate-500">{req.requester_name}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">
                          {req.cost_center_ref || '—'}
                        </td>
                        <td className="px-4 py-3">{req.items.length} artigo(s)</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={meta.type} label={meta.label} size="small" />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {req.status === 'SUBMITTED' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => reqStatusMutation.mutate({ id: req.id, status: 'APPROVED' })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-semibold"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Aprovar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => reqStatusMutation.mutate({ id: req.id, status: 'REJECTED' })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  Rejeitar
                                </button>
                              </>
                            )}
                            {(req.status === 'APPROVED' || req.status === 'SUBMITTED') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openQuoteFromRequisition(req)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold"
                                >
                                  Cotar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openOrderFromRequisition(req)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 font-semibold"
                                >
                                  Gerar OC
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {activeTab === 'quotes' && (
        <GlassCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">N.º Cotação</th>
                  <th className="px-4 py-3">Fornecedor</th>
                  <th className="px-4 py-3">Validade</th>
                  <th className="px-4 py-3 text-right">Total c/ IVA</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(quotesQuery.data || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      Nenhuma cotação de fornecedor registada.
                    </td>
                  </tr>
                ) : (
                  (quotesQuery.data || []).map((q) => {
                    const meta = statusMeta(q.status);
                    return (
                      <tr key={q.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                          {q.quote_number}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{q.supplier_name}</div>
                          {q.supplier_nif && <div className="text-[11px] font-mono text-slate-500">{q.supplier_nif}</div>}
                        </td>
                        <td className="px-4 py-3 font-mono">{q.valid_until || '—'}</td>
                        <td className="px-4 py-3 text-right font-bold">
                          <KzAmount value={q.total_amount} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={meta.type} label={meta.label} size="small" />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {q.status !== 'SELECTED' && (
                              <button
                                type="button"
                                onClick={() => selectQuoteMutation.mutate(q.id)}
                                className="px-2.5 py-1 rounded-lg border border-emerald-300 text-emerald-700 hover:bg-emerald-50 font-semibold"
                              >
                                Selecionar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openOrderFromQuote(q)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 font-semibold"
                            >
                              Gerar OC
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {activeTab === 'orders' && (
        <GlassCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Ordem Compra</th>
                  <th className="px-4 py-3">Fornecedor</th>
                  <th className="px-4 py-3">Data / Prev. Entrega</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(ordersQuery.data || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      Nenhuma ordem de compra emitida.
                    </td>
                  </tr>
                ) : (
                  (ordersQuery.data || []).map((o) => {
                    const meta = statusMeta(o.status);
                    return (
                      <tr key={o.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                          {o.order_number}
                          <span className="block text-[10px] font-sans font-normal text-slate-400">
                            {o.items.length} artigo(s)
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{o.supplier_name}</div>
                          {o.supplier_nif && <div className="text-[11px] font-mono text-slate-500">{o.supplier_nif}</div>}
                        </td>
                        <td className="px-4 py-3 font-mono">
                          {o.order_date}
                          {o.expected_delivery_date && (
                            <span className="block text-[10px] text-slate-400">
                              Prev.: {o.expected_delivery_date}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-bold">
                          <KzAmount value={o.total_amount} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={meta.type} label={meta.label} size="small" />
                        </td>
                        <td className="px-4 py-3 text-right">
                          {o.status !== 'RECEIVED' && o.status !== 'CANCELLED' && (
                            <button
                              type="button"
                              onClick={() => openReceiptFromOrder(o)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 font-semibold"
                            >
                              <PackageCheck className="w-3.5 h-3.5" />
                              Receber Stock
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {activeTab === 'receipts' && (
        <GlassCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Guia Entrada</th>
                  <th className="px-4 py-3">Fornecedor / Guia Forn.</th>
                  <th className="px-4 py-3">Data</th>
                  <th className="px-4 py-3 text-right">Custo Total Entrada</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(receiptsQuery.data || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      Nenhuma receção de mercadoria registada.
                    </td>
                  </tr>
                ) : (
                  (receiptsQuery.data || []).map((rec) => {
                    const meta = statusMeta(rec.status);
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                          {rec.receipt_number}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{rec.supplier_name}</div>
                          {rec.supplier_delivery_note && (
                            <div className="text-[11px] font-mono text-slate-500">
                              Guia: {rec.supplier_delivery_note}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono">{rec.received_date}</td>
                        <td className="px-4 py-3 text-right font-bold">
                          <KzAmount value={rec.total_cost} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={meta.type} label={meta.label} size="small" />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openInvoiceFromReceipt(rec)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 font-semibold"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            Registar Fatura
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {activeTab === 'invoices' && (
        <GlassCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Ref. Interna / V/Fatura</th>
                  <th className="px-4 py-3">Fornecedor</th>
                  <th className="px-4 py-3">Emissão / Venc.</th>
                  <th className="px-4 py-3 text-right">IVA Dedutível</th>
                  <th className="px-4 py-3 text-right">Retenção</th>
                  <th className="px-4 py-3 text-right">Líquido a Pagar</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(invoicesQuery.data || []).length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                      Nenhuma fatura de fornecedor registada.
                    </td>
                  </tr>
                ) : (
                  (invoicesQuery.data || []).map((inv) => {
                    const meta = statusMeta(inv.status);
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono">
                          <div className="font-bold text-slate-900 dark:text-white">{inv.internal_number}</div>
                          <div className="text-[11px] text-slate-500">{inv.supplier_invoice_number}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{inv.supplier_name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            Conta PGC {inv.expense_account_code}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono">
                          {inv.issue_date}
                          <span className="block text-[10px] text-slate-400">Venc.: {inv.due_date}</span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <KzAmount value={inv.vat_deductible} />
                        </td>
                        <td className="px-4 py-3 text-right text-amber-700 dark:text-amber-400">
                          <KzAmount value={inv.withholding_amount} />
                        </td>
                        <td className="px-4 py-3 text-right font-bold">
                          <KzAmount value={inv.net_payable} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={meta.type} label={meta.label} size="small" />
                        </td>
                        <td className="px-4 py-3 text-right">
                          {inv.status === 'DRAFT' && (
                            <button
                              type="button"
                              onClick={() => postInvoiceMutation.mutate(inv.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 font-semibold"
                            >
                              Contabilizar
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {showReqModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Nova Requisição Interna de Compra
              </h3>
              <button type="button" onClick={() => setShowReqModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createReqMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Departamento</label>
                  <input
                    type="text"
                    value={reqForm.department}
                    onChange={(e) => setReqForm({ ...reqForm, department: e.target.value })}
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Requisitante *</label>
                  <input
                    type="text"
                    value={reqForm.requester_name}
                    onChange={(e) => setReqForm({ ...reqForm, requester_name: e.target.value })}
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Data Necessária</label>
                  <input
                    type="date"
                    value={reqForm.needed_by_date}
                    onChange={(e) => setReqForm({ ...reqForm, needed_by_date: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>
              {renderLinesEditor(reqForm.items, (items) => setReqForm({ ...reqForm, items }))}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowReqModal(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={createReqMutation.isPending} className="btn-primary text-xs">
                  {createReqMutation.isPending ? 'A guardar...' : 'Submeter Requisição'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showQuoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Registar Cotação de Fornecedor
              </h3>
              <button type="button" onClick={() => setShowQuoteModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createQuoteMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Fornecedor Cadastrado</label>
                  <select
                    value={quoteForm.supplier_id}
                    onChange={(e) =>
                      bindSupplierSelect(e.target.value, (id, name, nif) =>
                        setQuoteForm({ ...quoteForm, supplier_id: id, supplier_name: name, supplier_nif: nif })
                      )
                    }
                    className="input-field"
                  >
                    <option value="">Selecionar fornecedor...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.tax_id})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Nome do Fornecedor *</label>
                  <input
                    type="text"
                    value={quoteForm.supplier_name}
                    onChange={(e) => setQuoteForm({ ...quoteForm, supplier_name: e.target.value })}
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Válida até</label>
                  <input
                    type="date"
                    value={quoteForm.valid_until}
                    onChange={(e) => setQuoteForm({ ...quoteForm, valid_until: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>
              {renderLinesEditor(quoteForm.items, (items) => setQuoteForm({ ...quoteForm, items }), {
                showTax: true,
              })}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowQuoteModal(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={createQuoteMutation.isPending} className="btn-primary text-xs">
                  {createQuoteMutation.isPending ? 'A guardar...' : 'Guardar Cotação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showOrderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Emitir Ordem de Compra (Encomenda a Fornecedor)
              </h3>
              <button type="button" onClick={() => setShowOrderModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createOrderMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Fornecedor</label>
                  <select
                    value={orderForm.supplier_id}
                    onChange={(e) =>
                      bindSupplierSelect(e.target.value, (id, name, nif) =>
                        setOrderForm({ ...orderForm, supplier_id: id, supplier_name: name, supplier_nif: nif })
                      )
                    }
                    className="input-field"
                  >
                    <option value="">Selecionar fornecedor...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.tax_id})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Nome do Fornecedor *</label>
                  <input
                    type="text"
                    value={orderForm.supplier_name}
                    onChange={(e) => setOrderForm({ ...orderForm, supplier_name: e.target.value })}
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Armazém de Destino</label>
                  <select
                    value={orderForm.warehouse_id || defaultWarehouseId}
                    onChange={(e) => setOrderForm({ ...orderForm, warehouse_id: e.target.value })}
                    className="input-field"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {renderLinesEditor(orderForm.items, (items) => setOrderForm({ ...orderForm, items }), {
                showTax: true,
              })}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowOrderModal(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={createOrderMutation.isPending} className="btn-primary text-xs">
                  {createOrderMutation.isPending ? 'A emitir...' : 'Emitir Ordem de Compra'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showReceiptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Receção de Mercadoria / Guia de Entrada (Atualiza Stock &amp; CMP)
              </h3>
              <button type="button" onClick={() => setShowReceiptModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createReceiptMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Fornecedor *</label>
                  <input
                    type="text"
                    value={receiptForm.supplier_name}
                    onChange={(e) => setReceiptForm({ ...receiptForm, supplier_name: e.target.value })}
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Armazém de Entrada *</label>
                  <select
                    value={receiptForm.warehouse_id || defaultWarehouseId}
                    onChange={(e) => setReceiptForm({ ...receiptForm, warehouse_id: e.target.value })}
                    className="input-field"
                    required
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Guia Remessa Fornecedor</label>
                  <input
                    type="text"
                    placeholder="Ex: GR-2026/019"
                    value={receiptForm.supplier_delivery_note}
                    onChange={(e) =>
                      setReceiptForm({ ...receiptForm, supplier_delivery_note: e.target.value })
                    }
                    className="input-field font-mono"
                  />
                </div>
              </div>
              {renderLinesEditor(receiptForm.items, (items) => setReceiptForm({ ...receiptForm, items }), {
                showBatch: true,
              })}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowReceiptModal(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={createReceiptMutation.isPending} className="btn-primary text-xs">
                  {createReceiptMutation.isPending ? 'A dar entrada...' : 'Confirmar Entrada em Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showInvoiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Registar Fatura de Fornecedor (V/Fatura → Tesouraria &amp; Contabilidade)
              </h3>
              <button type="button" onClick={() => setShowInvoiceModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createInvoiceMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">N.º Fatura do Fornecedor *</label>
                  <input
                    type="text"
                    placeholder="Ex: FT 2026/00412"
                    value={invoiceForm.supplier_invoice_number}
                    onChange={(e) =>
                      setInvoiceForm({ ...invoiceForm, supplier_invoice_number: e.target.value })
                    }
                    className="input-field font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Fornecedor *</label>
                  <input
                    type="text"
                    value={invoiceForm.supplier_name}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, supplier_name: e.target.value })}
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Conta PGC (Compras / FSE)</label>
                  <select
                    value={invoiceForm.expense_account_code}
                    onChange={(e) =>
                      setInvoiceForm({ ...invoiceForm, expense_account_code: e.target.value })
                    }
                    className="input-field font-mono"
                  >
                    <option value="21.1">21.1 — Compras de Mercadorias</option>
                    <option value="21.2">21.2 — Matérias-Primas e Subsidiárias</option>
                    <option value="75.2">75.2 — Fornecimentos e Serviços de Terceiros (FSE)</option>
                    <option value="11.5">11.5 — Equipamento Administrativo (CAPEX)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Data Emissão</label>
                  <input
                    type="date"
                    value={invoiceForm.issue_date}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, issue_date: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Data Vencimento</label>
                  <input
                    type="date"
                    value={invoiceForm.due_date}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, due_date: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={invoiceForm.apply_withholding}
                      onChange={(e) =>
                        setInvoiceForm({ ...invoiceForm, apply_withholding: e.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    Aplicar Retenção na Fonte (6,5%)
                  </label>
                </div>
              </div>
              {renderLinesEditor(invoiceForm.items, (items) => setInvoiceForm({ ...invoiceForm, items }), {
                showTax: true,
              })}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowInvoiceModal(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={createInvoiceMutation.isPending} className="btn-primary text-xs">
                  {createInvoiceMutation.isPending
                    ? 'A contabilizar...'
                    : 'Registar & Integrar em Tesouraria/PGC'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
