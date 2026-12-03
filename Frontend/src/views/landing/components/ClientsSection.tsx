import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Briefcase,
  Building2,
  CheckCircle2,
  MapPin,
  Pill,
  Shield,
  ShoppingBasket,
  Truck,
} from 'lucide-react';
import { EASE_IN_OUT, VIEWPORT_CONFIG, fadeUpVariants, tapPress } from './motionConfig';
import type { WebsiteClientItem, WebsiteClientSector, WebsiteContent } from '../../../types/website';

interface ClientsSectionProps {
  section: WebsiteContent['clientsSection'];
  onOpenDemo: () => void;
}

type ClientSector = 'todos' | WebsiteClientSector;

const FIXED_CLIENTS_COUNT = 6;

const filters: { id: ClientSector; label: string; icon: typeof Building2 }[] = [
  { id: 'todos', label: 'Todos', icon: Building2 },
  { id: 'servicos', label: 'Comércio & Serviços', icon: Briefcase },
  { id: 'farmacia', label: 'Farmácias', icon: Pill },
  { id: 'seguradora', label: 'Seguradoras', icon: Shield },
  { id: 'minimercado', label: 'Mini Mercados', icon: ShoppingBasket },
  { id: 'transportadora', label: 'Transportadora', icon: Truck },
];

const sectorStyle: Record<
  Exclude<ClientSector, 'todos'>,
  { badge: string; avatar: string; icon: typeof Building2 }
> = {
  servicos: {
    badge: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    avatar: 'bg-emerald-700 text-white dark:bg-emerald-600',
    icon: Briefcase,
  },
  farmacia: {
    badge: 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300',
    avatar: 'bg-teal-600 text-white dark:bg-teal-500',
    icon: Pill,
  },
  seguradora: {
    badge: 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
    avatar: 'bg-slate-800 text-white dark:bg-sky-600',
    icon: Shield,
  },
  minimercado: {
    badge: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    avatar: 'bg-amber-600 text-white dark:bg-amber-500',
    icon: ShoppingBasket,
  },
  transportadora: {
    badge: 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
    avatar: 'bg-indigo-600 text-white dark:bg-indigo-500',
    icon: Truck,
  },
};

