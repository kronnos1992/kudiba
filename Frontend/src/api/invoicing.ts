import { apiClient } from './client';

export interface InvoiceLine {
  id?: string;
  lineNumber?: number;
  productCode: string;
  description: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxRate: number;
  taxExemptionCode?: string | null;
  isService?: boolean;
  serviceType?: string | null;
  subjectToWithholding?: boolean;
  withholdingRate?: number;
  withholdingAmount?: number;
  lineTotal?: number;
}

export interface Invoice {
  id: string;
  tenantId: string;
  issuerNif: string;
  issuerAddress: string;
  issuerCity: string;
  issuerCountry: string;
  seriesId: string;
  documentNumber: string;
  sequenceNumber: number;
  documentType: 'FT' | 'FR' | 'FP' | 'RC' | 'NC' | 'ND' | 'GT' | 'GR';
  customerName: string;
  customerNif?: string | null;
  customerAddress?: string | null;
  customerCity?: string | null;
  customerCountry?: string | null;
  sourceDocumentNumber?: string | null;
  paymentMethods: string[];
  currency: string;
  netTotal: number;
  taxTotal: number;
  grossTotal: number;
  withholdingTotal: number;
  stampDutyTotal: number;
  amountDue: number;
  hashSha256: string;
  signatureRsaBase64: string;
  validationChars: string;
  keyVersion: string;
  isContingency: boolean;
  taxRegimeCode: string;
  issuedAt: string;
  systemEntryDate: string;
  createdAt: string;
  lines: InvoiceLine[];
}

export interface IssueInvoicePayload {
  tenantId: string;
  documentType: string;
  seriesCode: string;
  fiscalYear: number;
  cashSessionId?: string;
  idempotencyKey?: string;
  customerName: string;
  customerNif?: string;
  customerAddress?: string;
  customerCity?: string;
  customerCountry?: string;
  sourceDocumentNumber?: string;
  paymentMethods: string[];
  paymentAmounts?: Array<{ paymentMethod: string; amount: number }>;
  applyWithholding?: boolean;
  withholdingRate?: number;
  applyStampDuty?: boolean;
  stampDutyRate?: number;
  vehiclePlateNumber?: string;
  loadingAddress?: string;
  loadingCity?: string;
  loadingDateTime?: string;
  unloadingAddress?: string;
  unloadingCity?: string;
  unloadingDateTime?: string;
  lines: Array<{
    productCode: string;
    description: string;
    quantity: number;
    unitPrice: number;
    discountAmount?: number;
    taxRate: number;
    taxExemptionCode?: string;
    isService?: boolean;
    serviceType?: string;
    subjectToWithholding?: boolean;
    withholdingRate?: number;
  }>;
}

export interface FiscalSeries {
  id: string;
  tenantId: string;
  documentType: string;
  seriesCode: string;
  fiscalYear: number;
  currentSequence: number;
  isActive: boolean;
}

export interface TaxRegime {
  regimeCode: string;
  displayName: string;
  standardRate: number;
  allowedRates: number[];
  isVatExempt: boolean;
  allowsInputVatCredit: boolean;
  requiresCreditNote: boolean;
  minTurnover: number;
  maxTurnover?: number | null;
}

export interface IssueInvoiceResult {
  id?: string;
  invoiceId: string;
  documentNumber: string;
  sequenceNumber: number;
  netTotal: number;
  taxTotal: number;
  grossTotal: number;
  withholdingTotal: number;
  stampDutyTotal: number;
  amountDue: number;
  hashSha256: string;
  signatureRsaBase64: string;
  validationChars: string;
  issuedAt: string;
  systemEntryDate: string;
  isContingency: boolean;
}

export interface PosCheckoutResponse {
  checkoutId: string;
  tenantId: string;
  state: 'FISCAL_PENDING' | 'FISCAL_ISSUED' | 'RECONCILING';
  replay: boolean;
  invoiceId?: string | null;
  documentNumber?: string | null;
  invoice?: (IssueInvoiceResult & Partial<Invoice>) | null;
  pendingEvents: string[];
  printJob?: {
    printJobId: string;
    terminalId?: string | null;
    documentNumber: string;
    payloadHash: string;
    jobClass: string;
    copyType: string;
    copyId?: string;
    printAuthorization?: string;
    envelope: {
      documentType: string;
      documentNumber: string;
      customerName: string;
      customerNif?: string | null;
      hash: string;
      validationChars: string;
      totalAmount: string;
      lines: Array<{
        lineNumber?: number;
        description: string;
        quantity: number | string;
        unitPrice: string;
      }>;
    };
  } | null;
  error?: string | null;
}

