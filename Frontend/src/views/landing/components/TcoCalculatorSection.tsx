import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { TrendingDown, CheckCircle2, ArrowRight } from 'lucide-react';
import { EASE_IN_OUT, VIEWPORT_CONFIG, fadeUpVariants, tapPress } from './motionConfig';

interface TcoCalculatorSectionProps {
  onOpenDemoWithPlan?: (planDetails: string) => void;
}

export const TcoCalculatorSection: React.FC<TcoCalculatorSectionProps> = ({ onOpenDemoWithPlan }) => {
  const [terminals, setTerminals] = useState<number>(4);
  const [hasDedicatedServer, setHasDedicatedServer] = useState<boolean>(true);

  const usdExchangeRate = 950;

  const calculateLegacyCostAoa = () => {
    const licensePerTerminalUsd = 700;
    const maintenancePerYearUsd = 800;
    const dbServerCostUsd = hasDedicatedServer ? 1600 : 0;
    const totalUsd = terminals * licensePerTerminalUsd + maintenancePerYearUsd + dbServerCostUsd;
    return Math.round(totalUsd * usdExchangeRate);
  };

  const calculateKudibaCostAoa = () => {
    const baseCost = 480000;
    const additionalTerminalsCost = terminals > 3 ? (terminals - 3) * 90000 : 0;
    return baseCost + additionalTerminalsCost;
  };

  const legacyTotal = calculateLegacyCostAoa();
  const kudibaTotal = calculateKudibaCostAoa();
  const annualSavingsAoa = Math.max(0, legacyTotal - kudibaTotal);
  const savingsPercentage = Math.round((annualSavingsAoa / legacyTotal) * 100);

  const handleApplySavings = () => {
    const details = `Simulação: ${terminals} postos, poupança estimada de ${annualSavingsAoa.toLocaleString('pt-AO')} Kz/ano`;
    if (onOpenDemoWithPlan) {
      onOpenDemoWithPlan(details);
    }
  };

  return (
    <section
      id="calculadora"
      className="border-b border-slate-200/90 bg-white py-16 dark:border-slate-800/90 dark:bg-slate-950 sm:py-24"
    >
      <div className="landing-container">
        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="max-w-2xl"
        >
          <span className="landing-eyebrow">Simulador de Poupança</span>
          <h2 className="landing-title">Veja quanto pode poupar por ano</h2>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 sm:text-base">
            Compare o custo de pagar licenças em dólares com um plano fixo em Kwanzas no Kudiba.
          </p>
        </motion.div>

        <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          <motion.div
            variants={fadeUpVariants}
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT_CONFIG}
            className="rounded-2xl border border-slate-200 bg-slate-50 p-6 dark:border-slate-800 dark:bg-slate-900 sm:p-8 lg:col-span-7"
          >
            <div>
              <div className="flex items-center justify-between gap-4">
                <label htmlFor="terminals-range" className="text-sm font-bold text-slate-900 dark:text-white">
                  Quantos computadores ou caixas usa?
                </label>
                <span className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-sm font-extrabold text-white dark:bg-emerald-600">
                  {terminals} {terminals === 1 ? 'posto' : 'postos'}
                </span>
              </div>
              <input
                id="terminals-range"
                type="range"
                min="1"
                max="25"
                value={terminals}
                onChange={(e) => setTerminals(Number(e.target.value))}
                className="mt-5 w-full cursor-pointer accent-emerald-600"
              />
              <div className="mt-2 flex justify-between text-[11px] font-medium text-slate-500">
                <span>1 posto (1 loja)</span>
                <span>8 postos (PME)</span>
                <span>25 postos (Várias lojas)</span>
              </div>
            </div>

            <div className="mt-8 border-t border-slate-200 pt-6 dark:border-slate-800">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Paga servidor próprio ou licenças extras?
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Custos anuais com servidor dedicado e base de dados à parte.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <motion.button
                    type="button"
                    whileTap={tapPress}
                    onClick={() => setHasDedicatedServer(true)}
                    className={`rounded-xl px-4 py-2 text-xs font-bold transition-all duration-200 ease-in-out ${
                      hasDedicatedServer
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'bg-slate-200 text-slate-600 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                    }`}
                  >
                    Sim
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={tapPress}
                    onClick={() => setHasDedicatedServer(false)}
                    className={`rounded-xl px-4 py-2 text-xs font-bold transition-all duration-200 ease-in-out ${
                      !hasDedicatedServer
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'bg-slate-200 text-slate-600 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                    }`}
                  >
                    Não
                  </motion.button>
                </div>
              </div>
            </div>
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
            <div className="rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 p-7 text-white shadow-2xl sm:p-8">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">
                  <TrendingDown className="h-3.5 w-3.5" />
                  Poupe até {savingsPercentage}%
                </span>
                <span className="text-xs text-slate-400">Por ano</span>
              </div>

              <div className="mt-6">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Poupança estimada
                </p>
                <p className="mt-1 font-mono text-4xl font-black tracking-tight text-amber-300 sm:text-5xl">
                  {annualSavingsAoa.toLocaleString('pt-AO')}{' '}
                  <span className="text-2xl font-bold text-white">Kz</span>
                </p>
                <p className="mt-2 text-xs text-slate-300">
                  Dinheiro que fica na sua empresa em vez de ir para licenças caras.
                </p>
              </div>

              <div className="mt-6 space-y-3 border-t border-white/10 pt-6 text-xs">
                <div>
                  <div className="mb-1 flex justify-between text-slate-300">
                    <span>Sistemas tradicionais (em USD)</span>
                    <span className="font-mono font-bold text-rose-300">
                      {legacyTotal.toLocaleString('pt-AO')} Kz/ano
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div className="h-full w-full rounded-full bg-rose-500" />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-slate-300">
                    <span>Kudiba ERP (preço fixo)</span>
                    <span className="font-mono font-bold text-emerald-400">
                      {kudibaTotal.toLocaleString('pt-AO')} Kz/ano
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <motion.div
                      animate={{ width: `${Math.max(15, 100 - savingsPercentage)}%` }}
                      transition={{ duration: 0.45, ease: EASE_IN_OUT }}
                      className="h-full rounded-full bg-emerald-400"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-6 space-y-2 text-xs text-slate-300">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>Sem surpresas com o câmbio — 100% em Kwanzas</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>Ajudamos na mudança sem parar as vendas</span>
                </div>
              </div>

              <motion.button
                type="button"
                whileHover={{ y: -2 }}
                whileTap={tapPress}
                transition={{ duration: 0.25, ease: EASE_IN_OUT }}
                onClick={handleApplySavings}
                className="mt-7 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-emerald-950/30 transition-colors duration-300 ease-in-out hover:bg-emerald-500"
              >
                <span>Pedir proposta com este valor</span>
                <ArrowRight className="h-4 w-4" />
              </motion.button>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
