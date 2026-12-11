import { getActiveLanguage, i18n } from '../i18n';
import { supabase } from '../lib/supabaseClient';
import { blobToBase64, normalizeAudioMimeType } from './audioRecorderService';
import type {
  AIActionCardStatus,
  AIActionKind,
  AIAttachment,
  AIImportJobPreview,
  AIImportMode,
  AIImportModePrompt,
  AIMutatedDomain,
  AIPendingActionCard,
  AIQueryContext,
  AIQuickChoice,
  GrowthInsightAIContext,
  Product,
} from '../types/cuadralo';

export interface AIHistoryMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  pendingAction?: AIPendingActionCard;
  needsPaymentMethod?: boolean;
  products?: Product[];
  quickChoices?: AIQuickChoice[];
  importJob?: AIImportJobPreview;
  importModePrompt?: AIImportModePrompt;
  attachments?: { name: string; mime: string; size: number; storagePath: string }[];
}

export async function loadAIHistory(
  businessId: string,
  action: 'history' | 'clear' = 'history'
) {
  if (!supabase) throw new Error(i18n.t('errors.offline'));
  const { data, error } = await supabase.functions.invoke<{
    conversationId: string;
    messages: AIHistoryMessage[];
  }>('cuadralo-ai', {
    body: {
      businessId,
      action,
      language: getActiveLanguage(),
    },
  });
  if (error || !data) {
    throw new Error(i18n.t('ai.errorFallback'));
  }
  return data;
}

export interface AISendMessagePayload {
  text?: string;
  attachments: AIAttachment[];
  context?: AIQueryContext;
  insightContext?: GrowthInsightAIContext;
  conversationId?: string;
  clientRequestId?: string;
}

export interface AISendMessageResult {
  available: boolean;
  text: string;
  conversationId?: string;
  pendingAction?: AIPendingActionCard;
  needsPaymentMethod?: boolean;
  products?: Product[];
  quickChoices?: AIQuickChoice[];
  importJob?: AIImportJobPreview;
  importModePrompt?: AIImportModePrompt;
  updateExistingCard?: boolean;
  updateExistingImport?: boolean;
  alreadyExecuted?: boolean;
  pendingActionUpdate?: {
    actionId: string;
    status: AIActionCardStatus;
    subtitle?: string;
  };
  actionOutcome?: {
    status: 'confirmed';
    actionId: string;
    kind: AIActionKind;
    mutatedDomains: AIMutatedDomain[];
  };
  transcription?: string;
  detectedLanguage?: string;
}

export interface VisualProductMatch {
  product: Product;
  confidence: number;
}

export interface AIService {
  readonly isConnected: boolean;
  sendMessage(payload: AISendMessagePayload): Promise<AISendMessageResult>;
  confirmAction(params: {
    businessId: string;
    conversationId?: string;
    actionId: string;
  }): Promise<AISendMessageResult>;
  cancelAction(params: {
    businessId: string;
    conversationId?: string;
    actionId: string;
  }): Promise<AISendMessageResult>;
  editAction(params: {
    businessId: string;
    conversationId?: string;
    actionId: string;
    updatedFields: Record<string, unknown>;
  }): Promise<AISendMessageResult>;
  completePinAction(params: {
    businessId: string;
    conversationId?: string;
    actionId: string;
  }): Promise<AISendMessageResult>;
  stageImport(params: {
    businessId: string;
    conversationId?: string;
    importMode: AIImportMode;
  }): Promise<AISendMessageResult>;
  reviseImport(params: {
    businessId: string;
    conversationId?: string;
    jobId: string;
    updates: Array<{
      row_index: number;
      name?: string;
      barcode?: string;
      price?: number | string | null;
      quantity?: number | string;
    }>;
  }): Promise<AISendMessageResult>;
  confirmImport(params: {
    businessId: string;
    conversationId?: string;
    jobId: string;
  }): Promise<AISendMessageResult>;
  cancelImport(params: {
    businessId: string;
    conversationId?: string;
    jobId: string;
  }): Promise<AISendMessageResult>;
  identifyProductFromImage?(
    attachment: AIAttachment,
    catalog: Product[]
  ): Promise<{ available: boolean; matches: VisualProductMatch[]; message?: string }>;
}

