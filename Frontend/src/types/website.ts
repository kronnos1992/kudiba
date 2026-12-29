export type WebsiteClientSector =
  | 'servicos'
  | 'farmacia'
  | 'seguradora'
  | 'minimercado'
  | 'transportadora';

export type WebsiteHeroVisual = 'fiscal' | 'pos' | 'gestao';

export type WebsiteNewsIcon = 'file' | 'book' | 'wifi';

export interface WebsiteBrandConfig {
  name: string;
  accent: string;
  tagline: string;
  logoUrl?: string;
  topBarText: string;
  phone: string;
  whatsappNumber: string;
  email: string;
  location: string;
  supportHours: string;
  facebookUrl?: string;
  instagramUrl?: string;
  linkedinUrl?: string;
  youtubeUrl?: string;
  agtCertNumber: string;
  footerDescription: string;
}

export interface WebsiteSectionsVisibility {
  clients: boolean;
  gallery: boolean;
  solutions: boolean;
  features: boolean;
  calculator: boolean;
  comparison: boolean;
  agtCompliance: boolean;
  pricing: boolean;
  accountants: boolean;
  news: boolean;
  newsletter: boolean;
  faq: boolean;
}

export interface WebsiteHeroSlide {
  id: string;
  tag: string;
  title: string;
  subtitle: string;
  description: string;
  primaryLabel: string;
  primaryTarget: string;
  secondaryLabel: string;
  secondaryTarget: string;
  visual: WebsiteHeroVisual;
}

export interface WebsiteHeroPillar {
  label: string;
  value: string;
}

export interface WebsiteClientItem {
  id: string;
  name: string;
  legalName: string;
  initials: string;
  logoUrl?: string;
  sector: WebsiteClientSector;
  sectorLabel: string;
  location: string;
  highlight: string;
  active?: boolean;
}

export interface WebsitePlanItem {
  id: string;
  name: string;
  subtitle: string;
  priceAoa: string;
  period: string;
  billingNote: string;
  popular: boolean;
  terminals: string;
  features: string[];
  buttonText: string;
}

export interface WebsiteModuleStat {
  label: string;
  value: string;
}

export interface WebsiteModuleItem {
  id: 'invoicing' | 'accounting' | 'inventory' | 'payroll' | 'multi';
  label: string;
  category: string;
  title: string;
  desc: string;
  bullets: string[];
  legalRef: string;
  stats: WebsiteModuleStat[];
}

export interface WebsiteNewsItem {
  id: string;
  category: string;
  date: string;
  title: string;
  excerpt: string;
  target: string;
  icon: WebsiteNewsIcon;
}

export interface WebsiteFaqItem {
  id: string;
  q: string;
  a: string;
}

export interface WebsiteGalleryItem {
  id: string;
  title: string;
  caption: string;
  category: string;
  imageUrl: string;
  active: boolean;
}

export interface WebsiteSeoConfig {
  title: string;
  description: string;
  keywords: string;
  ogImageUrl?: string;
}

export interface WebsiteContent {
  brand: WebsiteBrandConfig;
  seo?: WebsiteSeoConfig;
  sections: WebsiteSectionsVisibility;
  hero: {
    slides: WebsiteHeroSlide[];
    pillars: WebsiteHeroPillar[];
  };
  clientsSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    ctaTitle: string;
    ctaSubtitle: string;
    ctaButton: string;
    items: WebsiteClientItem[];
  };
  gallerySection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    items: WebsiteGalleryItem[];
  };
  pricingSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    customTitle: string;
    customSubtitle: string;
    customButton: string;
    plans: WebsitePlanItem[];
  };
  modulesSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    items: WebsiteModuleItem[];
  };
  newsSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    items: WebsiteNewsItem[];
  };
  faqSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    items: WebsiteFaqItem[];
  };
}

export interface WebsiteContentResponse {
  content: WebsiteContent;
  updated_by?: string | null;
  updated_at?: string | null;
}

export type WebsiteLeadKind = 'DEMO' | 'CALLBACK' | 'NEWSLETTER';
export type WebsiteLeadStatus = 'NEW' | 'CONTACTED' | 'CONVERTED' | 'ARCHIVED';

export interface WebsiteLead {
  id: string;
  kind: WebsiteLeadKind;
  name?: string | null;
  company?: string | null;
  nif?: string | null;
  phone?: string | null;
  email?: string | null;
  province?: string | null;
  interest?: string | null;
  status: WebsiteLeadStatus;
  notes?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface CreateWebsiteLeadPayload {
  kind: WebsiteLeadKind;
  name?: string;
  company?: string;
  nif?: string;
  phone?: string;
  email?: string;
  province?: string;
  interest?: string;
}
