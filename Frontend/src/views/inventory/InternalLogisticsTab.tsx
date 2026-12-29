import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FileText,
  PlusCircle,
  CheckCircle2,
  XCircle,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Product, Warehouse, CommercialEntity } from '../../api/inventory';
import {
  InternalLogisticsDocType,
  InternalLogisticsDocument,
  purchasesApi,
} from '../../api/purchases';
import { toast } from '../../stores/toastStore';

const DOC_TYPE_LABELS: Record<InternalLogisticsDocType, string> = {
  DELIVERY_NOTE: 'Guia de Remessa / Transporte (GR)',
  WAREHOUSE_TRANSFER: 'Transferência entre Armazéns (TR)',
  INTERNAL_CONSUMPTION: 'Requisição de Consumo Interno (CI)',
  CONSIGNMENT: 'Guia de Consignação (GC)',
  CONSIGNMENT_RETURN: 'Devolução de Consignação (DC)',
  SUPPLIER_RETURN: 'Devolução a Fornecedor (DF)',
};

interface InternalLogisticsTabProps {
  tenantId?: string;
  products: Product[];
  warehouses: Warehouse[];
  entities: CommercialEntity[];
}

export const InternalLogisticsTab: React.FC<InternalLogisticsTabProps> = ({
  tenantId,
  products,
  warehouses,
  entities,
}) => {
  const queryClient = useQueryClient();
  const [filterType, setFilterType] = useState<string>('ALL');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [printDoc, setPrintDoc] = useState<InternalLogisticsDocument | null>(null);

  const defaultWh = warehouses.find((w) => w.is_default)?.id || warehouses[0]?.id || '';
  const [form, setForm] = useState({
    doc_type: 'INTERNAL_CONSUMPTION' as InternalLogisticsDocType,
    document_date: new Date().toISOString().slice(0, 10),
    source_warehouse_id: defaultWh,
    destination_warehouse_id: warehouses[1]?.id || '',
    entity_id: '',
    entity_name: '',
    cost_center_ref: '',
    department: 'Operações',
    vehicle_plate: '',
    driver_name: '',
    loading_address: '',
    unloading_address: '',
    notes: '',
    auto_post: true,
    items: [{ product_id: products[0]?.id || '', quantity: '1', batch_number: '' }],
  });

  const docsQuery = useQuery({
    queryKey: ['inventory_logistics_docs', tenantId, filterType],
    queryFn: () => purchasesApi.listLogisticsDocuments(filterType),
    enabled: Boolean(tenantId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['inventory_logistics_docs'] });
    queryClient.invalidateQueries({ queryKey: ['inventory_all_stock_balances'] });
    queryClient.invalidateQueries({ queryKey: ['pos_stock_balances'] });
    queryClient.invalidateQueries({ queryKey: ['inventory_stock'] });
    queryClient.invalidateQueries({ queryKey: ['inventory_movements'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard_inventory_summary'] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      purchasesApi.createLogisticsDocument({
        doc_type: form.doc_type,
        document_date: form.document_date || null,
        source_warehouse_id: form.source_warehouse_id || defaultWh || null,
        destination_warehouse_id: form.destination_warehouse_id || null,
        entity_id: form.entity_id || null,
        entity_name: form.entity_name || null,
        cost_center_ref: form.cost_center_ref || null,
        department: form.department || null,
        vehicle_plate: form.vehicle_plate || null,
        driver_name: form.driver_name || null,
        loading_address: form.loading_address || null,
        unloading_address: form.unloading_address || null,
        notes: form.notes || null,
        auto_post: form.auto_post,
        items: form.items
          .filter((i) => i.product_id)
          .map((i) => ({
            product_id: i.product_id,
            quantity: i.quantity || '1',
            batch_number: i.batch_number || null,
          })),
      }),
    onSuccess: (doc) => {
      invalidate();
      setShowCreateModal(false);
      toast.success(
        doc.status === 'POSTED'
          ? `Documento ${doc.document_number} emitido e stock movimentado!`
          : `Rascunho ${doc.document_number} guardado.`
      );
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || 'Erro ao emitir documento interno.'),
  });

  const postMutation = useMutation({
    mutationFn: (id: string) => purchasesApi.postLogisticsDocument(id),
    onSuccess: (doc) => {
      invalidate();
      toast.success(`Documento ${doc.document_number} confirmado e stock atualizado!`);
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || 'Erro ao confirmar documento.'),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => purchasesApi.cancelLogisticsDocument(id),
    onSuccess: () => {
      invalidate();
      toast.success('Documento cancelado.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Erro ao cancelar documento.'),
  });

  const warehouseName = (id?: string | null) =>
    warehouses.find((w) => w.id === id)?.name || '—';

  const handlePrint = (doc: InternalLogisticsDocument) => {
    setPrintDoc(doc);
    setTimeout(() => window.print(), 150);
  };

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="input-field w-auto text-xs py-2"
          >
            <option value="ALL">Todos os Documentos Internos</option>
            {Object.entries(DOC_TYPE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setForm((prev) => ({
              ...prev,
              source_warehouse_id: prev.source_warehouse_id || defaultWh,
              items: [{ product_id: products[0]?.id || '', quantity: '1', batch_number: '' }],
            }));
            setShowCreateModal(true);
          }}
          className="btn-primary text-xs"
        >
          <PlusCircle className="w-4 h-4" />
          Emitir Documento Interno
        </button>
      </div>

      <GlassCard className="no-print overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3">N.º Documento</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Origem → Destino / Entidade</th>
                <th className="px-4 py-3">Data</th>
                <th className="px-4 py-3 text-right">Custo (CMP)</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(docsQuery.data || []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Nenhum documento interno registado (Guias de Remessa, Transferências, Consumo Interno ou Consignação).
                  </td>
                </tr>
              ) : (
                (docsQuery.data || []).map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                      {doc.document_number}
                      <span className="block text-[10px] font-sans font-normal text-slate-400">
                        {doc.items.length} artigo(s)
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-200">
                      {DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type}
                    </td>
                    <td className="px-4 py-3">
                      <div>
                        {warehouseName(doc.source_warehouse_id)}
                        {doc.destination_warehouse_id
                          ? ` → ${warehouseName(doc.destination_warehouse_id)}`
                          : doc.entity_name
                            ? ` → ${doc.entity_name}`
                            : doc.department
                              ? ` → ${doc.department}`
                              : ''}
                      </div>
                      {(doc.cost_center_ref || doc.vehicle_plate) && (
                        <div className="text-[11px] font-mono text-slate-500">
                          {doc.cost_center_ref ? `CC: ${doc.cost_center_ref} ` : ''}
                          {doc.vehicle_plate ? `Matrícula: ${doc.vehicle_plate}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono">{doc.document_date}</td>
                    <td className="px-4 py-3 text-right font-bold">
                      <KzAmount value={doc.total_cost} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        status={
                          doc.status === 'POSTED'
                            ? 'ok'
                            : doc.status === 'CANCELLED'
                              ? 'critico'
                              : 'medio'
                        }
                        label={
                          doc.status === 'POSTED'
                            ? 'Confirmado'
                            : doc.status === 'CANCELLED'
                              ? 'Cancelado'
                              : 'Rascunho'
                        }
                        size="small"
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {doc.status === 'DRAFT' && (
                          <>
                            <button
                              type="button"
                              onClick={() => postMutation.mutate(doc.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 font-semibold"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => cancelMutation.mutate(doc.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handlePrint(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Imprimir
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {printDoc && (
        <div className="hidden print-only invoice-a4 p-6 text-slate-900 bg-white">
          <div className="flex justify-between border-b border-slate-300 pb-4 mb-4">
            <div>
              <h1 className="text-xl font-extrabold">{DOC_TYPE_LABELS[printDoc.doc_type]}</h1>
              <p className="text-xs font-mono mt-1">Documento N.º {printDoc.document_number}</p>
            </div>
            <div className="text-right text-xs">
              <p>Data: {printDoc.document_date}</p>
              <p>Estado: {printDoc.status}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 text-xs mb-4">
            <div>
              <strong>Armazém Origem:</strong> {warehouseName(printDoc.source_warehouse_id)}
            </div>
            <div>
              <strong>Destino / Entidade:</strong>{' '}
              {printDoc.destination_warehouse_id
                ? warehouseName(printDoc.destination_warehouse_id)
                : printDoc.entity_name || printDoc.department || '—'}
            </div>
            {printDoc.vehicle_plate && (
              <div>
                <strong>Viatura / Motorista:</strong> {printDoc.vehicle_plate}{' '}
                {printDoc.driver_name ? `(${printDoc.driver_name})` : ''}
              </div>
            )}
            {printDoc.cost_center_ref && (
              <div>
                <strong>Centro de Custo:</strong> {printDoc.cost_center_ref}
              </div>
            )}
          </div>
          <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse border border-slate-300 mb-6">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 p-2 text-left">Artigo</th>
                <th className="border border-slate-300 p-2 text-right">Qtd</th>
                <th className="border border-slate-300 p-2 text-right">Custo Un. (CMP)</th>
                <th className="border border-slate-300 p-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {printDoc.items.map((item) => (
                <tr key={item.id}>
                  <td className="border border-slate-300 p-2">{item.description}</td>
                  <td className="border border-slate-300 p-2 text-right">{item.quantity}</td>
                  <td className="border border-slate-300 p-2 text-right">{item.unit_cost} Kz</td>
                  <td className="border border-slate-300 p-2 text-right">{item.line_total} Kz</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <div className="grid grid-cols-2 gap-12 pt-10 text-xs text-center">
            <div className="border-t border-slate-400 pt-2">Entregue por (Armazém)</div>
            <div className="border-t border-slate-400 pt-2">Recebido por (Destino / Transportador)</div>
          </div>
        </div>
      )}

      {showCreateModal && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-600" />
                Emitir Documento Interno / Logístico
              </h3>
              <button type="button" onClick={() => setShowCreateModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Tipo de Documento *
                  </label>
                  <select
                    value={form.doc_type}
                    onChange={(e) =>
                      setForm({ ...form, doc_type: e.target.value as InternalLogisticsDocType })
                    }
                    className="input-field"
                  >
                    {Object.entries(DOC_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Data do Documento
                  </label>
                  <input
                    type="date"
                    value={form.document_date}
                    onChange={(e) => setForm({ ...form, document_date: e.target.value })}
                    className="input-field"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    {form.doc_type === 'CONSIGNMENT_RETURN' ? 'Armazém de Entrada' : 'Armazém de Origem *'}
                  </label>
                  <select
                    value={form.source_warehouse_id}
                    onChange={(e) => setForm({ ...form, source_warehouse_id: e.target.value })}
                    className="input-field"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>

                {form.doc_type === 'WAREHOUSE_TRANSFER' ? (
                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      Armazém de Destino *
                    </label>
                    <select
                      value={form.destination_warehouse_id}
                      onChange={(e) =>
                        setForm({ ...form, destination_warehouse_id: e.target.value })
                      }
                      className="input-field"
                      required
                    >
                      <option value="">Selecionar armazém...</option>
                      {warehouses
                        .filter((w) => w.id !== form.source_warehouse_id)
                        .map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code} — {w.name}
                          </option>
                        ))}
                    </select>
                  </div>
                ) : form.doc_type === 'INTERNAL_CONSUMPTION' ? (
                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      Centro de Custo / Departamento
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: CC-MANUTENCAO"
                      value={form.cost_center_ref}
                      onChange={(e) => setForm({ ...form, cost_center_ref: e.target.value })}
                      className="input-field"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      Entidade (Cliente / Fornecedor)
                    </label>
                    <select
                      value={form.entity_id}
                      onChange={(e) => {
                        const found = entities.find((en) => en.id === e.target.value);
                        setForm({
                          ...form,
                          entity_id: e.target.value,
                          entity_name: found?.name || '',
                        });
                      }}
                      className="input-field"
                    >
                      <option value="">Opcional...</option>
                      {entities.map((en) => (
                        <option key={en.id} value={en.id}>
                          {en.name} ({en.tax_id})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {(form.doc_type === 'DELIVERY_NOTE' ||
                  form.doc_type === 'WAREHOUSE_TRANSFER' ||
                  form.doc_type === 'CONSIGNMENT') && (
                  <>
                    <div>
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Matrícula da Viatura
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: LD-44-22-HX"
                        value={form.vehicle_plate}
                        onChange={(e) => setForm({ ...form, vehicle_plate: e.target.value })}
                        className="input-field font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Motorista / Responsável
                      </label>
                      <input
                        type="text"
                        value={form.driver_name}
                        onChange={(e) => setForm({ ...form, driver_name: e.target.value })}
                        className="input-field"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Artigos a Movimentar
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        items: [
                          ...form.items,
                          { product_id: products[0]?.id || '', quantity: '1', batch_number: '' },
                        ],
                      })
                    }
                    className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    Adicionar Artigo
                  </button>
                </div>

                {form.items.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2">
                    <div className="col-span-7">
                      <select
                        value={line.product_id}
                        onChange={(e) => {
                          const next = [...form.items];
                          next[idx] = { ...line, product_id: e.target.value };
                          setForm({ ...form, items: next });
                        }}
                        className="input-field text-xs py-1.5"
                        required
                      >
                        <option value="">Selecionar artigo...</option>
                        {products
                          .filter((p) => p.is_stockable)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.code} — {p.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="col-span-4">
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={line.quantity}
                        onChange={(e) => {
                          const next = [...form.items];
                          next[idx] = { ...line, quantity: e.target.value };
                          setForm({ ...form, items: next });
                        }}
                        className="input-field text-xs py-1.5 font-mono"
                        required
                      />
                    </div>
                    <div className="col-span-1 flex items-center justify-end">
                      {form.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              items: form.items.filter((_, i) => i !== idx),
                            })
                          }
                          className="p-1.5 text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={form.auto_post}
                  onChange={(e) => setForm({ ...form, auto_post: e.target.checked })}
                  className="rounded border-slate-300 text-emerald-600"
                />
                Confirmar imediatamente e movimentar stock (desmarque para guardar como rascunho)
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreateModal(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={createMutation.isPending} className="btn-primary text-xs">
                  {createMutation.isPending ? 'A emitir...' : 'Guardar Documento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
