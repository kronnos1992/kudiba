import React from 'react';
import { motion } from 'framer-motion';
import { Check, X } from 'lucide-react';
import { EASE_IN_OUT, VIEWPORT_CONFIG, cardItemVariants, fadeUpVariants, staggerContainerVariants } from './motionConfig';

export const ComparisonSection: React.FC = () => {
  const comparisonItems = [
    {
      criteria: 'Preço e moeda',
      traditional: 'Cobrado em dólares ou euros — o preço sobe sempre que o câmbio muda.',
      kudiba: 'Pago 100% em Kwanzas, com valor fixo e previsível o ano todo.',
    },
    {
      criteria: 'Quando a internet falha',
      traditional: 'O balcão pára e o cliente fica à espera para receber a fatura.',
      kudiba: 'Continua a vender e a imprimir talões offline. Tudo sincroniza depois.',
    },
    {
      criteria: 'Equipamentos e servidor',
      traditional: 'Exige servidor caro e licenças extras de base de dados.',
      kudiba: 'Leve e simples — funciona nos computadores que a sua empresa já tem.',
    },
    {
      criteria: 'Apoio técnico',
      traditional: 'Demora dias à espera de resposta de fora do país.',
      kudiba: 'Apoio rápido e direto com a nossa equipa em Angola, por telefone ou WhatsApp.',
    },
    {
      criteria: 'Mudanças da AGT',
      traditional: 'Cada atualização legal é cobrada à parte.',
      kudiba: 'Atualizações da AGT e SAF-T já incluídas no seu plano.',
    },
  ];

  return (
    <section
      id="vantagens"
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
          <span className="landing-eyebrow">Porquê escolher o Kudiba</span>
          <h2 className="landing-title">A diferença na prática</h2>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 sm:text-base">
            Compare de forma simples um sistema antigo com o Kudiba ERP.
          </p>
        </motion.div>

        <motion.div
          variants={staggerContainerVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="mt-10 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950"
        >
          <div className="grid grid-cols-12 border-b border-slate-200 bg-slate-100/80 p-4 text-xs font-bold uppercase tracking-wider text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 sm:p-5">
            <div className="col-span-12 sm:col-span-4">O que importa</div>
            <div className="col-span-12 mt-2 text-slate-500 sm:col-span-4 sm:mt-0">Sistemas antigos</div>
            <div className="col-span-12 mt-2 font-extrabold text-emerald-800 dark:text-emerald-400 sm:col-span-4 sm:mt-0">
              Kudiba ERP
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {comparisonItems.map((item) => (
              <motion.div
                key={item.criteria}
                variants={cardItemVariants}
                transition={{ duration: 0.28, ease: EASE_IN_OUT }}
                className="grid grid-cols-12 items-center p-5 text-sm transition-colors duration-300 ease-in-out hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20"
              >
                <div className="col-span-12 mb-2 font-bold text-slate-900 dark:text-white sm:col-span-4 sm:mb-0">
                  {item.criteria}
                </div>
                <div className="col-span-12 mb-2 flex items-start gap-2.5 pr-4 text-slate-500 dark:text-slate-400 sm:col-span-4 sm:mb-0">
                  <X className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  <span className="text-xs sm:text-sm">{item.traditional}</span>
                </div>
                <div className="col-span-12 flex items-start gap-2.5 font-medium text-slate-900 dark:text-emerald-300 sm:col-span-4">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-xs sm:text-sm">{item.kudiba}</span>
                </div>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </div>
    </section>
  );
};
