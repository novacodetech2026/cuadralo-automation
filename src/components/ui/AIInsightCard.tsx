import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  ArrowUp,
  ArrowUpRight,
  Camera,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  Paperclip,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  audioRecorderService,
  getLocalizedAudioError,
  type RecordedAudioResult,
} from '../../services/audioRecorderService';
import { storageService } from '../../services/storageService';
import type {
  AIAttachment,
  AIImportMode,
  AIMessage,
  ArchiveProductResult,
  GrowthInsightAIContext,
  RestoreProductResult,
  VoiceRecordingState,
} from '../../types/cuadralo';
import {
  formatCurrencyCompact,
  formatDurationSeconds,
  formatFileSize,
  formatTimeShort,
} from '../../utils/format';
import { AIActionCard } from './AIActionCard';
import { AIImportModeSelector, AIImportPreviewCard } from './AIImportPreviewCard';
import { ProductImage } from './ProductImage';
import { formatQuantity } from '../../utils/quantity';

interface AIInsightCardProps {
  messages: AIMessage[];
  isSending: boolean;
  busyActionId?: string | null;
  onSendMessage: (payload: {
    text?: string;
    attachments: AIAttachment[];
    preserveOnError?: boolean;
    insightContext?: GrowthInsightAIContext;
  }) => Promise<void>;
  onConfirmAction?: (actionId: string) => Promise<void>;
  onCancelAction?: (actionId: string) => Promise<void>;
  onEditAction?: (
    actionId: string,
    updatedFields: Record<string, unknown>
  ) => Promise<boolean>;
  onExecuteOwnerPinAction?: (params: {
    actionId: string;
    kind: 'archive_product' | 'restore_product';
    productId: string;
    pin: string;
    reason?: string;
  }) => Promise<ArchiveProductResult | RestoreProductResult>;
  onSelectImportMode?: (mode: AIImportMode) => Promise<void>;
  onReviseImport?: (
    jobId: string,
    updates: Array<{
      row_index: number;
      name?: string;
      barcode?: string;
      price?: number | string | null;
      quantity?: number | string;
    }>
  ) => Promise<boolean>;
  onConfirmImport?: (jobId: string) => Promise<void>;
  onCancelImport?: (jobId: string) => Promise<void>;
  onClearConversation?: () => void;
  suggestions?: string[];
  mobileFullHeight?: boolean;
}

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function FormattedMessageText({
  text,
  isUser,
}: {
  text: string;
  isUser: boolean;
}) {
  if (isUser) {
    return <p className="whitespace-pre-wrap break-words">{text}</p>;
  }

  const lines = text.split('\n');
  return (
    <div className="space-y-2.5 break-words leading-relaxed">
      {lines.map((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" aria-hidden="true" />;
        }
        const heading = trimmed.match(/^#{1,4}\s+(.+)$/);
        if (heading) return <p key={idx} className="mt-2 font-semibold text-text-primary">{renderInlineBold(heading[1])}</p>;
        const bulletMatch = trimmed.match(/^([•\-*])\s+(.+)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span
                className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">{renderInlineBold(bulletMatch[2])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineBold(rawLine)}</p>;
      })}
    </div>
  );
}

function AudioClipPlayer({
  src,
  duration,
}: {
  src?: string;
  duration?: number;
}) {
  const { t } = useTranslation();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [resolvedDuration, setResolvedDuration] = useState<number | undefined>(duration);

  useEffect(() => {
    setResolvedDuration(duration);
  }, [duration]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setIsPlaying(false);
    setElapsedSeconds(0);

    const handleEnded = () => {
      setIsPlaying(false);
      setElapsedSeconds(0);
    };
    const handlePause = () => setIsPlaying(false);
    const handlePlay = () => setIsPlaying(true);
    const handleError = () => setIsPlaying(false);
    const handleTimeUpdate = () => {
      setElapsedSeconds(Math.floor(audio.currentTime || 0));
    };
    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setResolvedDuration(Math.max(1, Math.round(audio.duration)));
      }
    };

    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('error', handleError);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    return () => {
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('error', handleError);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
    };
  }, [src]);

  function togglePlayback() {
    const audio = audioRef.current;
    if (!audio || !src) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          setIsPlaying(false);
        });
      }
    }
  }

  return (
    <div className="inline-flex items-center gap-2.5 rounded-[10px] border border-border bg-surface px-3 py-2">
      {src && <audio ref={audioRef} src={src} preload="metadata" />}
      <button
        type="button"
        disabled={!src}
        onClick={togglePlayback}
        aria-label={isPlaying ? t('ai.voice.pausePreview') : t('ai.voice.playPreview')}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-white hover:bg-primary-hover transition-colors cursor-pointer disabled:opacity-50"
      >
        {isPlaying ? (
          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Play className="h-3.5 w-3.5 translate-x-[0.5px]" aria-hidden="true" />
        )}
      </button>
      <span className="text-[13px] font-medium text-text-primary tabular-nums">
        {isPlaying && resolvedDuration
          ? `${formatDurationSeconds(elapsedSeconds)} / ${formatDurationSeconds(resolvedDuration)}`
          : formatDurationSeconds(resolvedDuration)}
      </span>
    </div>
  );
}

