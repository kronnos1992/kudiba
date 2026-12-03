import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, BookOpen, CalendarDays, FileCheck, WifiOff } from 'lucide-react';
import type { WebsiteContent, WebsiteNewsIcon } from '../../../types/website';
import {
  EASE_IN_OUT,
  VIEWPORT_CONFIG,
  cardItemVariants,
  fadeUpVariants,
  staggerContainerVariants,
} from './motionConfig';

interface NewsSectionProps {
  section: WebsiteContent['newsSection'];
  onNavigate: (id: string) => void;
}

const iconMap: Record<WebsiteNewsIcon, typeof FileCheck> = {
  file: FileCheck,
  book: BookOpen,
  wifi: WifiOff,
};

export const NewsSection: React.FC<NewsSectionProps> = ({ section, onNavigate }) => {
  return (
    <section
      id="noticias"
      className="border-b border-slate-200 bg-slate-50/70 py-16 dark:border-slate-800 dark:bg-slate-900/40 sm:py-24"
    >
      <div className="landing-container">
        <motion.div
          variants={fadeUpVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
        >
          <div className="max-w-2xl">
            <span className="landing-eyebrow">{section.eyebrow}</span>
            <h2 className="landing-title">{section.title}</h2>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{section.subtitle}</p>
          </div>
          <button type="button" onClick={() => onNavigate('faq')} className="landing-text-link shrink-0">
            Ver perguntas frequentes <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </motion.div>

        <motion.div
          variants={staggerContainerVariants}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_CONFIG}
          className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3"
        >
          {section.items.map((article) => {
            const Icon = iconMap[article.icon] ?? FileCheck;
            return (
              <motion.article
                key={article.id || article.title}
                variants={cardItemVariants}
                whileHover={{ y: -5 }}
                transition={{ duration: 0.28, ease: EASE_IN_OUT }}
                className="landing-card group flex flex-col p-6"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-kudiba-primary dark:bg-emerald-950/60 dark:text-emerald-400">
                    <Icon className="h-3.5 w-3.5" /> {article.category}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                    <CalendarDays className="h-3 w-3" /> {article.date}
                  </span>
                </div>
                <h3 className="mt-4 text-base font-extrabold leading-snug text-slate-900 transition-colors duration-200 ease-in-out group-hover:text-kudiba-primary dark:text-white dark:group-hover:text-emerald-400">
                  {article.title}
                </h3>
                <p className="mt-3 flex-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {article.excerpt}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate(article.target || 'solucoes')}
                  className="landing-text-link mt-5 border-t border-slate-100 pt-4 dark:border-slate-800"
                >
                  Ler mais <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </motion.article>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
};
