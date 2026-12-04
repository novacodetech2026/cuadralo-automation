import { i18n } from '../i18n';

export type AudioRecorderErrorCode =
  | 'https_required'
  | 'iframe_blocked'
  | 'browser_unsupported'
  | 'permission_denied'
  | 'device_not_found'
  | 'device_busy'
  | 'unsupported_format'
  | 'empty_recording'
  | 'recording_failed'
  | 'cancelled';

export class AudioRecorderError extends Error {
  readonly code: AudioRecorderErrorCode;

  constructor(code: AudioRecorderErrorCode, message?: string) {
    super(message || getLocalizedAudioError(code));
    this.name = 'AudioRecorderError';
    this.code = code;
  }
}

export function getLocalizedAudioError(code: AudioRecorderErrorCode): string {
  switch (code) {
    case 'https_required':
      return i18n.t('ai.voice.httpsRequired');
    case 'iframe_blocked':
      return i18n.t('ai.voice.iframeBlocked');
    case 'browser_unsupported':
      return i18n.t('ai.voice.browserUnsupported');
    case 'permission_denied':
      return i18n.t('ai.voice.permissionDenied');
    case 'device_not_found':
      return i18n.t('ai.voice.microphoneUnavailable');
    case 'device_busy':
      return i18n.t('ai.voice.microphoneBusy');
    case 'unsupported_format':
      return i18n.t('ai.voice.unsupportedFormat');
    case 'empty_recording':
      return i18n.t('ai.voice.emptyRecording');
    case 'cancelled':
      return i18n.t('common.cancel');
    case 'recording_failed':
    default:
      return i18n.t('ai.voice.recordingFailed');
  }
}

export interface RecordedAudioResult {
  blob: Blob;
  localUrl: string;
  mimeType: string;
  rawMimeType: string;
  durationSeconds: number;
  size: number;
  fileName: string;
}

export interface MicrophoneAvailability {
  supported: boolean;
  reason?: AudioRecorderErrorCode;
}

export interface StartRecordingOptions {
  onLevelChange?: (level: number) => void;
  onUnexpectedStop?: (error: AudioRecorderError) => void;
}

export interface AudioRecorderService {
  isSupported(): boolean;
  checkAvailability(): MicrophoneAvailability;
  startRecording(options?: StartRecordingOptions): Promise<void>;
  stopRecording(): Promise<RecordedAudioResult>;
  cancelRecording(): void;
}

const SUPPORTED_AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/aac',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

const EXTENSION_MIME_MAP: Record<string, string> = {
  webm: 'audio/webm',
  opus: 'audio/ogg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  mp4: 'audio/mp4',
  m4a: 'audio/mp4',
  aac: 'audio/mp4',
  mp3: 'audio/mpeg',
  mpeg: 'audio/mpeg',
  wav: 'audio/wav',
  flac: 'audio/flac',
};

/**
 * Strips codec parameters (e.g. ";codecs=opus") and normalizes platform-specific
 * audio MIME types (e.g. "audio/x-m4a", "video/webm") to canonical MIME types
 * accepted by both Supabase Storage and OpenAI gpt-4o-mini-transcribe.
 */
export function normalizeAudioMimeType(rawMime?: string | null, fileName?: string): string {
  const base = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (base === 'audio/webm' || base === 'video/webm') return 'audio/webm';
  if (
    base === 'audio/mp4' ||
    base === 'video/mp4' ||
    base === 'audio/m4a' ||
    base === 'audio/x-m4a' ||
    base === 'audio/aac' ||
    base === 'audio/x-aac'
  ) {
    return 'audio/mp4';
  }
  if (base === 'audio/ogg' || base === 'audio/opus') return 'audio/ogg';
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/wav' || base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/flac') return 'audio/flac';

  if (fileName) {
    const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
    if (ext && EXTENSION_MIME_MAP[ext]) {
      return EXTENSION_MIME_MAP[ext];
    }
  }

  return base || 'audio/webm';
}

export function getExtensionForAudioMimeType(mimeType: string): string {
  const normalized = normalizeAudioMimeType(mimeType);
  if (normalized === 'audio/mp4') return 'm4a';
  if (normalized === 'audio/ogg') return 'ogg';
  if (normalized === 'audio/mpeg') return 'mp3';
  if (normalized === 'audio/wav') return 'wav';
  if (normalized === 'audio/flac') return 'flac';
  return 'webm';
}

export function getPreferredAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const mime of SUPPORTED_AUDIO_MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Some older WebViews throw on codec queries; keep probing next candidate
    }
  }
  return '';
}

function isLocalhostHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  );
}

function isIframeMicrophoneDisallowed(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const docAny = document as Document & {
      permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
      featurePolicy?: { allowsFeature?: (feature: string) => boolean };
    };
    const policy = docAny.permissionsPolicy ?? docAny.featurePolicy;
    if (policy && typeof policy.allowsFeature === 'function') {
      return policy.allowsFeature('microphone') === false;
    }
  } catch {
    // Ignore cross-origin policy probe failures
  }
  return false;
}

function isRunningInsideIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function checkMicrophoneAvailability(): MicrophoneAvailability {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { supported: false, reason: 'browser_unsupported' };
  }

  const secureContext =
    window.isSecureContext === true ||
    (window.location?.protocol === 'https:' ||
      isLocalhostHostname(window.location?.hostname || ''));

  if (!secureContext) {
    return { supported: false, reason: 'https_required' };
  }

  if (isIframeMicrophoneDisallowed()) {
    return { supported: false, reason: 'iframe_blocked' };
  }

  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    return { supported: false, reason: 'browser_unsupported' };
  }

  return { supported: true };
}

export async function blobToBase64(blob: Blob): Promise<string> {
  if (!blob || blob.size === 0) {
    throw new AudioRecorderError('empty_recording');
  }

  if (typeof FileReader !== 'undefined') {
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('FileReader failed'));
        reader.onload = () => {
          const raw = typeof reader.result === 'string' ? reader.result : '';
          const commaIndex = raw.indexOf(',');
          const payload = commaIndex >= 0 ? raw.slice(commaIndex + 1).trim() : '';
          if (!payload) {
            reject(new Error('Empty base64 payload'));
            return;
          }
          resolve(payload);
        };
        reader.readAsDataURL(blob);
      });
      if (base64.length > 0) return base64;
    } catch {
      // Fall through to ArrayBuffer encoder
    }
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length === 0) {
    throw new AudioRecorderError('empty_recording');
  }
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const encoded = btoa(binary);
  if (!encoded) {
    throw new AudioRecorderError('empty_recording');
  }
  return encoded;
}

export class BrowserAudioRecorderService implements AudioRecorderService {
  private mediaStream: MediaStream | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private audioContext: AudioContext | null = null;
  private levelRafId: number | null = null;
  private chunks: Blob[] = [];
  private firstChunkMime = '';
  private preferredMime = '';
  private startedAt = 0;
  private requestVersion = 0;
  private isStopping = false;

  checkAvailability(): MicrophoneAvailability {
    return checkMicrophoneAvailability();
  }

  isSupported(): boolean {
    return this.checkAvailability().supported;
  }

