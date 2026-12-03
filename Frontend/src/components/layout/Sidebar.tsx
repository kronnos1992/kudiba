import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Receipt,
  FileText,
  Briefcase,
  Boxes,
  ShoppingCart,
  ShoppingBag,
  Wallet,
  Users,
  Scale,
  Smartphone,
  Settings,
  SlidersHorizontal,
  Network,
  Building2,
  Globe,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';

export type ModuleKey =
  | 'dashboard'
  | 'pos'
  | 'invoicing'
  | 'crm'
  | 'inventory'
  | 'purchases'
  | 'treasury'
  | 'payroll'
  | 'accounting'
  | 'mobile'
  | 'integrations'
  | 'settings'
  | 'clients'
  | 'website';

interface SidebarProps {
  activeModule: ModuleKey;
  onSelectModule: (module: ModuleKey) => void;
}

interface NavItem {
  key: ModuleKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  items: NavItem[];
}

type NavSection =
  | { kind: 'item'; item: NavItem }
  | { kind: 'group'; group: NavGroup };

const LICENSE_PARENT_MODULE: Partial<Record<ModuleKey, string>> = {
  invoicing: 'invoicing',
  crm: 'invoicing',
  inventory: 'inventory',
  purchases: 'inventory',
  treasury: 'treasury',
  payroll: 'payroll',
  accounting: 'accounting',
  integrations: 'integrations',
};

const NAV_SECTIONS: NavSection[] = [
  {
    kind: 'item',
    item: { key: 'dashboard', label: 'Dashboard Executivo', icon: LayoutDashboard },
  },
  {
    kind: 'group',
    group: {
      id: 'commercial',
      label: 'Comercial & Vendas',
      icon: ShoppingBag,
      items: [
        { key: 'pos', label: 'POS / Caixa Rápido', icon: Receipt },
        { key: 'invoicing', label: 'Facturação', icon: FileText },
        { key: 'crm', label: 'CRM & Vendas', icon: Briefcase },
      ],
    },
  },
  {
    kind: 'group',
    group: {
      id: 'supply_chain',
      label: 'Compras & Logística',
      icon: Boxes,
      items: [
        { key: 'inventory', label: 'Gestão de Stock', icon: Boxes },
        { key: 'purchases', label: 'Compras', icon: ShoppingCart },
      ],
    },
  },
  {
    kind: 'group',
    group: {
      id: 'finance_fiscal',
      label: 'Financeiro',
      icon: Scale,
      items: [
        { key: 'treasury', label: 'Tesouraria & Caixa', icon: Wallet },
        { key: 'accounting', label: 'Contabilidade', icon: Scale },
      ],
    },
  },
  {
    kind: 'item',
    item: { key: 'payroll', label: 'Recursos Humanos', icon: Users },
  },
  {
    kind: 'group',
    group: {
      id: 'platform',
      label: 'Sistema & Plataforma',
      icon: SlidersHorizontal,
      items: [
        { key: 'integrations', label: 'Integrações & ETL', icon: Network },
        { key: 'settings', label: 'Configurações & SAF-T', icon: Settings },
        { key: 'mobile', label: 'Modo Mobile / PWA', icon: Smartphone },
        { key: 'clients', label: 'Clientes & Licenças', icon: Building2 },
        { key: 'website', label: 'Gestão do Website', icon: Globe },
      ],
    },
  },
];

