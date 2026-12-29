import React from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, FileCheck, QrCode, CheckCircle2, Award, Landmark } from 'lucide-react';
import { EASE_IN_OUT, VIEWPORT_CONFIG, cardItemVariants, fadeUpVariants, staggerContainerVariants } from './motionConfig';

const complianceCards = [
  {
    icon: ShieldCheck,
    title: 'Assinatura digital automática',
    desc: 'Cada fatura sai assinada e protegida, com os 4 dígitos de controlo obrigatórios.',
  },
  {
    icon: QrCode,
    title: 'QR Code oficial',
    desc: 'Impresso tanto em faturas A4 como nos talões de balcão (80mm).',
  },
  {
    icon: FileCheck,
    title: 'SAF-T sem erros',
    desc: 'Gere o ficheiro do mês em segundos e suba no portal da AGT sem rejeições.',
  },
  {
    icon: Award,
    title: 'Verificação de alvarás',
    desc: 'Confirme facilmente se os seus fornecedores estão regulares antes de comprar.',
  },
];

export const AgtComplianceSection: React.FC<{ agtCertNumber?: string }> = ({
  agtCertNumber = 'FE/528/AGT/2026',
}) => {
  return (
    <section
      id="conformidade-agt"
      className="border-b border-slate-200/90 bg-white py-16 dark:border-slate-800/90 dark:bg-slate-950 sm:py-24"
    >
      <div className="landing-container">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
          <motion.div
            variants={fadeUpVariants}
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT_CONFIG}
            className="lg:col-span-7"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-700/20 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Landmark className="h-4 w-4" />
              <span>Certificado em Angola · AGT</span>
            </div>

            <h2 className="landing-title mt-4">Em dia com a AGT, sem complicações</h2>

            <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
              O Kudiba foi feito de raiz para cumprir o <strong>Decreto Presidencial n.º 71/25</strong>. A sua empresa trabalha descansada e pronta para qualquer auditoria.
            </p>

            <motion.div
              variants={staggerContainerVariants}
              initial="hidden"
              whileInView="visible"
              viewport={VIEWPORT_CONFIG}
              className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2"
            >
              {complianceCards.map((item) => {
                const Icon = item.icon;
                return (
                  <motion.div
                    key={item.title}
                    variants={cardItemVariants}
                    whileHover={{ y: -4 }}
                    transition={{ duration: 0.26, ease: EASE_IN_OUT }}
                    className="rounded-2xl border border-slate-200 bg-slate-50/80 p-5 transition-all duration-300 ease-in-out hover:border-emerald-400/60 hover:bg-white hover:shadow-md dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-emerald-500/50 dark:hover:bg-slate-900"
                  >
                    <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
                      <Icon className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                      <span>{item.title}</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{item.desc}</p>
                  </motion.div>
                );
              })}
            </motion.div>
          </motion.div>

          <motion.div
            variants={fadeUpVariants}
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT_CONFIG}
            whileHover={{ y: -4 }}
            transition={{ duration: 0.28, ease: EASE_IN_OUT }}
            className="lg:col-span-5"
          >
            <div className="rounded-3xl border border-slate-200 bg-gradient-to-b from-slate-50 to-white p-7 shadow-lg shadow-slate-900/5 dark:border-slate-800 dark:from-slate-900 dark:to-slate-950 sm:p-8">
              <div className="flex items-center justify-between border-b border-slate-200 pb-5 dark:border-slate-800">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
                    Software Certificado
                  </span>
                  <h3 className="mt-1 font-mono text-2xl font-black text-slate-900 dark:text-white">
                    {agtCertNumber}
                  </h3>
                </div>
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-md">
                  <ShieldCheck className="h-8 w-8" />
                </div>
              </div>

              <div className="mt-6 space-y-3 text-xs">
                {[
                  { label: 'Entidade', value: 'AGT · República de Angola' },
                  { label: 'Faturação', value: 'Decreto Presidencial n.º 71/25' },
                  { label: 'Contabilidade', value: 'PGC Angolano (Decreto 82/01)' },
                  { label: 'Salários', value: 'Lei 12/23 & Tabela IRT 28/20' },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex justify-between border-b border-slate-200/70 py-1.5 dark:border-slate-800"
                  >
                    <span className="text-slate-500">{row.label}:</span>
                    <span className="font-bold text-slate-900 dark:text-white">{row.value}</span>
                  </div>
                ))}
                <div className="flex justify-between py-1.5">
                  <span className="text-slate-500">Sistema:</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">Kudiba ERP</span>
                </div>
              </div>

              <div className="mt-6 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4 text-center text-xs font-medium text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                <CheckCircle2 className="mr-1.5 -mt-0.5 inline h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                <span>Todas as atualizações fiscais estão incluídas no seu plano.</span>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
