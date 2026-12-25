import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Building2,
  CheckCircle2,
  CreditCard,
  DownloadCloud,
  Eye,
  Globe,
  HelpCircle,
  ImagePlus,
  Inbox,
  Layers,
  LayoutTemplate,
  MessageCircle,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { GlassCard } from '../../components/common/GlassCard';
import { websiteApi } from '../../api/website';
import { backofficeApi } from '../../api/backoffice';
import { toast } from '../../stores/toastStore';
import { confirmDialog } from '../../stores/confirmDialogStore';
import { DEFAULT_WEBSITE_CONTENT } from '../landing/defaultWebsiteContent';
import { LandingPageView } from '../landing/LandingPageView';
import type {
  WebsiteClientItem,
  WebsiteClientSector,
  WebsiteContent,
  WebsiteFaqItem,
  WebsiteGalleryItem,
  WebsiteHeroSlide,
  WebsiteHeroVisual,
  WebsiteLeadStatus,
  WebsiteNewsIcon,
  WebsiteNewsItem,
  WebsitePlanItem,
  WebsiteSectionsVisibility,
  WebsiteSeoConfig,
} from '../../types/website';
import { DEFAULT_SEO, SITE_URL } from '../../utils/seo';

type EditorTab =
  | 'general'
  | 'contacts'
  | 'gallery'
  | 'hero'
  | 'clients'
  | 'pricing'
  | 'modules'
  | 'news'
  | 'faq'
  | 'leads';

const SECTOR_OPTIONS: { value: WebsiteClientSector; label: string }[] = [
  { value: 'servicos', label: 'Comércio & Serviços' },
  { value: 'farmacia', label: 'Farmácia' },
  { value: 'seguradora', label: 'Seguradora' },
  { value: 'minimercado', label: 'Mini Mercado' },
  { value: 'transportadora', label: 'Transportadora' },
];

const SECTION_LABELS: { key: keyof WebsiteSectionsVisibility; label: string; desc: string }[] = [
  { key: 'clients', label: 'Quem já usa o Kudiba', desc: 'Lista de empresas clientes com filtros por setor' },
  { key: 'gallery', label: 'Galeria', desc: 'Fotos da equipa, escritórios, eventos e instalações' },
  { key: 'solutions', label: 'Soluções por tipo de negócio', desc: 'Cartões Comercial, Integrado e Contabilistas' },
  { key: 'features', label: 'Funcionalidades por módulo', desc: 'Abas interativas de Faturação, Contas, Stock, RH' },
  { key: 'calculator', label: 'Simulador de Poupança', desc: 'Calculadora interativa de poupança em Kwanzas' },
  { key: 'comparison', label: 'Comparativo', desc: 'Tabela Sistemas Antigos vs Kudiba ERP' },
  { key: 'agtCompliance', label: 'Certificação AGT', desc: 'Selo FE/528/AGT/2026 e regras do Decreto 71/25' },
  { key: 'pricing', label: 'Planos e Preços', desc: 'Tabela de subscrições em Kwanzas' },
  { key: 'accountants', label: 'Parceria para Contabilistas', desc: 'Destaque do programa gratuito OPCA' },
  { key: 'news', label: 'Guias e Dicas', desc: 'Artigos curtos sobre gestão e AGT' },
  { key: 'newsletter', label: 'Newsletter', desc: 'Caixa de subscrição por email' },
  { key: 'faq', label: 'Perguntas Frequentes', desc: 'Acordeão de dúvidas mais comuns' },
];