class UnconnectedAIService implements AIService {
  readonly isConnected: boolean = false;

  async sendMessage(_payload?: AISendMessagePayload): Promise<AISendMessageResult> {
    return {
      available: false,
      text: i18n.t('ai.errorFallback'),
    };
  }

  async confirmAction(_params?: {
    businessId: string;
    conversationId?: string;
    actionId: string;
  }): Promise<AISendMessageResult> {
    return {
      available: false,
      text: i18n.t('ai.errorFallback'),
    };
  }

  async cancelAction(_params?: {
    businessId: string;
    conversationId?: string;
    actionId: string;
  }): Promise<AISendMessageResult> {
    return {
      available: false,
      text: i18n.t('ai.errorFallback'),
    };
  }

  async editAction(_params?: {
    businessId: string;
    conversationId?: string;
    actionId: string;
    updatedFields: Record<string, unknown>;
  }): Promise<AISendMessageResult> {
    return {
      available: false,
      text: i18n.t('ai.errorFallback'),
    };
  }

  async completePinAction(_params?: {
    businessId: string;
    conversationId?: string;
    actionId: string;
  }): Promise<AISendMessageResult> {
    return { available: false, text: i18n.t('ai.errorFallback') };
  }

  async stageImport(_params?: {
    businessId: string;
    conversationId?: string;
    importMode: AIImportMode;
  }): Promise<AISendMessageResult> {
    return { available: false, text: i18n.t('ai.errorFallback') };
  }

  async reviseImport(_params?: {
    businessId: string;
    conversationId?: string;
    jobId: string;
    updates: Array<{
      row_index: number;
      name?: string;
      barcode?: string;
      price?: number | string | null;
      quantity?: number | string;
    }>;
  }): Promise<AISendMessageResult> {
    return { available: false, text: i18n.t('ai.errorFallback') };
  }

  async confirmImport(_params?: {
    businessId: string;
    conversationId?: string;
    jobId: string;
  }): Promise<AISendMessageResult> {
    return { available: false, text: i18n.t('ai.errorFallback') };
  }

  async cancelImport(_params?: {
    businessId: string;
    conversationId?: string;
    jobId: string;
  }): Promise<AISendMessageResult> {
    return { available: false, text: i18n.t('ai.errorFallback') };
  }

  async identifyProductFromImage(
    _attachment?: AIAttachment,
    _catalog?: Product[]
  ): Promise<{
    available: boolean;
    matches: VisualProductMatch[];
    message?: string;
  }> {
    return {
      available: false,
      matches: [],
      message: i18n.t('ai.errorFallback'),
    };
  }
}

function mapInvokeError(error: unknown, hasAudio = false): AISendMessageResult {
  const status = (error as { context?: { status?: number } }).context?.status;
  if (status === 401) {
    return { available: false, text: i18n.t('errors.authRequired') };
  }
  if (status === 403) {
    return { available: false, text: i18n.t('errors.forbiddenBusiness') };
  }
  if (hasAudio && status === 415) {
    return { available: false, text: i18n.t('ai.voice.unsupportedFormat') };
  }
  if (hasAudio && status === 422) {
    return { available: false, text: i18n.t('ai.voice.emptyRecording') };
  }
  if (hasAudio && (status === 502 || status === 503 || status === 504)) {
    return { available: false, text: i18n.t('ai.voice.transcriptionFailed') };
  }
  return { available: false, text: i18n.t('ai.errorFallback') };
}

