import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { websiteApi } from '../../api/website';
import type { WebsiteContent } from '../../types/website';
import { DEFAULT_WEBSITE_CONTENT } from './defaultWebsiteContent';
import { applySeoMetadata, DEFAULT_SEO, SITE_URL, syncStructuredData } from '../../utils/seo';
import { LandingNavbar } from './components/LandingNavbar';
import { HeroSection } from './components/HeroSection';
import { ClientsSection } from './components/ClientsSection';
import { QuickActionRail } from './components/QuickActionRail';
import { SolutionsByAudienceSection } from './components/SolutionsByAudienceSection';
import { ComparisonSection } from './components/ComparisonSection';
import { TcoCalculatorSection } from './components/TcoCalculatorSection';
import { FeaturesShowcaseSection, type LandingModuleId } from './components/FeaturesShowcaseSection';
import { AgtComplianceSection } from './components/AgtComplianceSection';
import { PricingSection } from './components/PricingSection';
import { AccountantsPartnerSection } from './components/AccountantsPartnerSection';
import { NewsSection } from './components/NewsSection';
import { NewsletterSection } from './components/NewsletterSection';
import { FaqSection } from './components/FaqSection';
import { LeadCaptureModal } from './components/LeadCaptureModal';
import { LandingFooter } from './components/LandingFooter';

interface LandingPageViewProps {
  onOpenLogin: () => void;
  previewContent?: WebsiteContent;
}

const scrollToSection = (id: string) => {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth' });
};

export const LandingPageView: React.FC<LandingPageViewProps> = ({
  onOpenLogin,
  previewContent,
}) => {
  const [isDemoModalOpen, setIsDemoModalOpen] = useState(false);
  const [selectedPlanDetails, setSelectedPlanDetails] = useState('');
  const [activeModule, setActiveModule] = useState<LandingModuleId>('invoicing');

  const { data: liveContent } = useQuery({
    queryKey: ['public-website-content'],
    queryFn: websiteApi.getPublicContent,
    enabled: !previewContent,
    staleTime: 60_000,
    placeholderData: DEFAULT_WEBSITE_CONTENT,
  });

  const content = previewContent ?? liveContent ?? DEFAULT_WEBSITE_CONTENT;
  const { sections } = content;

  useEffect(() => {
    if (previewContent) return;
    applySeoMetadata({
      title: content.seo?.title || DEFAULT_SEO.title,
      description: content.seo?.description || DEFAULT_SEO.description,
      keywords: content.seo?.keywords || DEFAULT_SEO.keywords,
      ogImageUrl: content.seo?.ogImageUrl || DEFAULT_SEO.ogImageUrl,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
      canonicalUrl: `${SITE_URL}/`,
    });
    syncStructuredData(content, SITE_URL);
  }, [content, previewContent]);

  const handleOpenDemoWithPlan = (plan: string) => {
    setSelectedPlanDetails(plan);
    setIsDemoModalOpen(true);
  };

  const handleOpenGeneralDemo = () => {
    setSelectedPlanDetails('Demonstração do Kudiba ERP');
    setIsDemoModalOpen(true);
  };

  const handleSelectModule = (id: LandingModuleId) => {
    setActiveModule(id);
    window.setTimeout(() => scrollToSection('solucoes'), 0);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        id="topo"
        className="min-h-screen bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100 font-sans selection:bg-emerald-700 selection:text-white transition-colors duration-300 ease-in-out"
      >
        <LandingNavbar
          brand={content.brand}
          onOpenLogin={onOpenLogin}
          onOpenDemo={handleOpenGeneralDemo}
          onSelectModule={handleSelectModule}
        />

        {!previewContent && (
          <QuickActionRail
            brand={content.brand}
            onOpenDemo={handleOpenGeneralDemo}
            onRequestCallback={handleOpenDemoWithPlan}
          />
        )}

        <main>
          <HeroSection
            hero={content.hero}
            onOpenDemo={handleOpenGeneralDemo}
            onOpenLogin={onOpenLogin}
          />

          {sections.clients && (
            <ClientsSection
              section={content.clientsSection}
              onOpenDemo={handleOpenGeneralDemo}
            />
          )}

          {sections.gallery && content.gallerySection.items.some((item) => item.active && item.imageUrl) && (
            <section id="galeria" className="border-y border-slate-200/70 bg-slate-50 py-16 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <p className="landing-eyebrow">{content.gallerySection.eyebrow}</p>
                <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
                  {content.gallerySection.title}
                </h2>
                <p className="mt-2 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
                  {content.gallerySection.subtitle}
                </p>
                <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {content.gallerySection.items
                    .filter((item) => item.active && item.imageUrl)
                    .map((item) => (
                      <article key={item.id} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
                        <div className="h-56 overflow-hidden">
                          <img src={item.imageUrl} alt={item.title} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                        </div>
                        <div className="p-4">
                          <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">{item.category}</p>
                          <h3 className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">{item.title}</h3>
                          {item.caption && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{item.caption}</p>}
                        </div>
                      </article>
                    ))}
                </div>
              </div>
            </section>
          )}

          {sections.solutions && (
            <SolutionsByAudienceSection
              onSelectModule={handleSelectModule}
              onOpenDemo={handleOpenGeneralDemo}
            />
          )}

          {sections.features && (
            <FeaturesShowcaseSection
              section={content.modulesSection}
              activeTab={activeModule}
              onSelectTab={setActiveModule}
            />
          )}

          {sections.calculator && (
            <TcoCalculatorSection onOpenDemoWithPlan={handleOpenDemoWithPlan} />
          )}

          {sections.comparison && <ComparisonSection />}

          {sections.agtCompliance && (
            <AgtComplianceSection agtCertNumber={content.brand.agtCertNumber} />
          )}

          {sections.pricing && (
            <PricingSection
              section={content.pricingSection}
              onSelectPlan={handleOpenDemoWithPlan}
            />
          )}

          {sections.accountants && (
            <AccountantsPartnerSection
              onJoinProgram={() => handleOpenDemoWithPlan('Programa Gratuito para Contabilistas')}
            />
          )}

          {sections.news && (
            <NewsSection section={content.newsSection} onNavigate={scrollToSection} />
          )}

          {sections.newsletter && <NewsletterSection isPreview={Boolean(previewContent)} />}

          {sections.faq && <FaqSection section={content.faqSection} />}
        </main>

        <LandingFooter
          brand={content.brand}
          onOpenLogin={onOpenLogin}
          onOpenDemo={handleOpenGeneralDemo}
        />

        <LeadCaptureModal
          isOpen={isDemoModalOpen}
          onClose={() => setIsDemoModalOpen(false)}
          initialPlan={selectedPlanDetails}
          whatsappNumber={content.brand.whatsappNumber}
          isPreview={Boolean(previewContent)}
        />
      </div>
    </MotionConfig>
  );
};
