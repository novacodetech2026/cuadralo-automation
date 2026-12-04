export interface RecordedAudioResult {
  blob: Blob;
  localUrl: string;
  mimeType: string;
  durationSeconds: number;
  size: number;
  fileName: string;
}

export interface AudioRecorderService {
  isSupported(): boolean;
  startRecording(): Promise<void>;
  stopRecording(): Promise<RecordedAudioResult>;
  cancelRecording(): void;
}

function getPreferredAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function getExtensionForMimeType(mimeType: string): string {
  if (mimeType.includes('mp4')) return 'm4a';
  if (mimeType.includes('ogg')) return 'ogg';
  return 'webm';
}

export class BrowserAudioRecorderService implements AudioRecorderService {
  private mediaStream: MediaStream | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private startedAt = 0;
  private requestVersion = 0;

  isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined'
    );
  }

  async startRecording(): Promise<void> {
    if (!this.isSupported()) {
      throw new Error(
        'Tu navegador no permite grabar notas de voz en este dispositivo.'
      );
    }

    const version=++this.requestVersion;
    this.cleanupStream();
    this.chunks = [];

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      const errName = error instanceof DOMException ? error.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        throw new Error(
          'Permiso de micrófono denegado. Actívalo en tu navegador para grabar una nota de voz.'
        );
      }
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        throw new Error('No encontramos un micrófono disponible en este dispositivo.');
      }
      throw new Error('No pudimos iniciar el micrófono. Inténtalo nuevamente.');
    }

    if(version!==this.requestVersion){stream.getTracks().forEach(track=>track.stop());throw new Error('Grabación cancelada.');}
    this.mediaStream = stream;
    const preferredMime = getPreferredAudioMimeType();
    try {
    const recorder = preferredMime
      ? new MediaRecorder(stream, { mimeType: preferredMime })
      : new MediaRecorder(stream);

    this.mediaRecorder = recorder;
    this.startedAt = Date.now();

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    recorder.start(250);
    } catch(error) { this.cleanupStream(); this.mediaRecorder=null; throw error; }
  }

  async stopRecording(): Promise<RecordedAudioResult> {
    const recorder = this.mediaRecorder;
    if (!recorder || recorder.state === 'inactive') {
      this.cleanupStream();
      throw new Error('No hay una grabación activa.');
    }

    const durationSeconds = Math.max(
      1,
      Math.round((Date.now() - this.startedAt) / 1000)
    );

    const result = await new Promise<RecordedAudioResult>((resolve, reject) => {
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type: mimeType });
        this.cleanupStream();

        if (blob.size === 0) {
          reject(new Error('La grabación quedó vacía. Inténtalo nuevamente.'));
          return;
        }

        const ext = getExtensionForMimeType(mimeType);
        const localUrl = URL.createObjectURL(blob);

        resolve({
          blob,
          localUrl,
          mimeType,
          durationSeconds,
          size: blob.size,
          fileName: `nota-voz-${Date.now()}.${ext}`,
        });
      };

      recorder.onerror = () => {
        this.cleanupStream();
        reject(new Error('Ocurrió un error al finalizar la grabación.'));
      };

      recorder.stop();
    });

    this.mediaRecorder = null;
    this.chunks = [];
    return result;
  }

  cancelRecording(): void {
    this.requestVersion++;
    const recorder = this.mediaRecorder;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      recorder.onerror = null;
      try {
        recorder.stop();
      } catch {
        // Ignore stop errors during cancel
      }
    }
    this.mediaRecorder = null;
    this.chunks = [];
    this.cleanupStream();
  }

  private cleanupStream(): void {
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
  }
}

export const audioRecorderService: AudioRecorderService =
  new BrowserAudioRecorderService();