export const Sidebar: React.FC<SidebarProps> = ({ activeModule, onSelectModule }) => {
  const { user, activeTenant } = useAuthStore();
  const {
    mobileSidebarOpen,
    setMobileSidebarOpen,
    sidebarCollapsed,
    toggleSidebarCollapsed,
  } = useUiStore();

  const isSuperadmin = Boolean(user?.is_superadmin);
  const subscribedModules = activeTenant?.subscribed_modules ?? null;
  const roles = user?.roles?.length ? user.roles : (activeTenant?.roles ?? []);
  const isCashierOnly =
    roles.length > 0 && roles.every((r) => r.toUpperCase() === 'OPERADOR_CAIXA');

  const isItemVisible = (item: NavItem): boolean => {
    if (isCashierOnly) {
      return item.key === 'pos';
    }
    if (item.key === 'clients' || item.key === 'website') {
      return isSuperadmin;
    }
    const licenseKey = LICENSE_PARENT_MODULE[item.key];
    if (!licenseKey) {
      return true;
    }
    if (isSuperadmin || !subscribedModules) {
      return true;
    }
    return subscribedModules.includes(licenseKey);
  };

  const visibleSections = useMemo<NavSection[]>(() => {
    const result: NavSection[] = [];
    for (const section of NAV_SECTIONS) {
      if (section.kind === 'item') {
        if (isItemVisible(section.item)) {
          result.push(section);
        }
      } else {
        const items = section.group.items.filter(isItemVisible);
        if (items.length === 1 && isCashierOnly) {
          result.push({ kind: 'item', item: items[0] });
        } else if (items.length > 0) {
          result.push({
            kind: 'group',
            group: { ...section.group, items },
          });
        }
      }
    }
    return result;
  }, [isCashierOnly, isSuperadmin, subscribedModules]);

  const activeGroupId = useMemo(() => {
    for (const section of visibleSections) {
      if (
        section.kind === 'group' &&
        section.group.items.some((item) => item.key === activeModule)
      ) {
        return section.group.id;
      }
    }
    return null;
  }, [visibleSections, activeModule]);

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    commercial: true,
    supply_chain: false,
    finance_fiscal: false,
    platform: false,
  });

  useEffect(() => {
    if (activeGroupId) {
      setOpenGroups((prev) => (prev[activeGroupId] ? prev : { ...prev, [activeGroupId]: true }));
    }
  }, [activeGroupId]);

  const toggleGroup = (groupId: string) => {
    setOpenGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleSelect = (key: ModuleKey) => {
    onSelectModule(key);
    setMobileSidebarOpen(false);
  };

  const renderExpandedNav = () => (
    <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
      {visibleSections.map((section) => {
        if (section.kind === 'item') {
          const { item } = section;
          const Icon = item.icon;
          const isActive = activeModule === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleSelect(item.key)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 text-left ${
                isActive
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-400 font-bold shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              />
              <span className="truncate">{item.label}</span>
            </button>
          );
        }

        const { group } = section;
        const GroupIcon = group.icon;
        const isOpen = Boolean(openGroups[group.id]);
        const hasActiveChild = group.items.some((item) => item.key === activeModule);

        return (
          <div key={group.id} className="space-y-0.5">
            <button
              type="button"
              onClick={() => toggleGroup(group.id)}
              aria-expanded={isOpen}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 text-left ${
                hasActiveChild && !isOpen
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <GroupIcon
                  className={`w-4 h-4 shrink-0 ${
                    hasActiveChild
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                />
                <span className="truncate">{group.label}</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                  isOpen ? 'rotate-180 text-emerald-600 dark:text-emerald-400' : ''
                }`}
              />
            </button>

            {isOpen && (
              <div className="ml-5 pl-2.5 border-l border-slate-200 dark:border-slate-800 space-y-0.5 py-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeModule === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleSelect(item.key)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-all duration-150 text-left ${
                        isActive
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-400 font-bold shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  const renderCollapsedNav = () => (
    <nav className="flex-1 p-2.5 space-y-1.5 overflow-y-auto">
      {visibleSections.map((section, idx) => {
        if (section.kind === 'item') {
          const { item } = section;
          const Icon = item.icon;
          const isActive = activeModule === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleSelect(item.key)}
              title={item.label}
              className={`w-full flex items-center justify-center p-2.5 rounded-xl transition-all duration-150 ${
                isActive
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              />
            </button>
          );
        }

        const { group } = section;
        return (
          <div
            key={group.id}
            className={`space-y-1 ${
              idx > 0 ? 'pt-1.5 border-t border-slate-200/80 dark:border-slate-800' : ''
            }`}
          >
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeModule === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSelect(item.key)}
                  title={`${group.label} · ${item.label}`}
                  className={`w-full flex items-center justify-center p-2.5 rounded-xl transition-all duration-150 ${
                    isActive
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <>
      {mobileSidebarOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden transition-opacity"
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Drawer Mobile / Tablet (< lg) */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] flex flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-2xl transform transition-transform duration-200 ease-in-out lg:hidden ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-extrabold text-base shadow-sm">
              K
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
                Kudiba <span className="text-amber-600 dark:text-amber-400">ERP</span>
              </h1>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium tracking-wide">
                Angola Fiscal v2026
              </p>
            </div>
          </div>
          <button
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Fechar menu"
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {renderExpandedNav()}
      </aside>

      {/* Sidebar Desktop (>= lg) */}
      <aside
        className={`no-print hidden lg:flex h-full min-h-dvh self-stretch flex-shrink-0 flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div
          className={`h-16 flex items-center border-b border-slate-200 dark:border-slate-800 ${
            sidebarCollapsed ? 'justify-center px-2' : 'px-5 gap-3'
          }`}
        >
          <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-extrabold text-base shadow-sm shrink-0">
            K
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                Kudiba <span className="text-amber-600 dark:text-amber-400">ERP</span>
              </h1>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium tracking-wide truncate">
                Angola Fiscal v2026
              </p>
            </div>
          )}
        </div>

        {sidebarCollapsed ? renderCollapsedNav() : renderExpandedNav()}

        <div className="p-3 border-t border-slate-200 dark:border-slate-800">
          <button
            onClick={toggleSidebarCollapsed}
            title={sidebarCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <>
                <ChevronLeft className="w-4 h-4" />
                <span>Recolher Menu</span>
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
};
