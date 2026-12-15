import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUp, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';
import { TermsAndPoliciesModal } from '../../../components/legal/TermsAndPoliciesModal';
import type { WebsiteBrandConfig } from '../../../types/website';
import { EASE_IN_OUT, tapPress } from './motionConfig';

interface LandingFooterProps {
  brand: WebsiteBrandConfig;
  onOpenLogin: () => void;
  onOpenDemo: () => void;
}

type LegalTab = 'terms' | 'privacy' | 'data_processing' | 'subscription' | 'fiscal';

const scrollTo = (id: string) => {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth' });
};

export const LandingFooter: React.FC<LandingFooterProps> = ({ brand, onOpenLogin, onOpenDemo }) => {
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('terms');
  const phoneHref = `tel:${brand.phone.replace(/\s+/g, '')}`;

  const openLegal = (tab: LegalTab) => {
    setLegalTab(tab);
    setLegalModalOpen(true);
  };

  const link = (label: string, id: string) => (
    <a
      href={`#${id}`}
      onClick={(e) => {
        e.preventDefault();
        scrollTo(id);
      }}
      className="inline-block text-left transition-all duration-200 ease-in-out hover:translate-x-0.5 hover:text-emerald-400"
    >
      {label}
    </a>
  );

  return (
    <footer className="border-t border-slate-800 bg-slate-950 text-slate-400">
      <div className="landing-container py-12 lg:py-16">
        <div className="grid grid-cols-2 gap-8 lg:grid-cols-6">
          <div className="col-span-2 lg:col-span-2">
            <div className="flex items-center gap-3">
              <img src={brand.logoUrl || "/favicon.svg"} alt={brand.name} className="h-10 w-10 rounded-xl" />
              <span className="flex flex-col">
                <span className="text-xl font-extrabold leading-none tracking-tight text-white">
                  {brand.name}
                  <span className="text-emerald-400">{brand.accent}</span>
                </span>
                <span className="mt-1 text-[10px] font-semibold tracking-wide text-slate-500">
                  {brand.tagline}
                </span>
              </span>
            </div>
            <p className="mt-4 max-w-sm text-xs leading-relaxed">{brand.footerDescription}</p>
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-950/40 px-3 py-1 text-[11px] font-semibold text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              Certificado AGT · {brand.agtCertNumber}
            </div>
          </div>

          <div>
            <h4 className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">Kudiba ERP</h4>
            <ul className="mt-4 space-y-2.5 text-xs">
              <li>{link('Início', 'topo')}</li>
              <li>{link('Clientes', 'clientes')}</li>
              <li>{link('Funcionalidades', 'solucoes')}</li>
              <li>{link('Vantagens', 'vantagens')}</li>
              <li>{link('Planos e Preços', 'planos')}</li>
              <li>{link('Contabilistas', 'contabilistas')}</li>
            </ul>
          </div>

          <div>
            <h4 className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">Ajuda</h4>
            <ul className="mt-4 space-y-2.5 text-xs">
              <li>{link('Certificação AGT', 'conformidade-agt')}</li>
              <li>{link('Simulador de Poupança', 'calculadora')}</li>
              <li>{link('Perguntas Frequentes', 'faq')}</li>
              <li>{link('Guias e Dicas', 'noticias')}</li>
              <li>
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="transition-all duration-200 ease-in-out hover:translate-x-0.5 hover:text-emerald-400"
                >
                  Entrar na Conta
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">Setores</h4>
            <ul className="mt-4 space-y-2.5 text-xs">
              <li>{link('Farmácias', 'clientes')}</li>
              <li>{link('Seguradoras', 'clientes')}</li>
              <li>{link('Mini Mercados', 'clientes')}</li>
              <li>{link('Transportadoras', 'clientes')}</li>
              <li>{link('Comércio & Serviços', 'clientes')}</li>
            </ul>
          </div>

          <div>
            <h4 className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">Contactos</h4>
            <div className="mt-4 space-y-3 text-xs">
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                {brand.location}
              </p>
              <p className="flex items-start gap-2">
                <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <a
                  href={`mailto:${brand.email}`}
                  className="transition-colors duration-200 ease-in-out hover:text-emerald-400"
                >
                  {brand.email}
                </a>
              </p>
              <p className="flex items-start gap-2">
                <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <a href={phoneHref} className="transition-colors duration-200 ease-in-out hover:text-emerald-400">
                  {brand.phone}
                </a>
              </p>
              <motion.button
                type="button"
                whileHover={{ y: -2 }}
                whileTap={tapPress}
                transition={{ duration: 0.22, ease: EASE_IN_OUT }}
                onClick={onOpenDemo}
                className="landing-btn-primary px-3.5 py-2 text-[11px]"
              >
                Falar connosco
              </motion.button>
            </div>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-slate-800 pt-6 text-[11px] sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Kudiba ERP. Todos os direitos reservados.</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => openLegal('terms')} className="transition-colors duration-200 hover:text-slate-200">
              Termos de Uso
            </button>
            <span className="text-slate-700">•</span>
            <button type="button" onClick={() => openLegal('privacy')} className="transition-colors duration-200 hover:text-slate-200">
              Privacidade
            </button>
            <span className="text-slate-700">•</span>
            <button type="button" onClick={() => openLegal('data_processing')} className="transition-colors duration-200 hover:text-slate-200">
              Dados
            </button>
            <span className="text-slate-700">•</span>
            <button type="button" onClick={() => openLegal('subscription')} className="transition-colors duration-200 hover:text-slate-200">
              Subscrição
            </button>
            <span className="text-slate-700">•</span>
            <button type="button" onClick={() => openLegal('fiscal')} className="transition-colors duration-200 hover:text-slate-200">
              Certificação
            </button>
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={tapPress}
              transition={{ duration: 0.2, ease: EASE_IN_OUT }}
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              aria-label="Voltar ao topo"
              className="rounded-xl border border-slate-800 p-2 text-slate-400 transition-colors duration-200 ease-in-out hover:border-emerald-500/50 hover:bg-slate-800 hover:text-white"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </motion.button>
          </div>
        </div>
      </div>

      <TermsAndPoliciesModal
        isOpen={legalModalOpen}
        onClose={() => setLegalModalOpen(false)}
        defaultTab={legalTab}
      />
    </footer>
  );
};
