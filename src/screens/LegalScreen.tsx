import { useEffect } from 'react';
import { ArrowLeft, CheckCircle2, FileText, Mail, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CuadraloLogoMark } from '../components/ui';

const spanish = {
  terms: {
    summary: [
      'Cuadralo te ayuda a gestionar las operaciones de tu negocio.',
      'Tú eres responsable de la exactitud de tus registros y de los permisos de tu equipo.',
      'Debes respetar los controles de seguridad y los datos de otros negocios.',
      'Revisa las sugerencias de inteligencia artificial antes de utilizarlas.',
    ],
    sections: [
      {
        heading: 'Alcance del servicio',
        body: 'Cuadralo es una plataforma de gestión comercial ofrecida por Novacode Tech LLC, empresa de Wyoming, Estados Unidos. Está diseñada para ayudar a los pequeños negocios a gestionar sus puntos de venta, inventario, gastos y análisis de sus operaciones.',
      },
      {
        heading: 'Responsabilidad de los registros',
        body: 'Cada comercio es responsable de verificar que los datos que registra en Cuadralo sean correctos y estén actualizados.',
        bullets: [
          'Precios y cantidades disponibles en inventario.',
          'Impuestos locales aplicables y comprobantes emitidos.',
          'Roles y permisos asignados a los miembros del equipo.',
        ],
        after:
          'Por ejemplo, si gestionas varios establecimientos, debes comprobar que los precios y las existencias registrados correspondan a sus operaciones.',
      },
      {
        heading: 'Uso aceptable y seguridad',
        body: 'Utiliza Cuadralo respetando los controles de acceso y la información de otros comercios. No está permitido:',
        bullets: [
          'Intentar acceder a información de negocios para los que no tienes autorización.',
          'Eludir o manipular los controles de acceso.',
          'Utilizar automatizaciones abusivas contra el servicio.',
        ],
      },
      {
        heading: 'Disponibilidad y soporte',
        body: 'Trabajamos para mantener el servicio disponible de forma continua. Los análisis y las sugerencias generados con inteligencia artificial tienen carácter orientativo y requieren que el usuario los valide antes de aplicarlos a sus operaciones.',
      },
    ],
  },
  privacy: {
    summary: [
      'Guardamos datos de tu cuenta y de las operaciones de tu negocio.',
      'Aplicamos controles de acceso por negocio y por rol.',
      'La IA utiliza información autorizada para responder tus consultas.',
      'Puedes actualizar tus datos o solicitar la eliminación de tu cuenta.',
    ],
    sections: [
      {
        heading: 'Datos que recopilamos',
        body: 'Cuadralo almacena información de tu cuenta y de tu actividad comercial.',
        subheading: 'Qué datos recopilamos',
        bullets: [
          'Cuenta: nombre, correo electrónico, fotografía y preferencias.',
          'Negocio: datos comerciales y catálogo de productos.',
          'Operaciones: movimientos de inventario, ventas y gastos.',
        ],
      },
      {
        heading: 'Aislamiento y protección',
        body: 'La información comercial se almacena de forma separada por negocio. Utilizamos políticas de seguridad a nivel de fila (RLS) de Supabase y controles por rol para limitar el acceso a los datos según los permisos asignados.',
      },
      {
        heading: 'Inteligencia artificial y archivos',
        body: 'Cuando utilizas Cuadralo AI o el asistente de ayuda, se envían los fragmentos de información y las métricas autorizadas que son necesarios para responder a tu consulta.',
      },
      {
        heading: 'Eliminación y derechos',
        body: 'Puedes actualizar tus datos o eliminar tu cuenta desde Tu cuenta → Administración de cuenta.',
        after:
          'Si administras un equipo compartido, debes transferir previamente la propiedad del negocio antes de eliminar tu cuenta.',
      },
    ],
  },
};

type Section = {
  heading: string;
  body: string;
  subheading?: string;
  bullets?: string[];
  after?: string;
};

const FOCUS_RING =
  'rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFFFFF]';

