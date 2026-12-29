import React from 'react';
import { motion } from 'framer-motion';
import { Check, ArrowRight, ShieldCheck } from 'lucide-react';
import type { WebsiteContent } from '../../../types/website';
import {
  EASE_IN_OUT,
  VIEWPORT_CONFIG,
  cardItemVariants,
  fadeUpVariants,
  staggerContainerVariants,
  tapPress,
} from './motionConfig';

interface PricingSectionProps {
  section: WebsiteContent['pricingSection'];
  onSelectPlan: (planName: string) => void;
}

export const PricingSection: React.FC<PricingSectionProps> = ({ section, onSelectPlan }) => {
  return (
    <section
      id="planos"
      className="border-b border-slate-200/90 bg-slate-50/70 py-16 dark:border-slate-800/90 dark:bg-slate-900/40 sm:py-24"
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

        <motion.div
          variants={staggerContainerVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="mt-12 grid grid-cols-1 items-stretch gap-7 lg:grid-cols-3"
        >
          {section.plans.map((p) => (
            <motion.div
              key={p.id || p.name}
              variants={cardItemVariants}
              whileHover={{ y: -6 }}
              transition={{ duration: 0.28, ease: EASE_IN_OUT }}
              className={`relative flex flex-col justify-between rounded-3xl border p-7 transition-shadow duration-300 ease-in-out sm:p-8 ${
                p.popular
                  ? 'border-2 border-emerald-700 bg-white shadow-xl shadow-emerald-950/10 hover:shadow-2xl hover:shadow-emerald-950/15 dark:border-emerald-500 dark:bg-slate-900'
                  : 'border-slate-200 bg-white shadow-sm hover:border-emerald-400/60 hover:shadow-xl dark:border-slate-800 dark:bg-slate-950 dark:hover:border-emerald-500/50'
              }`}
            >
              {p.popular && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-emerald-700 px-4 py-1 text-[11px] font-extrabold uppercase tracking-wider text-white shadow-md dark:bg-emerald-600">
                  Mais escolhido
                </div>
              )}

              <div>
                <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">{p.name}</h3>
                <p className="mt-2 min-h-[36px] text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {p.subtitle}
                </p>

                <div className="mt-6 flex items-baseline gap-1.5">
                  <span className="font-mono text-4xl font-black text-slate-900 dark:text-white">{p.priceAoa}</span>
                  <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">{p.period}</span>
                </div>
                <p className="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">{p.billingNote}</p>

                <div className="mt-4 inline-block rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {p.terminals}
                </div>

                <ul className="mt-7 space-y-3 border-t border-slate-100 pt-6 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300 sm:text-sm">
                  {p.features.map((feat, idx) => (
                    <li key={`${p.id}-feat-${idx}`} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8 border-t border-slate-100 pt-6 dark:border-slate-800">
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={tapPress}
                  transition={{ duration: 0.22, ease: EASE_IN_OUT }}
                  onClick={() => onSelectPlan(p.name)}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold transition-all duration-300 ease-in-out ${
                    p.popular
                      ? 'bg-emerald-700 text-white shadow-md hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500'
                      : 'border border-slate-300 bg-white text-slate-800 hover:border-emerald-600 hover:bg-emerald-50/50 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-500 dark:hover:bg-emerald-950/30 dark:hover:text-emerald-400'
                  }`}
                >
                  <span>{p.buttonText}</span>
                  <ArrowRight className="h-4 w-4" />
                </motion.button>
              </div>
            </motion.div>
          ))}
        </motion.div>

        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="mt-10 flex flex-col items-center justify-between gap-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:p-7"
        >
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white sm:text-base">
                {section.customTitle}
              </h4>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{section.customSubtitle}</p>
            </div>
          </div>
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={tapPress}
            transition={{ duration: 0.22, ease: EASE_IN_OUT }}
            onClick={() => onSelectPlan('Plano à Medida / Várias Lojas')}
            className="shrink-0 rounded-xl bg-slate-900 px-5 py-3 text-xs font-bold text-white transition-colors duration-300 ease-in-out hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            {section.customButton}
          </motion.button>
        </motion.div>
      </div>
    </section>
  );
};
