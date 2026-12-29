import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Boxes,
  Building2,
  Calculator,
  ChevronDown,
  ClipboardList,
  FileCheck,
  Globe2,
  Landmark,
  LayoutDashboard,
  Menu,
  Moon,
  Phone,
  Pill,
  Receipt,
  Search,
  Shield,
  Store,
  Sun,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { useUiStore } from '../../../stores/uiStore';
import type { WebsiteBrandConfig } from '../../../types/website';
import type { LandingModuleId } from './FeaturesShowcaseSection';
import { EASE_IN_OUT, tapPress } from './motionConfig';

interface LandingNavbarProps {
  brand: WebsiteBrandConfig;
  onOpenLogin: () => void;
  onOpenDemo: () => void;
  onSelectModule: (id: LandingModuleId) => void;
}

type MenuKey = 'solucoes' | 'setores' | null;

const scrollTo = (id: string) => {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth' });
};

const searchTargets: { label: string; hint: string; id: string; module?: LandingModuleId }[] = [
  { label: 'Quem já usa o Kudiba', hint: 'Empresas clientes em Angola', id: 'clientes' },
  { label: 'Faturação & POS', hint: 'Faturas com QR Code e venda offline', id: 'solucoes', module: 'invoicing' },
  { label: 'Contabilidade', hint: 'Contas organizadas e balancetes', id: 'solucoes', module: 'accounting' },
  { label: 'Stocks & Armazéns', hint: 'Controlo de produtos, lotes e validades', id: 'solucoes', module: 'inventory' },
  { label: 'Salários, IRT & INSS', hint: 'Folha salarial pronta todos os meses', id: 'solucoes', module: 'payroll' },
  { label: 'Várias Lojas & Filiais', hint: 'Veja tudo num só painel', id: 'solucoes', module: 'multi' },
  { label: 'Certificação AGT', hint: 'Decreto 71/25 e SAF-T validado', id: 'conformidade-agt' },
  { label: 'Quanto posso poupar?', hint: 'Simulador simples em Kwanzas', id: 'calculadora' },
  { label: 'Planos e Preços', hint: 'Preços claros em Kwanzas', id: 'planos' },
  { label: 'Contabilistas', hint: 'Acesso grátis para gabinetes', id: 'contabilistas' },
  { label: 'Dúvidas Frequentes', hint: 'Respostas rápidas', id: 'faq' },
];

const solutionGroups: {
  title: string;
  items: { label: string; desc: string; module: LandingModuleId; icon: typeof Receipt }[];
}[] = [
  {
    title: 'Dia a dia da empresa',
    items: [
      { label: 'Faturação & POS', desc: 'Faturas AGT e venda sem internet', module: 'invoicing', icon: Receipt },
      { label: 'Stocks & Armazéns', desc: 'Entradas, saídas, lotes e validades', module: 'inventory', icon: Boxes },
      { label: 'Contabilidade', desc: 'Contas certas sem folhas soltas', module: 'accounting', icon: Calculator },
    ],
  },
  {
    title: 'Equipa & Crescimento',
    items: [
      { label: 'Salários, IRT & INSS', desc: 'Recibos e impostos feitos em minutos', module: 'payroll', icon: Users },
      { label: 'Várias Lojas', desc: 'Acompanhe todas as filiais juntas', module: 'multi', icon: Building2 },
      { label: 'Caixa & Bancos', desc: 'Saiba sempre quanto entrou e saiu', module: 'multi', icon: Landmark },
    ],
  },
  {
    title: 'Para Contabilistas',
    items: [
      { label: 'Acesso Grátis', desc: 'Veja as contas dos clientes online', module: 'accounting', icon: ClipboardList },
      { label: 'SAF-T sem erros', desc: 'Pronto para subir no portal AGT', module: 'accounting', icon: FileCheck },
      { label: 'Mapas & Balancetes', desc: 'Fecho do mês mais rápido', module: 'accounting', icon: LayoutDashboard },
    ],
  },
];

const sectors: { label: string; desc: string; icon: typeof Store; target: string }[] = [
  { label: 'Mini Mercados', desc: 'Caixa rápido e stock em dia', icon: Store, target: 'clientes' },
  { label: 'Farmácias', desc: 'Lotes, validades e balcão', icon: Pill, target: 'clientes' },
  { label: 'Seguradoras', desc: 'Faturação, contas e equipa', icon: Shield, target: 'clientes' },
  { label: 'Transportadoras', desc: 'Guias, serviços e frota', icon: Truck, target: 'clientes' },
  { label: 'Comércio & Serviços', desc: 'Faturas rápidas em Kwanzas', icon: Receipt, target: 'clientes' },
  { label: 'Contabilidade', desc: 'Apoio a vários clientes', icon: ClipboardList, target: 'contabilistas' },
];

