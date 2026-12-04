import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  AudioRecorderError,
  BrowserAudioRecorderService,
  blobToBase64,
  checkMicrophoneAvailability,
  getExtensionForAudioMimeType,
  getPreferredAudioMimeType,
  normalizeAudioMimeType,
} from '../src/services/audioRecorderService';
import {
  normalizeAttachmentMimeType,
  validateAIAttachmentFile,
} from '../src/services/supabaseStorageService';
import { serializeAttachmentForAI } from '../src/services/aiService';
import {
  findCatalogMatches,
  isAudioAttachmentMeta,
  mergeTranscribedInstruction,
  parseExplicitSaleRequest,
  parseSpokenQuantityToken,
  resolveAudioAttachmentFormat,
  validateAndHydrateProposal,
  type CatalogProduct,
} from '../supabase/functions/cuadralo-ai/nlu';
import {
  detectMessageLanguage,
  tAi,
  type SupportedLang,
} from '../supabase/functions/cuadralo-ai/i18n';
import {
  parseConversationMemory,
  resolveAnaphoricProductFromMemory,
} from '../supabase/functions/cuadralo-ai/memory';
import { es } from '../src/i18n/locales/es';
import { en } from '../src/i18n/locales/en';
import { pt } from '../src/i18n/locales/pt';
import { fr } from '../src/i18n/locales/fr';
import { it as itLocale } from '../src/i18n/locales/it';
import { de } from '../src/i18n/locales/de';
import { nl } from '../src/i18n/locales/nl';
import { ht } from '../src/i18n/locales/ht';

const TEST_CATALOG: CatalogProduct[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Martillo',
    price: 250,
    stock: 25,
    min_stock: 5,
    unit: 'unidad',
    category: 'Herramientas',
    sku: 'MART-01',
    barcode: '7501001',
    archived_at: null,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Destornillador',
    price: 120,
    stock: 15,
    min_stock: 3,
    unit: 'unidad',
    category: 'Herramientas',
    sku: 'DEST-01',
    barcode: '7501002',
    archived_at: null,
  },
];

function generateRealAudioBuffer(format: 'webm' | 'mp4' | 'm4a' | 'wav'): Uint8Array {
  const argsByFormat: Record<typeof format, string[]> = {
    webm: ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.4', '-c:a', 'libopus', '-f', 'webm', 'pipe:1'],
    mp4: ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.4', '-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'],
    m4a: ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.4', '-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-f', 'ipod', 'pipe:1'],
    wav: ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.4', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'],
  };
  const out = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...argsByFormat[format]]);
  return new Uint8Array(out);
}

