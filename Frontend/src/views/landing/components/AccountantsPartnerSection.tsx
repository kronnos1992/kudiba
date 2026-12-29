import React from 'react';
import { motion } from 'framer-motion';
import { FileSpreadsheet, CheckCircle2, Users2, Landmark } from 'lucide-react';
import { EASE_IN_OUT, VIEWPORT_CONFIG, fadeUpVariants, tapPress } from './motionConfig';

interface AccountantsPartnerSectionProps {
  onJoinProgram: () => void;
}

const sampleClients = [
  {
    name: 'D’FASCONTAS - Prestações de Serviços, Lda',
    meta: 'Luanda • SAF-T Mensal',
    badge: 'Validado',
  },
  {
    name: 'Farmácia Saúde Viva, Lda',
    meta: 'Luanda • PGC Classes 0-8',
    badge: 'Balancete pronto',
  },
  {
    name: 'TransKwanza Logística, Lda',
    meta: 'Luanda • Folha Salarial',
    badge: 'IRT & INSS 100%',
  },
];

export const AccountantsPartnerSection: React.FC<AccountantsPartnerSectionProps> = ({ onJoinProgram }) => {
  return (
    <section
      id="contabilistas"
      className="border-b border-slate-200/90 bg-white py-16 dark:border-slate-800/90 dark:bg-slate-950 sm:py-24"
    >
      <div className="landing-container">
        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 p-8 text-white shadow-2xl sm:p-12 lg:p-14"
        >
          <div
            className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-emerald-500/15 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-3.5 py-1.5 text-xs font-bold text-emerald-300">
                <Landmark className="h-4 w-4" />
                <span>Parceria Gratuita · Contabilistas (OPCA)</span>
              </div>

              <h2 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
                É Contabilista? <br />
                <span className="text-emerald-400">Aceda de graça às contas dos seus clientes.</span>
              </h2>

              <p className="mt-4 text-sm leading-relaxed text-slate-300 sm:text-base">
                Feche o mês muito mais depressa. Receba faturas, extratos e SAF-T prontos no seu painel, sem pedir papéis ou ficheiros por WhatsApp.
              </p>

              <div className="mt-6 space-y-3.5 text-xs text-slate-200 sm:text-sm">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>
                    <strong>Conta de auditor grátis:</strong> entre nas empresas dos seus clientes sem pagar nada.
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>
                    <strong>SAF-T pronto a entregar:</strong> validado para não dar erro no portal da AGT.
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>
                    <strong>Balancetes e mapas do PGC:</strong> tudo organizado para fechar o Modelo 1 sem stress.
                  </span>
                </div>
              </div>

              <div className="mt-8 flex flex-wrap gap-4">
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={tapPress}
                  transition={{ duration: 0.22, ease: EASE_IN_OUT }}
                  onClick={onJoinProgram}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3.5 text-xs font-bold text-white shadow-lg shadow-emerald-950/30 transition-colors duration-300 ease-in-out hover:bg-emerald-500 sm:text-sm"
                >
                  <Users2 className="h-4 w-4" />
                  <span>Quero o acesso grátis</span>
                </motion.button>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-950/75 p-6 backdrop-blur lg:col-span-5">
              <h3 className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
                <FileSpreadsheet className="h-4 w-4" />
                Painel do Contabilista
              </h3>
              <div className="space-y-3 text-xs">
                {sampleClients.map((client) => (
                  <motion.div
                    key={client.name}
                    whileHover={{ x: 4 }}
                    transition={{ duration: 0.24, ease: EASE_IN_OUT }}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 transition-colors duration-200 ease-in-out hover:border-emerald-500/40"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-white">{client.name}</p>
                      <p className="text-[11px] text-slate-400">{client.meta}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                      {client.badge}
                    </span>
                  </motion.div>
                ))}
              </div>

              <p className="mt-4 text-center text-[11px] text-slate-400">
                Troque de empresa cliente com um clique, tudo no mesmo sítio.
              </p>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
};
