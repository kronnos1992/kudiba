import React, { lazy, Suspense, useState, useEffect } from 'react';
import { Sparkles, ArrowRight, LayoutDashboard, Smartphone, Receipt, Briefcase, Settings } from 'lucide-react';
import { useAuthStore } from './stores/authStore';
import { useUiStore } from './stores/uiStore';
import { authApi } from './api/auth';
import { AppLayout } from './components/layout/AppLayout';
import { SessionIdleWatcher } from './components/session/SessionIdleWatcher';
import { ModuleKey } from './components/layout/Sidebar';
import { CompanyOnboardingModal } from './components/onboarding/CompanyOnboardingModal';
import { ToastContainer } from './components/common/ToastContainer';
import { LandingPageView } from './views/landing/LandingPageView';
import { applySeoMetadata, SITE_URL } from './utils/seo';

const LoginView = lazy(() => import('./views/auth/LoginView').then((module) => ({ default: module.LoginView })));
const DashboardView = lazy(() => import('./views/dashboard/DashboardView').then((module) => ({ default: module.DashboardView })));
const PosView = lazy(() => import('./views/pos/PosView').then((module) => ({ default: module.PosView })));
const InvoicingView = lazy(() => import('./views/invoicing/InvoicingView').then((module) => ({ default: module.InvoicingView })));
const CrmView = lazy(() => import('./views/crm/CrmView').then((module) => ({ default: module.CrmView })));
const InventoryView = lazy(() => import('./views/inventory/InventoryView').then((module) => ({ default: module.InventoryView })));
const PurchasesView = lazy(() => import('./views/purchases/PurchasesView').then((module) => ({ default: module.PurchasesView })));
const TreasuryView = lazy(() => import('./views/treasury/TreasuryView').then((module) => ({ default: module.TreasuryView })));
const PayrollView = lazy(() => import('./views/payroll/PayrollView').then((module) => ({ default: module.PayrollView })));
const AccountingView = lazy(() => import('./views/accounting/AccountingView').then((module) => ({ default: module.AccountingView })));
const MobileHubView = lazy(() => import('./views/mobile/MobileHubView').then((module) => ({ default: module.MobileHubView })));
const IntegrationsView = lazy(() => import('./views/integrations/IntegrationsView').then((module) => ({ default: module.IntegrationsView })));
import type { SettingsTab } from './views/settings/SettingsView';
const SettingsView = lazy(() => import('./views/settings/SettingsView').then((module) => ({ default: module.SettingsView })));
const ClientesView = lazy(() => import('./views/backoffice/ClientesView').then((module) => ({ default: module.ClientesView })));
const WebsiteBackofficeView = lazy(() => import('./views/backoffice/WebsiteBackofficeView').then((module) => ({ default: module.WebsiteBackofficeView })));

const ModuleLoading: React.FC = () => (
  <div className="flex min-h-48 items-center justify-center text-sm text-slate-500" role="status">
    A carregar módulo...
  </div>
);

const MODULE_SEO_TITLES: Record<ModuleKey, string> = {
  dashboard: 'Painel Principal',
  pos: 'Ponto de Venda (POS)',
  invoicing: 'Faturação AGT',
  crm: 'Clientes & CRM',
  inventory: 'Stocks & Armazéns',
  purchases: 'Compras & Fornecedores',
  treasury: 'Tesouraria',
  payroll: 'Salários & RH',
  accounting: 'Contabilidade PGC',
  mobile: 'Mobile Hub',
  integrations: 'Integrações',
  settings: 'Configurações',
  clients: 'Gestão de Clientes',
  website: 'Gestão do Website',
};

const isCashierOnly = (roles?: string[]): boolean =>
  Boolean(roles && roles.length > 0 && roles.every((r) => r.toUpperCase() === 'OPERADOR_CAIXA'));

