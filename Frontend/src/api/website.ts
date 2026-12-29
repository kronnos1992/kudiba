import axios from 'axios';
import { apiClient } from './client';
import { DEFAULT_WEBSITE_CONTENT, mergeWebsiteContent } from '../views/landing/defaultWebsiteContent';
import type {
  CreateWebsiteLeadPayload,
  WebsiteContent,
  WebsiteContentResponse,
  WebsiteLead,
  WebsiteLeadStatus,
} from '../types/website';

const BASE_URL = (
  import.meta.env.VITE_API_BASE_URL !== undefined ? import.meta.env.VITE_API_BASE_URL : ''
).replace(/\/$/, '');

const publicClient = axios.create({
  baseURL: BASE_URL,
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' },
});

export const websiteApi = {
  getPublicContent: async (): Promise<WebsiteContent> => {
    try {
      const res = await publicClient.get<WebsiteContentResponse>('/api/v1/public/website/content');
      return mergeWebsiteContent(res.data?.content);
    } catch {
      return DEFAULT_WEBSITE_CONTENT;
    }
  },

  submitPublicLead: async (payload: CreateWebsiteLeadPayload): Promise<WebsiteLead | null> => {
    try {
      const res = await publicClient.post<WebsiteLead>('/api/v1/public/website/leads', payload);
      return res.data;
    } catch {
      return null;
    }
  },

  getAdminContent: async (): Promise<WebsiteContentResponse> => {
    const res = await apiClient.get<WebsiteContentResponse>('/api/v1/backoffice/website/content');
    return {
      ...res.data,
      content: mergeWebsiteContent(res.data?.content),
    };
  },

  updateAdminContent: async (content: WebsiteContent): Promise<WebsiteContentResponse> => {
    const res = await apiClient.put<WebsiteContentResponse>('/api/v1/backoffice/website/content', {
      content,
    });
    return {
      ...res.data,
      content: mergeWebsiteContent(res.data?.content),
    };
  },

  resetAdminContent: async (): Promise<WebsiteContentResponse> => {
    const res = await apiClient.post<WebsiteContentResponse>(
      '/api/v1/backoffice/website/content/reset'
    );
    return {
      ...res.data,
      content: mergeWebsiteContent(res.data?.content),
    };
  },

  listLeads: async (params?: { kind?: string; status?: string }): Promise<WebsiteLead[]> => {
    const res = await apiClient.get<WebsiteLead[]>('/api/v1/backoffice/website/leads', { params });
    return res.data;
  },

  updateLead: async (
    leadId: string,
    payload: { status?: WebsiteLeadStatus; notes?: string }
  ): Promise<WebsiteLead> => {
    const res = await apiClient.patch<WebsiteLead>(
      `/api/v1/backoffice/website/leads/${leadId}`,
      payload
    );
    return res.data;
  },

  deleteLead: async (leadId: string): Promise<void> => {
    await apiClient.delete(`/api/v1/backoffice/website/leads/${leadId}`);
  },
};
