import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Receipt,
  Boxes,
  Calculator,
  Users,
  Building2,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { EASE_IN_OUT, VIEWPORT_CONFIG, fadeUpVariants, tapPress } from './motionConfig';
import type { WebsiteContent } from '../../../types/website';

export type LandingModuleId = 'invoicing' | 'accounting' | 'inventory' | 'payroll' | 'multi';

interface FeaturesShowcaseSectionProps {
  section: WebsiteContent['modulesSection'];
  activeTab: LandingModuleId;
  onSelectTab: (id: LandingModuleId) => void;
}

const moduleIcons: Record<LandingModuleId, typeof Receipt> = {
  invoicing: Receipt,
  accounting: Calculator,
  inventory: Boxes,
  payroll: Users,
  multi: Building2,
};

export const FeaturesShowcaseSection: React.FC<FeaturesShowcaseSectionProps> = ({
  section,
  activeTab,
  onSelectTab,
}) => {
  const modules = section.items;
  const current = modules.find((m) => m.id === activeTab) || modules[0];

  if (!current) return null;

  return (
    <section
      id="solucoes"
      className="border-b border-slate-200/90 bg-slate-50/50 py-16 dark:border-slate-800/90 dark:bg-slate-900/30 sm:py-24"
    >
      <div className="landing-container">
        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="max-w-2xl"
        >
          <span className="landing-eyebrow">{section.eyebrow}</span>
          <h2 className="landing-title">{section.title}</h2>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 sm:text-base">
            {section.subtitle}
          </p>
        </motion.div>

        <div className="mt-10 flex flex-wrap gap-2.5 border-b border-slate-200 pb-4 dark:border-slate-800">
          {modules.map((mod) => {
            const Icon = moduleIcons[mod.id] ?? Receipt;
            const isSelected = current.id === mod.id;
            return (
              <motion.button
                key={mod.id}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={tapPress}
                transition={{ duration: 0.22, ease: EASE_IN_OUT }}
                onClick={() => onSelectTab(mod.id)}
                className={`relative flex items-center gap-2.5 rounded-xl px-4 py-3 text-xs font-bold transition-colors duration-300 ease-in-out sm:text-sm ${
                  isSelected
                    ? 'text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-emerald-400 hover:text-kudiba-primary dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:text-emerald-400'
                }`}
              >
                {isSelected && (
                  <motion.span
                    layoutId="features-tab-pill"
                    transition={{ duration: 0.3, ease: EASE_IN_OUT }}
                    className="absolute inset-0 rounded-xl bg-slate-900 shadow-md dark:bg-emerald-600"
                  />
                )}
                <Icon
                  className={`relative z-10 h-4 w-4 ${isSelected ? 'text-emerald-300 dark:text-white' : 'text-slate-500'}`}
                />
                <span className="relative z-10">{mod.label}</span>
              </motion.button>
            );
          })}
        </div>

        <div className="mt-8 rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-950 sm:p-10">
          <AnimatePresence mode="wait">
            <motion.div
              key={current.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.32, ease: EASE_IN_OUT }}
              className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center"
            >
              <div className="lg:col-span-7">
                <span className="landing-eyebrow">{current.category}</span>
                <h3 className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white sm:text-3xl">
                  {current.title}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
                  {current.desc}
                </p>

                <ul className="mt-6 space-y-3 text-sm text-slate-700 dark:text-slate-200">
                  {current.bullets.map((bullet, index) => (
                    <motion.li
                      key={`${current.id}-${index}`}
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.28, delay: index * 0.05, ease: EASE_IN_OUT }}
                      className="flex items-start gap-2.5"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>{bullet}</span>
                    </motion.li>
                  ))}
                </ul>

                <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{current.legalRef}</span>
                </div>
              </div>

              <motion.div
                whileHover={{ y: -4 }}
                transition={{ duration: 0.28, ease: EASE_IN_OUT }}
                className="rounded-2xl border border-slate-200 bg-slate-50/80 p-6 shadow-sm transition-shadow duration-300 ease-in-out hover:shadow-md dark:border-slate-800 dark:bg-slate-900 lg:col-span-5"
              >
                <div className="flex items-center gap-2 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                  <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                    Em resumo
                  </span>
                </div>

                <div className="mt-4 space-y-4">
                  {current.stats.map((st, idx) => (
                    <div
                      key={`${st.label}-${idx}`}
                      className="flex items-center justify-between border-b border-slate-200/60 pb-3 last:border-b-0 last:pb-0 dark:border-slate-800"
                    >
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{st.label}</span>
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">{st.value}</span>
                    </div>
                  ))}
                </div>

                <div className="mt-6 rounded-xl border border-emerald-200/70 bg-emerald-50/70 p-4 text-xs text-slate-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-slate-300">
                  <p className="mb-1 font-bold text-slate-900 dark:text-white">Comece em até 48 horas</p>
                  <p>
                    Passamos os seus produtos e clientes do sistema antigo e ensinamos a sua equipa a usar tudo.
                  </p>
                </div>
              </motion.div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
};