const resolvePublicViewMode = (): 'landing' | 'login' => {
  if (typeof window === 'undefined') return 'landing';
  const hash = window.location.hash;
  const path = window.location.pathname;
  if (hash === '#login' || path === '/login' || path === '/login/') return 'login';
  return 'landing';
};

export const App: React.FC = () => {
  const { isAuthenticated, activeTenant, updateActiveTenantSettings, user } = useAuthStore();
  const { themeMode } = useUiStore();

  const userRoles = user?.roles?.length ? user.roles : (activeTenant?.roles ?? []);
  const isCashier = isCashierOnly(userRoles);

  const [activeModule, setActiveModule] = useState<ModuleKey>(
    isCashier ? 'pos' : 'dashboard'
  );
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab | undefined>(undefined);
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [dismissedOnboardingForTenant, setDismissedOnboardingForTenant] = useState<string | null>(null);
  const [publicViewMode, setPublicViewMode] = useState<'landing' | 'login'>(resolvePublicViewMode);

  useEffect(() => {
    const syncPublicViewMode = () => {
      setPublicViewMode(resolvePublicViewMode());
    };
    window.addEventListener('hashchange', syncPublicViewMode);
    window.addEventListener('popstate', syncPublicViewMode);
    return () => {
      window.removeEventListener('hashchange', syncPublicViewMode);
      window.removeEventListener('popstate', syncPublicViewMode);
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated || (window.location.hash !== '#login' && !/\/login\/?$/.test(window.location.pathname))) return;
    const basePath = window.location.pathname.replace(/\/login\/?$/, '') || '/';
    window.history.replaceState(null, '', `${basePath}${window.location.search}`);
  }, [isAuthenticated]);

  useEffect(() => {
    if (isCashier) {
      setActiveModule('pos');
      return;
    }
    const hash = window.location.hash.replace('#', '');
    if (hash === 'mobile') {
      setActiveModule('mobile');
    } else if (hash === 'pos') {
      setActiveModule('pos');
    } else {
      setActiveModule('dashboard');
    }
  }, [user?.id, isCashier]);

  useEffect(() => {
    if (isAuthenticated) {
      void import('./views/pos/PosView');
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      const moduleLabel = MODULE_SEO_TITLES[activeModule] ?? 'ERP';
      applySeoMetadata({
        title: `${moduleLabel} — Kudiba ERP`,
        description: 'Área autenticada do sistema Kudiba ERP.',
        robots: 'noindex, nofollow',
        canonicalUrl: `${SITE_URL}/`,
      });
    } else if (publicViewMode === 'login') {
      applySeoMetadata({
        title: 'Entrar — Kudiba ERP',
        description: 'Acesso à área reservada do Kudiba ERP para emissão de faturas AGT, POS e gestão empresarial.',
        robots: 'noindex, nofollow',
        canonicalUrl: `${SITE_URL}/login`,
      });
    }
  }, [isAuthenticated, publicViewMode, activeModule]);

  useEffect(() => {
    if (themeMode === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [themeMode]);

  useEffect(() => {
    if (!isAuthenticated || !activeTenant?.id || isCashier) return;
    let mounted = true;
    authApi
      .getTenantSettings()
      .then((settings) => {
        if (!mounted) return;
        updateActiveTenantSettings(settings);
        if (settings.onboarding_completed === false && dismissedOnboardingForTenant !== settings.id) {
          setOnboardingModalOpen(true);
        }
      })
      .catch((error: any) => {
        if (
          mounted &&
          error?.response?.status !== 401 &&
          activeTenant.onboarding_completed === false &&
          dismissedOnboardingForTenant !== activeTenant.id
        ) {
          setOnboardingModalOpen(true);
        }
      });
    return () => {
      mounted = false;
    };
  }, [isAuthenticated, activeTenant?.id, isCashier]);

  const handleOpenLogin = () => {
    setPublicViewMode('login');
    const basePath = window.location.pathname.replace(/\/login\/?$/, '') || '/';
    window.history.pushState(null, '', `${basePath}#login`);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleBackToLanding = () => {
    setPublicViewMode('landing');
    const targetPath = window.location.pathname.replace(/\/login\/?$/, '') || '/';
    window.history.pushState(null, '', targetPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  if (!isAuthenticated) {
    if (publicViewMode === 'landing') {
      return (
        <>
          <LandingPageView onOpenLogin={handleOpenLogin} />
          <ToastContainer />
        </>
      );
    }
    return (
      <>
        <Suspense fallback={<ModuleLoading />}>
          <LoginView onBackToLanding={handleBackToLanding} />
        </Suspense>
        <ToastContainer />
      </>
    );
  }

  const needsOnboarding = !isCashier && activeTenant?.onboarding_completed === false;

  const renderActiveModule = () => {
    if (isCashier) {
      return <PosView />;
    }
    switch (activeModule) {
      case 'dashboard':
        return <DashboardView onNavigate={(mod) => setActiveModule(mod as ModuleKey)} />;
      case 'pos':
        return (
          <PosView
            onOpenHardwareSettings={() => {
              setSettingsInitialTab('hardware');
              setActiveModule('settings');
            }}
          />
        );
      case 'invoicing':
        return <InvoicingView onNavigate={(mod) => setActiveModule(mod as ModuleKey)} />;
      case 'crm':
        return <CrmView />;
      case 'inventory':
        return <InventoryView />;
      case 'purchases':
        return <PurchasesView />;
      case 'treasury':
        return <TreasuryView onNavigate={(mod) => setActiveModule(mod as ModuleKey)} />;
      case 'payroll':
        return <PayrollView />;
      case 'accounting':
        return <AccountingView />;
      case 'mobile':
        return <MobileHubView />;
      case 'integrations':
        return <IntegrationsView />;
      case 'settings':
        return (
          <SettingsView
            initialTab={settingsInitialTab}
            onOpenOnboarding={() => setOnboardingModalOpen(true)}
          />
        );
      case 'clients':
        return <ClientesView />;
      case 'website':
        return <WebsiteBackofficeView />;
      default:
        return <DashboardView onNavigate={(mod) => setActiveModule(mod as ModuleKey)} />;
    }
  };

  return (
    <AppLayout
      activeModule={activeModule}
      onSelectModule={(mod) => {
        if (mod !== 'settings') setSettingsInitialTab(undefined);
        setActiveModule(mod);
      }}
    >
      {needsOnboarding && (
        <div className="mb-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Parametrização Inicial da Empresa Pendente
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Antes de emitir documentos oficiais (Faturas, Recibos, SAF-T AO), conclua os dados legais, NIF, endereço, logótipo e coordenadas bancárias da sua empresa.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOnboardingModalOpen(true)}
            className="btn-primary text-xs shrink-0"
          >
            Configurar Empresa Agora
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      <Suspense fallback={<ModuleLoading />}>{renderActiveModule()}</Suspense>

      {!isCashier && (
        <nav
          aria-label="Navegação Mobile PWA"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 grid grid-cols-5 gap-1"
        >
          {[
            { key: 'dashboard' as ModuleKey, label: 'Início', icon: LayoutDashboard },
            { key: 'mobile' as ModuleKey, label: 'Mobile', icon: Smartphone },
            { key: 'pos' as ModuleKey, label: 'POS', icon: Receipt },
            { key: 'crm' as ModuleKey, label: 'CRM', icon: Briefcase },
            { key: 'settings' as ModuleKey, label: 'Config', icon: Settings },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveModule(item.key)}
                className={`flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-semibold transition-colors ${
                  active
                    ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      <SessionIdleWatcher />

      <CompanyOnboardingModal
        isOpen={onboardingModalOpen}
        onClose={() => {
          setOnboardingModalOpen(false);
          if (activeTenant?.id) {
            setDismissedOnboardingForTenant(activeTenant.id);
          }
        }}
        forceAllowClose={true}
      />

      <ToastContainer />
    </AppLayout>
  );
};