const ClientCardBody: React.FC<{ client: WebsiteClientItem }> = ({ client }) => {
  const style = sectorStyle[client.sector] ?? sectorStyle.servicos;
  const SectorIcon = style.icon;

  return (
    <>
      <div>
        {client.logoUrl ? (
          <div className="mb-4 flex h-16 items-center justify-start rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2 transition-colors duration-300 ease-in-out group-hover:border-emerald-200 group-hover:bg-white dark:border-slate-800 dark:bg-white/95">
            <img
              src={client.logoUrl}
              alt={`Logótipo ${client.name}`}
              loading="lazy"
              className="h-11 w-auto max-w-[190px] object-contain transition-transform duration-300 ease-in-out group-hover:scale-[1.03]"
            />
          </div>
        ) : (
          <div className="mb-3 flex items-center gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold tracking-wide shadow-sm transition-transform duration-300 ease-in-out group-hover:scale-105 ${style.avatar}`}
            >
              {client.initials}
            </div>
          </div>
        )}

        <div className="min-w-0">
          <h3 className="truncate text-sm font-extrabold text-slate-900 transition-colors duration-300 ease-in-out group-hover:text-kudiba-primary dark:text-white dark:group-hover:text-emerald-400">
            {client.name}
          </h3>
          <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
            {client.legalName}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${style.badge}`}
          >
            <SectorIcon className="h-3 w-3" />
            {client.sectorLabel}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <MapPin className="h-3 w-3 text-slate-400" />
            {client.location}
          </span>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] dark:border-slate-800/80">
        <span className="font-medium text-slate-500 dark:text-slate-400">{client.highlight}</span>
        <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Cliente ativo
        </span>
      </div>
    </>
  );
};

export const ClientsSection: React.FC<ClientsSectionProps> = ({ section, onOpenDemo }) => {
  const [activeFilter, setActiveFilter] = useState<ClientSector>('todos');
  const clients = section.items.filter((item) => item.active !== false);

  const filteredClients =
    activeFilter === 'todos' ? clients : clients.filter((client) => client.sector === activeFilter);

  const fixedClients = filteredClients.slice(0, FIXED_CLIENTS_COUNT);
  const carouselClients = filteredClients.slice(FIXED_CLIENTS_COUNT);

  const countFor = (sector: ClientSector) =>
    sector === 'todos' ? clients.length : clients.filter((client) => client.sector === sector).length;

  return (
    <section
      id="clientes"
      className="border-b border-slate-200/90 bg-slate-50/70 py-16 dark:border-slate-800 dark:bg-slate-900/35 sm:py-24"
    >
      <div className="landing-container">
        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between"
        >
          <div className="max-w-2xl">
            <span className="landing-eyebrow">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {section.eyebrow}
            </span>
            <h2 className="landing-title">{section.title}</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
              {section.subtitle}
            </p>
          </div>

          <div className="inline-flex items-center gap-3 self-start rounded-2xl border border-emerald-200/80 bg-white px-4 py-3 shadow-sm dark:border-emerald-900/60 dark:bg-slate-900 lg:self-auto">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 font-mono text-sm font-black text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              {clients.length}+
            </span>
            <div>
              <p className="text-xs font-extrabold text-slate-900 dark:text-white">Empresas ativas</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Em vários setores de Angola</p>
            </div>
          </div>
        </motion.div>

        <div className="mt-8 flex flex-wrap gap-2">
          {filters.map((filter) => {
            const Icon = filter.icon;
            const isSelected = activeFilter === filter.id;
            return (
              <motion.button
                key={filter.id}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={tapPress}
                transition={{ duration: 0.22, ease: EASE_IN_OUT }}
                onClick={() => setActiveFilter(filter.id)}
                className={`relative inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition-colors duration-300 ease-in-out ${
                  isSelected
                    ? 'text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-emerald-400 hover:text-kudiba-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:text-emerald-400'
                }`}
              >
                {isSelected && (
                  <motion.span
                    layoutId="clients-filter-pill"
                    transition={{ duration: 0.3, ease: EASE_IN_OUT }}
                    className="absolute inset-0 rounded-full bg-slate-900 shadow-sm dark:bg-emerald-600"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">{filter.label}</span>
                <span
                  className={`relative z-10 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    isSelected
                      ? 'bg-white/15 text-white'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {countFor(filter.id)}
                </span>
              </motion.button>
            );
          })}
        </div>

        <motion.div
          layout
          transition={{ duration: 0.32, ease: EASE_IN_OUT }}
          className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <AnimatePresence mode="popLayout">
            {fixedClients.map((client) => (
              <motion.article
                key={client.id}
                layout
                initial={{ opacity: 0, y: 14, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                whileHover={{ y: -5 }}
                transition={{ duration: 0.28, ease: EASE_IN_OUT }}
                className="group relative flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm transition-colors duration-300 ease-in-out hover:border-emerald-500/50 hover:shadow-xl hover:shadow-emerald-950/5 dark:border-slate-800 dark:bg-slate-950/90 dark:hover:border-emerald-500/50"
              >
                <ClientCardBody client={client} />
              </motion.article>
            ))}
          </AnimatePresence>
        </motion.div>

        {carouselClients.length > 0 && (
          <div className="mt-8">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Mais empresas no Kudiba ({carouselClients.length})
              </p>
              <span className="text-[11px] text-slate-400">Passe o rato para pausar</span>
            </div>

            <div className="relative overflow-hidden py-2">
              <div
                className="pointer-events-none absolute inset-y-0 left-0 z-10 w-10 bg-gradient-to-r from-slate-50 via-slate-50/80 to-transparent dark:from-slate-950 dark:via-slate-950/80 sm:w-16"
                aria-hidden="true"
              />
              <div
                className="pointer-events-none absolute inset-y-0 right-0 z-10 w-10 bg-gradient-to-l from-slate-50 via-slate-50/80 to-transparent dark:from-slate-950 dark:via-slate-950/80 sm:w-16"
                aria-hidden="true"
              />

              <div className="animate-clients-marquee flex w-max gap-4">
                {[...carouselClients, ...carouselClients].map((client, idx) => (
                  <article
                    key={`carousel-${client.id}-${idx}`}
                    className="group flex w-[290px] shrink-0 flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm transition-all duration-300 ease-in-out hover:-translate-y-1.5 hover:border-emerald-500/50 hover:shadow-xl hover:shadow-emerald-950/5 dark:border-slate-800 dark:bg-slate-950/90 dark:hover:border-emerald-500/50 sm:w-[320px]"
                  >
                    <ClientCardBody client={client} />
                  </article>
                ))}
              </div>
            </div>
          </div>
        )}

        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="mt-10 flex flex-col items-start justify-between gap-4 rounded-2xl border border-emerald-200/70 bg-gradient-to-r from-emerald-50/90 via-white to-slate-50 p-6 shadow-sm dark:border-emerald-900/50 dark:from-emerald-950/40 dark:via-slate-900 dark:to-slate-900 sm:flex-row sm:items-center"
        >
          <div>
            <p className="text-sm font-extrabold text-slate-900 dark:text-white">{section.ctaTitle}</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{section.ctaSubtitle}</p>
          </div>
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={tapPress}
            transition={{ duration: 0.25, ease: EASE_IN_OUT }}
            onClick={onOpenDemo}
            className="landing-btn-primary shrink-0 text-xs"
          >
            {section.ctaButton}
            <ArrowRight className="h-3.5 w-3.5" />
          </motion.button>
        </motion.div>
      </div>
    </section>
  );
};
