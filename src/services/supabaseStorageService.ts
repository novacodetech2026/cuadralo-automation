import { i18n } from '../i18n';
import { isSupabaseConfigured, requireSupabase } from '../lib/supabaseClient';
import { translateSupabaseError } from './supabaseErrors';

export type StorageBucket =
  | 'product-images'
  | 'expense-receipts'
  | 'ai-attachments'
  | 'account-assets';

export interface StorageUploadResult {
  url: string;
  storagePath: string;
  mimeType: string;
  fileName: string;
  size: number;
  isPersisted: boolean;
}

export interface StorageService {
  readonly isRemoteConfigured: boolean;
  setActiveBusiness(businessId: string | null): void;
  uploadProductImage(file: File, productId?: string): Promise<StorageUploadResult>;
  uploadExpenseReceipt(file: File, expenseId?: string): Promise<StorageUploadResult>;
  uploadAIAttachment(file: File): Promise<StorageUploadResult>;
  uploadUserAvatar(userId: string, file: File): Promise<StorageUploadResult>;
  uploadBusinessLogo(businessId: string, file: File): Promise<StorageUploadResult>;
  deleteAccountAssetByUrl(urlOrPath: string): Promise<void>;
  getSignedUrl(bucket: StorageBucket, storagePath: string): Promise<string | undefined>;
  deleteFile(storagePath: string): Promise<void>;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_PRODUCT_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_AI_ATTACHMENT_BYTES = 10000000; // Match AI request per-file limit

export function validateProductImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
    return i18n.t('account.profileSection.photoHint');
  }
  if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
    return 'La imagen supera el máximo de 8 MB.';
  }
  return null;
}

const AUDIO_EXT_TO_MIME: Record<string, string> = {
  webm: 'audio/webm',
  mp4: 'audio/mp4',
  m4a: 'audio/mp4',
  aac: 'audio/mp4',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  mp3: 'audio/mpeg',
  mpeg: 'audio/mpeg',
  wav: 'audio/wav',
  flac: 'audio/flac',
};

export function normalizeAttachmentMimeType(file: File): string {
  const rawBase = (file.type || '').split(';')[0].trim().toLowerCase();
  if (rawBase === 'audio/webm' || rawBase === 'video/webm') return 'audio/webm';
  if (
    rawBase === 'audio/mp4' ||
    rawBase === 'audio/m4a' ||
    rawBase === 'audio/x-m4a' ||
    rawBase === 'audio/aac' ||
    rawBase === 'audio/x-aac'
  ) {
    return 'audio/mp4';
  }
  if (rawBase === 'audio/ogg' || rawBase === 'audio/opus') return 'audio/ogg';
  if (rawBase === 'audio/mpeg' || rawBase === 'audio/mp3') return 'audio/mpeg';
  if (rawBase === 'audio/wav' || rawBase === 'audio/x-wav' || rawBase === 'audio/wave') {
    return 'audio/wav';
  }
  if (rawBase === 'audio/flac') return 'audio/flac';
  if (!rawBase || rawBase === 'application/octet-stream') {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (ext && AUDIO_EXT_TO_MIME[ext]) return AUDIO_EXT_TO_MIME[ext];
  }
  return rawBase;
}

const ALLOWED_AI_ATTACHMENT_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/flac',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
]);

export function validateAIAttachmentFile(file: File): string | null {
  const mime = normalizeAttachmentMimeType(file);
  if (!ALLOWED_AI_ATTACHMENT_MIMES.has(mime)) {
    return mime.startsWith('audio/')
      ? i18n.t('ai.voice.unsupportedFormat')
      : i18n.t('ai.voice.unsupportedFileFormat', {
          defaultValue:
            'Formato no compatible. Usa PDF, Excel, Word, CSV, TXT, JPG, PNG, WEBP o audio compatible.',
        });
  }
  if (file.size === 0) {
    return mime.startsWith('audio/')
      ? i18n.t('ai.voice.emptyRecording')
      : i18n.t('ai.voice.emptyFile', { defaultValue: 'El archivo está vacío.' });
  }
  if (file.size > MAX_AI_ATTACHMENT_BYTES) {
    return i18n.t('ai.attachmentMaxError');
  }
  return null;
}

function getSafeExtension(file: File, overrideMime?: string): string {
  const mime = (overrideMime || file.type || '').split(';')[0].trim().toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'audio/webm') return 'webm';
  if (mime === 'audio/mp4' || mime === 'audio/m4a' || mime === 'audio/x-m4a') return 'm4a';
  if (mime === 'audio/ogg' || mime === 'audio/opus') return 'ogg';
  if (mime === 'audio/mpeg' || mime === 'audio/mp3') return 'mp3';
  if (mime === 'audio/wav' || mime === 'audio/x-wav') return 'wav';
  const namePart = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (namePart && namePart.length <= 6) return namePart;
  return 'bin';
}

