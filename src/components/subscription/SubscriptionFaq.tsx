import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CircleHelp, Plus, Minus } from 'lucide-react';

const FAQ_KEYS = [
  'noCard', 'noAutoCharge', 'expiredData', 'switchDuringTrial',
  'downgradeImpact', 'aiReset', 'annualSavings', 'usdPricing',
] as const;

type FaqKey = (typeof FAQ_KEYS)[number];

export function SubscriptionFaq() {
  const { t } = useTranslation();
  const id = useId();
  const [openKey, setOpenKey] = useState<FaqKey | null>(null);

  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-5 py-3 sm:py-5">
      <header className="flex items-start gap-3.5">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-text">
          <CircleHelp className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h3 id={`${id}-heading`} className="text-[19px] font-semibold tracking-[-0.025em] text-text-primary sm:text-[21px]">
            {t('subscription.faq.title')}
          </h3>
          <p className="mt-1 text-[13px] leading-relaxed text-text-secondary sm:text-[14px]">
            {t('subscription.faq.subtitle')}
          </p>
        </div>
      </header>
      <div className="space-y-2.5">
        {FAQ_KEYS.map((key) => {
          const isOpen = openKey === key;
          const panelId = `${id}-panel-${key}`;
          const buttonId = `${id}-button-${key}`;
          return (
            <div key={key} className={`overflow-hidden rounded-xl border transition-colors ${isOpen ? 'border-primary-border bg-[#F8FBFF]' : 'border-border bg-surface hover:border-border-strong'}`}>
              <h4>
                <button id={buttonId} type="button" aria-expanded={isOpen} aria-controls={panelId}
                  onClick={() => setOpenKey((previous) => previous === key ? null : key)}
                  className="flex min-h-[60px] w-full items-center justify-between gap-4 px-4 py-4 text-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-5">
                  <span className={`min-w-0 break-words text-[14px] font-semibold leading-snug sm:text-[15px] ${isOpen ? 'text-primary-text' : 'text-text-primary'}`}>
                    {t(`subscription.faq.items.${key}.q`)}
                  </span>
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors ${isOpen ? 'bg-[#DBEAFE] text-primary-text' : 'bg-[#F3F4F6] text-text-secondary'}`} aria-hidden="true">
                    {isOpen ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  </span>
                </button>
              </h4>
              <div id={panelId} role="region" aria-labelledby={buttonId} hidden={!isOpen} className="px-4 pb-5 sm:px-5">
                <p className="border-t border-[#DBEAFE] pt-3 text-[14px] leading-[1.7] text-text-secondary">
                  {t(`subscription.faq.items.${key}.a`)}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
