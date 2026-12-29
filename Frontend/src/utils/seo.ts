import type { WebsiteContent, WebsiteSeoConfig } from '../types/website';

export const SITE_URL = 'https://kudiba.mona-it.ao';

export const DEFAULT_SEO: Required<WebsiteSeoConfig> = {
  title: 'Kudiba ERP — Software de Faturação AGT, POS Offline e Gestão em Angola',
  description:
    'Software ERP e faturação certificado pela AGT (FE/528/AGT/2026) em Angola. Emita faturas com QR Code e SAF-T (AO), venda em POS offline, controle stocks, salários (IRT/INSS) e contabilidade PGC — 100% em Kwanzas.',
  keywords:
    'Kudiba ERP, software de faturação Angola, faturação certificada AGT, Decreto 71/25, SAF-T AO, POS offline Angola, ERP em Kwanzas, contabilidade PGC Angola, folha de salários IRT INSS, gestão comercial Luanda, MONAIT',
  ogImageUrl: `${SITE_URL}/og-image.png`,
};

export interface SeoMetadataOptions {
  title: string;
  description?: string;
  keywords?: string;
  robots?: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImageUrl?: string;
}

const upsertMetaTag = (attr: 'name' | 'property', key: string, content: string): void => {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
};

const upsertCanonicalLink = (href: string): void => {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
};

export const resolveAbsoluteUrl = (
  value?: string | null,
  fallback: string = DEFAULT_SEO.ogImageUrl
): string => {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed.startsWith('data:')) return fallback;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${SITE_URL}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
};

export const applySeoMetadata = (options: SeoMetadataOptions): void => {
  if (typeof document === 'undefined') return;

  const title = options.title.trim() || DEFAULT_SEO.title;
  const description = (options.description ?? DEFAULT_SEO.description).trim() || DEFAULT_SEO.description;
  const keywords = (options.keywords ?? DEFAULT_SEO.keywords).trim() || DEFAULT_SEO.keywords;
  const robots =
    options.robots ??
    'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  const canonicalUrl = options.canonicalUrl ?? `${SITE_URL}/`;
  const ogTitle = (options.ogTitle ?? title).trim();
  const ogDescription = (options.ogDescription ?? description).trim();
  const ogImageUrl = resolveAbsoluteUrl(options.ogImageUrl, DEFAULT_SEO.ogImageUrl);

  document.title = title;

  upsertMetaTag('name', 'description', description);
  upsertMetaTag('name', 'keywords', keywords);
  upsertMetaTag('name', 'robots', robots);
  upsertCanonicalLink(canonicalUrl);

  upsertMetaTag('property', 'og:title', ogTitle);
  upsertMetaTag('property', 'og:description', ogDescription);
  upsertMetaTag('property', 'og:url', canonicalUrl);
  upsertMetaTag('property', 'og:image', ogImageUrl);

  upsertMetaTag('name', 'twitter:title', ogTitle);
  upsertMetaTag('name', 'twitter:description', ogDescription);
  upsertMetaTag('name', 'twitter:image', ogImageUrl);
};

const parseAoaPrice = (raw: string): number | null => {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;
  const value = Number.parseInt(digits, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
};

const normalizePhone = (phone: string): string => phone.replace(/\s+/g, '');

export const syncStructuredData = (
  content: WebsiteContent,
  siteUrl: string = SITE_URL
): void => {
  if (typeof document === 'undefined') return;

  const baseUrl = siteUrl.replace(/\/+$/, '');
  const brandName = `${content.brand.name} ${content.brand.accent}`.trim() || 'Kudiba ERP';
  const ogImage = resolveAbsoluteUrl(content.seo?.ogImageUrl, `${baseUrl}/og-image.png`);
  const logoUrl = resolveAbsoluteUrl(content.brand.logoUrl, `${baseUrl}/favicon-192x192.png`);

  const sameAs = [
    content.brand.facebookUrl,
    content.brand.instagramUrl,
    content.brand.linkedinUrl,
    content.brand.youtubeUrl,
  ]
    .map((url) => (url ?? '').trim())
    .filter((url) => /^https?:\/\//i.test(url));

  const offers = (content.pricingSection?.plans ?? [])
    .map((plan) => {
      const price = parseAoaPrice(plan.priceAoa);
      if (price === null) return null;
      return {
        '@type': 'Offer',
        name: plan.name,
        description: plan.subtitle,
        price,
        priceCurrency: 'AOA',
        availability: 'https://schema.org/InStock',
        url: `${baseUrl}/#planos`,
      };
    })
    .filter((offer): offer is NonNullable<typeof offer> => offer !== null);

  const organizationNode: Record<string, unknown> = {
    '@type': 'Organization',
    '@id': `${baseUrl}/#organization`,
    name: `MONAIT — ${brandName}`,
    alternateName: brandName,
    url: `${baseUrl}/`,
    logo: {
      '@type': 'ImageObject',
      url: logoUrl,
    },
    email: content.brand.email,
    telephone: normalizePhone(content.brand.phone),
    address: {
      '@type': 'PostalAddress',
      addressLocality: content.brand.location.split(',')[0]?.trim() || 'Luanda',
      addressCountry: 'AO',
    },
    areaServed: {
      '@type': 'Country',
      name: 'Angola',
    },
  };
  if (sameAs.length > 0) {
    organizationNode.sameAs = sameAs;
  }

  const graph: Record<string, unknown>[] = [
    organizationNode,
    {
      '@type': 'WebSite',
      '@id': `${baseUrl}/#website`,
      url: `${baseUrl}/`,
      name: brandName,
      description: content.seo?.description || DEFAULT_SEO.description,
      inLanguage: 'pt-AO',
      publisher: {
        '@id': `${baseUrl}/#organization`,
      },
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${baseUrl}/#software`,
      name: brandName,
      applicationCategory: 'BusinessApplication',
      applicationSubCategory: 'ERP & Fiscal Invoicing Software (AGT Angola)',
      operatingSystem: 'Web, Windows, macOS, Linux, Android, iOS',
      inLanguage: 'pt-AO',
      url: `${baseUrl}/`,
      image: ogImage,
      description: content.seo?.description || DEFAULT_SEO.description,
      softwareVersion: '2026',
      award: `Certificado AGT ${content.brand.agtCertNumber}`,
      featureList: [
        `Faturação eletrónica certificada pela AGT (${content.brand.agtCertNumber})`,
        'QR Code oficial e assinatura digital (Decreto 71/25)',
        'Exportação mensal SAF-T (AO)',
        'Caixa POS 100% offline com impressão térmica 80mm',
        'Controlo de stocks, múltiplos armazéns, lotes e validades (FEFO)',
        'Folha de salários com IRT, INSS (3% + 8%) e ficheiro bancário PS2',
        'Contabilidade integrada segundo o PGC de Angola (Classes 0 a 8)',
        'Gestão multi-loja e multi-empresa',
      ],
      provider: {
        '@id': `${baseUrl}/#organization`,
      },
      ...(offers.length > 0 ? { offers } : {}),
    },
  ];

  const faqItems = (content.faqSection?.items ?? []).filter(
    (item) => item.q.trim() && item.a.trim()
  );
  if (content.sections?.faq && faqItems.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${baseUrl}/#faq`,
      mainEntity: faqItems.map((item) => ({
        '@type': 'Question',
        name: item.q.trim(),
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a.trim(),
        },
      })),
    });
  }

  let script = document.getElementById('kudiba-jsonld-static') as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'kudiba-jsonld-static';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': graph,
  });
};