export const LandingNavbar: React.FC<LandingNavbarProps> = ({
  brand,
  onOpenLogin,
  onOpenDemo,
  onSelectModule,
}) => {
  const { themeMode, toggleTheme } = useUiStore();
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const phoneHref = `tel:${brand.phone.replace(/\s+/g, '')}`;

  const results = searchTargets.filter((target) =>
    `${target.label} ${target.hint}`.toLowerCase().includes(searchTerm.trim().toLowerCase())
  );

  const goTo = (id: string, module?: LandingModuleId) => {
    setOpenMenu(null);
    setMobileOpen(false);
    setSearchOpen(false);
    if (module) onSelectModule(module);
    else scrollTo(id);
  };

  return (
    <header className="sticky top-0 z-40 w-full">
      <div className="border-b border-slate-800/80 bg-slate-950 text-slate-300">
        <div className="landing-container flex h-9 items-center justify-between text-[11px]">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
              <Globe2 className="h-3.5 w-3.5 text-emerald-400" />
              {brand.topBarText}
            </span>
            <span className="hidden h-3 w-px bg-slate-700 sm:block" />
            <button
              type="button"
              onClick={() => goTo('clientes')}
              className="hidden transition-colors duration-200 ease-in-out hover:text-white sm:inline-block"
            >
              Clientes
            </button>
            <button
              type="button"
              onClick={() => goTo('faq')}
              className="hidden transition-colors duration-200 ease-in-out hover:text-white sm:inline-block"
            >
              Ajuda
            </button>
          </div>
          <div className="flex items-center gap-4">
            <a
              href={phoneHref}
              className="inline-flex items-center gap-1.5 font-semibold transition-colors duration-200 ease-in-out hover:text-white"
            >
              <Phone className="h-3.5 w-3.5 text-emerald-400" />
              <span>{brand.phone}</span>
            </a>
            <button
              type="button"
              onClick={() => {
                setSearchOpen((open) => !open);
                setOpenMenu(null);
              }}
              className="inline-flex items-center gap-1.5 transition-colors duration-200 ease-in-out hover:text-white"
              aria-label="Procurar no site"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Procurar</span>
            </button>
            <button
              type="button"
              onClick={onOpenLogin}
              className="hidden font-semibold transition-colors duration-200 ease-in-out hover:text-emerald-400 sm:inline-block"
            >
              Entrar na Conta
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: EASE_IN_OUT }}
            className="border-b border-slate-200 bg-white/95 p-4 shadow-xl backdrop-blur dark:border-slate-800 dark:bg-slate-900/95"
          >
            <div className="landing-container">
              <div className="relative">
                <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  autoFocus
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="O que procura? Ex: POS, farmácias, preços, AGT..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 transition-colors duration-200 ease-in-out focus:border-kudiba-primary focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div className="mt-3 max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
                {results.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500">Nada encontrado. Tente outra palavra.</p>
                ) : (
                  results.map((target) => (
                    <button
                      key={target.label}
                      type="button"
                      onClick={() => goTo(target.id, target.module)}
                      className="flex w-full items-center justify-between border-b border-slate-100 px-3.5 py-2.5 text-left transition-colors duration-200 ease-in-out last:border-b-0 hover:bg-emerald-50 dark:border-slate-800 dark:hover:bg-slate-800"
                    >
                      <span>
                        <span className="block text-sm font-semibold text-slate-900 dark:text-white">{target.label}</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">{target.hint}</span>
                      </span>
                      <ArrowRight className="h-4 w-4 text-slate-400" />
                    </button>
                  ))
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="relative border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/90">
        <div className="landing-container flex h-16 items-center justify-between">
          <button
            type="button"
            onClick={() => goTo('topo')}
            className="group flex items-center gap-2.5 transition-opacity duration-200 ease-in-out hover:opacity-90"
          >
            <img
              src={brand.logoUrl || "/favicon.svg"}
              alt={brand.name}
              className="h-9 w-9 rounded-xl shadow-sm transition-transform duration-300 ease-in-out group-hover:scale-105"
            />
            <span className="flex flex-col text-left">
              <span className="text-lg font-extrabold leading-none tracking-tight text-slate-900 dark:text-white">
                {brand.name}
                <span className="text-kudiba-primary dark:text-emerald-400">{brand.accent}</span>
              </span>
              <span className="mt-1 text-[10px] font-semibold tracking-wide text-slate-400">
                {brand.tagline}
              </span>
            </span>
          </button>

          <nav className="hidden h-full items-center gap-1 lg:flex">
            {(['solucoes', 'setores'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onMouseEnter={() => {
                  setOpenMenu(key);
                  setSearchOpen(false);
                }}
                onClick={() => setOpenMenu(openMenu === key ? null : key)}
                aria-expanded={openMenu === key}
                className={`inline-flex h-full items-center gap-1.5 border-b-2 px-3 text-sm font-semibold transition-all duration-200 ease-in-out ${
                  openMenu === key
                    ? 'border-kudiba-primary text-kudiba-primary dark:border-emerald-400 dark:text-emerald-400'
                    : 'border-transparent text-slate-700 hover:text-kudiba-primary dark:text-slate-300 dark:hover:text-emerald-400'
                }`}
              >
                {key === 'solucoes' ? 'Funcionalidades' : 'Setores'}
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ease-in-out ${
                    openMenu === key ? 'rotate-180' : ''
                  }`}
                />
              </button>
            ))}
            {[
              { label: 'Clientes', id: 'clientes' },
              { label: 'Planos', id: 'planos' },
              { label: 'AGT', id: 'conformidade-agt' },
              { label: 'Contabilistas', id: 'contabilistas' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setOpenMenu(null)}
                onClick={() => goTo(item.id)}
                className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 transition-colors duration-200 ease-in-out hover:bg-emerald-50/70 hover:text-kudiba-primary dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-emerald-400"
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Alternar tema"
              className="rounded-xl p-2 text-slate-500 transition-all duration-200 ease-in-out hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              {themeMode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={tapPress}
              transition={{ duration: 0.22, ease: EASE_IN_OUT }}
              onClick={onOpenDemo}
              className="hidden rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-800 transition-all duration-300 ease-in-out hover:border-kudiba-primary hover:bg-emerald-50/60 hover:text-kudiba-primary dark:border-slate-700 dark:text-slate-200 dark:hover:border-emerald-500 dark:hover:bg-emerald-950/40 md:inline-flex"
            >
              Falar connosco
            </motion.button>
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={tapPress}
              transition={{ duration: 0.22, ease: EASE_IN_OUT }}
              onClick={onOpenLogin}
              className="landing-btn-primary px-4 py-2 text-xs"
            >
              Entrar <ArrowRight className="h-3.5 w-3.5" />
            </motion.button>
            <button
              type="button"
              onClick={() => setMobileOpen((open) => !open)}
              aria-label="Abrir menu"
              className="rounded-xl p-2 text-slate-600 transition-colors duration-200 ease-in-out hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {openMenu && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22, ease: EASE_IN_OUT }}
              onMouseLeave={() => setOpenMenu(null)}
              className="absolute left-0 right-0 top-full hidden border-b border-slate-200 bg-white/95 shadow-2xl backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 lg:block"
            >
              <div className="landing-container">
                {openMenu === 'solucoes' ? (
                  <div className="grid grid-cols-1 gap-8 p-8 lg:grid-cols-3">
                    {solutionGroups.map((group) => (
                      <div key={group.title}>
                        <p className="border-b border-slate-200 pb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-500 dark:border-slate-800">
                          {group.title}
                        </p>
                        <div className="mt-3 space-y-1">
                          {group.items.map((item) => {
                            const Icon = item.icon;
                            return (
                              <button
                                key={item.label}
                                type="button"
                                onClick={() => goTo('solucoes', item.module)}
                                className="group flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-200 ease-in-out hover:translate-x-1 hover:bg-emerald-50 dark:hover:bg-slate-800"
                              >
                                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-kudiba-primary dark:text-emerald-400" />
                                <span>
                                  <span className="block text-sm font-bold text-slate-900 transition-colors duration-200 group-hover:text-kudiba-primary dark:text-white dark:group-hover:text-emerald-400">
                                    {item.label}
                                  </span>
                                  <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                                    {item.desc}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-8">
                    <p className="border-b border-slate-200 pb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-500 dark:border-slate-800">
                      Feito para o seu tipo de negócio
                    </p>
                    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                      {sectors.map((sector) => {
                        const Icon = sector.icon;
                        return (
                          <button
                            key={sector.label}
                            type="button"
                            onClick={() => goTo(sector.target)}
                            className="landing-card group p-4 text-left"
                          >
                            <Icon className="h-5 w-5 text-kudiba-primary transition-transform duration-300 ease-in-out group-hover:scale-110 dark:text-emerald-400" />
                            <span className="mt-3 block text-xs font-bold text-slate-900 dark:text-white">
                              {sector.label}
                            </span>
                            <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                              {sector.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
              <div className="border-t border-slate-200 bg-slate-50/90 px-8 py-3.5 dark:border-slate-800 dark:bg-slate-950/90">
                <div className="landing-container flex items-center justify-between">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Dúvida sobre qual plano escolher? Ajudamos em poucos minutos.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenDemo();
                    }}
                    className="landing-text-link"
                  >
                    Falar com a equipa <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: EASE_IN_OUT }}
            className="overflow-hidden border-b border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 lg:hidden"
          >
            <div className="grid grid-cols-1 gap-1 p-4">
              {[
                { label: 'Quem já usa o Kudiba', id: 'clientes' },
                { label: 'Funcionalidades', id: 'solucoes' },
                { label: 'Quanto posso poupar?', id: 'calculadora' },
                { label: 'Certificação AGT', id: 'conformidade-agt' },
                { label: 'Planos e Preços', id: 'planos' },
                { label: 'Contabilistas', id: 'contabilistas' },
                { label: 'Dúvidas Frequentes', id: 'faq' },
              ].map((link) => (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => goTo(link.id)}
                  className="rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold text-slate-800 transition-colors duration-200 ease-in-out hover:bg-emerald-50 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  {link.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenDemo();
                }}
                className="landing-btn-primary mt-2 w-full text-xs"
              >
                Pedir demonstração <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};
