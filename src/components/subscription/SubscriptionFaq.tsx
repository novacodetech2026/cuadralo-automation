import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp } from 'lucide-react';

const FAQ_KEYS = [
  'noCard',
  'noAutoCharge',
  'expiredData',
  'switchDuringTrial',
  'downgradeImpact',
  'aiReset',
  'annualSavings',
  'usdPricing',
] as const;

export function SubscriptionFaq() {
  const { t } = useTranslation();
  const [openKey, setOpenKey] = useState<string | null>(null);

  return (
    <section
      aria-labelledby="subscription-faq-heading"
      className="rounded-[16px] border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden"
    >
      <div className="border-b border-[#ECEEF2] px-5 py-4 sm:px-6">
        <h3
          id="subscription-faq-heading"
          className="text-[15px] font-semibold tracking-[-0.01em] text-[#17191C]"
        >
          {t('subscription.faq.title')}
        </h3>
        <p className="mt-0.5 text-[13px] text-[#667085]">
          {t('subscription.faq.subtitle')}
        </p>
      </div>

      <div className="divide-y divide-[#ECEEF2]">
        {FAQ_KEYS.map((key) => {
          const isOpen = openKey === key;
          const panelId = `subscription-faq-panel-${key}`;
          return (
            <div key={key}>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenKey(isOpen ? null : key)}
                className="flex min-h-[48px] w-full items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-[#FAFBFD] transition-colors cursor-pointer sm:px-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2F80ED]"
              >
                <span className="text-[13px] font-semibold text-[#17191C] leading-snug">
                  {t(`subscription.faq.items.${key}.q`)}
                </span>
                {isOpen ? (
                  <ChevronUp
                    className="h-4 w-4 shrink-0 text-[#667085]"
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-[#667085]"
                    aria-hidden="true"
                  />
                )}
              </button>

              {isOpen && (
                <div
                  id={panelId}
                  className="px-5 pb-4 text-[13px] leading-relaxed text-[#526075] sm:px-6"
                >
                  {t(`subscription.faq.items.${key}.a`)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