const VOICE_LEVEL_BAR_WEIGHTS = [0.45, 0.78, 1, 0.72, 0.5];

function VoiceActivityBars({ level }: { level: number }) {
  const clamped = Math.min(1, Math.max(0, level));
  return (
    <div
      className="flex h-4 items-center gap-[3px]"
      aria-hidden="true"
    >
      {VOICE_LEVEL_BAR_WEIGHTS.map((weight, idx) => {
        const heightPct = Math.round(24 + clamped * weight * 76);
        return (
          <span
            key={idx}
            className="w-[3px] rounded-full bg-danger transition-[height] duration-75"
            style={{ height: `${heightPct}%` }}
          />
        );
      })}
    </div>
  );
}

export function AIInsightCard({
  messages,
  isSending,
  busyActionId = null,
  onSendMessage,
  onConfirmAction,
  onCancelAction,
  onEditAction,
  onExecuteOwnerPinAction,
  onSelectImportMode,
  onReviseImport,
  onConfirmImport,
  onCancelImport,
  onClearConversation,
  suggestions,
  mobileFullHeight = false,
}: AIInsightCardProps) {
  const { t } = useTranslation();
  const localizedPrompts = t('ai.prompts', { returnObjects: true }) as string[];
  const resolvedSuggestions =
    suggestions ?? (Array.isArray(localizedPrompts) ? localizedPrompts.slice(0, 4) : []);

  const [question, setQuestion] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<AIAttachment[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{
    url: string;
    name: string;
  } | null>(null);
  const [replacingAttachmentId, setReplacingAttachmentId] = useState<string | null>(
    null
  );

  const [voiceState, setVoiceState] = useState<VoiceRecordingState>('idle');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [recordedAudio, setRecordedAudio] = useState<RecordedAudioResult | null>(null);
  const recordedAudioRef = useRef<RecordedAudioResult | null>(null);
  const voiceSendLockRef = useRef(false);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    recordedAudioRef.current = recordedAudio;
  }, [recordedAudio]);

  useEffect(() => {
    if (!menuOpen && !previewImage) return;
    function handleOutsideClick(e: MouseEvent) {
      if (
        menuOpen &&
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (previewImage) {
          setPreviewImage(null);
        } else if (menuOpen) {
          setMenuOpen(false);
        }
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen, previewImage]);

  useEffect(() => {
    if (voiceState !== 'recording') return;
    const interval = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [voiceState]);

  useEffect(() => {
    if (messages.length > 0 || isSending) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, isSending]);

  useEffect(() => {
    return () => {
      audioRecorderService.cancelRecording();
      if (recordedAudioRef.current?.localUrl) {
        URL.revokeObjectURL(recordedAudioRef.current.localUrl);
      }
    };
  }, []);

  async function processFiles(files: FileList | null, forcedReplaceId?: string | null) {
    if (!files || files.length === 0) return;
    if (!forcedReplaceId && pendingAttachments.length >= 3) {
      setComposerError(t('ai.attachmentMaxError'));
      return;
    }
    setComposerError(null);
    setVoiceError(null);
    const file = files[0];

    try {
      const upload = await storageService.uploadAIAttachment(file);
      const type: AIAttachment['type'] = file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('audio/')
          ? 'audio'
          : 'file';

      const attachment: AIAttachment = {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        url: upload.isPersisted ? upload.url : undefined,
        localUrl: upload.url,
        mimeType: upload.mimeType,
        fileName: upload.fileName,
        size: upload.size,
        storagePath: upload.storagePath,
        isPersisted: upload.isPersisted,
      };

      if (forcedReplaceId) {
        setPendingAttachments((prev) =>
          prev.map((item) => (item.id === forcedReplaceId ? attachment : item))
        );
        setReplacingAttachmentId(null);
      } else {
        setPendingAttachments((prev) => [...prev, attachment]);
      }
    } catch (error) {
      setComposerError(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    void processFiles(e.target.files, null);
    e.target.value = '';
    setMenuOpen(false);
  }

  function handleReplaceFileChange(e: ChangeEvent<HTMLInputElement>) {
    void processFiles(e.target.files, replacingAttachmentId);
    e.target.value = '';
  }

  function removePendingAttachment(attachment: AIAttachment) {
    if (attachment.storagePath) {
      void storageService.deleteFile(attachment.storagePath);
    }
    setPendingAttachments((prev) => prev.filter((item) => item.id !== attachment.id));
  }

  async function handleStartRecording() {
    if (
      isSending ||
      voiceSendLockRef.current ||
      voiceState === 'recording' ||
      voiceState === 'requesting_permission' ||
      voiceState === 'uploading'
    ) {
      return;
    }
    setMenuOpen(false);
    const availability = audioRecorderService.checkAvailability();
    if (!availability.supported) {
      setVoiceState('error');
      setVoiceError(getLocalizedAudioError(availability.reason ?? 'browser_unsupported'));
      return;
    }
    if (pendingAttachments.length >= 3) {
      setComposerError(t('ai.attachmentMaxError'));
      return;
    }
    if (recordedAudio?.localUrl) {
      URL.revokeObjectURL(recordedAudio.localUrl);
      setRecordedAudio(null);
    }
    setVoiceError(null);
    setComposerError(null);
    setRecordingSeconds(0);
    setAudioLevel(0);
    setVoiceState('requesting_permission');

    try {
      await audioRecorderService.startRecording({
        onLevelChange: (level) => setAudioLevel(level),
        onUnexpectedStop: (err) => {
          setAudioLevel(0);
          setVoiceState('error');
          setVoiceError(err.message);
        },
      });
      setVoiceState('recording');
    } catch (error) {
      setAudioLevel(0);
      setVoiceState('error');
      setVoiceError(
        error instanceof Error && error.message
          ? error.message
          : t('ai.voice.recordingFailed')
      );
    }
  }

  function handleCancelRecording() {
    audioRecorderService.cancelRecording();
    if (recordedAudio?.localUrl) {
      URL.revokeObjectURL(recordedAudio.localUrl);
    }
    setRecordedAudio(null);
    setRecordingSeconds(0);
    setAudioLevel(0);
    setVoiceError(null);
    setVoiceState('idle');
    voiceSendLockRef.current = false;
  }

  async function handleStopToPreview() {
    if (voiceSendLockRef.current || voiceState !== 'recording') return;
    voiceSendLockRef.current = true;
    try {
      const result = await audioRecorderService.stopRecording();
      setAudioLevel(0);
      setRecordedAudio(result);
      setVoiceError(null);
      setVoiceState('recorded');
    } catch (error) {
      setAudioLevel(0);
      setVoiceState('error');
      setVoiceError(
        error instanceof Error && error.message
          ? error.message
          : t('ai.voice.recordingFailed')
      );
    } finally {
      voiceSendLockRef.current = false;
    }
  }

  async function handleSendVoiceDirectly() {
    if (voiceSendLockRef.current || voiceState !== 'recording') return;
    voiceSendLockRef.current = true;
    try {
      const result = await audioRecorderService.stopRecording();
      setAudioLevel(0);
      // Preserve recording BEFORE sending so a failed send/transcription can be retried
      setRecordedAudio(result);
      await sendRecordedAudioAttachment(result, true);
    } catch (error) {
      setAudioLevel(0);
      setVoiceState(recordedAudioRef.current ? 'recorded' : 'error');
      setVoiceError(
        error instanceof Error && error.message
          ? error.message
          : t('ai.voice.recordingFailed')
      );
      voiceSendLockRef.current = false;
    }
  }

  async function sendRecordedAudioAttachment(
    audioToSend: RecordedAudioResult | null = recordedAudio,
    alreadyLocked = false
  ) {
    if (!audioToSend || isSending) {
      if (alreadyLocked) voiceSendLockRef.current = false;
      return;
    }
    if (!alreadyLocked) {
      if (voiceSendLockRef.current) return;
      voiceSendLockRef.current = true;
    }

    setVoiceError(null);
    setVoiceState('uploading');

    try {
      let persistedUrl: string | undefined;
      let persistedStoragePath: string | undefined;
      let isPersisted = false;

      // Best-effort Storage upload for audio playback in chat history; if Storage
      // is unavailable or rejects a transient upload, Base64 transmission still succeeds.
      try {
        const file = new File([audioToSend.blob], audioToSend.fileName, {
          type: audioToSend.mimeType,
        });
        const upload = await storageService.uploadAIAttachment(file);
        persistedUrl = upload.isPersisted ? upload.url : undefined;
        persistedStoragePath = upload.storagePath;
        isPersisted = upload.isPersisted;
      } catch (storageErr) {
        console.warn('ai_audio_storage_fallback_to_base64', storageErr);
      }

      const audioAttachment: AIAttachment = {
        id: `att-audio-${Date.now()}`,
        type: 'audio',
        url: persistedUrl,
        localUrl: audioToSend.localUrl,
        mimeType: audioToSend.mimeType,
        fileName: audioToSend.fileName,
        size: audioToSend.size,
        duration: audioToSend.durationSeconds,
        storagePath: persistedStoragePath,
        isPersisted,
        blob: audioToSend.blob,
      };

      const textToSend = question.trim() || undefined;
      const attachmentsToSend = [...pendingAttachments, audioAttachment];

      await onSendMessage({
        text: textToSend,
        attachments: attachmentsToSend,
        preserveOnError: true,
      });

      setQuestion('');
      setPendingAttachments([]);
      setRecordedAudio(null);
      setRecordingSeconds(0);
      setVoiceError(null);
      setVoiceState('sent');
      window.setTimeout(() => {
        setVoiceState('idle');
      }, 200);
    } catch (error) {
      // Keep recordedAudio intact in 'recorded' preview state so the user can replay & retry!
      setRecordedAudio(audioToSend);
      setVoiceState('recorded');
      setVoiceError(
        error instanceof Error && error.message
          ? error.message
          : t('ai.voice.transcriptionFailed')
      );
    } finally {
      voiceSendLockRef.current = false;
    }
  }

  const composerLock = useRef(false);
  async function handleSubmitComposer(e: FormEvent) {
    e.preventDefault();
    const trimmed = question.trim();
    if ((!trimmed && pendingAttachments.length === 0) || isSending || composerLock.current) return;
    composerLock.current = true;

    const attachmentsToSend = [...pendingAttachments];
    setComposerError(null);
    try { await onSendMessage({ text: trimmed || undefined, attachments: attachmentsToSend }); setQuestion(''); setPendingAttachments([]); } catch (error) { setComposerError(error instanceof Error ? error.message : t('ai.errorFallback')); } finally { composerLock.current = false; }
  }

  async function handleSuggestionClick(suggestion: string) {
    if (isSending) return;
    setComposerError(null);
    try { await onSendMessage({ text: suggestion, attachments: [] }); } catch (error) { setComposerError(error instanceof Error ? error.message : t('ai.errorFallback')); }
  }

  function handleComposerFocus() {
    if (!mobileFullHeight) return;
    window.setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 160);
  }

  const canSendTextOrFiles =
    (question.trim().length > 0 || pendingAttachments.length > 0) && !isSending;

  return (
    <section
      aria-label={t('ai.title')}
      className={`flex flex-col overflow-hidden rounded-[16px] border border-border bg-surface ${
        mobileFullHeight
          ? 'h-full min-h-0 flex-1 lg:h-auto lg:h-[calc(100dvh-150px)] lg:min-h-[520px] lg:max-h-[820px]'
          : 'justify-between lg:h-[calc(100dvh-150px)] lg:min-h-[520px] lg:max-h-[820px]'
      }`}
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-border-subtle bg-surface-subtle px-4 py-3 sm:px-5 sm:py-4">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <span
            className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary-text"
            aria-hidden="true"
          >
            <Sparkles className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <h2 className="break-words text-[15px] sm:text-[16px] font-semibold leading-tight text-text-primary">
              {t('ai.title')}
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 break-words text-[12px] sm:text-[13px] text-text-secondary">
              {isSending ? (
                <>
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin text-primary-text" aria-hidden="true" />
                  <span className="truncate font-medium text-primary-text">{t('ai.thinking')}</span>
                </>
              ) : (
                <span className="min-w-0 whitespace-normal break-words leading-snug">{t('ai.subtitle')}</span>
              )}
            </p>
          </div>
        </div>

        {messages.length > 0 && onClearConversation && (
          <button
            type="button"
            onClick={onClearConversation}
            aria-label={t('ai.clearChat')}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-border bg-surface px-2.5 text-[12px] font-medium text-text-muted hover:border-border-strong hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('common.clear')}</span>
          </button>
        )}
      </div>

      {/* Independent Scrollable Thread or Welcome + Prompts */}
      <div
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${
          mobileFullHeight ? '' : 'min-h-[180px]'
        }`}
      >
        {messages.length > 0 ? (
          <div className="px-3.5 py-3.5 sm:px-5 sm:py-4 space-y-3">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] sm:max-w-[90%] rounded-[16px] px-3.5 py-2.5 text-[14px] leading-[1.45] ${
                      isUser
                        ? msg.attachments.length > 0 && !msg.text ? 'min-w-0 bg-transparent !p-0 text-text-primary' : 'rounded-br-[4px] border border-border bg-primary-soft text-text-primary'
                        : 'rounded-bl-[4px] border border-border bg-surface-muted text-text-primary'
                    }`}
                  >
                    {msg.attachments.length > 0 && (
                      <div className={msg.text ? "mb-2 space-y-2" : "space-y-2"}>
                        {msg.attachments.map((att) => {
                          const mediaSrc = att.url ?? att.localUrl;
                          if (att.type === 'image' && mediaSrc) {
                            return (
                              <button
                                key={att.id}
                                type="button"
                                onClick={() =>
                                  setPreviewImage({ url: mediaSrc, name: att.fileName })
                                }
                                className="block overflow-hidden rounded-[10px] border border-black/10 cursor-pointer"
                              >
                                <img
                                  src={mediaSrc}
                                  alt={att.fileName}
                                  className="max-h-40 w-auto object-cover"
                                />
                              </button>
                            );
                          }
                          if (att.type === 'audio') {
                            return (
                              <AudioClipPlayer
                                key={att.id}
                                src={mediaSrc}
                                duration={att.duration}
                              />
                            );
                          }
                          return (
                            <div
                              key={att.id}
                              className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface px-3 py-3 text-[13px] text-text-primary shadow-sm"
                            >
                              <FileText className="h-5 w-5 shrink-0 text-text-muted" />
                              <div className="min-w-0"><span className="block break-all font-medium">{att.fileName}</span><span className="block text-[11px] text-text-secondary">{att.size < 1024 ? `${att.size} B` : att.size < 1048576 ? `${(att.size / 1024).toFixed(1)} KB` : `${(att.size / 1048576).toFixed(1)} MB`}</span></div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {msg.text && <FormattedMessageText text={msg.text} isUser={isUser} />}

                    {msg.products && msg.products.length > 0 && (
                      <div className="mt-2.5 space-y-1.5">
                        {msg.products.map((product) => (
                          <div
                            key={product.id}
                            className="flex items-center gap-2.5 rounded-[10px] border border-border bg-surface px-2.5 py-2 text-text-primary"
                          >
                            <ProductImage
                              src={product.imageUrl}
                              alt={product.name}
                              className="h-9 w-9 shrink-0 rounded-[8px] border border-border"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-medium text-text-primary">
                                {product.name}
                              </p>
                              <p className="text-[11px] text-text-secondary tabular-nums">
                                {formatCurrencyCompact(product.price)} · {formatQuantity(product.stock)}{' '}
                                {t('common.units')}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {!isUser &&
                      msg.pendingAction &&
                      onConfirmAction &&
                      onCancelAction &&
                      onEditAction && (
                        <AIActionCard
                          card={msg.pendingAction}
                          isBusy={busyActionId === msg.pendingAction.actionId}
                          onConfirm={onConfirmAction}
                          onCancel={onCancelAction}
                          onEdit={onEditAction}
                          onExecuteOwnerPinAction={onExecuteOwnerPinAction}
                        />
                      )}

                    {!isUser &&
                      msg.importModePrompt &&
                      msg.id === messages[messages.length - 1]?.id &&
                      onSelectImportMode && (
                        <AIImportModeSelector
                          prompt={msg.importModePrompt}
                          isBusy={isSending}
                          onSelectMode={onSelectImportMode}
                        />
                      )}

                    {!isUser &&
                      msg.importJob &&
                      onReviseImport &&
                      onConfirmImport &&
                      onCancelImport && (
                        <AIImportPreviewCard
                          job={msg.importJob}
                          isBusy={busyActionId === msg.importJob.id}
                          onRevise={onReviseImport}
                          onConfirm={onConfirmImport}
                          onCancel={onCancelImport}
                        />
                      )}

                    {!isUser &&
                      !msg.pendingAction &&
                      msg.id === messages[messages.length - 1]?.id &&
                      msg.quickChoices &&
                      msg.quickChoices.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {msg.quickChoices.map((choice) => (
                            <button
                              key={`${choice.value}-${choice.label}`}
                              type="button"
                              disabled={isSending}
                              onClick={() => void handleSuggestionClick(choice.value)}
                              className="inline-flex flex-col items-start rounded-[10px] border border-border-strong bg-surface px-3 py-1.5 text-left transition-colors hover:border-primary hover:bg-primary-soft disabled:opacity-50 cursor-pointer"
                            >
                              <span className="text-[12.5px] font-semibold text-text-primary">
                                {choice.label}
                              </span>
                              {choice.subtitle && (
                                <span className="text-[11px] text-text-secondary tabular-nums">
                                  {choice.subtitle}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}

                    {!isUser &&
                      !msg.pendingAction &&
                      msg.id === messages[messages.length - 1]?.id &&
                      (msg.needsPaymentMethod ||
                        /(?:¿cómo\s+(?:recibiste|se\s+realiz[oó])\s+el\s+pago|how\s+(?:was\s+the\s+payment|did\s+they\s+pay)|como\s+o\s+pagamento|comment\s+le\s+paiement|come\s+[eè]\s+stato\s+ricevuto|wie\s+wurde\s+bezahlt|hoe\s+is\s+er\s+betaald|kijan\s+kliyan\s+an\s+peye)/i.test(
                          msg.text ?? ''
                        )) && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {(['Efectivo', 'Tarjeta', 'Transferencia'] as const).map((method) => {
                            const label = t(`pos.methods.${method}`);
                            return (
                              <button
                                key={method}
                                type="button"
                                disabled={isSending}
                                onClick={() => void handleSuggestionClick(label)}
                                className="min-h-[38px] rounded-[10px] border border-border-strong bg-surface px-3.5 py-1.5 text-[13px] font-medium text-text-primary hover:border-primary hover:bg-primary-soft hover:text-primary-text transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      )}

                    {!isUser && msg.status === 'error' && msg.retryPayload && (
                      <div className="mt-2.5">
                        <button
                          type="button"
                          disabled={isSending}
                          onClick={() => void onSendMessage(msg.retryPayload!)}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[9px] border border-border-strong bg-surface px-3 text-[12px] font-medium text-text-primary hover:border-primary hover:text-primary-text disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t('ai.retryBtn')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <span className="mt-1 px-1 text-[11px] text-text-secondary tabular-nums">
                    {formatTimeShort(msg.createdAt)}
                  </span>
                </div>
              );
            })}

            {isSending && (
              <div role="status" aria-live="polite" className="flex items-start">
                <div className="inline-flex items-center gap-2 rounded-[16px] rounded-bl-[4px] border border-border bg-surface-muted px-3.5 py-2.5 text-[13px] font-medium text-text-muted">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary-text" aria-hidden="true" />
                  <span>{t('ai.thinking')}</span>
                </div>
              </div>
            )}
            <div ref={threadEndRef} />
          </div>
        ) : (
          <div className="px-4 pt-4 pb-3 sm:px-5 sm:pt-4 sm:pb-2">
            <div className="rounded-[12px] border border-border bg-surface-subtle p-3.5 mb-3">
              <p className="text-[13px] leading-relaxed text-text-muted">
                {t('ai.greeting')}
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {resolvedSuggestions.slice(0, mobileFullHeight ? 4 : 3).map((item) => (
                <button
                  key={item}
                  type="button"
                  disabled={isSending}
                  onClick={() => void handleSuggestionClick(item)}
                  className="group flex min-h-[42px] items-center justify-between gap-2 rounded-[11px] border border-border bg-surface px-3 py-2 text-left text-[13px] font-medium text-text-primary hover:border-primary/45 hover:bg-primary-soft hover:text-primary-text active:scale-[0.985] transition-all duration-150 cursor-pointer disabled:opacity-50 sm:w-auto sm:min-h-[36px] sm:py-1.5"
                >
                  <span className="min-w-0 leading-snug">{item}</span>
                  <ArrowUpRight
                    className="h-3.5 w-3.5 shrink-0 text-text-secondary transition-transform duration-150 group-hover:translate-x-[1px] group-hover:-translate-y-[1px] group-hover:text-primary-text"
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
            <div ref={threadEndRef} />
          </div>
        )}
      </div>

      {/* Fixed Bottom Composer */}
      <div className="shrink-0 border-t border-border-subtle bg-surface px-3.5 pt-2.5 pb-3 sm:px-5 sm:pt-3 sm:pb-4 space-y-2">
        {pendingAttachments.length > 0 && (
          <div className="flex flex-wrap gap-2 rounded-[12px] border border-border bg-surface-muted p-2">
            {pendingAttachments.map((att) => {
              const mediaSrc = att.url ?? att.localUrl;
              if (att.type === 'image' && mediaSrc) {
                return (
                  <div
                    key={att.id}
                    className="group relative flex items-center gap-2 rounded-[10px] border border-border bg-surface p-1.5 pr-2"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewImage({ url: mediaSrc, name: att.fileName })
                      }
                      aria-label={att.fileName}
                      className="relative h-11 w-11 overflow-hidden rounded-[8px] cursor-pointer"
                    >
                      <img
                        src={mediaSrc}
                        alt={att.fileName}
                        className="h-full w-full object-cover"
                      />
                    </button>
                    <div className="min-w-0 max-w-[110px]">
                      <p className="truncate text-[12px] font-medium text-text-primary">
                        {att.fileName}
                      </p>
                      <div className="mt-1 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewImage({ url: mediaSrc, name: att.fileName })
                          }
                          aria-label={t('expenses.viewReceiptBtn')}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary-text hover:underline cursor-pointer"
                        >
                          <Eye className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReplacingAttachmentId(att.id);
                            replaceInputRef.current?.click();
                          }}
                          aria-label={t('common.edit')}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-text-secondary hover:text-text-primary cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePendingAttachment(att)}
                      aria-label={t('common.delete')}
                      className="flex h-7 w-7 items-center justify-center rounded-[8px] text-text-secondary hover:bg-surface-muted hover:text-danger cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={att.id}
                  className="flex items-center gap-2 rounded-[10px] border border-border bg-surface px-2.5 py-1.5"
                >
                  <FileText className="h-4 w-4 text-primary-text shrink-0" />
                  <div className="min-w-0 max-w-[130px]">
                    <p className="truncate text-[12px] font-medium text-text-primary">
                      {att.fileName}
                    </p>
                    <p className="text-[11px] text-text-secondary tabular-nums">
                      {formatFileSize(att.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removePendingAttachment(att)}
                    aria-label={t('common.delete')}
                    className="flex h-7 w-7 items-center justify-center rounded-[8px] text-text-secondary hover:bg-surface-muted hover:text-danger cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
        />
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.csv,.txt,.xlsx,.xls,.docx,.doc,.webm,.m4a,.mp4,.mp3,.wav,.ogg,.opus,.aac,image/jpeg,image/png,image/webp,image/gif,audio/webm,audio/mp4,audio/m4a,audio/x-m4a,audio/aac,audio/mpeg,audio/wav,audio/ogg,audio/opus"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
        />
        <input
          ref={replaceInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          onChange={handleReplaceFileChange}
          className="hidden"
          aria-hidden="true"
        />

        {voiceState === 'requesting_permission' ? (
          <div className="flex min-h-[48px] items-center justify-between rounded-[12px] border border-border bg-surface-muted px-3.5 py-2 text-[14px] text-text-secondary">
            <div className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-primary-text" />
              <span>{t('ai.voice.requestingPermission')}</span>
            </div>
            <button
              type="button"
              onClick={handleCancelRecording}
              className="text-[13px] font-medium text-text-secondary hover:text-text-primary cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          </div>
        ) : voiceState === 'recording' ? (
          <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2 rounded-[12px] border border-danger/30 bg-danger/5 px-3 py-2">
            <div className="flex items-center gap-2.5">
              <span
                className="h-2.5 w-2.5 rounded-full bg-danger animate-pulse shrink-0"
                aria-hidden="true"
              />
              <VoiceActivityBars level={audioLevel} />
              <span className="text-[13px] font-medium text-text-primary">
                {t('ai.recordingLabel')}
              </span>
              <span className="text-[13px] font-semibold text-text-primary tabular-nums">
                {formatDurationSeconds(recordingSeconds)}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCancelRecording}
                className="min-h-[38px] rounded-[10px] px-2.5 text-[13px] font-medium text-text-secondary hover:bg-surface hover:text-text-primary transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleStopToPreview()}
                aria-label={t('ai.stopRecording')}
                title={t('ai.stopRecording')}
                className="flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-border bg-surface px-2.5 text-[13px] font-medium text-text-primary hover:bg-surface-muted transition-colors cursor-pointer"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void handleSendVoiceDirectly()}
                aria-label={t('ai.voice.sendRecording')}
                className="flex min-h-[38px] items-center gap-1 rounded-[10px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{t('ai.sendBtn')}</span>
              </button>
            </div>
          </div>
        ) : voiceState === 'recorded' && recordedAudio ? (
          <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2 rounded-[12px] border border-border bg-surface-muted px-3 py-2">
            <AudioClipPlayer
              src={recordedAudio.localUrl}
              duration={recordedAudio.durationSeconds}
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelRecording}
                aria-label={t('ai.voice.discardRecording')}
                className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-[10px] px-2.5 text-[13px] font-medium text-text-secondary whitespace-nowrap shrink-0 hover:bg-surface hover:text-danger transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('common.delete')}</span>
              </button>
              <button
                type="button"
                disabled={isSending}
                onClick={() => void sendRecordedAudioAttachment()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-[13px] font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {voiceError && <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>{voiceError ? t('ai.voice.retrySend') : t('ai.sendBtn')}</span>
              </button>
            </div>
          </div>
        ) : voiceState === 'uploading' ? (
          <div className="flex min-h-[48px] items-center gap-2 rounded-[12px] border border-border bg-surface-muted px-3.5 py-2 text-[14px] text-text-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-primary-text" />
            <span>{t('ai.voice.sendingVoice')}</span>
          </div>
        ) : (
          <form
            onSubmit={handleSubmitComposer}
            className="relative flex items-center rounded-[12px] border border-border bg-surface-muted p-1 transition-all duration-150 focus-within:border-primary focus-within:bg-surface focus-within:ring-2 focus-within:ring-primary/15"
          >
            <div ref={menuContainerRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-label={t('ai.attachFile')}
                className="flex h-10 w-10 items-center justify-center rounded-[10px] text-text-secondary hover:bg-surface hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors duration-150 cursor-pointer"
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label={t('ai.attachFile')}
                  className="absolute bottom-12 left-0 z-30 w-[min(260px,70vw)] overflow-hidden rounded-[12px] border border-border bg-surface p-1.5 shadow-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex w-full min-h-[44px] items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-[13.5px] font-medium text-text-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
                  >
                    <Camera className="h-4 w-4 shrink-0 text-primary-text" aria-hidden="true" />
                    <span>{t('ai.takePhoto', {defaultValue: 'Tomar foto'})}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => galleryInputRef.current?.click()}
                    className="flex w-full min-h-[44px] items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-[13.5px] font-medium text-text-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
                  >
                    <ImageIcon className="h-4 w-4 shrink-0 text-primary-text" aria-hidden="true" />
                    <span>{t('ai.chooseImage', {defaultValue: 'Elegir imagen'})}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full min-h-[44px] items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-[13.5px] font-medium text-text-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
                  >
                    <Paperclip className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                    <span>{t('ai.attachFile')}</span>
                  </button>
                </div>
              )}
            </div>

            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onFocus={handleComposerFocus}
              placeholder={t('ai.placeholder')}
              aria-label={t('ai.placeholder')}
              className="min-w-0 flex-1 bg-transparent px-1.5 py-2 text-[14px] text-text-primary placeholder:text-text-subtle focus:outline-none"
            />

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={isSending}
                onClick={() => void handleStartRecording()}
                aria-label={t('ai.startVoice')}
                className="flex h-10 w-10 items-center justify-center rounded-[10px] text-text-secondary hover:bg-surface hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors duration-150 cursor-pointer disabled:opacity-50"
              >
                <Mic className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>

              <button
                type="submit"
                disabled={!canSendTextOrFiles}
                aria-label={t('ai.sendBtn')}
                className={`flex h-10 w-10 items-center justify-center rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-all duration-150 ${
                  canSendTextOrFiles
                    ? 'bg-primary text-white hover:bg-primary-hover active:scale-[0.96] cursor-pointer'
                    : 'bg-surface-control text-text-subtle cursor-not-allowed'
                }`}
              >
                {isSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </form>
        )}

        {(voiceError || composerError) && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-[10px] border border-danger/25 bg-danger/10 px-3 py-2 text-[12px] text-danger-text"
          >
            <span>{voiceError ?? composerError}</span>
            <button
              type="button"
              onClick={() => {
                setVoiceError(null);
                setComposerError(null);
                if (voiceState === 'error') setVoiceState('idle');
              }}
              aria-label={t('common.close')}
              className="shrink-0 p-1 hover:opacity-75 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {previewImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewImage.name}
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[85dvh] max-w-lg overflow-hidden rounded-[16px] bg-surface p-2"
          >
            <div className="flex items-center justify-between gap-3 px-2 py-1.5">
              <span className="truncate text-[13px] font-medium text-text-primary">
                {previewImage.name}
              </span>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                aria-label={t('common.close')}
                className="flex h-8 w-8 items-center justify-center rounded-[8px] text-text-secondary hover:bg-surface-muted hover:text-text-primary cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewImage.url}
              alt={previewImage.name}
              className="max-h-[72dvh] w-full rounded-[12px] object-contain"
            />
          </div>
        </div>
      )}
    </section>
  );
}