  async startRecording(options?: StartRecordingOptions): Promise<void> {
    const availability = this.checkAvailability();
    if (!availability.supported) {
      throw new AudioRecorderError(availability.reason ?? 'browser_unsupported');
    }

    const version = ++this.requestVersion;
    this.isStopping = false;
    this.cleanupResources();
    this.chunks = [];
    this.firstChunkMime = '';

    let stream: MediaStream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (constraintErr) {
        const name = constraintErr instanceof DOMException ? constraintErr.name : '';
        if (name === 'OverconstrainedError' || name === 'TypeError') {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }
    } catch (error) {
      const errName =
        error instanceof DOMException
          ? error.name
          : (error as { name?: string })?.name || '';

      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'SecurityError') {
        if (isIframeMicrophoneDisallowed() || (isRunningInsideIframe() && errName === 'SecurityError')) {
          throw new AudioRecorderError('iframe_blocked');
        }
        throw new AudioRecorderError('permission_denied');
      }
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        throw new AudioRecorderError('device_not_found');
      }
      if (errName === 'NotReadableError' || errName === 'TrackStartError' || errName === 'AbortError') {
        throw new AudioRecorderError('device_busy');
      }
      throw new AudioRecorderError('recording_failed');
    }

    if (version !== this.requestVersion) {
      stream.getTracks().forEach((track) => track.stop());
      throw new AudioRecorderError('cancelled');
    }

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      stream.getTracks().forEach((track) => track.stop());
      throw new AudioRecorderError('device_not_found');
    }

    this.mediaStream = stream;
    this.preferredMime = getPreferredAudioMimeType();

    let recorder: MediaRecorder;
    try {
      if (this.preferredMime) {
        try {
          recorder = new MediaRecorder(stream, { mimeType: this.preferredMime });
        } catch {
          // Fallback to browser default codec (important for older Safari iOS / Android WebView)
          recorder = new MediaRecorder(stream);
        }
      } else {
        recorder = new MediaRecorder(stream);
      }
    } catch (error) {
      this.cleanupResources();
      const errName = error instanceof DOMException ? error.name : '';
      if (errName === 'NotSupportedError') {
        throw new AudioRecorderError('unsupported_format');
      }
      throw new AudioRecorderError('recording_failed');
    }

    this.mediaRecorder = recorder;
    this.startedAt = Date.now();

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        if (!this.firstChunkMime && event.data.type) {
          this.firstChunkMime = event.data.type;
        }
        this.chunks.push(event.data);
      }
    };

    audioTracks[0].onended = () => {
      if (!this.isStopping && this.mediaRecorder === recorder) {
        this.cleanupResources();
        this.mediaRecorder = null;
        this.chunks = [];
        options?.onUnexpectedStop?.(new AudioRecorderError('device_busy'));
      }
    };

    if (options?.onLevelChange) {
      this.startAudioLevelMonitor(stream, options.onLevelChange);
    }

    try {
      // Safari MP4 MediaRecorder works most reliably without tiny timeslices;
      // WebM/Ogg benefit from 250ms chunks for steady buffering.
      const resolvedHint = (recorder.mimeType || this.preferredMime || '').toLowerCase();
      if (resolvedHint.includes('mp4') || resolvedHint.includes('aac')) {
        recorder.start(1000);
      } else {
        recorder.start(250);
      }
    } catch (error) {
      this.cleanupResources();
      this.mediaRecorder = null;
      const errName = error instanceof DOMException ? error.name : '';
      if (errName === 'NotSupportedError') {
        throw new AudioRecorderError('unsupported_format');
      }
      throw new AudioRecorderError('recording_failed');
    }
  }

  async stopRecording(): Promise<RecordedAudioResult> {
    const recorder = this.mediaRecorder;
    if (!recorder || recorder.state === 'inactive' || this.isStopping) {
      this.cleanupResources();
      throw new AudioRecorderError('empty_recording');
    }

    this.isStopping = true;
    const elapsedMs = Math.max(0, Date.now() - this.startedAt);
    const durationSeconds = Math.max(1, Math.round(elapsedMs / 1000));

    try {
      const result = await new Promise<RecordedAudioResult>((resolve, reject) => {
        let settled = false;
        const finishReject = (err: AudioRecorderError) => {
          if (settled) return;
          settled = true;
          this.cleanupResources();
          reject(err);
        };

        const safetyTimer =
          typeof window !== 'undefined'
            ? window.setTimeout(() => {
                finishReject(new AudioRecorderError('recording_failed'));
              }, 5000)
            : null;

        const clearTimer = () => {
          if (safetyTimer !== null && typeof window !== 'undefined') {
            window.clearTimeout(safetyTimer);
          }
        };

        recorder.onstop = () => {
          clearTimer();
          if (settled) return;
          settled = true;

          const rawMimeType =
            recorder.mimeType || this.firstChunkMime || this.preferredMime || 'audio/webm';
          const mimeType = normalizeAudioMimeType(rawMimeType);
          const blob = new Blob(this.chunks, { type: mimeType });
          this.cleanupResources();

          if (blob.size === 0 || this.chunks.length === 0) {
            reject(new AudioRecorderError('empty_recording'));
            return;
          }

          const ext = getExtensionForAudioMimeType(mimeType);
          const localUrl = URL.createObjectURL(blob);

          resolve({
            blob,
            localUrl,
            mimeType,
            rawMimeType,
            durationSeconds,
            size: blob.size,
            fileName: `voice-note-${Date.now()}.${ext}`,
          });
        };

        recorder.onerror = () => {
          clearTimer();
          finishReject(new AudioRecorderError('recording_failed'));
        };

        try {
          if (recorder.state === 'recording' && typeof recorder.requestData === 'function') {
            try {
              recorder.requestData();
            } catch {
              // Some browsers disallow requestData right before stop()
            }
          }
          recorder.stop();
        } catch {
          clearTimer();
          finishReject(new AudioRecorderError('recording_failed'));
        }
      });

      return result;
    } finally {
      this.mediaRecorder = null;
      this.chunks = [];
      this.firstChunkMime = '';
      this.isStopping = false;
    }
  }

  cancelRecording(): void {
    this.requestVersion++;
    this.isStopping = true;
    const recorder = this.mediaRecorder;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      recorder.onerror = null;
      recorder.ondataavailable = null;
      try {
        recorder.stop();
      } catch {
        // Ignore stop errors during cancel
      }
    }
    this.mediaRecorder = null;
    this.chunks = [];
    this.firstChunkMime = '';
    this.cleanupResources();
    this.isStopping = false;
  }

  private startAudioLevelMonitor(
    stream: MediaStream,
    onLevelChange: (level: number) => void
  ): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.audioContext = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.7;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (this.audioContext !== ctx) return;
        analyser.getByteTimeDomainData(data);
        let sumSquares = 0;
        for (let i = 0; i < data.length; i++) {
          const normalized = (data[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / data.length);
        // Scale RMS cleanly into [0, 1] for responsive visual bars
        const scaled = Math.min(1, Math.max(0, rms * 3.5));
        onLevelChange(scaled);
        this.levelRafId = window.requestAnimationFrame(tick);
      };
      this.levelRafId = window.requestAnimationFrame(tick);
    } catch {
      // Never block voice recording if Web Audio API is unavailable
    }
  }

  private cleanupResources(): void {
    if (this.levelRafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.levelRafId);
      this.levelRafId = null;
    }

    if (this.audioContext) {
      const ctx = this.audioContext;
      this.audioContext = null;
      try {
        if (ctx.state !== 'closed') {
          void ctx.close().catch(() => {});
        }
      } catch {
        // Ignore AudioContext close errors
      }
    }

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.onended = null;
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      this.mediaStream = null;
    }
  }
}

export const audioRecorderService: AudioRecorderService =
  new BrowserAudioRecorderService();
