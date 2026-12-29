import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Building2, Check, FileSpreadsheet, Store } from 'lucide-react';
import type { LandingModuleId } from './FeaturesShowcaseSection';
import {
  EASE_IN_OUT,
  VIEWPORT_CONFIG,
  cardItemVariants,
  fadeUpVariants,
  staggerContainerVariants,
  tapPress,
} from './motionConfig';

interface SolutionsByAudienceSectionProps {
  onSelectModule: (id: LandingModuleId) => void;
  onOpenDemo: () => void;
}

const audiences = [
  {
    badge: 'Lojas & Pequenos Negócios',
    title: 'Kudiba Comercial',
    icon: Store,
    description: 'Para lojas, farmácias, mini mercados e oficinas que querem faturar rápido sem gastar em servidores caros.',
    features: ['Faturas com QR Code AGT', 'Caixa funciona sem internet', 'Controlo de stock simples', 'SAF-T pronto todos os meses'],
    module: 'invoicing' as LandingModuleId,
  },
  {
    badge: 'Empresas em Crescimento',
    title: 'Kudiba Integrado',
    icon: Building2,
    description: 'Para empresas que querem ligar vendas, armazéns, salários e dinheiro num único programa.',
    features: ['Vários armazéns e validades', 'Salários com IRT e INSS', 'Controlo de caixa e bancos', 'Resumo de todas as lojas'],
    module: 'multi' as LandingModuleId,
  },
  {
    badge: 'Gabinetes de Contabilidade',
    title: 'Kudiba Contabilistas',
    icon: FileSpreadsheet,
    description: 'Para contabilistas que acompanham vários clientes e querem fechar o mês sem papelada.',
    features: ['Acesso grátis aos clientes', 'SAF-T validado sem erros', 'Balancetes prontos num clique', 'Mapas fiscais organizados'],
    module: 'accounting' as LandingModuleId,
  },
];

const sectors = [
  'Farmácias',
  'Seguradoras',
  'Mini Mercados',
  'Transportadoras',
  'Comércio & Lojas',
  'Serviços',
  'Restauração',
  'Logística',
];

export const SolutionsByAudienceSection: React.FC<SolutionsByAudienceSectionProps> = ({
  onSelectModule,
  onOpenDemo,
}) => {
  return (
    <section className="border-b border-slate-200 bg-white py-16 dark:border-slate-800 dark:bg-slate-950 sm:py-24">
      <div className="landing-container">
        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="max-w-2xl"
        >
          <span className="landing-eyebrow">Feito para cada negócio</span>
          <h2 className="landing-title">Simples para começar, forte para crescer</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
            Quer tenha uma única loja ou várias filiais em Angola, o Kudiba adapta-se ao tamanho da sua empresa.
          </p>
        </motion.div>

        <motion.div
          variants={staggerContainerVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3"
        >
          {audiences.map((audience) => {
            const Icon = audience.icon;
            return (
              <motion.article
                key={audience.title}
                variants={cardItemVariants}
                whileHover={{ y: -6 }}
                transition={{ duration: 0.28, ease: EASE_IN_OUT }}
                className="landing-card group flex flex-col p-6 sm:p-7"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-kudiba-primary transition-all duration-300 ease-in-out group-hover:scale-105 group-hover:bg-kudiba-primary group-hover:text-white dark:bg-emerald-950/60 dark:text-emerald-400 dark:group-hover:bg-emerald-600 dark:group-hover:text-white">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    {audience.badge}
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-extrabold text-slate-900 dark:text-white">{audience.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400 sm:text-sm">
                  {audience.description}
                </p>
                <ul className="mt-5 flex-1 space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
                  {audience.features.map((feature) => (
                    <li key={feature} className="flex items-center gap-2">
                      <Check className="h-4 w-4 shrink-0 text-kudiba-primary dark:text-emerald-400" />
                      {feature}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => onSelectModule(audience.module)}
                  className="landing-text-link mt-6 border-t border-slate-100 pt-4 dark:border-slate-800"
                >
                  Ver detalhes <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </motion.article>
            );
          })}
        </motion.div>

        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="mt-8 flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-slate-50 p-6 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Funciona muito bem para
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {sectors.map((sector) => (
                <motion.span
                  key={sector}
                  whileHover={{ y: -2 }}
                  transition={{ duration: 0.2, ease: EASE_IN_OUT }}
                  className="rounded-full border border-slate-200 bg-white px-3.5 py-1 text-xs font-semibold text-slate-700 transition-colors duration-200 ease-in-out hover:border-emerald-400 hover:text-kudiba-primary dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:text-emerald-400"
                >
                  {sector}
                </motion.span>
              ))}
            </div>
          </div>
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={tapPress}
            transition={{ duration: 0.22, ease: EASE_IN_OUT }}
            onClick={onOpenDemo}
            className="landing-btn-outline shrink-0 text-xs"
          >
            Falar com a equipa <ArrowRight className="h-3.5 w-3.5" />
          </motion.button>
        </motion.div>
      </div>
    </section>
  );
};
