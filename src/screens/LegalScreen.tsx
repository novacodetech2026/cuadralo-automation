import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CuadraloLogoMark } from '../components/ui';

export function LegalScreen({ kind }: { kind: 'terms' | 'privacy' }) {
  const { t } = useTranslation();
  const sectionsRaw = t(kind === 'terms' ? 'legal.termsSections' : 'legal.privacySections', { returnObjects: true });
  const sections = Array.isArray(sectionsRaw) ? sectionsRaw as Array<{ heading: string; body: string }> : [];
  const Icon = kind === 'terms' ? FileText : ShieldCheck;
  return (
    <main className="min-h-dvh bg-[#F8FAFC] text-[#17191C]">
      <header className="border-b border-[#E7E9ED] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <div className="flex items-center gap-3">
            <CuadraloLogoMark className="h-9 w-9" />
            <div><p className="text-lg font-bold tracking-tight">Cuadralo</p><p className="text-xs text-[#667085]">Novacode Tech LLC</p></div>
          </div>
          <a href="#/" className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-[#2563EB] hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-500">
            <ArrowLeft size={16} aria-hidden="true" />{t('legal.backBtn')}
          </a>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="rounded-2xl border border-[#E7E9ED] bg-white p-6 sm:p-10">
          <div className="mb-5 grid h-12 w-12 place-items-center rounded-xl bg-blue-50 text-blue-600"><Icon className="h-6 w-6" aria-hidden="true" /></div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{t(kind === 'terms' ? 'legal.termsTitle' : 'legal.privacyTitle')}</h1>
          <p className="mt-3 text-sm text-[#667085]">{t('legal.lastUpdated')}</p>
          <nav className="mt-7 flex flex-wrap gap-2" aria-label="Cuadralo">
            {(['terms','privacy'] as const).map(tab => (
              <a key={tab} href={tab === 'terms' ? '#/terminos' : '#/privacidad'} aria-current={kind === tab ? 'page' : undefined} className={`rounded-lg px-4 py-3 text-sm font-semibold transition-colors ${kind === tab ? 'bg-blue-50 text-blue-700' : 'bg-[#F7F8FA] text-[#475569] hover:bg-[#E7E9ED]'}`}>
                {t(tab === 'terms' ? 'legal.termsTitle' : 'legal.privacyTitle')}
              </a>
            ))}
          </nav>
        </div>
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
          <nav className="rounded-2xl border border-[#E7E9ED] bg-white p-3 lg:sticky lg:top-6" aria-label={t(kind === 'terms' ? 'legal.termsTitle' : 'legal.privacyTitle')}>
            {sections.map((section, index) => (
              <button key={index} type="button" onClick={() => document.getElementById(`legal-section-${index}`)?.scrollIntoView({behavior:'smooth',block:'start'})} className="block w-full rounded-lg px-3 py-2.5 text-left text-sm leading-relaxed text-[#475569] hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500">{section.heading}</button>
            ))}
          </nav>
          <article className="min-w-0 rounded-2xl border border-[#E7E9ED] bg-white px-6 py-2 sm:px-10">
            {sections.map((section,index) => (
              <section key={index} id={`legal-section-${index}`} className="scroll-mt-6 border-b border-[#E7E9ED] py-7 last:border-0">
                <h2 className="text-lg font-semibold tracking-tight">{section.heading}</h2>
                <p className="mt-3 whitespace-pre-line break-words text-[15px] leading-[1.85] text-[#475569]">{section.body}</p>
              </section>
            ))}
            <div className="my-6 rounded-xl border border-blue-100 bg-blue-50 p-5 text-sm leading-relaxed text-[#334155]">{t('legal.supportNotice')}</div>
          </article>
        </div>
        <footer className="mt-8 text-center text-xs text-[#667085]">Cuadralo · Novacode Tech LLC</footer>
      </div>
    </main>
  );
}