export async function serializeAttachmentForAI(
  a: AIAttachment,
  businessId: string
): Promise<{ name: string; mime: string; storagePath?: string; data?: string }> {
  const isAudio = a.type === 'audio' || (a.mimeType || '').toLowerCase().startsWith('audio/');
  const normalizedMime = isAudio
    ? normalizeAudioMimeType(a.mimeType, a.fileName)
    : (a.mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();

  let validStoragePath: string | undefined;
  if (a.storagePath && a.isPersisted) {
    const prefix = businessId + '/ai/';
    if (!a.storagePath.startsWith(prefix)) {
      throw new Error(i18n.t('errors.forbiddenBusiness'));
    }
    validStoragePath = a.storagePath;
    // Non-audio persisted attachments can be downloaded server-side from Storage
    if (!isAudio) {
      return { name: a.fileName, mime: normalizedMime, storagePath: validStoragePath };
    }
  }

  // For audio (or non-persisted attachments), convert directly to Base64 so
  // transcription never fails due to Storage latency or MIME-header quirks.
  let blob: Blob | null = a.blob ?? null;
  if (!blob) {
    const url = a.localUrl || a.url;
    if (url && /^(blob:|data:)/.test(url)) {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(isAudio ? i18n.t('ai.voice.emptyRecording') : i18n.t('ai.errorFallback'));
      }
      blob = await response.blob();
    } else if (validStoragePath) {
      // Persisted audio without local blob (e.g. retry from history): let Edge Function fetch from Storage
      return { name: a.fileName, mime: normalizedMime, storagePath: validStoragePath };
    } else {
      throw new Error(isAudio ? i18n.t('ai.voice.emptyRecording') : i18n.t('ai.errorFallback'));
    }
  }

  if (blob.size === 0) {
    throw new Error(isAudio ? i18n.t('ai.voice.emptyRecording') : i18n.t('ai.errorFallback'));
  }
  if (blob.size > 10000000) {
    throw new Error(i18n.t('ai.attachmentMaxError'));
  }

  const data = await blobToBase64(blob);
  const resolvedMime = isAudio
    ? normalizeAudioMimeType(a.mimeType || blob.type, a.fileName)
    : (a.mimeType || blob.type || 'application/octet-stream').split(';')[0].trim().toLowerCase();

  return {
    name: a.fileName,
    mime: resolvedMime,
    data,
    ...(validStoragePath ? { storagePath: validStoragePath } : {}),
  };
}

class SupabaseAIService extends UnconnectedAIService implements AIService {
  readonly isConnected: boolean = Boolean(supabase);

  async sendMessage(payload: AISendMessagePayload): Promise<AISendMessageResult> {
    if (
      payload.attachments.length > 3 ||
      payload.attachments.some((a) => a.size > 10000000) ||
      payload.attachments.reduce((n, a) => n + a.size, 0) > 20000000
    ) {
      return { available: false, text: i18n.t('ai.attachmentMaxError') };
    }
    const text = payload.text?.trim() || '';
    const businessId = payload.context?.businessId;
    if (!supabase || !businessId || (!text && !payload.attachments.length)) {
      return { available: false, text: i18n.t('errors.authRequired') };
    }

    const hasAudio = payload.attachments.some(
      (a) => a.type === 'audio' || (a.mimeType || '').toLowerCase().startsWith('audio/')
    );

    const attachments = await Promise.all(
      payload.attachments.map((a) => serializeAttachmentForAI(a, businessId))
    );

    const clientRequestId =
      payload.clientRequestId ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

    const { data, error } = await supabase.functions.invoke<AISendMessageResult>(
      'cuadralo-ai',
      {
        body: {
          businessId,
          text,
          conversationId: payload.conversationId,
          clientRequestId,
          attachments,
          language: getActiveLanguage(),
          ...(payload.insightContext ? { insightContext: payload.insightContext } : {}),
        },
      }
    );

    if (error) {
      const context = (error as { context?: Response }).context;
      if (
        context instanceof Response &&
        [400, 402, 403, 413, 415, 422, 429, 502, 503, 504].includes(context.status)
      ) {
        try {
          const body = await context.clone().json();
          if (typeof body.error === 'string' && body.error.trim()) {
            return { available: false, text: body.error };
          }
        } catch {
          /* fallback to status mapping */
        }
      }
      return mapInvokeError(error, hasAudio);
    }

    if (!data?.available || typeof data.text !== 'string') {
      return {
        available: false,
        text: hasAudio ? i18n.t('ai.voice.transcriptionFailed') : i18n.t('ai.errorFallback'),
      };
    }
    return data;
  }

