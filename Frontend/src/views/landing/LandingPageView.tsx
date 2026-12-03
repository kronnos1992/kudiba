import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { websiteApi } from '../../api/website';
import type { WebsiteContent } from '../../types/website';
import { DEFAULT_WEBSITE_CONTENT } from './defaultWebsiteContent';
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
