import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, Mail } from 'lucide-react';
import { websiteApi } from '../../../api/website';
import { EASE_IN_OUT, VIEWPORT_CONFIG, fadeUpVariants, tapPress } from './motionConfig';

interface NewsletterSectionProps {
  isPreview?: boolean;
}

export const NewsletterSection: React.FC<NewsletterSectionProps> = ({ isPreview }) => {
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = email.trim();
    if (!cleaned) return;
    if (!isPreview) {
      await websiteApi.submitPublicLead({ kind: 'NEWSLETTER', email: cleaned });
    }
    setSubscribed(true);
  };

  return (
    <section className="border-b border-slate-200 bg-white py-14 dark:border-slate-800 dark:bg-slate-950">
      <div className="landing-container">
        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="flex flex-col gap-6 rounded-3xl border border-slate-200/90 bg-gradient-to-r from-slate-50 via-white to-emerald-50/40 p-6 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/30 sm:p-8 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="max-w-xl">
            <span className="landing-eyebrow">Newsletter</span>
            <h2 className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white sm:text-2xl">
              Receba novidades e avisos da AGT no seu email
            </h2>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
              Enviamos apenas o essencial: mudanças fiscais e melhorias do Kudiba. Sem spam.
            </p>
          </div>
          {subscribed ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.25, ease: EASE_IN_OUT }}
              className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              <CheckCircle2 className="h-4 w-4" /> Feito! Registámos o email {email}.
            </motion.div>
          ) : (
            <form onSubmit={handleSubmit} className="flex w-full max-w-md flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Mail className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="O seu email"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 transition-colors duration-200 ease-in-out focus:border-kudiba-primary focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <motion.button
                type="submit"
                whileHover={{ y: -2 }}
                whileTap={tapPress}
                transition={{ duration: 0.22, ease: EASE_IN_OUT }}
                className="landing-btn-primary shrink-0 text-xs"
              >
                Receber <ArrowRight className="h-3.5 w-3.5" />
              </motion.button>
            </form>
          )}
        </motion.div>
      </div>
    </section>
  );
};