  private async invokeAction(body: Record<string, unknown>): Promise<AISendMessageResult> {
    if (!supabase) {
      return { available: false, text: i18n.t('errors.offline') };
    }
    const { data, error } = await supabase.functions.invoke<AISendMessageResult>(
      'cuadralo-ai',
      {
        body: {
          ...body,
          language: getActiveLanguage(),
        },
      }
    );
    if (error) {
      const context = (error as { context?: Response }).context;
      if (context instanceof Response && [400, 402, 403, 422, 429].includes(context.status)) {
        try {
          const errBody = await context.clone().json();
          if (typeof errBody.error === 'string' && errBody.error.trim()) {
            return { available: false, text: errBody.error };
          }
        } catch {
          /* fallback */
        }
      }
      return mapInvokeError(error);
    }
    if (!data?.available || typeof data.text !== 'string') {
      return { available: false, text: i18n.t('ai.errorFallback') };
    }
    return data;
  }

  async confirmAction(params: {
    businessId: string;
    conversationId?: string;
    actionId: string;
  }): Promise<AISendMessageResult> {
    return this.invokeAction({
      businessId: params.businessId,
      conversationId: params.conversationId,
      action: 'confirm_action',
      actionId: params.actionId,
    });
  }

  async cancelAction(params: {
    businessId: string;
    conversationId?: string;
    actionId: string;
  }): Promise<AISendMessageResult> {
    return this.invokeAction({
      businessId: params.businessId,
      conversationId: params.conversationId,
      action: 'cancel_action',
      actionId: params.actionId,
    });
  }

  async editAction(params: {
    businessId: string;
    conversationId?: string;
    actionId: string;
    updatedFields: Record<string, unknown>;
  }): Promise<AISendMessageResult> {
    return this.invokeAction({
      businessId: params.businessId,
      conversationId: params.conversationId,
      action: 'edit_action',
      actionId: params.actionId,
      updatedFields: params.updatedFields,
    });
  }

  async completePinAction(params: {
    businessId: string;
    conversationId?: string;
    actionId: string;
  }): Promise<AISendMessageResult> {
    return this.invokeAction({
      businessId: params.businessId,
      conversationId: params.conversationId,
      action: 'complete_pin_action',
      actionId: params.actionId,
    });
  }

  async stageImport(params: {
    businessId: string;
    conversationId?: string;
    importMode: AIImportMode;
  }): Promise<AISendMessageResult> {
    return this.invokeAction({
      businessId: params.businessId,
      conversationId: params.conversationId,
      action: 'stage_import',
      importMode: params.importMode,
    });
  }

  async reviseImport(params: {
    businessId: string;
    conversationId?: string;
    jobId: string;
    updates: Array<{
      row_index: number;
      name?: string;
      barcode?: string;
      price?: number | string | null;
      quantity?: number | string;
    }>;
  }): Promise<AISendMessageResult> {
    return this.invokeAction({
      businessId: params.businessId,
      conversationId: params.conversationId,
      action: 'revise_import',
      jobId: params.jobId,
      updates: params.updates,
    });
  }

  async confirmImport(params: {
    businessId: string;
    conversationId?: string;
    jobId: string;
  }): Promise<AISendMessageResult> {
    return this.invokeAction({
      businessId: params.businessId,
      conversationId: params.conversationId,
      action: 'confirm_import',
      jobId: params.jobId,
    });
  }

  async cancelImport(params: {
    businessId: string;
    conversationId?: string;
    jobId: string;
  }): Promise<AISendMessageResult> {
    return this.invokeAction({
      businessId: params.businessId,
      conversationId: params.conversationId,
      action: 'cancel_import',
      jobId: params.jobId,
    });
  }
}

export const aiService: AIService = supabase
  ? new SupabaseAIService()
  : new UnconnectedAIService();
