import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function LegalScreen({ kind }: { kind: 'terms' | 'privacy' }) {
  const { t } = useTranslation();

  const sectionsRaw = t(
    kind === 'terms' ? 'legal.termsSections' : 'legal.privacySections',
    { returnObjects: true }
  );
  const sections = Array.isArray(sectionsRaw)
    ? (sectionsRaw as Array<{ heading: string; body: string }>)
    : [];

  return (
    <main className="min-h-dvh bg-[#F7F8FA] px-5 py-10 text-[#17191C]">
      <article className="mx-auto max-w-3xl rounded-2xl border border-[#E7E9ED] bg-white p-6 md:p-10">
        <a
          href="#/"
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#2F80ED] hover:underline whitespace-nowrap shrink-0"
        >
          <ArrowLeft size={16} className="shrink-0" aria-hidden="true" />
          <span>{t('legal.backBtn')}</span>
        </a>

        <p className="mt-8 text-xs font-semibold tracking-[0.06em] uppercase text-[#2F80ED]">
          CUADRALO · NOVACODE TECH LLC
        </p>

        <h1 className="mt-2 text-2xl sm:text-3xl font-bold text-[#17191C]">
          {kind === 'terms' ? t('legal.termsTitle') : t('legal.privacyTitle')}
        </h1>

        <p className="mt-2 text-sm text-[#526075]">{t('legal.lastUpdated')}</p>

        {sections.map((section) => (
          <section key={section.heading} className="mt-6">
            <h2 className="text-[15px] font-semibold text-[#17191C]">
              {section.heading}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#526075]">
              {section.body}
            </p>
          </section>
        ))}

        <p className="mt-8 rounded-xl border border-[#E7E9ED] bg-[#FAFBFD] p-4 text-sm text-[#526075]">
          {t('legal.supportNotice')}
        </p>

        <nav className="mt-6 flex flex-wrap gap-5 text-sm font-semibold text-[#2F80ED]">
          <a href="#/terminos" className="hover:underline">
            {t('legal.termsTitle')}
          </a>
          <a href="#/privacidad" className="hover:underline">
            {t('legal.privacyTitle')}
          </a>
        </nav>
      </article>
    </main>
  );
}