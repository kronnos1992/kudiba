import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCheck,
  LayoutDashboard,
  QrCode,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { EASE_IN_OUT, tapPress } from './motionConfig';
import type { WebsiteContent, WebsiteHeroVisual } from '../../../types/website';

interface HeroSectionProps {
  hero: WebsiteContent['hero'];
  onOpenDemo: () => void;
  onOpenLogin: () => void;
}

const visualGradients: Record<WebsiteHeroVisual, string> = {
  fiscal: 'from-emerald-950 via-slate-900 to-slate-950',
  pos: 'from-teal-950 via-slate-900 to-slate-950',
  gestao: 'from-slate-900 via-emerald-950 to-slate-950',
};

const SlideVisual: React.FC<{ id: WebsiteHeroVisual }> = ({ id }) => {
  if (id === 'fiscal') {
    return (
      <motion.div
        whileHover={{ y: -6, scale: 1.01 }}
        transition={{ duration: 0.3, ease: EASE_IN_OUT }}
        className="w-full max-w-md rounded-2xl border border-white/15 bg-white p-5 text-slate-900 shadow-2xl shadow-black/30"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Fatura Emitida</p>
            <p className="mt-0.5 text-sm font-extrabold">FT 2026/000184 · AGT</p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-800">
            <CheckCircle2 className="h-3 w-3" /> Validada
          </span>
        </div>
        <div className="mt-4 space-y-2.5 text-xs">
          <div className="flex justify-between text-slate-500">
            <span>Cliente</span>
            <span className="font-bold text-slate-900">Farmácia Saúde Viva, Lda</span>
          </div>
          <div className="flex justify-between text-slate-500">
            <span>NIF</span>
            <span className="font-mono font-bold text-slate-900">5001994999</span>
          </div>
          <div className="flex justify-between text-slate-500">
            <span>Total</span>
            <span className="font-mono font-bold text-emerald-700">1.245.000,00 Kz</span>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-50 p-3">
          <div className="flex items-center gap-2 text-[11px] font-bold text-slate-700">
            <QrCode className="h-4 w-4 text-emerald-700" /> QR Code Oficial
          </div>
          <span className="font-mono text-[10px] text-slate-400">4C9A · 71/25</span>
        </div>
        <div className="mt-4 flex items-center gap-2 border-t border-slate-200 pt-3 text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
          Assinada e pronta para o SAF-T do mês
        </div>
      </motion.div>
    );
  }

  if (id === 'pos') {
    return (
      <motion.div
        whileHover={{ y: -6, scale: 1.01 }}
        transition={{ duration: 0.3, ease: EASE_IN_OUT }}
        className="w-full max-w-md space-y-3"
      >
        <div className="rounded-2xl border border-white/15 bg-white/95 p-5 text-slate-900 shadow-2xl shadow-black/30">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Caixa 03 · Balcão</p>
              <p className="mt-0.5 text-sm font-extrabold">A vender normalmente</p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-800">
              <WifiOff className="h-3 w-3" /> Sem internet
            </span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-slate-100 p-3">
              <p className="text-[10px] font-semibold text-slate-500">Vendas hoje</p>
              <p className="mt-1 font-mono text-base font-bold text-slate-900">845.500 Kz</p>
            </div>
            <div className="rounded-xl bg-slate-100 p-3">
              <p className="text-[10px] font-semibold text-slate-500">Talões</p>
              <p className="mt-1 font-mono text-base font-bold text-slate-900">64</p>
            </div>
          </div>
          <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-[11px] font-semibold text-emerald-800">
            Tudo guardado no caixa. Sincroniza sozinho quando a rede voltar.
          </p>
        </div>
        <div className="ml-auto w-4/5 rounded-xl border border-white/10 bg-slate-800/85 p-4 text-white backdrop-blur">
          <div className="mx-auto mb-3 h-1 w-16 rounded-full bg-slate-600" />
          <p className="text-center font-mono text-[11px]">KUDIBA POS · TALÃO 80mm</p>
          <div className="my-2 border-t border-dashed border-slate-600" />
          <p className="font-mono text-[10px] text-slate-300">FT 000184 ......... 24.500 Kz</p>
          <p className="font-mono text-[10px] text-slate-300">FR 000092 ......... 12.000 Kz</p>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      whileHover={{ y: -6, scale: 1.01 }}
      transition={{ duration: 0.3, ease: EASE_IN_OUT }}
      className="w-full max-w-md rounded-2xl border border-white/15 bg-white p-5 text-slate-900 shadow-2xl shadow-black/30"
    >
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <LayoutDashboard className="h-4 w-4 text-emerald-700" />
          <span className="text-sm font-extrabold">Resumo do Negócio</span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-800">
          <CheckCircle2 className="h-3 w-3" /> Em tempo real
        </span>
      </div>
      <div className="mt-4 rounded-xl bg-slate-50 p-4">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Vendas deste mês</p>
        <p className="mt-1 font-mono text-2xl font-black text-slate-900">
          12.450.000 <span className="text-sm text-slate-500">Kz</span>
        </p>
        <p className="mt-1 text-[11px] text-slate-500">184 faturas emitidas sem erros</p>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[
          { label: 'Stocks', value: 'Em dia' },
          { label: 'Salários', value: 'IRT / INSS' },
          { label: 'Caixas', value: 'Conferidos' },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-slate-200 p-3">
            <p className="text-[10px] text-slate-500">{item.label}</p>
            <p className="mt-1 text-xs font-bold text-slate-900">{item.value}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[11px] font-medium text-emerald-900">
        <FileCheck className="h-4 w-4 shrink-0 text-emerald-700" />
        Atualizações da AGT já incluídas no seu plano.
      </div>
    </motion.div>
  );
};

export const HeroSection: React.FC<HeroSectionProps> = ({ hero, onOpenDemo, onOpenLogin }) => {
  const slides = hero.slides;
  const pillars = hero.pillars;
  const [active, setActive] = useState(0);
  const safeIndex = active < slides.length ? active : 0;
  const slide = slides[safeIndex];

  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = window.setInterval(() => setActive((current) => (current + 1) % slides.length), 9000);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  if (!slide) return null;

  const handlePrimary = () => {
    if (slide.primaryTarget) {
      const el = document.getElementById(slide.primaryTarget);
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    } else {
      onOpenDemo();
    }
  };

  const handleSecondary = () => {
    if (slide.secondaryTarget) {
      const el = document.getElementById(slide.secondaryTarget);
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    } else {
      onOpenDemo();
    }
  };

  const gradient = visualGradients[slide.visual] ?? visualGradients.fiscal;

  return (
    <section id="topo" className="bg-gradient-to-b from-slate-100 via-slate-50 to-white py-5 dark:from-slate-950 dark:via-slate-950 dark:to-slate-950 sm:py-8">
      <div className="landing-container">
        <div
          className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${gradient} text-white shadow-2xl shadow-emerald-950/20 transition-colors duration-700 ease-in-out`}
        >
          <div
            className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-emerald-400/15 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-teal-400/10 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative grid min-h-[470px] grid-cols-1 items-center gap-8 px-6 py-12 pb-40 sm:px-10 sm:pb-32 lg:grid-cols-12 lg:px-14 lg:py-16 lg:pb-28">
            <div className="lg:col-span-7">
              <AnimatePresence mode="wait">
                <motion.div
                  key={slide.id}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.38, ease: EASE_IN_OUT }}
                >
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                    <Sparkles className="h-3 w-3" />
                    {slide.tag}
                  </span>
                  <h1 className="mt-5 max-w-3xl text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
                    {slide.title}
                  </h1>
                  <p className="mt-3 text-lg font-medium text-emerald-200">{slide.subtitle}</p>
                  <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
                    {slide.description}
                  </p>
                  <div className="mt-8 flex flex-wrap items-center gap-3">
                    <motion.button
                      type="button"
                      whileHover={{ y: -2, scale: 1.02 }}
                      whileTap={tapPress}
                      transition={{ duration: 0.25, ease: EASE_IN_OUT }}
                      onClick={handlePrimary}
                      className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-xs font-extrabold uppercase tracking-wide text-slate-900 shadow-lg shadow-black/15 transition-colors duration-300 ease-in-out hover:bg-emerald-50"
                    >
                      {slide.primaryLabel} <ArrowRight className="h-4 w-4" />
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={{ y: -2 }}
                      whileTap={tapPress}
                      transition={{ duration: 0.25, ease: EASE_IN_OUT }}
                      onClick={handleSecondary}
                      className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/5 px-6 py-3 text-xs font-bold uppercase tracking-wide text-white backdrop-blur transition-colors duration-300 ease-in-out hover:border-white hover:bg-white/15"
                    >
                      {slide.secondaryLabel}
                    </motion.button>
                    <button
                      type="button"
                      onClick={onOpenLogin}
                      className="ml-1 text-xs font-semibold text-slate-300 underline underline-offset-4 transition-colors duration-200 ease-in-out hover:text-white"
                    >
                      Já usa o Kudiba? Entrar
                    </button>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="hidden justify-center lg:col-span-5 lg:flex">
              <AnimatePresence mode="wait">
                <motion.div
                  key={slide.id}
                  initial={{ opacity: 0, scale: 0.96, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: -10 }}
                  transition={{ duration: 0.38, ease: EASE_IN_OUT }}
                  className="flex w-full justify-center"
                >
                  <SlideVisual id={slide.visual} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          <div className="absolute bottom-0 left-0 right-0 border-t border-white/10 bg-slate-950/60 backdrop-blur-md">
            <div className="mx-auto flex max-w-[1400px] flex-col gap-4 px-6 py-4 sm:px-10 lg:flex-row lg:items-center lg:justify-between lg:px-14">
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                {pillars.map((pillar) => (
                  <div key={pillar.label}>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{pillar.label}</p>
                    <p className="mt-0.5 text-xs font-bold text-white">{pillar.value}</p>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.08 }}
                  whileTap={tapPress}
                  transition={{ duration: 0.2, ease: EASE_IN_OUT }}
                  onClick={() => setActive((active - 1 + slides.length) % slides.length)}
                  aria-label="Slide anterior"
                  className="rounded-full border border-white/20 p-2 transition-colors duration-200 ease-in-out hover:bg-white/15"
                >
                  <ChevronLeft className="h-4 w-4" />
                </motion.button>
                <div className="flex items-center gap-2">
                  {slides.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActive(index)}
                      aria-label={`Ver slide ${index + 1}`}
                      className={`h-2 rounded-full transition-all duration-300 ease-in-out ${
                        active === index ? 'w-7 bg-emerald-400' : 'w-2 bg-white/30 hover:bg-white/60'
                      }`}
                    />
                  ))}
                </div>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.08 }}
                  whileTap={tapPress}
                  transition={{ duration: 0.2, ease: EASE_IN_OUT }}
                  onClick={() => setActive((active + 1) % slides.length)}
                  aria-label="Próximo slide"
                  className="rounded-full border border-white/20 p-2 transition-colors duration-200 ease-in-out hover:bg-white/15"
                >
                  <ChevronRight className="h-4 w-4" />
                </motion.button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
