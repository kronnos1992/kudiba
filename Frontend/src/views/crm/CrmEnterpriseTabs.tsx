import React, { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Building2,
  PlusCircle,
  Search,
  Users,
  TrendingUp,
  GitMerge,
  Shield,
  X,
  Eye,
  AlertTriangle,
  Receipt,
  FileText,
  Pencil,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { KzAmount } from '../../components/common/KzAmount';
import { StatusBadge } from '../../components/common/StatusBadge';
import {
  CrmAccount,
  CrmSalesperson,
  RelationshipType,
  RoleInAccount,
  crmApi,
} from '../../api/crm';
import { toast } from '../../stores/toastStore';

const ROLE_IN_ACCOUNT_LABELS: Record<RoleInAccount, string> = {
  DECISION_MAKER: 'Decisor',
  FINANCE: 'Financeiro',
  PROCUREMENT: 'Compras',
  TECHNICAL: 'Técnico',
  OPERATIONS: 'Operações',
  OTHER: 'Outro',
};

const COMPANY_SIZE_LABELS: Record<string, string> = {
  MICRO: 'Microempresa',
  SMALL: 'Pequena Empresa',
  MEDIUM: 'Média Empresa',
  LARGE: 'Grande Empresa',
  ENTERPRISE: 'Grupo / Corporativo',
  PUBLIC: 'Entidade Pública',
};

export const AccountsB2BTab: React.FC<{
  tenantId?: string;
  salespeople: CrmSalesperson[];
  onUpdated: () => void;
  onOpenContact: (contactId: string) => void;
  onOpenOpportunity: (oppId: string) => void;
}> = ({ tenantId, salespeople, onUpdated, onOpenContact, onOpenOpportunity }) => {
  const [relFilter, setRelFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editingAccount, setEditingAccount] = useState<CrmAccount | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [linkContactForm, setLinkContactForm] = useState({
    full_name: '',
    job_title: '',
    email: '',
    phone: '',
    role_in_account: 'DECISION_MAKER' as RoleInAccount,
    is_primary: false,
  });

  const [form, setForm] = useState({
    name: '',
    trade_name: '',
    nif: '',
    relationship_type: 'CUSTOMER' as RelationshipType,
    industry: '',
    company_size: 'MEDIUM',
    credit_limit: '0',
    email: '',
    phone: '',
    city: 'Luanda',
    owner_salesperson_id: '',
    notes: '',
  });

  const accountsQuery = useQuery({
    queryKey: ['crm_accounts', tenantId, relFilter],
    queryFn: () => crmApi.listAccounts(relFilter),
    enabled: Boolean(tenantId),
  });

  const account360Query = useQuery({
    queryKey: ['crm_account_360', selectedAccountId],
    queryFn: () => crmApi.getAccount360(selectedAccountId!),
    enabled: Boolean(selectedAccountId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      crmApi.createAccount({
        name: form.name,
        trade_name: form.trade_name || null,
        nif: form.nif || null,
        relationship_type: form.relationship_type,
        industry: form.industry || null,
        company_size: form.company_size || null,
        credit_limit: form.credit_limit || '0',
        email: form.email || null,
        phone: form.phone || null,
        city: form.city || null,
        owner_salesperson_id: form.owner_salesperson_id || null,
        notes: form.notes || null,
      }),
    onSuccess: (created) => {
      accountsQuery.refetch();
      onUpdated();
      setShowCreate(false);
      setForm({
        name: '',
        trade_name: '',
        nif: '',
        relationship_type: 'CUSTOMER',
        industry: '',
        company_size: 'MEDIUM',
        credit_limit: '0',
        email: '',
        phone: '',
        city: 'Luanda',
        owner_salesperson_id: '',
        notes: '',
      });
      toast.success(`Conta B2B ${created.account_code} criada!`);
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao criar conta B2B.'),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      crmApi.updateAccount(editingAccount!.id, {
        name: form.name,
        trade_name: form.trade_name || null,
        nif: form.nif || null,
        relationship_type: form.relationship_type,
        industry: form.industry || null,
        company_size: form.company_size || null,
        credit_limit: form.credit_limit || '0',
        email: form.email || null,
        phone: form.phone || null,
        city: form.city || null,
        owner_salesperson_id: form.owner_salesperson_id || null,
        notes: form.notes || null,
      }),
    onSuccess: () => {
      accountsQuery.refetch();
      onUpdated();
      setShowCreate(false);
      setEditingAccount(null);
      toast.success(`Conta B2B ${editingAccount?.account_code || ''} atualizada.`);
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao atualizar conta B2B.'),
  });

  const addAccountContactMutation = useMutation({
    mutationFn: () => {
      const acc = account360Query.data?.account;
      return crmApi.createContact({
        full_name: linkContactForm.full_name,
        job_title: linkContactForm.job_title || null,
        company_name: acc?.name || null,
        nif: acc?.nif || null,
        email: linkContactForm.email || null,
        phone: linkContactForm.phone || null,
        city: acc?.city || null,
        relationship_type: acc?.relationship_type || 'CUSTOMER',
        account_id: selectedAccountId,
        role_in_account: linkContactForm.role_in_account,
        is_primary: linkContactForm.is_primary,
        stage: 'QUALIFIED',
        source: 'DIRECT',
      });
    },
    onSuccess: () => {
      setLinkContactForm({
        full_name: '',
        job_title: '',
        email: '',
        phone: '',
        role_in_account: 'DECISION_MAKER',
        is_primary: false,
      });
      account360Query.refetch();
      accountsQuery.refetch();
      onUpdated();
      toast.success('Pessoa de contacto associada à conta!');
    },
    onError: () => toast.error('Erro ao adicionar contacto à conta.'),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (accountsQuery.data || []).filter((a) => {
      if (!q) return true;
      const hay = [a.name, a.trade_name, a.nif, a.account_code, a.industry, a.city]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [accountsQuery.data, search]);

  const acc360 = account360Query.data;

  return (
    <div className="space-y-4">
      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar empresa, NIF, setor..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-56"
              />
            </div>
            <select
              value={relFilter}
              onChange={(e) => setRelFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            >
              <option value="ALL">Todas as relações</option>
              <option value="CUSTOMER">Clientes (Compram)</option>
              <option value="SUPPLIER">Fornecedores (Vendem)</option>
              <option value="BOTH">Cliente &amp; Fornecedor</option>
              <option value="LEAD">Prospeção</option>
            </select>
          </div>
          <button
            onClick={() => {
              setEditingAccount(null);
              setForm({
                name: '',
                trade_name: '',
                nif: '',
                relationship_type: 'CUSTOMER',
                industry: '',
                company_size: 'MEDIUM',
                credit_limit: '0',
                email: '',
                phone: '',
                city: 'Luanda',
                owner_salesperson_id: '',
                notes: '',
              });
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <PlusCircle className="w-4 h-4" />
            Nova Conta / Empresa B2B
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 pr-4">Empresa &amp; NIF</th>
                <th className="py-3 pr-4">Relação &amp; Setor</th>
                <th className="py-3 pr-4">Responsável</th>
                <th className="py-3 pr-4 text-right">Contactos</th>
                <th className="py-3 pr-4 text-right">Pipeline Aberto</th>
                <th className="py-3 pr-4 text-right">Limite Crédito</th>
                <th className="py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Nenhuma conta B2B registada. Separe empresas dos seus contactos clicando em{' '}
                    <strong>Nova Conta / Empresa B2B</strong>.
                  </td>
                </tr>
              ) : (
                filtered.map((acc) => (
                  <tr key={acc.id}>
                    <td className="py-3 pr-4">
                      <button
                        onClick={() => setSelectedAccountId(acc.id)}
                        className="text-left font-semibold text-slate-900 dark:text-white hover:text-emerald-600"
                      >
                        {acc.name}
                      </button>
                      <div className="text-xs text-slate-500 flex flex-wrap gap-x-2">
                        <span className="font-mono text-slate-400">{acc.account_code}</span>
                        {acc.nif && <span className="font-mono">NIF: {acc.nif}</span>}
                        {acc.city && <span>· {acc.city}</span>}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      <div className="font-semibold">{acc.relationship_type}</div>
                      <div className="text-slate-500">
                        {[acc.industry, acc.company_size ? COMPANY_SIZE_LABELS[acc.company_size] || acc.company_size : null]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-xs">{acc.owner_salesperson_name || '—'}</td>
                    <td className="py-3 pr-4 text-right font-semibold">{acc.contacts_count}</td>
                    <td className="py-3 pr-4 text-right font-semibold text-emerald-600">
                      <KzAmount value={Number(acc.open_pipeline_value || 0)} />
                    </td>
                    <td className="py-3 pr-4 text-right text-xs">
                      <KzAmount value={Number(acc.credit_limit || 0)} />
                    </td>
                    <td className="py-3 text-right">
                      <button
                        onClick={() => {
                          setEditingAccount(acc);
                          setForm({
                            name: acc.name,
                            trade_name: acc.trade_name || '',
                            nif: acc.nif || '',
                            relationship_type: acc.relationship_type,
                            industry: acc.industry || '',
                            company_size: acc.company_size || 'MEDIUM',
                            credit_limit: String(acc.credit_limit || 0),
                            email: acc.email || '',
                            phone: acc.phone || '',
                            city: acc.city || '',
                            owner_salesperson_id: acc.owner_salesperson_id || '',
                            notes: acc.notes || '',
                          });
                          setShowCreate(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 mr-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Editar
                      </button>
                      <button
                        onClick={() => setSelectedAccountId(acc.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Conta 360º
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-5 h-5 text-emerald-600" />
              {editingAccount ? 'Editar Conta B2B' : 'Nova Conta / Empresa B2B'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Razão Social / Nome da Empresa *"
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={form.trade_name}
                onChange={(e) => setForm({ ...form, trade_name: e.target.value })}
                placeholder="Nome Comercial"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={form.nif}
                onChange={(e) => setForm({ ...form, nif: e.target.value })}
                placeholder="NIF Único"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <select
                value={form.relationship_type}
                onChange={(e) =>
                  setForm({ ...form, relationship_type: e.target.value as RelationshipType })
                }
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="CUSTOMER">Cliente (Compra)</option>
                <option value="SUPPLIER">Fornecedor (Vende)</option>
                <option value="BOTH">Cliente &amp; Fornecedor</option>
                <option value="LEAD">Lead / Prospeção</option>
              </select>
              <select
                value={form.company_size}
                onChange={(e) => setForm({ ...form, company_size: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {Object.entries(COMPANY_SIZE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                value={form.industry}
                onChange={(e) => setForm({ ...form, industry: e.target.value })}
                placeholder="Setor / Indústria (ex.: Tecnologia)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                type="number"
                value={form.credit_limit}
                onChange={(e) => setForm({ ...form, credit_limit: e.target.value })}
                placeholder="Limite de Crédito (Kz)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="Telefone"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="Email corporativo"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <select
                value={form.owner_salesperson_id}
                onChange={(e) => setForm({ ...form, owner_salesperson_id: e.target.value })}
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="">Gestor de Conta (opcional)</option>
                {salespeople.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  setShowCreate(false);
                  setEditingAccount(null);
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={() =>
                  editingAccount ? updateMutation.mutate() : createMutation.mutate()
                }
                disabled={
                  !form.name.trim() || createMutation.isPending || updateMutation.isPending
                }
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {editingAccount ? 'Guardar Alterações' : 'Criar Conta'}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedAccountId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 w-full max-w-2xl h-full overflow-y-auto shadow-2xl border-l border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <div className="text-xs font-mono text-slate-400">
                  {acc360?.account.account_code} {acc360?.account.nif ? `· NIF: ${acc360.account.nif}` : ''}
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                  {acc360?.account.name || 'A carregar Conta 360º...'}
                </h2>
              </div>
              <button
                onClick={() => setSelectedAccountId(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {acc360 && (
              <>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500 uppercase font-semibold text-[10px]">Faturado</div>
                    <div className="text-base font-bold text-emerald-600 mt-1">
                      <KzAmount value={Number(acc360.total_billed || 0)} />
                    </div>
                    <div className="text-slate-400">{acc360.invoices_count} fatura(s)</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500 uppercase font-semibold text-[10px]">Contactos</div>
                    <div className="text-base font-bold mt-1">{acc360.contacts.length}</div>
                    <div className="text-slate-400">Pessoas na empresa</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500 uppercase font-semibold text-[10px]">Limite Crédito</div>
                    <div className="text-base font-bold mt-1">
                      <KzAmount value={Number(acc360.account.credit_limit || 0)} />
                    </div>
                    <div className="text-slate-400">{acc360.opportunities.length} negócio(s)</div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    Pessoas de Contacto ({acc360.contacts.length})
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {acc360.contacts.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => {
                          setSelectedAccountId(null);
                          onOpenContact(c.id);
                        }}
                        className="text-left p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs"
                      >
                        <div className="font-semibold text-slate-900 dark:text-white flex items-center justify-between">
                          <span>{c.full_name}</span>
                          {c.role_in_account && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-[10px]">
                              {ROLE_IN_ACCOUNT_LABELS[c.role_in_account] || c.role_in_account}
                            </span>
                          )}
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          {[c.job_title, c.phone, c.email].filter(Boolean).join(' · ') || '—'}
                        </div>
                      </button>
                    ))}
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      + Associar Nova Pessoa a esta Conta
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <input
                        value={linkContactForm.full_name}
                        onChange={(e) =>
                          setLinkContactForm({ ...linkContactForm, full_name: e.target.value })
                        }
                        placeholder="Nome completo *"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <select
                        value={linkContactForm.role_in_account}
                        onChange={(e) =>
                          setLinkContactForm({
                            ...linkContactForm,
                            role_in_account: e.target.value as RoleInAccount,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        {Object.entries(ROLE_IN_ACCOUNT_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            Papel: {v}
                          </option>
                        ))}
                      </select>
                      <input
                        value={linkContactForm.phone}
                        onChange={(e) =>
                          setLinkContactForm({ ...linkContactForm, phone: e.target.value })
                        }
                        placeholder="Telefone"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <input
                        value={linkContactForm.email}
                        onChange={(e) =>
                          setLinkContactForm({ ...linkContactForm, email: e.target.value })
                        }
                        placeholder="Email"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <button
                      onClick={() => addAccountContactMutation.mutate()}
                      disabled={!linkContactForm.full_name.trim() || addAccountContactMutation.isPending}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Adicionar Pessoa
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5" />
                    Oportunidades ({acc360.opportunities.length}) &amp; Documentos ({acc360.invoices.length + acc360.proformas.length})
                  </h4>
                  {acc360.opportunities.map((o) => (
                    <button
                      key={o.id}
                      onClick={() => {
                        setSelectedAccountId(null);
                        onOpenOpportunity(o.id);
                      }}
                      className="w-full text-left flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs"
                    >
                      <span>
                        <strong>{o.opportunity_code}</strong> — {o.title} ({o.stage})
                      </span>
                      <span className="font-bold text-emerald-600">
                        <KzAmount value={Number(o.expected_value)} />
                      </span>
                    </button>
                  ))}
                  {acc360.invoices.slice(0, 8).map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-xs"
                    >
                      <span className="font-mono flex items-center gap-1.5">
                        <FileText className="w-3 h-3 text-slate-400" />
                        {inv.document_number}
                      </span>
                      <span className="font-semibold">
                        <KzAmount value={Number(inv.gross_total)} />
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const ForecastAuditTab: React.FC<{
  tenantId?: string;
  onUpdated: () => void;
}> = ({ tenantId, onUpdated }) => {
  const [auditFilter, setAuditFilter] = useState('ALL');

  const forecastQuery = useQuery({
    queryKey: ['crm_forecast', tenantId],
    queryFn: crmApi.getForecast,
    enabled: Boolean(tenantId),
  });

  const duplicatesQuery = useQuery({
    queryKey: ['crm_contact_duplicates', tenantId],
    queryFn: crmApi.listDuplicateContacts,
    enabled: Boolean(tenantId),
  });

  const auditLogsQuery = useQuery({
    queryKey: ['crm_audit_logs', tenantId, auditFilter],
    queryFn: () => crmApi.listAuditLogs({ entity_type: auditFilter, limit: 100 }),
    enabled: Boolean(tenantId),
  });

  const mergeMutation = useMutation({
    mutationFn: (payload: { primary_contact_id: string; duplicate_contact_id: string }) =>
      crmApi.mergeContacts(payload),
    onSuccess: (res) => {
      duplicatesQuery.refetch();
      auditLogsQuery.refetch();
      onUpdated();
      toast.success(
        `Duplicado fundido em ${res.merged_contact.contact_code} (${res.moved_opportunities} oportunidade(s) e ${res.moved_activities} atividade(s) preservadas).`
      );
    },
    onError: (err: any) =>
      toast.error(err?.response?.data?.detail || err?.response?.data?.error || 'Erro ao fundir contactos.'),
  });

  const fc = forecastQuery.data;
  const duplicates = duplicatesQuery.data || [];
  const logs = auditLogsQuery.data || [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase text-slate-500">Commit (≥ 75%)</div>
          <div className="mt-2 text-xl font-bold text-emerald-600">
            <KzAmount value={Number(fc?.total_commit || 0)} />
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Alta previsibilidade</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase text-slate-500">Best Case (40–74%)</div>
          <div className="mt-2 text-xl font-bold text-indigo-600">
            <KzAmount value={Number(fc?.total_best_case || 0)} />
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Propostas em negociação</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase text-slate-500">Pipeline Inicial (&lt; 40%)</div>
          <div className="mt-2 text-xl font-bold text-slate-700 dark:text-slate-200">
            <KzAmount value={Number(fc?.total_pipeline || 0)} />
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Ponderado total: <KzAmount value={Number(fc?.total_weighted || 0)} />
          </div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase text-slate-500">Fechado / Ganho</div>
          <div className="mt-2 text-xl font-bold text-emerald-700 dark:text-emerald-400">
            <KzAmount value={Number(fc?.total_won || 0)} />
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Escopo RBAC: <strong>{fc?.scope_mode === 'PORTFOLIO' ? 'Minha Carteira' : 'Visão Global'}</strong>
          </div>
        </GlassCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <GlassCard className="p-5 xl:col-span-2 overflow-x-auto">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600" />
            Previsão de Receita por Período (Forecast)
          </h3>
          <table className="w-full text-xs text-left">
            <thead className="uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 pr-3">Período</th>
                <th className="py-2 pr-3 text-right">Negócios</th>
                <th className="py-2 pr-3 text-right">Commit</th>
                <th className="py-2 pr-3 text-right">Best Case</th>
                <th className="py-2 pr-3 text-right">Pipeline</th>
                <th className="py-2 text-right">Ganho</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(fc?.buckets || []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Sem oportunidades para projeção de forecast.
                  </td>
                </tr>
              ) : (
                (fc?.buckets || []).map((b) => (
                  <tr key={b.period}>
                    <td className="py-2.5 pr-3 font-mono font-semibold">{b.period}</td>
                    <td className="py-2.5 pr-3 text-right">{b.deals_count}</td>
                    <td className="py-2.5 pr-3 text-right text-emerald-600 font-semibold">
                      <KzAmount value={Number(b.commit_value)} />
                    </td>
                    <td className="py-2.5 pr-3 text-right text-indigo-600">
                      <KzAmount value={Number(b.best_case_value)} />
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      <KzAmount value={Number(b.pipeline_value)} />
                    </td>
                    <td className="py-2.5 text-right font-bold">
                      <KzAmount value={Number(b.won_value)} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </GlassCard>

        <GlassCard className="p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-500" />
            Análise Win/Loss (Motivos de Perda)
          </h3>
          {(fc?.loss_reasons || []).length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              Nenhum negócio perdido registado.
            </p>
          ) : (
            <div className="space-y-2.5">
              {(fc?.loss_reasons || []).map((lr) => (
                <div
                  key={lr.code}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/40 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">{lr.label}</div>
                    <div className="text-slate-500">{lr.count} oportunidade(s)</div>
                  </div>
                  <span className="font-bold text-rose-600">
                    <KzAmount value={Number(lr.total_value)} />
                  </span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>

      <GlassCard className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <GitMerge className="w-4 h-4 text-amber-600" />
            Qualidade de Dados — Deteção &amp; Fusão de Duplicados ({duplicates.length} grupo(s))
          </h3>
        </div>
        {duplicates.length === 0 ? (
          <p className="text-xs text-emerald-600 font-medium py-3">
            Nenhum contacto duplicado detetado por NIF, email ou telefone.
          </p>
        ) : (
          <div className="space-y-3">
            {duplicates.map((grp) => {
              const primary = grp.contacts[0];
              return (
                <div
                  key={grp.match_key}
                  className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20 space-y-2"
                >
                  <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
                    {grp.reason} — Principal sugerido: {primary.full_name} ({primary.contact_code})
                  </div>
                  <div className="space-y-1.5">
                    {grp.contacts.slice(1).map((dup) => (
                      <div
                        key={dup.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                      >
                        <div>
                          <span className="font-semibold">{dup.full_name}</span>{' '}
                          <span className="font-mono text-slate-400">({dup.contact_code})</span>
                          {dup.company_name ? ` · ${dup.company_name}` : ''}
                        </div>
                        <button
                          onClick={() =>
                            mergeMutation.mutate({
                              primary_contact_id: primary.id,
                              duplicate_contact_id: dup.id,
                            })
                          }
                          disabled={mergeMutation.isPending}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                        >
                          <GitMerge className="w-3 h-3" />
                          Fundir em {primary.contact_code}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      <GlassCard className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-sky-600" />
            Trilha de Auditoria Comercial (ISO 27001)
          </h3>
          <select
            value={auditFilter}
            onChange={(e) => setAuditFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          >
            <option value="ALL">Todas as Entidades</option>
            <option value="ACCOUNT">Contas B2B</option>
            <option value="CONTACT">Contactos</option>
            <option value="OPPORTUNITY">Oportunidades</option>
          </select>
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 pr-3">Data</th>
                <th className="py-2 pr-3">Entidade</th>
                <th className="py-2 pr-3">Ação</th>
                <th className="py-2 pr-3">Utilizador</th>
                <th className="py-2">Descrição</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Ainda sem eventos de auditoria registados.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-3 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString('pt-AO')}
                    </td>
                    <td className="py-2 pr-3 font-semibold">{log.entity_type}</td>
                    <td className="py-2 pr-3">
                      <StatusBadge
                        status={
                          log.action === 'MERGED' || log.action === 'ANONYMIZED'
                            ? 'medio'
                            : 'ok'
                        }
                        label={log.action}
                      />
                    </td>
                    <td className="py-2 pr-3">{log.actor || 'system'}</td>
                    <td className="py-2 text-slate-700 dark:text-slate-300">
                      {log.summary || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
};