describe('Voice & Microphone Pipeline Audit Verification', () => {
  test('1. metadata.json requests microphone iframe permission', () => {
    const metadata = JSON.parse(readFileSync('metadata.json', 'utf8'));
    expect(Array.isArray(metadata.requestFramePermissions)).toBe(true);
    expect(metadata.requestFramePermissions).toContain('microphone');
  });

  test('2. HTTPS, iframe permissions policy, and browser capability detection', () => {
    const origWindow = (globalThis as any).window;
    const origNavigator = (globalThis as any).navigator;
    const origDocument = (globalThis as any).document;
    const origMediaRecorder = (globalThis as any).MediaRecorder;

    try {
      // Non-HTTPS insecure context
      (globalThis as any).window = { isSecureContext: false, location: { protocol: 'http:', hostname: 'cuadralo.app' } };
      (globalThis as any).navigator = { mediaDevices: { getUserMedia: async () => ({}) } };
      (globalThis as any).document = {};
      (globalThis as any).MediaRecorder = class {};
      expect(checkMicrophoneAvailability()).toEqual({ supported: false, reason: 'https_required' });

      // Iframe permissions policy blocks microphone
      (globalThis as any).window = { isSecureContext: true, location: { protocol: 'https:', hostname: 'cuadralo.app' } };
      (globalThis as any).document = { permissionsPolicy: { allowsFeature: (f: string) => f !== 'microphone' } };
      expect(checkMicrophoneAvailability()).toEqual({ supported: false, reason: 'iframe_blocked' });

      // Missing MediaRecorder
      (globalThis as any).document = { permissionsPolicy: { allowsFeature: () => true } };
      (globalThis as any).MediaRecorder = undefined;
      expect(checkMicrophoneAvailability()).toEqual({ supported: false, reason: 'browser_unsupported' });

      // Valid HTTPS + allowed policy + MediaRecorder
      (globalThis as any).MediaRecorder = class {};
      expect(checkMicrophoneAvailability()).toEqual({ supported: true });
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).navigator = origNavigator;
      (globalThis as any).document = origDocument;
      (globalThis as any).MediaRecorder = origMediaRecorder;
    }
  });

  test('3. Cross-browser MIME negotiation (Chrome/Edge WebM/Opus, Safari/iOS MP4/M4A)', () => {
    const origMR = (globalThis as any).MediaRecorder;
    try {
      // Chrome / Edge / Android
      (globalThis as any).MediaRecorder = {
        isTypeSupported: (m: string) => m === 'audio/webm;codecs=opus' || m === 'audio/webm',
      };
      expect(getPreferredAudioMimeType()).toBe('audio/webm;codecs=opus');

      // Safari macOS / iOS
      (globalThis as any).MediaRecorder = {
        isTypeSupported: (m: string) => m === 'audio/mp4;codecs=mp4a.40.2' || m === 'audio/mp4',
      };
      expect(getPreferredAudioMimeType()).toBe('audio/mp4;codecs=mp4a.40.2');

      // Older iOS Safari only reporting audio/mp4
      (globalThis as any).MediaRecorder = {
        isTypeSupported: (m: string) => m === 'audio/mp4',
      };
      expect(getPreferredAudioMimeType()).toBe('audio/mp4');
    } finally {
      (globalThis as any).MediaRecorder = origMR;
    }

    expect(normalizeAudioMimeType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(normalizeAudioMimeType('audio/mp4;codecs=mp4a.40.2')).toBe('audio/mp4');
    expect(normalizeAudioMimeType('audio/x-m4a')).toBe('audio/mp4');
    expect(normalizeAudioMimeType('audio/m4a')).toBe('audio/mp4');
    expect(normalizeAudioMimeType('audio/opus')).toBe('audio/ogg');
    expect(getExtensionForAudioMimeType('audio/webm;codecs=opus')).toBe('webm');
    expect(getExtensionForAudioMimeType('audio/mp4;codecs=mp4a.40.2')).toBe('m4a');
    expect(getExtensionForAudioMimeType('audio/x-m4a')).toBe('m4a');
  });

  test('4. Real ffmpeg-encoded WebM/Opus, MP4/AAC, M4A, WAV -> Base64 -> Storage & Edge Function format validation', async () => {
    const cases: Array<{
      fmt: 'webm' | 'mp4' | 'm4a' | 'wav';
      rawMime: string;
      fileName: string;
      expectedMime: string;
      expectedExt: string;
    }> = [
      { fmt: 'webm', rawMime: 'audio/webm;codecs=opus', fileName: 'voice.webm', expectedMime: 'audio/webm', expectedExt: 'webm' },
      { fmt: 'mp4', rawMime: 'audio/mp4;codecs=mp4a.40.2', fileName: 'voice.mp4', expectedMime: 'audio/mp4', expectedExt: 'm4a' },
      { fmt: 'm4a', rawMime: 'audio/x-m4a', fileName: 'voice.m4a', expectedMime: 'audio/mp4', expectedExt: 'm4a' },
      { fmt: 'wav', rawMime: 'audio/wav', fileName: 'voice.wav', expectedMime: 'audio/wav', expectedExt: 'wav' },
    ];

    for (const c of cases) {
      const bytes = generateRealAudioBuffer(c.fmt);
      expect(bytes.length).toBeGreaterThan(200);

      const blob = new Blob([bytes], { type: c.rawMime });
      const file = new File([bytes], c.fileName, { type: c.rawMime });

      // Client Storage validation must pass and normalize codec parameters
      expect(validateAIAttachmentFile(file)).toBeNull();
      expect(normalizeAttachmentMimeType(file)).toBe(c.expectedMime);

      // Base64 roundtrip must preserve exact bytes
      const b64 = await blobToBase64(blob);
      expect(/^[A-Za-z0-9+/]+={0,2}$/.test(b64)).toBe(true);
      const decoded = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      expect(decoded.length).toBe(bytes.length);
      expect(decoded[0]).toBe(bytes[0]);
      expect(decoded[1]).toBe(bytes[1]);

      // aiService attachment serializer sends valid Base64 + normalized MIME even with persisted storagePath
      const serialized = await serializeAttachmentForAI(
        {
          id: `att-${c.fmt}`,
          type: 'audio',
          mimeType: c.rawMime,
          fileName: c.fileName,
          size: bytes.length,
          storagePath: 'biz-1/ai/test.webm',
          isPersisted: true,
          blob,
        },
        'biz-1'
      );
      expect(serialized.mime).toBe(c.expectedMime);
      expect(serialized.data).toBe(b64);
      expect(serialized.storagePath).toBe('biz-1/ai/test.webm');

      // Edge Function format resolver accepts every format cleanly
      expect(isAudioAttachmentMeta(c.rawMime, c.fileName)).toBe(true);
      const resolved = resolveAudioAttachmentFormat(c.rawMime, c.fileName);
      expect(resolved).not.toBeNull();
      expect(resolved?.canonicalMime).toBe(c.expectedMime);
      expect(resolved?.ext).toBe(c.expectedExt);
    }

    // Empty blob rejected cleanly
    await expect(blobToBase64(new Blob([], { type: 'audio/webm' }))).rejects.toThrow();
    expect(resolveAudioAttachmentFormat('audio/x-unknown-codec', 'file.xyz')).toBeNull();
  });

  test('5. BrowserAudioRecorderService full lifecycle: start, capture real audio, stop, cancel, errors, resource cleanup', async () => {
    const origWindow = (globalThis as any).window;
    const origNavigator = (globalThis as any).navigator;
    const origDocument = (globalThis as any).document;
    const origMediaRecorder = (globalThis as any).MediaRecorder;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;

    const realWebmBytes = generateRealAudioBuffer('webm');
    let trackStopped = 0;

    try {
      (globalThis as any).window = {
        isSecureContext: true,
        location: { protocol: 'https:', hostname: 'cuadralo.app' },
        setTimeout: globalThis.setTimeout,
        clearTimeout: globalThis.clearTimeout,
      };
      (globalThis as any).document = { permissionsPolicy: { allowsFeature: () => true } };
      URL.createObjectURL = () => 'blob:https://cuadralo.app/test-audio-1';
      URL.revokeObjectURL = () => {};

      const makeStream = () => ({
        getTracks: () => [
          {
            stop: () => {
              trackStopped++;
            },
            onended: null,
          },
        ],
        getAudioTracks: () => [
          {
            stop: () => {
              trackStopped++;
            },
            onended: null,
          },
        ],
      });

      class FakeMediaRecorder {
        static isTypeSupported = (m: string) => m === 'audio/webm;codecs=opus';
        state: 'inactive' | 'recording' = 'inactive';
        mimeType = 'audio/webm;codecs=opus';
        ondataavailable: ((e: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        onerror: (() => void) | null = null;
        private emitEmpty: boolean;

        constructor(_stream: unknown, _opts?: unknown) {
          this.emitEmpty = Boolean((globalThis as any).__emitEmptyAudio);
        }
        start() {
          this.state = 'recording';
        }
        requestData() {
          if (!this.emitEmpty && this.ondataavailable) {
            this.ondataavailable({
              data: new Blob([realWebmBytes], { type: 'audio/webm;codecs=opus' }),
            });
          }
        }
        stop() {
          this.state = 'inactive';
          this.onstop?.();
        }
      }

      (globalThis as any).MediaRecorder = FakeMediaRecorder;
      (globalThis as any).navigator = {
        mediaDevices: { getUserMedia: async () => makeStream() },
      };

      // Happy path: record real WebM audio -> stop -> valid Blob + normalized MIME + tracks stopped
      const svc = new BrowserAudioRecorderService();
      await svc.startRecording();
      const rec = await svc.stopRecording();
      expect(rec.size).toBe(realWebmBytes.length);
      expect(rec.mimeType).toBe('audio/webm');
      expect(rec.rawMimeType).toBe('audio/webm;codecs=opus');
      expect(rec.fileName.endsWith('.webm')).toBe(true);
      expect(rec.localUrl).toBe('blob:https://cuadralo.app/test-audio-1');
      expect(trackStopped).toBeGreaterThanOrEqual(1);

      // Cancel releases tracks immediately
      const beforeCancel = trackStopped;
      await svc.startRecording();
      svc.cancelRecording();
      expect(trackStopped).toBeGreaterThan(beforeCancel);

      // Empty recording rejects with empty_recording code
      (globalThis as any).__emitEmptyAudio = true;
      await svc.startRecording();
      let emptyErr: unknown = null;
      try {
        await svc.stopRecording();
      } catch (e) {
        emptyErr = e;
      }
      expect(emptyErr).toBeInstanceOf(AudioRecorderError);
      expect((emptyErr as AudioRecorderError).code).toBe('empty_recording');
      (globalThis as any).__emitEmptyAudio = false;

      // Permission denied -> permission_denied
      (globalThis as any).navigator = {
        mediaDevices: {
          getUserMedia: async () => {
            throw new DOMException('Denied', 'NotAllowedError');
          },
        },
      };
      let permErr: unknown = null;
      try {
        await svc.startRecording();
      } catch (e) {
        permErr = e;
      }
      expect((permErr as AudioRecorderError).code).toBe('permission_denied');

      // No microphone hardware -> device_not_found
      (globalThis as any).navigator = {
        mediaDevices: {
          getUserMedia: async () => {
            throw new DOMException('No mic', 'NotFoundError');
          },
        },
      };
      let notFoundErr: unknown = null;
      try {
        await svc.startRecording();
      } catch (e) {
        notFoundErr = e;
      }
      expect((notFoundErr as AudioRecorderError).code).toBe('device_not_found');
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).navigator = origNavigator;
      (globalThis as any).document = origDocument;
      (globalThis as any).MediaRecorder = origMediaRecorder;
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      delete (globalThis as any).__emitEmptyAudio;
    }
  });

  test('6. Spoken voice transcriptions drive instruction routing, spoken numbers, memory, and 4 required utterances', () => {
    // Spoken number parser across languages
    expect(parseSpokenQuantityToken('siete')).toBe(7);
    expect(parseSpokenQuantityToken('7')).toBe(7);
    expect(parseSpokenQuantityToken('seven')).toBe(7);
    expect(parseSpokenQuantityToken('sete')).toBe(7);
    expect(parseSpokenQuantityToken('sept')).toBe(7);
    expect(parseSpokenQuantityToken('sette')).toBe(7);
    expect(parseSpokenQuantityToken('sieben')).toBe(7);
    expect(parseSpokenQuantityToken('zeven')).toBe(7);
    expect(parseSpokenQuantityToken('sèt')).toBe(7);

    // Utterance 1: «¿Cuántos martillos tengo?»
    const u1 = mergeTranscribedInstruction('', ['¿Cuántos martillos tengo?'], false);
    expect(u1).toBe('¿Cuántos martillos tengo?');
    expect(detectMessageLanguage(u1, 'en')).toBe('es');
    expect(findCatalogMatches('martillos', TEST_CATALOG).exactMatch?.name).toBe('Martillo');

    // Utterance 2: «Crea un producto llamado taladro»
    const u2 = mergeTranscribedInstruction('', ['Crea un producto llamado taladro'], false);
    expect(u2).toBe('Crea un producto llamado taladro');
    expect(detectMessageLanguage(u2, 'en')).toBe('es');
    const createValidated = validateAndHydrateProposal({
      kind: 'product',
      rawPayload: { name: 'Taladro', price: 1500, stock: 5 },
      products: TEST_CATALOG,
      today: '2026-12-04',
      language: 'es',
      isFinancialManager: true,
      callerRole: 'owner',
      currency: 'DOP',
    });
    expect(createValidated.ok).toBe(true);

    // Utterance 3: «Vendí siete martillos en efectivo» (spoken number -> 7, catalog price 250, cash!)
    const u3 = mergeTranscribedInstruction('', ['Vendí siete martillos en efectivo.'], false);
    expect(u3).toBe('Vendí siete martillos en efectivo.');
    expect(detectMessageLanguage(u3, 'en')).toBe('es');
    const parsedSale = parseExplicitSaleRequest(u3, TEST_CATALOG, 'es');
    expect(parsedSale).not.toBeNull();
    expect(parsedSale?.quantity).toBe(7);
    expect(parsedSale?.product.name).toBe('Martillo');
    expect(parsedSale?.paymentMethod).toBe('Efectivo');
    expect(parsedSale?.unitPrice).toBeUndefined(); // Uses catalog price automatically

    // Utterance 4: «Cámbiale el precio a 300» (anaphoric resolution to Martillo + partial price-only update!)
    const u4 = mergeTranscribedInstruction('', ['Cámbiale el precio a 300'], false);
    expect(u4).toBe('Cámbiale el precio a 300');
    expect(detectMessageLanguage(u4, 'en')).toBe('es');
    const mem = parseConversationMemory({
      activeProduct: {
        id: TEST_CATALOG[0].id,
        name: 'Martillo',
        sku: 'MART-01',
        barcode: '7501001',
        archived: false,
        lastSeenAt: '2026-12-04T12:00:00Z',
      },
      recentProducts: [],
    });
    const resolvedRef = resolveAnaphoricProductFromMemory(u4, mem);
    expect(resolvedRef?.id).toBe(TEST_CATALOG[0].id);
    const editValidated = validateAndHydrateProposal({
      kind: 'edit_product',
      rawPayload: { product_id: resolvedRef!.id, price: 300 },
      products: TEST_CATALOG,
      today: '2026-12-04',
      language: 'es',
      isFinancialManager: true,
      callerRole: 'owner',
      currency: 'DOP',
    });
    expect(editValidated.ok).toBe(true);
    if (editValidated.ok && editValidated.editableData.kind === 'edit_product') {
      expect(editValidated.editableData.price).toBe(300);
      expect(editValidated.editableData.name).toBe('Martillo');
      expect(editValidated.editableData.minStock).toBe(5);
      expect(editValidated.dbPayload.price).toBe(300);
      expect(editValidated.dbPayload.name).toBeUndefined();
    }
  });

  test('7. Spoken language detection across all 8 languages drives response language', () => {
    const samples: Array<[string, SupportedLang]> = [
      ['¿Cuántos martillos tengo en inventario?', 'es'],
      ['How many hammers do I have in stock?', 'en'],
      ['Quantos martelos eu tenho no estoque?', 'pt'],
      ['Combien de marteaux ai-je dans le stock ?', 'fr'],
      ['Quanti martelli ho in magazzino?', 'it'],
      ['Wie viele Hämmer habe ich auf Lager?', 'de'],
      ['Hoeveel hamers heb ik op voorraad?', 'nl'],
      ['Konbyen mato mwen genyen nan stok?', 'ht'],
    ];

    for (const [utterance, expectedLang] of samples) {
      const detected = detectMessageLanguage(utterance, expectedLang === 'es' ? 'en' : 'es');
      expect(detected).toBe(expectedLang);
    }
  });

  test('8. Complete 8-language localization parity for frontend and Edge Function voice errors', () => {
    const locales = { es, en, pt, fr, it: itLocale, de, nl, ht };
    const requiredVoiceKeys = Object.keys(es.ai.voice) as Array<keyof typeof es.ai.voice>;
    expect(requiredVoiceKeys.length).toBeGreaterThanOrEqual(15);

    for (const [code, dict] of Object.entries(locales)) {
      for (const key of requiredVoiceKeys) {
        const val = dict.ai.voice[key];
        expect(typeof val, `${code}.ai.voice.${key}`).toBe('string');
        expect(val.trim().length, `${code}.ai.voice.${key} non-empty`).toBeGreaterThan(2);
      }
    }

    const edgeAudioKeys = [
      'error.audioEmpty',
      'error.audioFormatUnsupported',
      'error.audioTranscriptionFailed',
      'error.audioInaudible',
    ];
    const langs: SupportedLang[] = ['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'];
    for (const lang of langs) {
      for (const k of edgeAudioKeys) {
        const msg = tAi(lang, k);
        expect(msg.length).toBeGreaterThan(5);
        expect(msg).not.toBe(k);
      }
    }
  });

  test('9. Edge Function source uses gpt-4o-mini-transcribe before language detection & tool routing', () => {
    const indexSrc = readFileSync('supabase/functions/cuadralo-ai/index.ts', 'utf8');
    const transcribeIdx = indexSrc.indexOf("form.append('model', 'gpt-4o-mini-transcribe')");
    const mergeIdx = indexSrc.indexOf('mergeTranscribedInstruction(');
    const anaphoricIdx = indexSrc.indexOf('resolveAnaphoricProductFromMemory(');
    const saleFastPathIdx = indexSrc.indexOf('parseExplicitSaleRequest(');
    const chatCompletionsIdx = indexSrc.indexOf('https://api.openai.com/v1/chat/completions');

    expect(transcribeIdx).toBeGreaterThan(0);
    expect(mergeIdx).toBeGreaterThan(transcribeIdx);
    expect(anaphoricIdx).toBeGreaterThan(mergeIdx);
    expect(saleFastPathIdx).toBeGreaterThan(mergeIdx);
    expect(chatCompletionsIdx).toBeGreaterThan(mergeIdx);
    expect(indexSrc).toContain('transcription: voiceTranscription');
    expect(indexSrc).toContain('detectedLanguage: lang');
  });
});