export function LegalScreen({ kind }: { kind: 'terms' | 'privacy' }) {
  const { t, i18n } = useTranslation();
  const es = (i18n.resolvedLanguage || i18n.language || 'es').startsWith('es');
  const doc = spanish[kind];
  const raw = t(kind === 'terms' ? 'legal.termsSections' : 'legal.privacySections', {
    returnObjects: true,
  });
  const sections: Section[] = es ? doc.sections : Array.isArray(raw) ? (raw as Section[]) : [];
  const title = t(kind === 'terms' ? 'legal.termsTitle' : 'legal.privacyTitle');

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [kind]);

  const scroll = (index: number) =>
    document.getElementById('legal-section-' + index)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
      block: 'start',
    });

  const tabs = ['terms', 'privacy'] as const;

  return (
    <div
      data-legal-surface="fixed-light"
      className="relative min-h-dvh bg-[#F8FAFC] text-[#0F172A] [color-scheme:light] overflow-x-clip selection:bg-[#DBEAFE] selection:text-[#1D4ED8]"
    >
      {/* Fixed light canvas backdrop matching AuthScreen (isolated from global user theme) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#FFFFFF] via-[#F8FAFC] to-[#F1F5F9]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-60 [background-image:radial-gradient(#CBD5E1_1px,transparent_1px)] [background-size:24px_24px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-28 -left-24 h-[460px] w-[620px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(47,128,237,0.13)_0%,rgba(59,130,246,0.05)_44%,rgba(255,255,255,0)_74%)] blur-2xl"
      />

      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#FFFFFF]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <a href="#/" className={`inline-flex items-center gap-3 ${FOCUS_RING}`}>
            <CuadraloLogoMark className="h-10 w-10 shrink-0" />
            <div>
              <p className="text-[20px] font-semibold leading-none tracking-[-0.025em] text-[#0F172A]">
                Cuadralo
              </p>
              <p className="mt-1 text-[12px] font-medium text-[#475569]">
                Novacode Tech LLC
              </p>
            </div>
          </a>

          <a
            href="#/"
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-[11px] border border-[#CBD5E1] bg-[#FFFFFF] px-4 py-2 text-[13.5px] font-semibold text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#2F80ED]/50 hover:bg-[#EFF6FF] hover:text-[#1D64D8] transition-colors ${FOCUS_RING}`}
          >
            <ArrowLeft className="h-4 w-4 text-[#1D64D8]" aria-hidden="true" />
            <span>{t('legal.backBtn')}</span>
          </a>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="max-w-[720px]">
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#1D64D8]">
            {es ? 'Centro legal' : 'Legal center'}
          </p>
          <h1 className="mt-2.5 text-[30px] sm:text-[40px] font-semibold leading-[1.12] tracking-[-0.03em] text-[#0F172A] [text-wrap:balance]">
            {title}
          </h1>
          <p className="mt-3 text-[14px] text-[#475569]">{t('legal.lastUpdated')}</p>
        </div>

        <nav
          aria-label={es ? 'Documentos legales' : 'Legal documents'}
          className="mt-7 flex flex-wrap gap-1.5 sm:gap-2 border-b border-[#E2E8F0]"
        >
          {tabs.map((tab) => {
            const isActive = kind === tab;
            return (
              <a
                key={tab}
                href={tab === 'terms' ? '#/terminos' : '#/privacidad'}
                aria-current={isActive ? 'page' : undefined}
                className={`rounded-t-[10px] border-b-2 px-3 py-2.5 text-[13px] sm:px-4 sm:py-3 sm:text-[14px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] ${
                  isActive
                    ? 'border-[#2F80ED] bg-[#EFF6FF] text-[#1D64D8]'
                    : 'border-transparent text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                {t(tab === 'terms' ? 'legal.termsTitle' : 'legal.privacyTitle')}
              </a>
            );
          })}
        </nav>

        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[230px_minmax(0,720px)]">
          <aside className="lg:sticky lg:top-24">
            <select
              key={kind}
              defaultValue=""
              aria-label={es ? 'Ir a una sección' : 'Go to section'}
              onChange={(e) => {
                if (e.target.value !== '') scroll(Number(e.target.value));
              }}
              className="w-full min-h-[44px] rounded-[11px] border border-[#CBD5E1] bg-[#FFFFFF] px-3.5 py-2.5 text-[14px] font-medium text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] focus:border-[#2F80ED] focus:outline-none focus:ring-4 focus:ring-[#2F80ED]/15 lg:hidden"
            >
              <option value="" className="bg-[#FFFFFF] text-[#0F172A]">
                {es ? 'En esta página…' : 'On this page…'}
              </option>
              {sections.map((s, i) => (
                <option key={i} value={i} className="bg-[#FFFFFF] text-[#0F172A]">
                  {s.heading}
                </option>
              ))}
            </select>

            <nav
              aria-label={es ? 'Índice del documento' : 'Contents'}
              className="hidden space-y-1 rounded-[16px] border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:block"
            >
              <p className="px-2.5 pb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#475569]">
                {es ? 'En esta página' : 'On this page'}
              </p>
              {sections.map((s, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => scroll(i)}
                  className={`block w-full rounded-[9px] px-2.5 py-2 text-left text-[13.5px] font-medium leading-[1.45] text-[#334155] hover:bg-[#F8FAFC] hover:text-[#1D64D8] transition-colors cursor-pointer ${FOCUS_RING}`}
                >
                  {es ? `${i + 1}. ` : ''}
                  {s.heading}
                </button>
              ))}
            </nav>
          </aside>

          <article key={kind} className="min-w-0 max-w-[720px] space-y-5">
            {es && (
              <section className="rounded-[20px] border border-[#BFDBFE] bg-[#F0F7FF] p-6 sm:p-7">
                <h2 className="mb-4 text-[18px] font-semibold tracking-[-0.015em] text-[#0F172A]">
                  Resumen en lenguaje simple
                </h2>
                <ul className="space-y-3">
                  {doc.summary.map((line) => (
                    <li
                      key={line}
                      className="flex items-start gap-3 text-[15px] leading-[1.65] text-[#1E293B]"
                    >
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0 text-[#2F80ED]"
                        aria-hidden="true"
                      />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {sections.map((s, i) => {
              const Icon = i === 2 || (kind === 'privacy' && i === 1) ? ShieldCheck : FileText;
              return (
                <section
                  key={i}
                  id={'legal-section-' + i}
                  className="scroll-mt-24 rounded-[20px] border border-[#E2E8F0] bg-[#FFFFFF] p-6 sm:p-8 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_16px_36px_-24px_rgba(15,23,42,0.12)]"
                >
                  <div className="flex items-center gap-3.5">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border border-[#BFDBFE] bg-[#EFF6FF] text-[13px] font-semibold text-[#1D64D8] tabular-nums">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <h2 className="flex-1 text-[19px] sm:text-[21px] font-semibold tracking-[-0.018em] text-[#0F172A]">
                      {s.heading.replace(/^\d+\.\s*/, '')}
                    </h2>
                    <Icon className="h-5 w-5 shrink-0 text-[#64748B]" aria-hidden="true" />
                  </div>

                  <p className="mt-4 max-w-[65ch] whitespace-pre-line text-[15.5px] leading-[1.75] text-[#334155]">
                    {s.body}
                  </p>

                  {s.subheading && (
                    <h3 className="mt-5 text-[15.5px] font-semibold text-[#0F172A]">
                      {s.subheading}
                    </h3>
                  )}

                  {s.bullets && (
                    <ul className="mt-3 max-w-[65ch] list-disc space-y-2.5 pl-5 text-[15.5px] leading-[1.7] text-[#334155] marker:text-[#2F80ED]">
                      {s.bullets.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}

                  {s.after && (
                    <p className="mt-4 max-w-[65ch] text-[15.5px] leading-[1.75] text-[#334155]">
                      {s.after}
                    </p>
                  )}
                </section>
              );
            })}

            <section className="flex items-start gap-4 rounded-[20px] border border-[#E2E8F0] bg-[#FFFFFF] p-6 sm:p-7 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D64D8]">
                <Mail className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#0F172A]">
                  {es ? '¿Tienes dudas? Escríbenos' : 'Questions? Contact us'}
                </h2>
                <p className="mt-2 max-w-[60ch] text-[14.5px] leading-[1.65] text-[#334155]">
                  {t('legal.supportNotice').replace(
                    /novacodetechllc@gmail\.com/gi,
                    'info@novacodetech.com'
                  )}
                </p>
                <a
                  href="mailto:info@novacodetech.com"
                  className={`mt-2.5 inline-block break-all text-[14.5px] font-semibold text-[#1D64D8] hover:text-[#154EB3] hover:underline underline-offset-2 ${FOCUS_RING}`}
                >
                  info@novacodetech.com
                </a>
              </div>
            </section>
          </article>
        </div>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-[#E2E8F0] pt-6 text-[13px] text-[#475569]">
          <span>© 2026 Novacode Tech LLC</span>
          <nav className="flex flex-wrap items-center gap-5">
            <a
              href="#/"
              className={`font-medium text-[#1D64D8] hover:text-[#154EB3] hover:underline underline-offset-2 ${FOCUS_RING}`}
            >
              {es ? 'Inicio' : 'Home'}
            </a>
            <a
              href="#/terminos"
              className={`font-medium text-[#1D64D8] hover:text-[#154EB3] hover:underline underline-offset-2 ${FOCUS_RING}`}
            >
              {es ? 'Términos' : 'Terms'}
            </a>
            <a
              href="#/privacidad"
              className={`font-medium text-[#1D64D8] hover:text-[#154EB3] hover:underline underline-offset-2 ${FOCUS_RING}`}
            >
              {es ? 'Privacidad' : 'Privacy'}
            </a>
            <a
              href="mailto:info@novacodetech.com"
              className={`font-medium text-[#1D64D8] hover:text-[#154EB3] hover:underline underline-offset-2 ${FOCUS_RING}`}
            >
              {es ? 'Contacto' : 'Contact'}
            </a>
          </nav>
        </footer>
      </main>
    </div>
  );
}