function buildUniqueFileName(file: File, overrideMime?: string): string {
  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${randomId}.${getSafeExtension(file, overrideMime)}`;
}

function inferBucketFromPath(storagePath: string): StorageBucket {
  const segments = storagePath.split('/');
  if (segments[0] === 'users' || segments[0] === 'businesses') {
    return 'account-assets';
  }
  const folder = segments[1];
  if (folder === 'products') return 'product-images';
  if (folder === 'expenses') return 'expense-receipts';
  return 'ai-attachments';
}

export function extractAccountAssetPath(urlOrPath: string): string | null {
  if (!urlOrPath) return null;
  if (urlOrPath.startsWith('users/') || urlOrPath.startsWith('businesses/')) {
    return urlOrPath;
  }
  const marker = '/storage/v1/object/public/account-assets/';
  const idx = urlOrPath.indexOf(marker);
  if (idx === -1) return null;
  const raw = urlOrPath.slice(idx + marker.length).split('?')[0];
  return raw ? decodeURIComponent(raw) : null;
}

async function optimizeImageBlob(
  file: File,
  options: { targetSize: number; squareCrop: boolean; forceJpeg: boolean }
): Promise<{ blob: Blob; mimeType: string }> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return { blob: file, mimeType: file.type || 'image/jpeg' };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx || img.naturalWidth === 0 || img.naturalHeight === 0) {
      return { blob: file, mimeType: file.type || 'image/jpeg' };
    }

    if (options.squareCrop) {
      canvas.width = options.targetSize;
      canvas.height = options.targetSize;
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - side) / 2;
      const sy = (img.naturalHeight - side) / 2;
      ctx.drawImage(
        img,
        sx,
        sy,
        side,
        side,
        0,
        0,
        options.targetSize,
        options.targetSize
      );
    } else {
      const maxDim = options.targetSize;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }

    const mimeType = options.forceJpeg
      ? 'image/jpeg'
      : file.type === 'image/png'
        ? 'image/png'
        : 'image/jpeg';

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mimeType, mimeType === 'image/jpeg' ? 0.88 : undefined)
    );
    if (!blob) {
      return { blob: file, mimeType: file.type || 'image/jpeg' };
    }
    return { blob, mimeType };
  } catch {
    return { blob: file, mimeType: file.type || 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

// Normalize browser-decodable product photos to a safe storage format.
async function normalizeProductPhoto(file: File): Promise<File> {
  if (!file.size || file.size > MAX_PRODUCT_IMAGE_BYTES) {
    throw new Error(file.size ? 'La imagen supera el máximo de 8 MB.' : i18n.t('common.errorGeneric'));
  }
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif|tiff?|ico|svg)$/i.test(file.name)) {
    throw new Error(i18n.t('account.profileSection.photoHint'));
  }
  if (ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) return file;
  const optimized = await optimizeImageBlob(file, { targetSize: 1600, squareCrop: false, forceJpeg: true });
  if (optimized.blob === file || !ALLOWED_IMAGE_MIME_TYPES.has(optimized.mimeType)) {
    throw new Error(i18n.t('inventory.imageDecodeError', { defaultValue: 'No se pudo abrir esta imagen. Convierte el archivo a JPG o PNG e inténtalo nuevamente.' }));
  }
  return new File([optimized.blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: optimized.mimeType });
}

export class SupabaseStorageService implements StorageService {
  private activeBusinessId: string | null = null;

  get isRemoteConfigured(): boolean {
    return isSupabaseConfigured;
  }

  setActiveBusiness(businessId: string | null): void {
    this.activeBusinessId = businessId;
  }

  private requireBusinessId(): string {
    if (!this.activeBusinessId) {
      throw new Error(i18n.t('errors.forbiddenBusiness'));
    }
    return this.activeBusinessId;
  }

  async uploadProductImage(
    file: File,
    productId?: string
  ): Promise<StorageUploadResult> {
    file = await normalizeProductPhoto(file);
    const validationError = validateProductImageFile(file);
    if (validationError) {
      throw new Error(validationError);
    }

    const client = requireSupabase();
    const businessId = this.requireBusinessId();
    const entityFolder = productId ?? 'draft';
    const storagePath = `${businessId}/products/${entityFolder}/${buildUniqueFileName(file)}`;

    const { error: uploadError } = await client.storage
      .from('product-images')
      .upload(storagePath, file, {
        contentType: file.type,
        upsert: false,
      });

    if (uploadError) {
      throw new Error(translateSupabaseError(uploadError, i18n.t('common.errorGeneric')));
    }

    const { data: publicData } = client.storage
      .from('product-images')
      .getPublicUrl(storagePath);

    return {
      url: publicData.publicUrl,
      storagePath,
      mimeType: file.type,
      fileName: file.name,
      size: file.size,
      isPersisted: true,
    };
  }

  async uploadExpenseReceipt(
    file: File,
    expenseId?: string
  ): Promise<StorageUploadResult> {
    const validationError = validateProductImageFile(file);
    if (validationError) {
      throw new Error(validationError);
    }

    const client = requireSupabase();
    const businessId = this.requireBusinessId();
    const entityFolder = expenseId ?? 'draft';
    const storagePath = `${businessId}/expenses/${entityFolder}/${buildUniqueFileName(file)}`;

    const { error: uploadError } = await client.storage
      .from('expense-receipts')
      .upload(storagePath, file, {
        contentType: file.type,
        upsert: false,
      });

    if (uploadError) {
      throw new Error(translateSupabaseError(uploadError, i18n.t('common.errorGeneric')));
    }

    const signedUrl = await this.getSignedUrl('expense-receipts', storagePath);
    if (!signedUrl) {
      throw new Error(i18n.t('common.errorGeneric'));
    }

    return {
      url: signedUrl,
      storagePath,
      mimeType: file.type,
      fileName: file.name,
      size: file.size,
      isPersisted: true,
    };
  }

  async uploadUserAvatar(userId: string, file: File): Promise<StorageUploadResult> {
    const validationError = validateProductImageFile(file);
    if (validationError) {
      throw new Error(validationError);
    }

    const optimized = await optimizeImageBlob(file, {
      targetSize: 256,
      squareCrop: true,
      forceJpeg: true,
    });

    const client = requireSupabase();
    const storagePath = `users/${userId}/avatar/${buildUniqueFileName(file, optimized.mimeType)}`;

    const { error: uploadError } = await client.storage
      .from('account-assets')
      .upload(storagePath, optimized.blob, {
        contentType: optimized.mimeType,
        upsert: false,
      });

    if (uploadError) {
      throw new Error(translateSupabaseError(uploadError, i18n.t('common.errorGeneric')));
    }

    const { data: publicData } = client.storage
      .from('account-assets')
      .getPublicUrl(storagePath);

    return {
      url: publicData.publicUrl,
      storagePath,
      mimeType: optimized.mimeType,
      fileName: file.name,
      size: optimized.blob.size,
      isPersisted: true,
    };
  }

  async uploadBusinessLogo(businessId: string, file: File): Promise<StorageUploadResult> {
    const validationError = validateProductImageFile(file);
    if (validationError) {
      throw new Error(validationError);
    }

    const optimized = await optimizeImageBlob(file, {
      targetSize: 512,
      squareCrop: false,
      forceJpeg: false,
    });

    const client = requireSupabase();
    const storagePath = `businesses/${businessId}/logo/${buildUniqueFileName(file, optimized.mimeType)}`;

    const { error: uploadError } = await client.storage
      .from('account-assets')
      .upload(storagePath, optimized.blob, {
        contentType: optimized.mimeType,
        upsert: false,
      });

    if (uploadError) {
      throw new Error(translateSupabaseError(uploadError, i18n.t('common.errorGeneric')));
    }

    const { data: publicData } = client.storage
      .from('account-assets')
      .getPublicUrl(storagePath);

    return {
      url: publicData.publicUrl,
      storagePath,
      mimeType: optimized.mimeType,
      fileName: file.name,
      size: optimized.blob.size,
      isPersisted: true,
    };
  }

  async deleteAccountAssetByUrl(urlOrPath: string): Promise<void> {
    if (!isSupabaseConfigured || !urlOrPath) return;
    const path = extractAccountAssetPath(urlOrPath);
    if (!path) return;
    const client = requireSupabase();
    await client.storage.from('account-assets').remove([path]);
  }

  async uploadAIAttachment(file: File): Promise<StorageUploadResult> {
    const validationError = validateAIAttachmentFile(file);
    if (validationError) {
      throw new Error(validationError);
    }

    const normalizedMime = normalizeAttachmentMimeType(file) || 'application/octet-stream';
    const client = requireSupabase();
    const businessId = this.requireBusinessId();
    const storagePath = `${businessId}/ai/${buildUniqueFileName(file, normalizedMime)}`;

    const { error: uploadError } = await client.storage
      .from('ai-attachments')
      .upload(storagePath, file, {
        contentType: normalizedMime,
        upsert: false,
      });

    if (uploadError) {
      throw new Error(translateSupabaseError(uploadError, i18n.t('common.errorGeneric')));
    }

    const signedUrl = await this.getSignedUrl('ai-attachments', storagePath);
    if (!signedUrl) {
      await client.storage.from('ai-attachments').remove([storagePath]);
      throw new Error(i18n.t('ai.errorFallback'));
    }

    return {
      url: signedUrl ?? '',
      storagePath,
      mimeType: normalizedMime,
      fileName: file.name,
      size: file.size,
      isPersisted: true,
    };
  }

  async getSignedUrl(
    bucket: StorageBucket,
    storagePath: string
  ): Promise<string | undefined> {
    if (!isSupabaseConfigured || !storagePath) return undefined;
    const client = requireSupabase();
    const { data, error } = await client.storage
      .from(bucket)
      .createSignedUrl(storagePath, 60 * 60);

    if (error || !data?.signedUrl) {
      return undefined;
    }
    return data.signedUrl;
  }

  async deleteFile(storagePath: string): Promise<void> {
    if (!isSupabaseConfigured || !storagePath) return;
    const client = requireSupabase();
    const bucket = inferBucketFromPath(storagePath);
    await client.storage.from(bucket).remove([storagePath]);
  }
}

export const supabaseStorageService = new SupabaseStorageService();