const LEAD_STATUS_META: Record<WebsiteLeadStatus, { label: string; badge: string }> = {
  NEW: {
    label: 'Novo',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  CONTACTED: {
    label: 'Contactado',
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  },
  CONVERTED: {
    label: 'Convertido',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  ARCHIVED: {
    label: 'Arquivado',
    badge: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
};

function makeInitials(name: string): string {
  const words = name
    .replace(/[^A-Za-zÀ-ÿ0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'KD';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function moveItem<T>(list: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (target < 0 || target >= list.length) return list;
  const copy = [...list];
  const [removed] = copy.splice(index, 1);
  copy.splice(target, 0, removed);
  return copy;
}

export const WebsiteBackofficeView: React.FC = () => {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<EditorTab>('general');
  const [draft, setDraft] = useState<WebsiteContent>(DEFAULT_WEBSITE_CONTENT);
  const [savedSnapshot, setSavedSnapshot] = useState<string>(JSON.stringify(DEFAULT_WEBSITE_CONTENT));
  const [previewOpen, setPreviewOpen] = useState(false);
  const [leadKindFilter, setLeadKindFilter] = useState<string>('');
  const [leadStatusFilter, setLeadStatusFilter] = useState<string>('');

  const { data: contentResp, isLoading } = useQuery({
    queryKey: ['admin-website-content'],
    queryFn: websiteApi.getAdminContent,
  });

  const { data: leads = [], isLoading: leadsLoading, refetch: refetchLeads } = useQuery({
    queryKey: ['admin-website-leads', leadKindFilter, leadStatusFilter],
    queryFn: () =>
      websiteApi.listLeads({
        kind: leadKindFilter || undefined,
        status: leadStatusFilter || undefined,
      }),
  });

  useEffect(() => {
    if (contentResp?.content) {
      setDraft(contentResp.content);
      setSavedSnapshot(JSON.stringify(contentResp.content));
    }
  }, [contentResp]);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(draft) !== savedSnapshot,
    [draft, savedSnapshot]
  );

  const newLeadsCount = useMemo(
    () => leads.filter((item) => item.status === 'NEW').length,
    [leads]
  );

  const saveMutation = useMutation({
    mutationFn: (content: WebsiteContent) => websiteApi.updateAdminContent(content),
    onSuccess: (res) => {
      setDraft(res.content);
      setSavedSnapshot(JSON.stringify(res.content));
      queryClient.invalidateQueries({ queryKey: ['admin-website-content'] });
      queryClient.invalidateQueries({ queryKey: ['public-website-content'] });
      toast.success('Website publicado! As alterações já estão visíveis.');
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.detail || 'Não foi possível guardar as alterações do website.'
      );
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => websiteApi.resetAdminContent(),
    onSuccess: (res) => {
      setDraft(res.content);
      setSavedSnapshot(JSON.stringify(res.content));
      queryClient.invalidateQueries({ queryKey: ['admin-website-content'] });
      queryClient.invalidateQueries({ queryKey: ['public-website-content'] });
      toast.success('Conteúdo reposto para o padrão original.');
    },
    onError: () => {
      toast.error('Não foi possível repor o conteúdo padrão.');
    },
  });

  const syncClientsMutation = useMutation({
    mutationFn: () => backofficeApi.listClients({ status: 'ACTIVE' }),
    onSuccess: (platformClients) => {
      const existingNames = new Set(
        draft.clientsSection.items.map((c) => c.legalName.trim().toLowerCase())
      );
      const additions: WebsiteClientItem[] = [];
      for (const client of platformClients) {
        const legal = client.company_name.trim();
        if (!legal || existingNames.has(legal.toLowerCase())) continue;
        const sector: WebsiteClientSector =
          client.sector_code?.toUpperCase() === 'SEGUROS' ? 'seguradora' : 'servicos';
        const sectorLabel =
          SECTOR_OPTIONS.find((opt) => opt.value === sector)?.label ?? 'Comércio & Serviços';
        additions.push({
          id: `client-${client.id}`,
          name: legal.split('-')[0].trim() || legal,
          legalName: legal,
          initials: makeInitials(legal),
          sector,
          sectorLabel,
          location: 'Luanda',
          highlight: 'Kudiba ERP Ativo',
          active: true,
        });
      }
      if (additions.length === 0) {
        toast.info('Todos os clientes ativos da plataforma já estão no website.');
        return;
      }
      setDraft((prev) => ({
        ...prev,
        clientsSection: {
          ...prev.clientsSection,
          items: [...additions, ...prev.clientsSection.items],
        },
      }));
      toast.success(
        `${additions.length} cliente(s) importado(s). Clique em "Guardar e Publicar".`
      );
    },
    onError: () => {
      toast.error('Não foi possível consultar os clientes da plataforma.');
    },
  });

  const updateLeadMutation = useMutation({
    mutationFn: ({ id, status, notes }: { id: string; status?: WebsiteLeadStatus; notes?: string }) =>
      websiteApi.updateLead(id, { status, notes }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-website-leads'] });
      toast.success('Pedido atualizado');
    },
  });

  const deleteLeadMutation = useMutation({
    mutationFn: (id: string) => websiteApi.deleteLead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-website-leads'] });
      toast.success('Pedido removido');
    },
  });

  const handleReset = async () => {
    const confirmed = await confirmDialog.confirm({
      title: 'Repor conteúdos do website',
      description:
        'Tem a certeza de que pretende repor todos os textos, banners e listas do website público para o padrão original?',
      auditNote: 'As personalizações não guardadas serão substituídas pelos valores predefinidos.',
      confirmLabel: 'Repor Padrão',
      cancelLabel: 'Cancelar',
      variant: 'warning',
    });
    if (!confirmed) {
      return;
    }
    resetMutation.mutate();
  };

  const tabs: { id: EditorTab; label: string; icon: typeof Globe; badge?: number }[] = [
    { id: 'general', label: 'Geral & Secções', icon: Globe },
    { id: 'contacts', label: 'Contactos & Redes', icon: MessageCircle },
    { id: 'gallery', label: 'Galeria', icon: ImagePlus, badge: draft.gallerySection.items.length },
    { id: 'hero', label: 'Hero & Banners', icon: LayoutTemplate, badge: draft.hero.slides.length },
    { id: 'clients', label: 'Clientes', icon: Building2, badge: draft.clientsSection.items.length },
    { id: 'pricing', label: 'Planos & Preços', icon: CreditCard, badge: draft.pricingSection.plans.length },
    { id: 'modules', label: 'Funcionalidades', icon: Layers, badge: draft.modulesSection.items.length },
    { id: 'news', label: 'Guias & Dicas', icon: BookOpen, badge: draft.newsSection.items.length },
    { id: 'faq', label: 'FAQ', icon: HelpCircle, badge: draft.faqSection.items.length },
    { id: 'leads', label: 'Pedidos & Leads', icon: Inbox, badge: newLeadsCount || leads.length },
  ];

  const updateBrand = <K extends keyof WebsiteContent['brand']>(
    key: K,
    value: WebsiteContent['brand'][K]
  ) => {
    setDraft((prev) => ({ ...prev, brand: { ...prev.brand, [key]: value } }));
  };

  const updateSeo = <K extends keyof WebsiteSeoConfig>(
    key: K,
    value: WebsiteSeoConfig[K]
  ) => {
    setDraft((prev) => ({
      ...prev,
      seo: {
        ...DEFAULT_SEO,
        ...(prev.seo ?? {}),
        [key]: value,
      },
    }));
  };

  const toggleSection = (key: keyof WebsiteSectionsVisibility) => {
    setDraft((prev) => ({
      ...prev,
      sections: { ...prev.sections, [key]: !prev.sections[key] },
    }));
  };

  const addHeroSlide = () => {
    const newSlide: WebsiteHeroSlide = {
      id: `slide-${Date.now()}`,
      tag: 'Novidade',
      title: 'Novo destaque do Kudiba ERP.',
      subtitle: 'Subtítulo curto e direto.',
      description: 'Descreva em duas frases o benefício principal para o empresário.',
      primaryLabel: 'Pedir demonstração',
      primaryTarget: '',
      secondaryLabel: 'Ver planos',
      secondaryTarget: 'planos',
      visual: 'gestao',
    };
    setDraft((prev) => ({
      ...prev,
      hero: { ...prev.hero, slides: [...prev.hero.slides, newSlide] },
    }));
  };

  const handleClientLogoUpload = (index: number, file?: File | null) => {
    if (!file) return;
    if (file.size > 512 * 1024) {
      toast.error('O logótipo deve ter no máximo 500 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      setDraft((prev) => ({
        ...prev,
        clientsSection: {
          ...prev.clientsSection,
          items: prev.clientsSection.items.map((c, i) =>
            i === index ? { ...c, logoUrl: result } : c
          ),
        },
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleBrandLogoUpload = (file?: File | null) => {
    if (!file) return;
    if (file.size > 512 * 1024) {
      toast.error('O logótipo da marca deve ter no máximo 500 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result) updateBrand('logoUrl', result);
    };
    reader.readAsDataURL(file);
  };

  const handleGalleryUpload = (index: number, file?: File | null) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error('A imagem da galeria deve ter no máximo 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      setDraft((prev) => ({
        ...prev,
        gallerySection: {
          ...prev.gallerySection,
          items: prev.gallerySection.items.map((item, i) =>
            i === index ? { ...item, imageUrl: result } : item
          ),
        },
      }));
    };
    reader.readAsDataURL(file);
  };

  const addGalleryItem = () => {
    const item: WebsiteGalleryItem = {
      id: `gallery-${Date.now()}`,
      title: 'Nova imagem',
      caption: 'Descreva esta fotografia.',
      category: 'Equipa',
      imageUrl: '',
      active: true,
    };
    setDraft((prev) => ({
      ...prev,
      gallerySection: {
        ...prev.gallerySection,
        items: [item, ...prev.gallerySection.items],
      },
    }));
  };

  const addClient = () => {
    const newClient: WebsiteClientItem = {
      id: `client-${Date.now()}`,
      name: 'Nova Empresa',
      legalName: 'Nova Empresa, Lda',
      initials: 'NE',
      sector: 'farmacia',
      sectorLabel: 'Farmácia',
      location: 'Luanda',
      highlight: 'Faturação & POS',
      active: true,
    };
    setDraft((prev) => ({
      ...prev,
      clientsSection: {
        ...prev.clientsSection,
        items: [newClient, ...prev.clientsSection.items],
      },
    }));
  };

  const addPlan = () => {
    const newPlan: WebsitePlanItem = {
      id: `plan-${Date.now()}`,
      name: 'Novo Plano',
      subtitle: 'Descrição curta de para quem é este plano.',
      priceAoa: '50.000',
      period: 'Kz / mês',
      billingNote: 'Plano anual',
      popular: false,
      terminals: 'Até 5 postos',
      features: ['Faturação certificada AGT', 'Apoio técnico incluído'],
      buttonText: 'Escolher Plano',
    };
    setDraft((prev) => ({
      ...prev,
      pricingSection: {
        ...prev.pricingSection,
        plans: [...prev.pricingSection.plans, newPlan],
      },
    }));
  };

  const addNews = () => {
    const item: WebsiteNewsItem = {
      id: `news-${Date.now()}`,
      category: 'Novidade',
      date: 'Dezembro 2026',
      title: 'Novo guia ou comunicado',
      excerpt: 'Resumo curto da notícia ou dica prática.',
      target: 'solucoes',
      icon: 'file',
    };
    setDraft((prev) => ({
      ...prev,
      newsSection: { ...prev.newsSection, items: [item, ...prev.newsSection.items] },
    }));
  };

  const addFaq = () => {
    const item: WebsiteFaqItem = {
      id: `faq-${Date.now()}`,
      q: 'Nova pergunta frequente?',
      a: 'Escreva aqui uma resposta clara e simples.',
    };
    setDraft((prev) => ({
      ...prev,
      faqSection: { ...prev.faqSection, items: [...prev.faqSection.items, item] },
    }));
  };

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
              Backoffice do Website
            </h1>
            {hasUnsavedChanges ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                <Sparkles className="h-3.5 w-3.5" /> Alterações por guardar
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Publicado
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Edite textos, banners, clientes, planos, guias e perguntas do website Kudiba sem precisar escrever código.
          </p>
          {contentResp?.updated_at && (
            <p className="mt-1 text-[11px] text-slate-400">
              Última publicação: {new Date(contentResp.updated_at).toLocaleString('pt-AO')}
              {contentResp.updated_by ? ` por ${contentResp.updated_by}` : ''}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="btn-secondary text-xs"
          >
            <Eye className="h-4 w-4" />
            Pré-visualizar
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={resetMutation.isPending}
            className="btn-secondary text-xs text-rose-600 hover:border-rose-300 dark:text-rose-400"
          >
            <RotateCcw className="h-4 w-4" />
            Repor Padrão
          </button>
          <button
            type="button"
            onClick={() => saveMutation.mutate(draft)}
            disabled={saveMutation.isPending || !hasUnsavedChanges}
            className="btn-primary text-xs"
          >
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? 'A publicar...' : 'Guardar e Publicar'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all duration-200 ease-in-out ${
                isActive
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:border-emerald-400 hover:text-emerald-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-emerald-600 dark:hover:text-emerald-400'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : tab.id === 'leads' && newLeadsCount > 0
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <GlassCard className="p-10 text-center text-sm text-slate-500">
          A carregar configuração do website...
        </GlassCard>
      ) : (
        <>
          {activeTab === 'general' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <GlassCard className="space-y-4 p-6 lg:col-span-7">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Identidade & Contactos
                </h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Nome da Marca
                    </label>
                    <input
                      className="input-field"
                      value={draft.brand.name}
                      onChange={(e) => updateBrand('name', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Destaque (verde)
                    </label>
                    <input
                      className="input-field"
                      value={draft.brand.accent}
                      onChange={(e) => updateBrand('accent', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Subtítulo da Marca
                    </label>
                    <input
                      className="input-field"
                      value={draft.brand.tagline}
                      onChange={(e) => updateBrand('tagline', e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Texto da Barra Superior
                    </label>
                    <input
                      className="input-field"
                      value={draft.brand.topBarText}
                      onChange={(e) => updateBrand('topBarText', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      N.º Certificação AGT
                    </label>
                    <input
                      className="input-field font-mono"
                      value={draft.brand.agtCertNumber}
                      onChange={(e) => updateBrand('agtCertNumber', e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Telefone Visível
                    </label>
                    <input
                      className="input-field"
                      value={draft.brand.phone}
                      onChange={(e) => updateBrand('phone', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Número WhatsApp (só dígitos com 244)
                    </label>
                    <input
                      className="input-field font-mono"
                      value={draft.brand.whatsappNumber}
                      onChange={(e) => updateBrand('whatsappNumber', e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Email Comercial
                    </label>
                    <input
                      className="input-field"
                      value={draft.brand.email}
                      onChange={(e) => updateBrand('email', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Localização
                    </label>
                    <input
                      className="input-field"
                      value={draft.brand.location}
                      onChange={(e) => updateBrand('location', e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Horário de Atendimento
                  </label>
                  <input
                    className="input-field"
                    value={draft.brand.supportHours}
                    onChange={(e) => updateBrand('supportHours', e.target.value)}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Descrição do Rodapé
                  </label>
                  <textarea
                    rows={3}
                    className="input-field"
                    value={draft.brand.footerDescription}
                    onChange={(e) => updateBrand('footerDescription', e.target.value)}
                  />
                </div>
              </GlassCard>

              <GlassCard className="space-y-4 p-6 lg:col-span-5">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Secções Visíveis no Website
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Ative ou oculte secções da página inicial num clique.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {SECTION_LABELS.map((sec) => {
                    const enabled = draft.sections[sec.key];
                    return (
                      <label
                        key={sec.key}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 transition-colors hover:border-emerald-400 dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">{sec.label}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{sec.desc}</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={() => toggleSection(sec.key)}
                          className="h-4 w-4 accent-emerald-700"
                        />
                      </label>
                    );
                  })}
                </div>
              </GlassCard>

              <GlassCard className="space-y-4 p-6 lg:col-span-12">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                      SEO & Partilha Social (Google / WhatsApp)
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Configure como o Kudiba ERP aparece nos resultados do Google e nos cartões de partilha no WhatsApp, LinkedIn e Facebook.
                    </p>
                  </div>
                  <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                    {SITE_URL}
                  </span>
                </div>

                {(() => {
                  const seo = { ...DEFAULT_SEO, ...(draft.seo ?? {}) };
                  const titleLen = seo.title.length;
                  const descLen = seo.description.length;
                  return (
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                      <div className="space-y-4 lg:col-span-7">
                        <div>
                          <div className="mb-1 flex items-center justify-between">
                            <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                              Título SEO (Title Tag)
                            </label>
                            <span
                              className={`text-[11px] font-semibold ${
                                titleLen > 65
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {titleLen}/60 recomendados
                            </span>
                          </div>
                          <input
                            className="input-field"
                            value={seo.title}
                            onChange={(e) => updateSeo('title', e.target.value)}
                            placeholder={DEFAULT_SEO.title}
                          />
                        </div>

                        <div>
                          <div className="mb-1 flex items-center justify-between">
                            <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                              Meta Descrição (Description)
                            </label>
                            <span
                              className={`text-[11px] font-semibold ${
                                descLen > 165
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {descLen}/160 recomendados
                            </span>
                          </div>
                          <textarea
                            rows={3}
                            className="input-field"
                            value={seo.description}
                            onChange={(e) => updateSeo('description', e.target.value)}
                            placeholder={DEFAULT_SEO.description}
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                              Palavras-chave (separadas por vírgula)
                            </label>
                            <input
                              className="input-field"
                              value={seo.keywords}
                              onChange={(e) => updateSeo('keywords', e.target.value)}
                              placeholder={DEFAULT_SEO.keywords}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                              URL da Imagem Open Graph (1200×630)
                            </label>
                            <input
                              className="input-field font-mono text-xs"
                              value={seo.ogImageUrl ?? ''}
                              onChange={(e) => updateSeo('ogImageUrl', e.target.value)}
                              placeholder={DEFAULT_SEO.ogImageUrl}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="lg:col-span-5">
                        <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Pré-visualização no Google
                        </p>
                        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-950">
                          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-extrabold text-white">
                              K
                            </span>
                            <div className="leading-tight">
                              <p className="font-semibold text-slate-800 dark:text-slate-200">
                                {draft.brand.name} {draft.brand.accent}
                              </p>
                              <p className="text-[11px] text-slate-500">{SITE_URL}/</p>
                            </div>
                          </div>
                          <p className="mt-2 line-clamp-1 text-base font-semibold text-blue-700 dark:text-blue-400">
                            {seo.title || DEFAULT_SEO.title}
                          </p>
                          <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            {seo.description || DEFAULT_SEO.description}
                          </p>
                        </div>
                        <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Os dados estruturados (JSON-LD de Organização, Software, Planos em AOA e FAQ) atualizam automaticamente com o conteúdo publicado no website.
                        </p>
                      </div>
                    </div>
                  );
                })()}
              </GlassCard>
            </div>
          )}

          {activeTab === 'contacts' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <GlassCard className="space-y-4 p-6 lg:col-span-7">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Dados de Contacto
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Estes dados aparecem na barra superior, no rodapé e nas opções de contacto do website.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Telefone</label>
                    <input className="input-field" value={draft.brand.phone} onChange={(e) => updateBrand('phone', e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">WhatsApp (só dígitos)</label>
                    <input className="input-field font-mono" value={draft.brand.whatsappNumber} onChange={(e) => updateBrand('whatsappNumber', e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Email comercial</label>
                    <input className="input-field" type="email" value={draft.brand.email} onChange={(e) => updateBrand('email', e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Localização</label>
                    <input className="input-field" value={draft.brand.location} onChange={(e) => updateBrand('location', e.target.value)} />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Horário de atendimento</label>
                  <input className="input-field" value={draft.brand.supportHours} onChange={(e) => updateBrand('supportHours', e.target.value)} />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {([
                    ['facebookUrl', 'Facebook'],
                    ['instagramUrl', 'Instagram'],
                    ['linkedinUrl', 'LinkedIn'],
                    ['youtubeUrl', 'YouTube'],
                  ] as const).map(([key, label]) => (
                    <div key={key}>
                      <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">{label}</label>
                      <input
                        className="input-field"
                        type="url"
                        placeholder="https://..."
                        value={draft.brand[key] || ''}
                        onChange={(e) => updateBrand(key, e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              </GlassCard>

              <GlassCard className="space-y-4 p-6 lg:col-span-5">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">Logótipo da Marca</h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">PNG, JPG, SVG ou WebP até 500 KB.</p>
                </div>
                <div className="flex h-32 items-center justify-center overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950">
                  {draft.brand.logoUrl ? (
                    <img src={draft.brand.logoUrl} alt="Logótipo da marca" className="max-h-24 w-auto max-w-full object-contain" />
                  ) : (
                    <span className="text-xs font-semibold text-slate-400">Sem logótipo personalizado</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="btn-secondary cursor-pointer text-xs">
                    <ImagePlus className="h-4 w-4" />
                    Carregar Logótipo
                    <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="hidden" onChange={(e) => handleBrandLogoUpload(e.target.files?.[0])} />
                  </label>
                  {draft.brand.logoUrl && (
                    <button type="button" onClick={() => updateBrand('logoUrl', '')} className="btn-ghost text-xs text-rose-500">
                      Remover
                    </button>
                  )}
                </div>
              </GlassCard>
            </div>
          )}

          {activeTab === 'gallery' && (
            <div className="space-y-5">
              <GlassCard className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Título da Secção</label>
                  <input className="input-field" value={draft.gallerySection.title} onChange={(e) => setDraft((prev) => ({ ...prev, gallerySection: { ...prev.gallerySection, title: e.target.value } }))} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Etiqueta</label>
                  <input className="input-field" value={draft.gallerySection.eyebrow} onChange={(e) => setDraft((prev) => ({ ...prev, gallerySection: { ...prev.gallerySection, eyebrow: e.target.value } }))} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Subtítulo</label>
                  <input className="input-field" value={draft.gallerySection.subtitle} onChange={(e) => setDraft((prev) => ({ ...prev, gallerySection: { ...prev.gallerySection, subtitle: e.target.value } }))} />
                </div>
              </GlassCard>

              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Imagens da Galeria ({draft.gallerySection.items.length})
                </h2>
                <button type="button" onClick={addGalleryItem} className="btn-primary text-xs">
                  <Plus className="h-4 w-4" /> Adicionar Imagem
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {draft.gallerySection.items.map((item, index) => (
                  <GlassCard key={item.id} className="space-y-3 p-4">
                    <div className="relative flex h-44 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt={item.title} className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-xs font-semibold text-slate-400">Nenhuma imagem carregada</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <label className="btn-secondary cursor-pointer text-[11px]">
                        <ImagePlus className="h-3.5 w-3.5" />
                        Carregar Imagem
                        <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleGalleryUpload(index, e.target.files?.[0])} />
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        <input type="checkbox" checked={item.active} onChange={(e) => setDraft((prev) => ({ ...prev, gallerySection: { ...prev.gallerySection, items: prev.gallerySection.items.map((g, i) => i === index ? { ...g, active: e.target.checked } : g) } }))} className="accent-emerald-700" />
                        Visível
                      </label>
                      <button type="button" onClick={() => setDraft((prev) => ({ ...prev, gallerySection: { ...prev.gallerySection, items: prev.gallerySection.items.filter((_, i) => i !== index) } }))} className="btn-ghost ml-auto p-1.5 text-rose-500" title="Remover imagem">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Título</label>
                        <input className="input-field text-xs" value={item.title} onChange={(e) => setDraft((prev) => ({ ...prev, gallerySection: { ...prev.gallerySection, items: prev.gallerySection.items.map((g, i) => i === index ? { ...g, title: e.target.value } : g) } }))} />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Categoria</label>
                        <input className="input-field text-xs" value={item.category} onChange={(e) => setDraft((prev) => ({ ...prev, gallerySection: { ...prev.gallerySection, items: prev.gallerySection.items.map((g, i) => i === index ? { ...g, category: e.target.value } : g) } }))} />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Descrição</label>
                      <textarea rows={2} className="input-field text-xs" value={item.caption} onChange={(e) => setDraft((prev) => ({ ...prev, gallerySection: { ...prev.gallerySection, items: prev.gallerySection.items.map((g, i) => i === index ? { ...g, caption: e.target.value } : g) } }))} />
                    </div>
                  </GlassCard>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'hero' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Slides do Banner Principal
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Estes slides rodam automaticamente no topo do website.
                  </p>
                </div>
                <button type="button" onClick={addHeroSlide} className="btn-primary text-xs">
                  <Plus className="h-4 w-4" /> Adicionar Slide
                </button>
              </div>

              <div className="space-y-4">
                {draft.hero.slides.map((slide, index) => (
                  <GlassCard key={slide.id} className="space-y-4 p-5">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        Slide {index + 1} · {slide.tag}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              hero: { ...prev.hero, slides: moveItem(prev.hero.slides, index, -1) },
                            }))
                          }
                          disabled={index === 0}
                          className="btn-ghost p-1.5"
                          title="Mover para cima"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              hero: { ...prev.hero, slides: moveItem(prev.hero.slides, index, 1) },
                            }))
                          }
                          disabled={index === draft.hero.slides.length - 1}
                          className="btn-ghost p-1.5"
                          title="Mover para baixo"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={draft.hero.slides.length <= 1}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              hero: {
                                ...prev.hero,
                                slides: prev.hero.slides.filter((_, idx) => idx !== index),
                              },
                            }))
                          }
                          className="btn-ghost p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          title="Remover slide"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                          Etiqueta
                        </label>
                        <input
                          className="input-field"
                          value={slide.tag}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              hero: {
                                ...prev.hero,
                                slides: prev.hero.slides.map((s, i) => (i === index ? { ...s, tag: val } : s)),
                              },
                            }));
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                          Cartão Visual à Direita
                        </label>
                        <select
                          className="input-field"
                          value={slide.visual}
                          onChange={(e) => {
                            const val = e.target.value as WebsiteHeroVisual;
                            setDraft((prev) => ({
                              ...prev,
                              hero: {
                                ...prev.hero,
                                slides: prev.hero.slides.map((s, i) => (i === index ? { ...s, visual: val } : s)),
                              },
                            }));
                          }}
                        >
                          <option value="fiscal">Fatura AGT com QR Code</option>
                          <option value="pos">Caixa POS Offline + Talão</option>
                          <option value="gestao">Resumo Executivo</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                          Botão Principal
                        </label>
                        <input
                          className="input-field"
                          value={slide.primaryLabel}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              hero: {
                                ...prev.hero,
                                slides: prev.hero.slides.map((s, i) =>
                                  i === index ? { ...s, primaryLabel: val } : s
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                          Título Principal
                        </label>
                        <input
                          className="input-field"
                          value={slide.title}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              hero: {
                                ...prev.hero,
                                slides: prev.hero.slides.map((s, i) => (i === index ? { ...s, title: val } : s)),
                              },
                            }));
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                          Subtítulo
                        </label>
                        <input
                          className="input-field"
                          value={slide.subtitle}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              hero: {
                                ...prev.hero,
                                slides: prev.hero.slides.map((s, i) => (i === index ? { ...s, subtitle: val } : s)),
                              },
                            }));
                          }}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                        Descrição
                      </label>
                      <textarea
                        rows={2}
                        className="input-field"
                        value={slide.description}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            hero: {
                              ...prev.hero,
                              slides: prev.hero.slides.map((s, i) =>
                                i === index ? { ...s, description: val } : s
                              ),
                            },
                          }));
                        }}
                      />
                    </div>
                  </GlassCard>
                ))}
              </div>

              <GlassCard className="space-y-4 p-5">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  4 Destaques na Barra Inferior do Banner
                </h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {draft.hero.pillars.map((pillar, index) => (
                    <div key={index} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                      <input
                        className="input-field text-xs"
                        placeholder="Etiqueta"
                        value={pillar.label}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            hero: {
                              ...prev.hero,
                              pillars: prev.hero.pillars.map((p, i) => (i === index ? { ...p, label: val } : p)),
                            },
                          }));
                        }}
                      />
                      <input
                        className="input-field text-xs font-bold"
                        placeholder="Valor"
                        value={pillar.value}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            hero: {
                              ...prev.hero,
                              pillars: prev.hero.pillars.map((p, i) => (i === index ? { ...p, value: val } : p)),
                            },
                          }));
                        }}
                      />
                    </div>
                  ))}
                </div>
              </GlassCard>
            </div>
          )}

          {activeTab === 'clients' && (
            <div className="space-y-6">
              <GlassCard className="space-y-4 p-5">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Textos da Secção de Clientes
                </h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Título
                    </label>
                    <input
                      className="input-field"
                      value={draft.clientsSection.title}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          clientsSection: { ...prev.clientsSection, title: e.target.value },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Texto do Botão Final
                    </label>
                    <input
                      className="input-field"
                      value={draft.clientsSection.ctaButton}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          clientsSection: { ...prev.clientsSection, ctaButton: e.target.value },
                        }))
                      }
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Subtítulo
                  </label>
                  <textarea
                    rows={2}
                    className="input-field"
                    value={draft.clientsSection.subtitle}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        clientsSection: { ...prev.clientsSection, subtitle: e.target.value },
                      }))
                    }
                  />
                </div>
              </GlassCard>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Lista de Clientes ({draft.clientsSection.items.length})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Adicione empresas manualmente ou importe os clientes ativos do Backoffice B2B.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => syncClientsMutation.mutate()}
                    disabled={syncClientsMutation.isPending}
                    className="btn-secondary text-xs"
                  >
                    <DownloadCloud className="h-4 w-4" />
                    {syncClientsMutation.isPending ? 'A importar...' : 'Importar Clientes da Plataforma'}
                  </button>
                  <button type="button" onClick={addClient} className="btn-primary text-xs">
                    <Plus className="h-4 w-4" /> Adicionar Cliente
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {draft.clientsSection.items.map((client, index) => (
                  <GlassCard key={client.id} className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={client.active !== false}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setDraft((prev) => ({
                              ...prev,
                              clientsSection: {
                                ...prev.clientsSection,
                                items: prev.clientsSection.items.map((c, i) =>
                                  i === index ? { ...c, active: checked } : c
                                ),
                              },
                            }));
                          }}
                          className="accent-emerald-700"
                        />
                        Visível no site
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            clientsSection: {
                              ...prev.clientsSection,
                              items: prev.clientsSection.items.filter((_, i) => i !== index),
                            },
                          }))
                        }
                        className="btn-ghost p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        title="Remover cliente"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="flex h-12 w-36 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white px-2">
                        {client.logoUrl ? (
                          <img
                            src={client.logoUrl}
                            alt={client.name}
                            className="max-h-9 w-auto object-contain"
                          />
                        ) : (
                          <span className="text-[11px] font-semibold text-slate-400">Sem logótipo</span>
                        )}
                      </div>
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <label className="btn-secondary cursor-pointer py-1.5 text-[11px]">
                          <ImagePlus className="h-3.5 w-3.5" />
                          <span>Carregar Logótipo</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/svg+xml,image/webp"
                            className="hidden"
                            onChange={(e) => handleClientLogoUpload(index, e.target.files?.[0])}
                          />
                        </label>
                        {client.logoUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                clientsSection: {
                                  ...prev.clientsSection,
                                  items: prev.clientsSection.items.map((c, i) =>
                                    i === index ? { ...c, logoUrl: '' } : c
                                  ),
                                },
                              }))
                            }
                            className="btn-ghost py-1.5 text-[11px] text-rose-500"
                          >
                            Remover
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-12 gap-2.5">
                      <div className="col-span-3">
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Iniciais</label>
                        <input
                          maxLength={3}
                          className="input-field text-center font-bold uppercase"
                          value={client.initials}
                          onChange={(e) => {
                            const val = e.target.value.toUpperCase();
                            setDraft((prev) => ({
                              ...prev,
                              clientsSection: {
                                ...prev.clientsSection,
                                items: prev.clientsSection.items.map((c, i) =>
                                  i === index ? { ...c, initials: val } : c
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                      <div className="col-span-9">
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Nome Curto</label>
                        <input
                          className="input-field"
                          value={client.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              clientsSection: {
                                ...prev.clientsSection,
                                items: prev.clientsSection.items.map((c, i) =>
                                  i === index ? { ...c, name: val } : c
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Razão Social</label>
                      <input
                        className="input-field text-xs"
                        value={client.legalName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            clientsSection: {
                              ...prev.clientsSection,
                              items: prev.clientsSection.items.map((c, i) =>
                                i === index ? { ...c, legalName: val } : c
                              ),
                            },
                          }));
                        }}
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Setor</label>
                        <select
                          className="input-field text-xs"
                          value={client.sector}
                          onChange={(e) => {
                            const sector = e.target.value as WebsiteClientSector;
                            const label =
                              SECTOR_OPTIONS.find((opt) => opt.value === sector)?.label ?? 'Comércio & Serviços';
                            setDraft((prev) => ({
                              ...prev,
                              clientsSection: {
                                ...prev.clientsSection,
                                items: prev.clientsSection.items.map((c, i) =>
                                  i === index ? { ...c, sector, sectorLabel: label } : c
                                ),
                              },
                            }));
                          }}
                        >
                          {SECTOR_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Província</label>
                        <input
                          className="input-field text-xs"
                          value={client.location}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              clientsSection: {
                                ...prev.clientsSection,
                                items: prev.clientsSection.items.map((c, i) =>
                                  i === index ? { ...c, location: val } : c
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">O que usa</label>
                        <input
                          className="input-field text-xs"
                          value={client.highlight}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              clientsSection: {
                                ...prev.clientsSection,
                                items: prev.clientsSection.items.map((c, i) =>
                                  i === index ? { ...c, highlight: val } : c
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                    </div>
                  </GlassCard>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'pricing' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Planos & Preços em Kwanzas
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Altere preços, benefícios e destaque do plano mais escolhido.
                  </p>
                </div>
                <button type="button" onClick={addPlan} className="btn-primary text-xs">
                  <Plus className="h-4 w-4" /> Adicionar Plano
                </button>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                {draft.pricingSection.plans.map((plan, index) => (
                  <GlassCard key={plan.id} className="space-y-3 p-5">
                    <div className="flex items-center justify-between">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        <input
                          type="checkbox"
                          checked={plan.popular}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setDraft((prev) => ({
                              ...prev,
                              pricingSection: {
                                ...prev.pricingSection,
                                plans: prev.pricingSection.plans.map((p, i) =>
                                  i === index ? { ...p, popular: checked } : p
                                ),
                              },
                            }));
                          }}
                          className="accent-emerald-700"
                        />
                        Destaque "Mais escolhido"
                      </label>
                      <button
                        type="button"
                        disabled={draft.pricingSection.plans.length <= 1}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            pricingSection: {
                              ...prev.pricingSection,
                              plans: prev.pricingSection.plans.filter((_, i) => i !== index),
                            },
                          }))
                        }
                        className="btn-ghost p-1.5 text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Nome do Plano</label>
                      <input
                        className="input-field font-bold"
                        value={plan.name}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            pricingSection: {
                              ...prev.pricingSection,
                              plans: prev.pricingSection.plans.map((p, i) =>
                                i === index ? { ...p, name: val } : p
                              ),
                            },
                          }));
                        }}
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Descrição Curta</label>
                      <input
                        className="input-field text-xs"
                        value={plan.subtitle}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            pricingSection: {
                              ...prev.pricingSection,
                              plans: prev.pricingSection.plans.map((p, i) =>
                                i === index ? { ...p, subtitle: val } : p
                              ),
                            },
                          }));
                        }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Preço</label>
                        <input
                          className="input-field font-mono font-bold"
                          value={plan.priceAoa}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              pricingSection: {
                                ...prev.pricingSection,
                                plans: prev.pricingSection.plans.map((p, i) =>
                                  i === index ? { ...p, priceAoa: val } : p
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Período</label>
                        <input
                          className="input-field text-xs"
                          value={plan.period}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              pricingSection: {
                                ...prev.pricingSection,
                                plans: prev.pricingSection.plans.map((p, i) =>
                                  i === index ? { ...p, period: val } : p
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Nota Anual</label>
                        <input
                          className="input-field text-xs"
                          value={plan.billingNote}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              pricingSection: {
                                ...prev.pricingSection,
                                plans: prev.pricingSection.plans.map((p, i) =>
                                  i === index ? { ...p, billingNote: val } : p
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Postos</label>
                        <input
                          className="input-field text-xs"
                          value={plan.terminals}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              pricingSection: {
                                ...prev.pricingSection,
                                plans: prev.pricingSection.plans.map((p, i) =>
                                  i === index ? { ...p, terminals: val } : p
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">
                        Benefícios (um por linha)
                      </label>
                      <textarea
                        rows={6}
                        className="input-field text-xs"
                        value={plan.features.join('\n')}
                        onChange={(e) => {
                          const features = e.target.value.split('\n');
                          setDraft((prev) => ({
                            ...prev,
                            pricingSection: {
                              ...prev.pricingSection,
                              plans: prev.pricingSection.plans.map((p, i) =>
                                i === index ? { ...p, features } : p
                              ),
                            },
                          }));
                        }}
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Texto do Botão</label>
                      <input
                        className="input-field text-xs font-bold"
                        value={plan.buttonText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            pricingSection: {
                              ...prev.pricingSection,
                              plans: prev.pricingSection.plans.map((p, i) =>
                                i === index ? { ...p, buttonText: val } : p
                              ),
                            },
                          }));
                        }}
                      />
                    </div>
                  </GlassCard>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'modules' && (
            <div className="space-y-4">
              {draft.modulesSection.items.map((mod, index) => (
                <GlassCard key={mod.id} className="space-y-4 p-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Nome da Aba</label>
                      <input
                        className="input-field font-bold"
                        value={mod.label}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            modulesSection: {
                              ...prev.modulesSection,
                              items: prev.modulesSection.items.map((m, i) =>
                                i === index ? { ...m, label: val } : m
                              ),
                            },
                          }));
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Categoria</label>
                      <input
                        className="input-field"
                        value={mod.category}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            modulesSection: {
                              ...prev.modulesSection,
                              items: prev.modulesSection.items.map((m, i) =>
                                i === index ? { ...m, category: val } : m
                              ),
                            },
                          }));
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Nota de Rodapé</label>
                      <input
                        className="input-field text-xs"
                        value={mod.legalRef}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            modulesSection: {
                              ...prev.modulesSection,
                              items: prev.modulesSection.items.map((m, i) =>
                                i === index ? { ...m, legalRef: val } : m
                              ),
                            },
                          }));
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">Título</label>
                    <input
                      className="input-field"
                      value={mod.title}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraft((prev) => ({
                          ...prev,
                          modulesSection: {
                            ...prev.modulesSection,
                            items: prev.modulesSection.items.map((m, i) =>
                              i === index ? { ...m, title: val } : m
                            ),
                          },
                        }));
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Descrição</label>
                      <textarea
                        rows={4}
                        className="input-field text-xs"
                        value={mod.desc}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            modulesSection: {
                              ...prev.modulesSection,
                              items: prev.modulesSection.items.map((m, i) =>
                                i === index ? { ...m, desc: val } : m
                              ),
                            },
                          }));
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">
                        Pontos-chave (um por linha)
                      </label>
                      <textarea
                        rows={4}
                        className="input-field text-xs"
                        value={mod.bullets.join('\n')}
                        onChange={(e) => {
                          const bullets = e.target.value.split('\n');
                          setDraft((prev) => ({
                            ...prev,
                            modulesSection: {
                              ...prev.modulesSection,
                              items: prev.modulesSection.items.map((m, i) =>
                                i === index ? { ...m, bullets } : m
                              ),
                            },
                          }));
                        }}
                      />
                    </div>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}

          {activeTab === 'news' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">Guias e Dicas</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Publique comunicados, dicas fiscais e novidades.
                  </p>
                </div>
                <button type="button" onClick={addNews} className="btn-primary text-xs">
                  <Plus className="h-4 w-4" /> Novo Artigo
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {draft.newsSection.items.map((article, index) => (
                  <GlassCard key={article.id} className="space-y-3 p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        Artigo #{index + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            newsSection: {
                              ...prev.newsSection,
                              items: prev.newsSection.items.filter((_, i) => i !== index),
                            },
                          }))
                        }
                        className="btn-ghost p-1.5 text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Categoria</label>
                        <input
                          className="input-field text-xs"
                          value={article.category}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              newsSection: {
                                ...prev.newsSection,
                                items: prev.newsSection.items.map((a, i) =>
                                  i === index ? { ...a, category: val } : a
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Data</label>
                        <input
                          className="input-field text-xs"
                          value={article.date}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              newsSection: {
                                ...prev.newsSection,
                                items: prev.newsSection.items.map((a, i) =>
                                  i === index ? { ...a, date: val } : a
                                ),
                              },
                            }));
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Ícone</label>
                        <select
                          className="input-field text-xs"
                          value={article.icon}
                          onChange={(e) => {
                            const val = e.target.value as WebsiteNewsIcon;
                            setDraft((prev) => ({
                              ...prev,
                              newsSection: {
                                ...prev.newsSection,
                                items: prev.newsSection.items.map((a, i) =>
                                  i === index ? { ...a, icon: val } : a
                                ),
                              },
                            }));
                          }}
                        >
                          <option value="file">Documento / AGT</option>
                          <option value="book">Guia</option>
                          <option value="wifi">POS / Offline</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Título</label>
                      <input
                        className="input-field font-bold"
                        value={article.title}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            newsSection: {
                              ...prev.newsSection,
                              items: prev.newsSection.items.map((a, i) =>
                                i === index ? { ...a, title: val } : a
                              ),
                            },
                          }));
                        }}
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-500">Resumo</label>
                      <textarea
                        rows={3}
                        className="input-field text-xs"
                        value={article.excerpt}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => ({
                            ...prev,
                            newsSection: {
                              ...prev.newsSection,
                              items: prev.newsSection.items.map((a, i) =>
                                i === index ? { ...a, excerpt: val } : a
                              ),
                            },
                          }));
                        }}
                      />
                    </div>
                  </GlassCard>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'faq' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Perguntas Frequentes (FAQ)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Adicione, edite ou reordene as dúvidas mais comuns dos clientes.
                  </p>
                </div>
                <button type="button" onClick={addFaq} className="btn-primary text-xs">
                  <Plus className="h-4 w-4" /> Adicionar Pergunta
                </button>
              </div>

              <div className="space-y-3">
                {draft.faqSection.items.map((faq, index) => (
                  <GlassCard key={faq.id} className="space-y-3 p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        Pergunta #{index + 1}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              faqSection: {
                                ...prev.faqSection,
                                items: moveItem(prev.faqSection.items, index, -1),
                              },
                            }))
                          }
                          className="btn-ghost p-1.5"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={index === draft.faqSection.items.length - 1}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              faqSection: {
                                ...prev.faqSection,
                                items: moveItem(prev.faqSection.items, index, 1),
                              },
                            }))
                          }
                          className="btn-ghost p-1.5"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              faqSection: {
                                ...prev.faqSection,
                                items: prev.faqSection.items.filter((_, i) => i !== index),
                              },
                            }))
                          }
                          className="btn-ghost p-1.5 text-rose-500"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <input
                      className="input-field font-bold"
                      placeholder="Pergunta"
                      value={faq.q}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraft((prev) => ({
                          ...prev,
                          faqSection: {
                            ...prev.faqSection,
                            items: prev.faqSection.items.map((item, i) =>
                              i === index ? { ...item, q: val } : item
                            ),
                          },
                        }));
                      }}
                    />
                    <textarea
                      rows={3}
                      className="input-field text-xs"
                      placeholder="Resposta"
                      value={faq.a}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraft((prev) => ({
                          ...prev,
                          faqSection: {
                            ...prev.faqSection,
                            items: prev.faqSection.items.map((item, i) =>
                              i === index ? { ...item, a: val } : item
                            ),
                          },
                        }));
                      }}
                    />
                  </GlassCard>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'leads' && (
            <GlassCard className="space-y-4 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Pedidos de Contacto & Newsletter
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Todos os pedidos enviados pelo website aparecem aqui em tempo real.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    className="input-field w-auto py-1.5 text-xs"
                    value={leadKindFilter}
                    onChange={(e) => setLeadKindFilter(e.target.value)}
                  >
                    <option value="">Todos os tipos</option>
                    <option value="DEMO">Demonstração</option>
                    <option value="CALLBACK">Pedido de chamada</option>
                    <option value="NEWSLETTER">Newsletter</option>
                  </select>
                  <select
                    className="input-field w-auto py-1.5 text-xs"
                    value={leadStatusFilter}
                    onChange={(e) => setLeadStatusFilter(e.target.value)}
                  >
                    <option value="">Todos os estados</option>
                    <option value="NEW">Novo</option>
                    <option value="CONTACTED">Contactado</option>
                    <option value="CONVERTED">Convertido</option>
                    <option value="ARCHIVED">Arquivado</option>
                  </select>
                  <button type="button" onClick={() => refetchLeads()} className="btn-secondary py-1.5 text-xs">
                    Atualizar
                  </button>
                </div>
              </div>

              {leadsLoading ? (
                <p className="py-8 text-center text-xs text-slate-500">A carregar pedidos...</p>
              ) : leads.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 py-12 text-center dark:border-slate-700">
                  <Inbox className="mx-auto h-8 w-8 text-slate-400" />
                  <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                    Ainda sem pedidos recebidos
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Quando um visitante pedir demonstração ou subscrever a newsletter no website, aparece aqui.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800">
                        <th className="py-3 pr-4">Tipo</th>
                        <th className="py-3 pr-4">Contacto</th>
                        <th className="py-3 pr-4">Empresa / Interesse</th>
                        <th className="py-3 pr-4">Estado</th>
                        <th className="py-3 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {leads.map((lead) => {
                        const meta = LEAD_STATUS_META[lead.status] ?? LEAD_STATUS_META.NEW;
                        const cleanPhone = (lead.phone || '').replace(/\D/g, '');
                        return (
                          <tr key={lead.id} className="align-top">
                            <td className="py-3 pr-4">
                              <span className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {lead.kind === 'DEMO'
                                  ? 'Demonstração'
                                  : lead.kind === 'CALLBACK'
                                    ? 'Chamada'
                                    : 'Newsletter'}
                              </span>
                              {lead.created_at && (
                                <p className="mt-1 text-[10px] text-slate-400">
                                  {new Date(lead.created_at).toLocaleString('pt-AO')}
                                </p>
                              )}
                            </td>
                            <td className="py-3 pr-4">
                              <p className="font-bold text-slate-900 dark:text-white">
                                {lead.name || lead.email || 'Visitante'}
                              </p>
                              {lead.phone && <p className="text-slate-500">{lead.phone}</p>}
                              {lead.email && <p className="text-slate-500">{lead.email}</p>}
                              {lead.province && <p className="text-[11px] text-slate-400">{lead.province}</p>}
                            </td>
                            <td className="py-3 pr-4">
                              <p className="font-semibold text-slate-800 dark:text-slate-200">
                                {lead.company || '—'}
                              </p>
                              {lead.nif && <p className="font-mono text-[11px] text-slate-400">NIF: {lead.nif}</p>}
                              {lead.interest && (
                                <p className="mt-0.5 text-[11px] text-slate-500">{lead.interest}</p>
                              )}
                            </td>
                            <td className="py-3 pr-4">
                              <select
                                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${meta.badge}`}
                                value={lead.status}
                                onChange={(e) =>
                                  updateLeadMutation.mutate({
                                    id: lead.id,
                                    status: e.target.value as WebsiteLeadStatus,
                                  })
                                }
                              >
                                <option value="NEW">Novo</option>
                                <option value="CONTACTED">Contactado</option>
                                <option value="CONVERTED">Convertido</option>
                                <option value="ARCHIVED">Arquivado</option>
                              </select>
                            </td>
                            <td className="py-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                {cleanPhone && (
                                  <a
                                    href={`https://wa.me/${cleanPhone}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn-ghost p-1.5 text-emerald-600"
                                    title="Responder no WhatsApp"
                                  >
                                    <MessageCircle className="h-4 w-4" />
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => deleteLeadMutation.mutate(lead.id)}
                                  className="btn-ghost p-1.5 text-rose-500"
                                  title="Apagar pedido"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>
          )}
        </>
      )}

      {previewOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-slate-950">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-3 text-white dark:border-slate-800 sm:px-6">
            <div className="flex items-center gap-2.5">
              <Eye className="h-4 w-4 text-emerald-400" />
              <span className="text-xs font-bold sm:text-sm">
                Pré-visualização do Website (ainda não publicado se houver alterações)
              </span>
            </div>
            <div className="flex items-center gap-2">
              {hasUnsavedChanges && (
                <button
                  type="button"
                  onClick={() => {
                    saveMutation.mutate(draft);
                    setPreviewOpen(false);
                  }}
                  className="rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  Publicar agora
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="inline-flex items-center gap-1 rounded-xl border border-white/20 px-3 py-1.5 text-xs font-bold hover:bg-white/10"
              >
                <X className="h-4 w-4" /> Voltar ao Editor
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            <LandingPageView onOpenLogin={() => setPreviewOpen(false)} previewContent={draft} />
          </div>
        </div>
      )}
    </div>
  );
};