export interface Proforma {
  id: string;
  documentNumber: string;
  customerName: string;
  customerNif?: string | null;
  customerAddress?: string | null;
  customerCity?: string | null;
  customerCountry?: string | null;
  currency: string;
  lines: InvoiceLine[];
  netTotal: number;
  taxTotal: number;
  grossTotal: number;
  status: 'OPEN' | 'CONVERTING' | 'CONVERTED' | string;
  convertedInvoiceId?: string | null;
  createdBy: string;
  createdAt: string;
}

export interface FiscalCustomerSuggestion {
  customerName: string;
  customerNif: string;
  customerAddress?: string | null;
  customerCity?: string | null;
  customerCountry?: string | null;
  invoicesCount: number;
  lastInvoiceAt?: string | null;
}

export interface RecordedInvoicePayment {
  id: string;
  invoiceId: string;
  documentNumber: string;
  customerName: string;
  amount: number;
  paymentMethod: string;
  cashierUserId: string;
  receivedAt: string;
  proofAttached: boolean;
}

export interface PosTaxBreakdown {
  taxRate: number;
  taxableBase: number;
  taxAmount: number;
}

export interface FiscalAuditTrailItem {
  audit_id: string;
  tenant_id: string;
  table_name: string;
  action: 'INSERT' | 'ATTEMPTED_UPDATE' | 'ATTEMPTED_DELETE' | string;
  document_reference: string | null;
  payload: Record<string, any>;
  actor_user_id: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface FiscalAuditTrailResponse {
  items: FiscalAuditTrailItem[];
  total: number;
}

export interface SystemAuditTrailEntry {
  id: string;
  tenant_id: string;
  module: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  document_reference: string | null;
  actor_user_id: string | null;
  actor_name: string | null;
  ip_address: string | null;
  details: Record<string, any>;
  created_at: string;
}

export interface SystemAuditTrailResponse {
  items: SystemAuditTrailEntry[];
  total: number;
}

export interface PosPaymentBreakdown {
  paymentMethod: string;
  paymentMethodName: string;
  totalAmount: number;
  transactionCount: number;
}

export interface PosDailyReportResult {
  reportType: 'LEITURA_X' | 'FECHO_Z' | string;
  tenantId: string;
  companyName: string;
  companyNif: string;
  agtCertNumber: string;
  date: string;
  generatedAt: string;
  zReportSequence?: number | null;
  zReportNumber?: string | null;
  posTerminalId?: string | null;
  firstDocumentNumber?: string | null;
  lastDocumentNumber?: string | null;
  invoicesCount: number;
  creditNotesCount: number;
  grossSalesTotal: number;
  discountsTotal: number;
  creditNotesTotal: number;
  netSalesTotal: number;
  vatTotal: number;
  withholdingTotal: number;
  stampDutyTotal: number;
  finalTotal: number;
  taxes: PosTaxBreakdown[];
  payments: PosPaymentBreakdown[];
}

export interface PosZReportSummary {
  id: string;
  fiscalYear: number;
  sequenceNumber: number;
  zNumber: string;
  closingDate: string;
  posTerminalId?: string | null;
  openedAt: string;
  closedAt: string;
  firstDocumentNumber?: string | null;
  lastDocumentNumber?: string | null;
  invoicesCount: number;
  creditNotesCount: number;
  grossSalesTotal: number;
  netSalesTotal: number;
  vatTotal: number;
  finalTotal: number;
  actorUserId?: string | null;
  taxes: PosTaxBreakdown[];
  payments: PosPaymentBreakdown[];
}

export interface AgtQueueSummary {
  pendingCount: number;
  contingencyQueuedCount: number;
  processingCount: number;
  validatedCount: number;
  rejectedCount: number;
  lastSuccessfulSyncAt?: string | null;
}

export type ElectronicInvoicingMode = 'SAFT_ONLY' | 'FE_ENABLED';

export interface TenantAgtModeConfig {
  tenantId: string;
  electronicInvoicingMode: ElectronicInvoicingMode;
  feEnabled: boolean;
  feAdhesionDate?: string | null;
  tenantKeyConfigured: boolean;
  agtBasicAuthConfigured?: boolean;
}

export interface AgtStatusResponse {
  isOnline: boolean;
  endpoint: string;
  latencyMs: number;
  checkedAt: string;
  contingencyActive: boolean;
  credentialsConfigured: boolean;
  agtBasicAuthConfigured?: boolean;
  tenantKeyConfigured?: boolean;
  electronicInvoicingMode?: ElectronicInvoicingMode;
  feEnabled?: boolean;
  feAdhesionDate?: string | null;
  message: string;
  queueSummary?: AgtQueueSummary;
}

export interface AgtResponseErrorItem {
  idError?: string | null;
  descriptionError?: string | null;
  documentNo?: string | null;
}

export interface AgtBatchSubmissionSummary {
  submissionId: string;
  submissionUuid: string;
  requestId?: string | null;
  status: string;
  totalDocuments: number;
  acceptedCount: number;
  rejectedCount: number;
  errors?: AgtResponseErrorItem[];
  details?: string | null;
}

export interface AgtSubmissionResult {
  batchId: string;
  protocolNumber: string;
  status: string;
  totalDocuments: number;
  acceptedCount: number;
  rejectedCount: number;
  processedAt: string;
  details?: string | null;
  batches?: AgtBatchSubmissionSummary[];
}

export interface AgtSubmissionRecord {
  id: string;
  tenantId: string;
  submissionUuid: string;
  requestId?: string | null;
  fiscalYear: number;
  fiscalMonth?: number | null;
  status: string;
  resultCode?: number | null;
  totalDocuments: number;
  acceptedCount: number;
  rejectedCount: number;
  retryCount: number;
  maxRetries: number;
  nextRetryAt?: string | null;
  lastError?: string | null;
  errorList: AgtResponseErrorItem[];
  submittedAt?: string | null;
  lastPolledAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgtSubmissionItemRecord {
  id: string;
  submissionId: string;
  tenantId: string;
  invoiceId: string;
  documentNumber: string;
  status: string;
  agtDocumentStatus?: string | null;
  errorList: AgtResponseErrorItem[];
  updatedAt: string;
}

export interface AgtSubmissionWithItems extends AgtSubmissionRecord {
  items: AgtSubmissionItemRecord[];
}

export interface AgtSeriesRequestResult {
  seriesId: string;
  seriesCode: string;
  documentType: string;
  fiscalYear: number;
  firstDocumentNumber: number;
  establishmentNumber: string;
  seriesContingencyIndicator: string;
  authorizedQuantity?: string | null;
  firstDocumentNo?: string | null;
  lastDocumentNo?: string | null;
}

export interface AgtListedSeriesItem {
  id?: string | null;
  seriesCode: string;
  seriesYear?: string | null;
  seriesStatus?: string | null;
  documentType?: string | null;
  seriesCreationDate?: string | null;
  firstDocumentCreated?: string | null;
  lastDocumentCreated?: string | null;
  firstDocumentNumber?: string | null;
  invoicingMethod?: string | null;
}

export interface AgtListSeriesResponse {
  totalCount: number;
  series: AgtListedSeriesItem[];
}

export interface AgtConsultInvoiceLine {
  lineNumber?: string | number;
  productCode?: string;
  productDescription?: string;
  quantity?: string | number;
  unitOfMeasure?: string;
  unitPrice?: string | number;
  unitPriceBase?: string | number;
  creditAmount?: string | number;
  debitAmount?: string | number;
  settlementAmount?: string | number;
  taxes?: Array<{
    taxType?: string;
    taxCode?: string;
    taxPercentage?: string | number;
    taxContribution?: string | number;
    taxAmount?: string | number;
  }>;
}

export interface AgtConsultInvoiceDocument {
  documentNo?: string;
  documentType?: string;
  documentStatus?: string;
  documentDate?: string;
  companyName?: string;
  customerName?: string;
  customerTaxID?: string;
  customerCountry?: string;
  documentTotals?: {
    netTotal?: string | number;
    taxPayable?: string | number;
    grossTotal?: string | number;
  };
  lines?: AgtConsultInvoiceLine[];
  [key: string]: unknown;
}

export interface AgtConsultInvoiceResponse {
  invoiceNo: string;
  validationStatus?: string | null;
  document?: AgtConsultInvoiceDocument | null;
  errorList?: AgtResponseErrorItem[];
  raw: Record<string, unknown>;
}

export interface AgtListedInvoiceItem {
  id?: string;
  documentNo?: string;
  documentType?: string;
  documentTypeDescription?: string;
  documentDate?: string;
  documentStatus?: string;
  documentStatusDescription?: string;
  documentConfirmStatus?: string;
  taxRegistrationNumber?: string;
  customerTaxId?: string;
  emitterName?: string;
  netTotal?: string | number;
  taxPayable?: string | number;
  grossTotal?: string | number;
  softwareValidationNo?: string;
  systemEntryDate?: string;
  [key: string]: unknown;
}

export interface AgtListInvoicesResponse {
  totalCount: number;
  documents: AgtListedInvoiceItem[];
  errorList?: AgtResponseErrorItem[];
  raw: Record<string, unknown>;
}

export interface AgtValidateDocumentResponse {
  documentNo: string;
  action: 'C' | 'R' | string;
  status: string;
  resultCode?: number | null;
  errorList?: AgtResponseErrorItem[];
  raw: Record<string, unknown>;
}

export interface TenantAgtKeyMetadata {
  tenantId: string;
  configured: boolean;
  publicKeyPem?: string;
  keyFingerprintSha256?: string;
  keyVersion?: string;
  keySource?: string;
  updatedBy?: string | null;
  updatedAt?: string;
}

export const invoicingApi = {
  listInvoices: async (params?: {
    fiscalYear?: number;
    fiscalMonth?: number;
    offset?: number;
    limit?: number;
  }): Promise<Invoice[]> => {
    const response = await apiClient.get<Invoice[]>('/api/v1/fiscal/invoices', { params });
    return response.data;
  },

  searchCustomers: async (params?: {
    q?: string;
    limit?: number;
  }): Promise<FiscalCustomerSuggestion[]> => {
    const response = await apiClient.get<FiscalCustomerSuggestion[]>('/api/v1/fiscal/customers', {
      params,
    });
    return response.data;
  },

  getInvoice: async (id: string): Promise<Invoice> => {
    const response = await apiClient.get<Invoice>(`/api/v1/fiscal/invoices/${id}`);
    return response.data;
  },

  issueInvoice: async (payload: IssueInvoicePayload): Promise<IssueInvoiceResult & Partial<Invoice>> => {
    const headers: Record<string, string> = { 'X-Tenant-ID': payload.tenantId };
    if (payload.cashSessionId) {
      headers['X-Cash-Session-ID'] = payload.cashSessionId;
    }
    if (payload.idempotencyKey) {
      headers['Idempotency-Key'] = payload.idempotencyKey;
    }
    const response = await apiClient.post<IssueInvoiceResult & Partial<Invoice>>(
      '/api/v1/fiscal/invoices',
      payload,
      { headers }
    );
    const data = response.data;
    if (data.invoiceId && !data.id) {
      data.id = data.invoiceId;
    }
    return data;
  },

  posCheckout: async (payload: IssueInvoicePayload): Promise<PosCheckoutResponse> => {
    const headers: Record<string, string> = { 'X-Tenant-ID': payload.tenantId };
    if (payload.cashSessionId) {
      headers['X-Cash-Session-ID'] = payload.cashSessionId;
    }
    if (payload.idempotencyKey) {
      headers['Idempotency-Key'] = payload.idempotencyKey;
    }
    const response = await apiClient.post<PosCheckoutResponse>(
      '/api/v1/fiscal/pos/checkout',
      payload,
      { headers }
    );
    const data = response.data;
    if (data.state === 'RECONCILING') {
      throw new Error(data.error || 'Checkout fiscal pendente de reconciliação.');
    }
    return data;
  },

  createProforma: async (payload: IssueInvoicePayload): Promise<Proforma> => {
    const response = await apiClient.post<Proforma>(
      '/api/v1/fiscal/proformas',
      {
        tenantId: payload.tenantId,
        customerName: payload.customerName,
        customerNif: payload.customerNif,
        customerAddress: payload.customerAddress,
        customerCity: payload.customerCity,
        customerCountry: payload.customerCountry,
        currency: 'AOA',
        lines: payload.lines,
      },
      { headers: { 'X-Tenant-ID': payload.tenantId } }
    );
    return response.data;
  },

  listProformas: async (): Promise<Proforma[]> => {
    const response = await apiClient.get<Proforma[]>('/api/v1/fiscal/proformas');
    return response.data;
  },

  convertProforma: async (id: string, payload: {
    tenantId: string;
    seriesCode: string;
    fiscalYear: number;
    documentType: 'FT' | 'FR';
    applyStampDuty?: boolean;
    stampDutyRate?: number;
    paymentMethods?: string[];
  }): Promise<IssueInvoiceResult> => {
    const response = await apiClient.post<IssueInvoiceResult>(
      `/api/v1/fiscal/proformas/${id}/convert`,
      payload,
      { headers: { 'X-Tenant-ID': payload.tenantId } }
    );
    return response.data;
  },

  recordInvoicePayment: async (invoiceId: string, payload: {
    amount: number;
    paymentMethod: string;
    payerName: string;
    proofFileName?: string;
    proofContentType?: string;
    proofBase64?: string;
  }): Promise<RecordedInvoicePayment> => {
    const response = await apiClient.post<RecordedInvoicePayment>(
      `/api/v1/fiscal/invoices/${invoiceId}/payments`,
      payload
    );
    return response.data;
  },

  listInvoicePayments: async (invoiceId: string): Promise<Array<{
    id: string;
    amount: number;
    paymentMethod: string;
    payerName: string;
    proofFileName?: string | null;
    proofSha256?: string | null;
    cashierUserId: string;
    receivedAt: string;
  }>> => {
    const response = await apiClient.get(`/api/v1/fiscal/invoices/${invoiceId}/payments`);
    return response.data;
  },

  downloadPaymentProof: async (invoiceId: string, paymentId: string): Promise<Blob> => {
    const response = await apiClient.get(
      `/api/v1/fiscal/invoices/${invoiceId}/payments/${paymentId}/proof`,
      { responseType: 'blob' }
    );
    return response.data;
  },

  cancelInvoice: async (
    id: string,
    payload: {
      tenantId: string;
      reason: string;
      seriesCode?: string;
      lines?: InvoiceLine[];
    }
  ): Promise<any> => {
    const response = await apiClient.post(`/api/v1/fiscal/invoices/${id}/cancel`, payload);
    return response.data;
  },

  listSeries: async (): Promise<FiscalSeries[]> => {
    const response = await apiClient.get<FiscalSeries[]>('/api/v1/fiscal/series');
    return response.data;
  },

  createSeries: async (payload: {
    tenantId: string;
    documentType: string;
    seriesCode: string;
    fiscalYear: number;
  }): Promise<{ seriesId: string }> => {
    const response = await apiClient.post<{ seriesId: string }>('/api/v1/fiscal/series', payload);
    return response.data;
  },

  listTaxRegimes: async (): Promise<{ regimes: TaxRegime[] }> => {
    const response = await apiClient.get<{ regimes: TaxRegime[] }>('/api/v1/fiscal/tax-regimes');
    return response.data;
  },

  exportSaftXml: async (params: {
    tenantId: string;
    year: number;
    month?: number;
  }): Promise<Blob> => {
    const response = await apiClient.get('/api/v1/fiscal/saft', {
      params,
      responseType: 'blob',
    });
    return response.data;
  },

  validateSaftXml: async (
    xmlContent: string
  ): Promise<{ isValid: boolean; errors?: string[] }> => {
    try {
      const response = await apiClient.post<{ valid: boolean; message?: string; error?: string }>(
        '/api/v1/fiscal/saft/validate',
        { xml_content: xmlContent }
      );
      return response.data.valid
        ? { isValid: true }
        : {
            isValid: false,
            errors: (response.data.error || 'Ficheiro fora de conformidade.')
              .replace(/^[^:]*:\s*/, '')
              .split('|')
              .map((e) => e.trim())
              .filter(Boolean),
          };
    } catch (err: any) {
      const detail = err?.response?.data?.error || err?.response?.data?.detail;
      return { isValid: false, errors: [detail || 'Erro ao validar o SAF-T.'] };
    }
  },

  getInvoicePdf: async (id: string): Promise<Blob> => {
    const response = await apiClient.get(`/api/v1/fiscal/invoices/${id}/pdf`, {
      responseType: 'blob',
    });
    return response.data;
  },

  getInvoicePdfByNumber: async (documentNumber: string): Promise<Blob> => {
    const response = await apiClient.get('/api/v1/fiscal/invoices/pdf-by-number', {
      params: { documentNumber },
      responseType: 'blob',
    });
    return response.data;
  },

  getInvoiceThermal: async (id: string): Promise<string> => {
    const response = await apiClient.get(`/api/v1/fiscal/invoices/${id}/thermal`, {
      params: { format: 'text' },
      responseType: 'text',
    });
    return response.data;
  },

  getInvoiceThermalPdf: async (id: string): Promise<Blob> => {
    const response = await apiClient.get(`/api/v1/fiscal/invoices/${id}/thermal`, {
      params: { format: 'pdf' },
      responseType: 'blob',
    });
    return response.data;
  },

  getLeituraX: async (posTerminalId?: string): Promise<string> => {
    const response = await apiClient.get('/api/v1/fiscal/pos/reports/x/thermal', {
      params: { posTerminalId, format: 'text' },
      responseType: 'text',
    });
    return response.data;
  },

  getLeituraXReport: async (posTerminalId?: string): Promise<PosDailyReportResult> => {
    const response = await apiClient.get<PosDailyReportResult>('/api/v1/fiscal/pos/reports/x', {
      params: { posTerminalId },
    });
    return response.data;
  },

  postFechoZ: async (payload: { posTerminalId?: string; seriesCode?: string }): Promise<PosDailyReportResult> => {
    const response = await apiClient.post<PosDailyReportResult>('/api/v1/fiscal/pos/reports/z', {
      posTerminalId: payload.posTerminalId || payload.seriesCode,
    });
    return response.data;
  },

  getZReports: async (params?: {
    posTerminalId?: string;
    date?: string;
    from_date?: string;
    to_date?: string;
  }): Promise<PosZReportSummary[]> => {
    const response = await apiClient.get<PosZReportSummary[]>('/api/v1/fiscal/pos/reports', {
      params,
    });
    return response.data;
  },

  getTaxReportPdf: async (params: {
    tenantId: string;
    year: number;
    month?: number;
    from_date?: string;
    to_date?: string;
  }): Promise<Blob> => {
    const response = await apiClient.get('/api/v1/fiscal/reports/tax/pdf', {
      params,
      responseType: 'blob',
    });
    return response.data;
  },

  getTaxReportExcel: async (params: {
    tenantId: string;
    year: number;
    month?: number;
    from_date?: string;
    to_date?: string;
  }): Promise<Blob> => {
    const response = await apiClient.get('/api/v1/fiscal/reports/tax/excel', {
      params,
      responseType: 'blob',
    });
    return response.data;
  },

  getDashboardSummary: async (year?: number): Promise<any> => {
    const response = await apiClient.get('/api/v1/fiscal/dashboard/summary', {
      params: year ? { year } : undefined,
    });
    return response.data;
  },

  getProducts: async (): Promise<any[]> => {
    const response = await apiClient.get('/api/v1/inventory/products');
    return response.data;
  },

  getFiscalTenant: async (): Promise<any> => {
    const response = await apiClient.get('/api/v1/fiscal/tenant');
    return response.data;
  },

  syncFiscalTenant: async (payload: Record<string, any>): Promise<any> => {
    const response = await apiClient.put('/api/v1/fiscal/tenant', payload);
    return response.data;
  },

  getFiscalAuditTrail: async (params?: {
    tenantId?: string;
    limit?: number;
    offset?: number;
    action?: string;
  }): Promise<FiscalAuditTrailResponse> => {
    const response = await apiClient.get<FiscalAuditTrailResponse>('/api/v1/fiscal/audit-trail', {
      params: {
        tenantId: params?.tenantId,
        limit: params?.limit,
        offset: params?.offset,
        action: params?.action,
      },
    });
    return response.data;
  },

  getSystemAuditTrail: async (params?: {
    tenantId?: string;
    module?: string;
    action?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<SystemAuditTrailResponse> => {
    const response = await apiClient.get<SystemAuditTrailResponse>('/api/v1/fiscal/system-audit-trail', {
      params,
    });
    return response.data;
  },

  getAgtStatus: async (): Promise<AgtStatusResponse> => {
    const response = await apiClient.get<AgtStatusResponse>('/api/v1/fiscal/agt/status');
    return response.data;
  },

  getAgtMode: async (): Promise<TenantAgtModeConfig> => {
    const response = await apiClient.get<TenantAgtModeConfig>('/api/v1/fiscal/agt/mode');
    return response.data;
  },

  updateAgtMode: async (payload: {
    electronicInvoicingMode: ElectronicInvoicingMode;
    feAdhesionDate?: string | null;
  }): Promise<TenantAgtModeConfig> => {
    const response = await apiClient.put<TenantAgtModeConfig>('/api/v1/fiscal/agt/mode', payload);
    return response.data;
  },

  syncAgt: async (payload: {
    tenantId: string;
    fiscalYear: number;
    fiscalMonth?: number;
    invoiceIds?: string[];
    force?: boolean;
    asyncDispatch?: boolean;
  }): Promise<AgtSubmissionResult> => {
    const response = await apiClient.post<AgtSubmissionResult>('/api/v1/fiscal/agt/sync', payload);
    return response.data;
  },

  listAgtSubmissions: async (params?: {
    status?: string;
    limit?: number;
  }): Promise<{ submissions: AgtSubmissionRecord[] }> => {
    const response = await apiClient.get<{ submissions: AgtSubmissionRecord[] }>(
      '/api/v1/fiscal/agt/submissions',
      { params }
    );
    return response.data;
  },

  getAgtSubmission: async (id: string): Promise<AgtSubmissionWithItems> => {
    const response = await apiClient.get<AgtSubmissionWithItems>(
      `/api/v1/fiscal/agt/submissions/${id}`
    );
    return response.data;
  },

  pollAgtSubmission: async (id: string): Promise<AgtSubmissionWithItems> => {
    const response = await apiClient.post<AgtSubmissionWithItems>(
      `/api/v1/fiscal/agt/submissions/${id}/poll`
    );
    return response.data;
  },

  retryAgtSubmission: async (id: string): Promise<AgtSubmissionWithItems> => {
    const response = await apiClient.post<AgtSubmissionWithItems>(
      `/api/v1/fiscal/agt/submissions/${id}/retry`
    );
    return response.data;
  },

  getAgtTenantKey: async (): Promise<TenantAgtKeyMetadata> => {
    const response = await apiClient.get<TenantAgtKeyMetadata>('/api/v1/fiscal/agt/key');
    return response.data;
  },

  saveAgtTenantKey: async (payload: {
    privateKeyPem: string;
    keyVersion?: string;
  }): Promise<TenantAgtKeyMetadata> => {
    const response = await apiClient.put<TenantAgtKeyMetadata>('/api/v1/fiscal/agt/key', payload);
    return response.data;
  },

  deleteAgtTenantKey: async (): Promise<{ tenantId: string; removed: boolean }> => {
    const response = await apiClient.delete<{ tenantId: string; removed: boolean }>(
      '/api/v1/fiscal/agt/key'
    );
    return response.data;
  },

  requestAgtSeries: async (payload: {
    documentType: string;
    fiscalYear?: number;
    seriesCode?: string;
    firstDocumentNumber?: number;
    establishmentNumber?: string;
    seriesContingencyIndicator?: 'N' | 'C';
  }): Promise<AgtSeriesRequestResult> => {
    const response = await apiClient.post<AgtSeriesRequestResult>(
      '/api/v1/fiscal/agt/series',
      payload
    );
    return response.data;
  },

  listAgtSeries: async (params?: {
    seriesCode?: string;
    seriesYear?: number;
    documentType?: string;
    seriesStatus?: string;
  }): Promise<AgtListSeriesResponse> => {
    const response = await apiClient.get<AgtListSeriesResponse>('/api/v1/fiscal/agt/series', {
      params,
    });
    return response.data;
  },

  consultAgtInvoice: async (invoiceNo: string): Promise<AgtConsultInvoiceResponse> => {
    const response = await apiClient.get<AgtConsultInvoiceResponse>(
      '/api/v1/fiscal/agt/invoices/consult',
      { params: { invoiceNo } }
    );
    return response.data;
  },

  listAgtInvoices: async (params: {
    startDate: string;
    endDate: string;
  }): Promise<AgtListInvoicesResponse> => {
    const response = await apiClient.get<AgtListInvoicesResponse>('/api/v1/fiscal/agt/invoices', {
      params,
    });
    return response.data;
  },

  validateAgtDocument: async (payload: {
    documentNo: string;
    action: 'C' | 'R';
    deductibleVATPercentage?: string;
    nonDeductibleAmount?: string;
  }): Promise<AgtValidateDocumentResponse> => {
    const response = await apiClient.post<AgtValidateDocumentResponse>(
      '/api/v1/fiscal/agt/invoices/validate',
      payload
    );
    return response.data;
  },
};
