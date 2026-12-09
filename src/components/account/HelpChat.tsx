import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Loader2, MessageCircle, Send } from 'lucide-react';
import { helpService, type HelpChatMessage } from '../../services/helpService';

export function HelpChat({ businessId }: { businessId: string }) {
  const { t } = useTranslation();
  const [messages, setMessages] = useState<HelpChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);

  const quickQuestionsRaw = t('account.helpSection.quickQuestions', {
    returnObjects: true,
  });
  const quickQuestions = Array.isArray(quickQuestionsRaw)
    ? (quickQuestionsRaw as string[])
    : [];

  async function submitText(rawText: string) {
    const trimmed = rawText.trim();
    if (lock.current || !trimmed) return;
    lock.current = true;
    setBusy(true);
    setError('');
    const next: HelpChatMessage[] = [
      ...messages,
      { role: 'user', content: trimmed },
    ];
    try {
      const answer = await helpService.askHelp(businessId, next);
      setMessages([...next, { role: 'assistant', content: answer }]);
      setQuestion('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('account.helpSection.assistantUnavailable')
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    void submitText(question);
  }

  return (
    <div className="overflow-hidden rounded-[14px] border border-border bg-surface">
      <div className="flex items-start gap-3 border-b border-border-subtle bg-surface-subtle px-5 py-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary-text">
          <MessageCircle size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-text-primary">
            {t('account.helpSection.assistantTitle')}
          </h3>
          <p className="mt-0.5 text-[13px] text-text-secondary">
            {t('account.helpSection.assistantSubtitle')}
          </p>
        </div>
      </div>

      <div
        role="log"
        aria-live="polite"
        aria-label={t('account.helpSection.assistantTitle')}
        className="max-h-72 overflow-y-auto px-5 py-4 space-y-3"
      >
        {messages.length === 0 ? (
          <div className="flex flex-wrap gap-2">
            {quickQuestions.map((item) => (
              <button
                key={item}
                type="button"
                disabled={busy}
                onClick={() => void submitText(item)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[10px] border border-border bg-surface-subtle px-3 py-1.5 text-[13px] font-medium text-text-primary hover:border-primary/40 hover:bg-primary-soft/50 hover:text-primary-text transition-colors cursor-pointer disabled:opacity-50"
              >
                <span>{item}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : (
          messages.map((m, i) => (
            <div
              key={i}
              className={`rounded-[12px] px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'ml-6 bg-primary-soft text-text-primary'
                  : 'mr-6 bg-surface-muted text-text-primary'
              }`}
            >
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.04em] text-text-secondary">
                {m.role === 'user' ? t('account.teamSection.youBadge') : 'Cuadralo'}
              </span>
              {m.content}
            </div>
          ))
        )}

        {busy && (
          <div className="flex items-center gap-2 text-[13px] text-text-secondary">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary-text" aria-hidden="true" />
            <span>{t('account.helpSection.assistantThinking')}</span>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-border-subtle px-4 py-3">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={2000}
            disabled={busy}
            placeholder={t('account.helpSection.assistantPlaceholder')}
            aria-label={t('account.helpSection.assistantPlaceholder')}
            className="min-w-0 flex-1 rounded-[10px] border border-border bg-surface-subtle px-3.5 py-2.5 text-[14px] text-text-primary placeholder:text-text-subtle focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/15"
          />
          <button
            type="submit"
            disabled={busy || !question.trim()}
            aria-label={t('account.helpSection.assistantSend')}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-primary px-3.5 text-[13px] font-semibold text-white hover:bg-primary-hover disabled:opacity-45 cursor-pointer"
          >
            <Send size={15} className="shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">
              {t('account.helpSection.assistantSend')}
            </span>
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-2 text-[12px] text-danger-text">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
