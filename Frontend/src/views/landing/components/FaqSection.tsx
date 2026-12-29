import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import type { WebsiteContent } from '../../../types/website';
import { EASE_IN_OUT, VIEWPORT_CONFIG, fadeUpVariants } from './motionConfig';

interface FaqSectionProps {
  section: WebsiteContent['faqSection'];
}

export const FaqSection: React.FC<FaqSectionProps> = ({ section }) => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section
      id="faq"
      className="border-b border-slate-200/90 bg-slate-50/50 py-16 dark:border-slate-800/90 dark:bg-slate-900/30 sm:py-24"
    >
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="text-center"
        >
          <span className="landing-eyebrow">{section.eyebrow}</span>
          <h2 className="landing-title">{section.title}</h2>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 sm:text-base">{section.subtitle}</p>
        </motion.div>

        <div className="mt-10 space-y-3.5">
          {section.items.map((faq, index) => {
            const isOpen = openIndex === index;
            return (
              <motion.div
                key={faq.id || faq.q}
                variants={fadeUpVariants}
                initial="hidden"
                whileInView="visible"
                viewport={VIEWPORT_CONFIG}
                className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition-all duration-300 ease-in-out dark:bg-slate-950 ${
                  isOpen
                    ? 'border-emerald-500/50 shadow-md dark:border-emerald-500/50'
                    : 'border-slate-200 hover:border-emerald-300 dark:border-slate-800 dark:hover:border-emerald-700'
                }`}
              >
                <h3 className="m-0">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenIndex(isOpen ? null : index)}
                    className="flex w-full items-center justify-between p-5 text-left text-sm font-bold text-slate-900 transition-colors duration-200 ease-in-out hover:text-emerald-800 dark:text-white dark:hover:text-emerald-400 sm:p-6 sm:text-base"
                  >
                    <span className="pr-4">{faq.q}</span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`h-5 w-5 shrink-0 text-slate-400 transition-transform duration-300 ease-in-out ${
                        isOpen ? 'rotate-180 text-emerald-700 dark:text-emerald-400' : ''
                      }`}
                    />
                  </button>
                </h3>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.28, ease: EASE_IN_OUT }}
                      className="overflow-hidden"
                    >
                      <div className="border-t border-slate-100 px-5 pb-5 pt-3.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800/80 dark:text-slate-300 sm:px-6 sm:pb-6 sm:text-sm">
                        <p>{faq.a}</p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
