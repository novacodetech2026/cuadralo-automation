import { useEffect, useState } from 'react';
import { ArrowLeft, FileText, ShieldCheck, CheckCircle2, Mail, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CuadraloLogoMark } from '../components/ui';

const spanish = {
  terms: {
    summary: ['Cuadralo te ayuda a gestionar las operaciones de tu negocio.', 'Tú eres responsable de la exactitud de tus registros y de los permisos de tu equipo.', 'Debes respetar los controles de seguridad y los datos de otros negocios.', 'Revisa las sugerencias de inteligencia artificial antes de utilizarlas.'],
    sections: [
      {heading:'Alcance del servicio',body:'Cuadralo es una plataforma de gestión comercial ofrecida por Novacode Tech LLC, empresa de Wyoming, Estados Unidos. Está diseñada para ayudar a los pequeños negocios a gestionar sus puntos de venta, inventario, gastos y análisis de sus operaciones.'},
      {heading:'Responsabilidad de los registros',body:'Cada comercio es responsable de verificar que los datos que registra en Cuadralo sean correctos y estén actualizados.',bullets:['Precios y cantidades disponibles en inventario.','Impuestos locales aplicables y comprobantes emitidos.','Roles y permisos asignados a los miembros del equipo.'],after:'Por ejemplo, si gestionas varios establecimientos, debes comprobar que los precios y las existencias registrados correspondan a sus operaciones.'},
      {heading:'Uso aceptable y seguridad',body:'Utiliza Cuadralo respetando los controles de acceso y la información de otros comercios. No está permitido:',bullets:['Intentar acceder a información de negocios para los que no tienes autorización.','Eludir o manipular los controles de acceso.','Utilizar automatizaciones abusivas contra el servicio.']},
      {heading:'Disponibilidad y soporte',body:'Trabajamos para mantener el servicio disponible de forma continua. Los análisis y las sugerencias generados con inteligencia artificial tienen carácter orientativo y requieren que el usuario los valide antes de aplicarlos a sus operaciones.'}
    ],
    pending:['[PENDIENTE: pagos, prueba gratuita, renovación, cancelación y reembolsos.]','[PENDIENTE: propiedad intelectual, suspensión y cierre del servicio, responsabilidades y límites.]','[PENDIENTE: cambios a los términos, notificación y fecha de entrada en vigor.]','[PENDIENTE: ley aplicable y resolución de controversias.]']
  },
  privacy: {
    summary:['Guardamos datos de tu cuenta y de las operaciones de tu negocio.','Aplicamos controles de acceso por negocio y por rol.','La IA utiliza información autorizada para responder tus consultas.','Puedes actualizar tus datos o solicitar la eliminación de tu cuenta.'],
    sections:[
      {heading:'Datos que recopilamos',body:'Cuadralo almacena información de tu cuenta y de tu actividad comercial.',subheading:'Qué datos recopilamos',bullets:['Cuenta: nombre, correo electrónico, fotografía y preferencias.','Negocio: datos comerciales y catálogo de productos.','Operaciones: movimientos de inventario, ventas y gastos.']},
      {heading:'Aislamiento y protección',body:'La información comercial se almacena de forma separada por negocio. Utilizamos políticas de seguridad a nivel de fila (RLS) de Supabase y controles por rol para limitar el acceso a los datos según los permisos asignados.'},
      {heading:'Inteligencia artificial y archivos',body:'Cuando utilizas Cuadralo AI o el asistente de ayuda, se envían los fragmentos de información y las métricas autorizadas que son necesarios para responder a tu consulta.',after:'El tratamiento específico de archivos adjuntos y la intervención de proveedores externos requieren información adicional en esta política.'},
      {heading:'Eliminación y derechos',body:'Puedes actualizar tus datos o eliminar tu cuenta desde Tu cuenta → Administración de cuenta.',after:'Si administras un equipo compartido, debes transferir previamente la propiedad del negocio antes de eliminar tu cuenta.'}
    ],
    pending:['[PENDIENTE: finalidades del tratamiento, bases legales y categorías de destinatarios.]','[PENDIENTE: proveedores de IA, archivos, pagos, transferencias internacionales y con quién se comparten o no los datos.]','[PENDIENTE: retención, copias de seguridad, eliminación definitiva y procedimiento para ejercer derechos.]','[PENDIENTE: cookies, analítica, cambios de política y notificación.]']
  }
};
type Section = {heading:string;body:string;subheading?:string;bullets?:string[];after?:string};

export function LegalScreen({ kind }: { kind: 'terms' | 'privacy' }) {
  const { t, i18n } = useTranslation();
  const es = (i18n.resolvedLanguage || i18n.language || 'es').startsWith('es');
  const doc = spanish[kind];
  const raw = t(kind === 'terms' ? 'legal.termsSections' : 'legal.privacySections', {returnObjects:true});
  const sections: Section[] = es ? doc.sections : Array.isArray(raw) ? raw as Section[] : [];
  const title = t(kind === 'terms' ? 'legal.termsTitle' : 'legal.privacyTitle');
  const [dark,setDark] = useState(() => {
    try { const value = localStorage.getItem('cuadralo-legal-theme'); if(value === 'dark' || value === 'light') return value === 'dark'; } catch {}
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  useEffect(() => { try {localStorage.setItem('cuadralo-legal-theme',dark?'dark':'light');} catch {} },[dark]);
  useEffect(() => { window.scrollTo(0,0); },[kind]);
  const scroll = (index:number) => document.getElementById('legal-section-'+index)?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  const card = dark ? 'bg-[#182131] border-[#344154]' : 'bg-white border-[#DCE3ED]';
  const muted = dark ? 'text-[#B5C1D3]' : 'text-[#526176]';
  const accent = dark ? 'text-[#A0BFFF]' : 'text-[#2459C4]';
  const soft = dark ? 'bg-[#202F4B]' : 'bg-[#EEF4FF]';
  const link = 'rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';
  const tabs = (['terms','privacy'] as const);
  return (
    <main className={`min-h-dvh ${dark?'bg-[#101623] text-[#F1F5FC]':'bg-[#F8FAFC] text-[#172033]'}`} style={{colorScheme:dark?'dark':'light'}}>
      <header className={`border-b ${card}`}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <a href="#/" className={`flex items-center gap-3 ${link}`}><CuadraloLogoMark className="h-10 w-10"/><div><p className="text-xl font-bold tracking-tight">Cuadralo</p><p className={`text-xs ${muted}`}>Novacode Tech LLC</p></div></a>
          <div className="flex items-center gap-2">
            <button type="button" onClick={()=>setDark(v=>!v)} aria-label={es?'Cambiar tema':'Change theme'} aria-pressed={dark} className={`inline-flex items-center gap-2 border px-3 py-2 text-sm ${card} ${link}`}>{dark?<Sun size={17}/>:<Moon size={17}/>}<span className="hidden sm:inline">{dark?(es?'Modo claro':'Light mode'):(es?'Modo oscuro':'Dark mode')}</span></button>
            <a href="#/" className={`inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold ${accent} ${link}`}><ArrowLeft size={16}/>{t('legal.backBtn')}</a>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
        <p className={`text-xs font-bold uppercase tracking-widest ${accent}`}>{es?'Centro legal':'Legal center'}</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-5xl">{title}</h1>
        <p className={`mt-3 text-sm ${muted}`}>{t('legal.lastUpdated')}</p>
        <nav aria-label={es?'Documentos legales':'Legal documents'} className={`mt-7 flex gap-2 overflow-x-auto border-b ${dark?'border-[#344154]':'border-[#DCE3ED]'}`}>
          {tabs.map(tab=><a key={tab} href={tab==='terms'?'#/terminos':'#/privacidad'} aria-current={kind===tab?'page':undefined} className={`shrink-0 rounded-t-lg border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${kind===tab?'border-blue-500 '+soft+' '+accent:'border-transparent '+muted} ${link}`}>{t(tab==='terms'?'legal.termsTitle':'legal.privacyTitle')}</a>)}
        </nav>
        <div className="mt-7 grid items-start gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
          <aside className="lg:sticky lg:top-6">
            <select key={kind} defaultValue="" aria-label={es?'Ir a una sección':'Go to section'} onChange={e=>{if(e.target.value!=='')scroll(Number(e.target.value));}} className={`w-full rounded-xl border p-3 text-sm lg:hidden ${card}`}>
              <option value="">{es?'En esta página…':'On this page…'}</option>{sections.map((s,i)=><option key={i} value={i}>{s.heading}</option>)}
            </select>
            <nav aria-label={es?'Índice del documento':'Contents'} className="hidden space-y-1 lg:block">
              <p className={`px-3 pb-2 text-xs font-bold uppercase tracking-wider ${muted}`}>{es?'En esta página':'On this page'}</p>
              {sections.map((s,i)=><button key={i} type="button" onClick={()=>scroll(i)} className={`block w-full px-3 py-2.5 text-left text-sm leading-relaxed hover:underline ${muted} ${link}`}>{es?(i+1)+'. ':''}{s.heading}</button>)}
            </nav>
          </aside>
          <article key={kind} className="min-w-0 space-y-4">
            {es&&<section className={`rounded-2xl border p-6 ${card} ${soft}`}><h2 className="mb-4 text-xl font-semibold">Resumen en lenguaje simple</h2><ul className="space-y-3">{doc.summary.map(line=><li key={line} className="flex items-start gap-3 text-sm leading-relaxed"><CheckCircle2 className={`mt-0.5 h-5 w-5 shrink-0 ${accent}`}/>{line}</li>)}</ul></section>}
            {sections.map((s,i)=>{
              const Icon = i===2 || (kind==='privacy' && i===1) ? ShieldCheck : FileText;
              return <section key={i} id={'legal-section-'+i} className={`scroll-mt-6 rounded-2xl border p-5 sm:p-8 ${card}`}>
                <div className="flex items-center gap-3"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-sm font-bold ${soft} ${accent}`}>{String(i+1).padStart(2,'0')}</span><h2 className="flex-1 text-lg font-semibold sm:text-xl">{s.heading.replace(/^\d+\.\s*/, '')}</h2><Icon className={`h-5 w-5 shrink-0 ${muted}`} aria-hidden="true"/></div>
                <p className={`mt-4 whitespace-pre-line text-[15px] leading-relaxed ${muted}`}>{s.body}</p>
                {s.subheading&&<h3 className="mt-4 font-semibold">{s.subheading}</h3>}
                {s.bullets&&<ul className={`mt-3 list-disc space-y-2 pl-5 text-[15px] leading-relaxed ${muted}`}>{s.bullets.map(item=><li key={item}>{item}</li>)}</ul>}
                {s.after&&<p className={`mt-4 text-[15px] leading-relaxed ${muted}`}>{s.after}</p>}
              </section>;
            })}
            {es&&<aside className={`rounded-xl border border-dashed p-5 ${dark?'border-[#F6D38A] bg-[#332B1D] text-[#F6D38A]':'border-[#79520B] bg-[#FFF8E8] text-[#79520B]'}`}><h2 className="font-semibold">Secciones propuestas · revisión pendiente</h2><ul className="mt-3 list-disc space-y-2 pl-5 text-sm">{doc.pending.map(item=><li key={item}>{item}</li>)}</ul></aside>}
            <section className={`flex items-start gap-4 rounded-2xl border p-6 ${card}`}><Mail className={`h-6 w-6 shrink-0 ${accent}`}/><div className="min-w-0"><h2 className="text-lg font-semibold">{es?'¿Tienes dudas? Escríbenos':'Questions? Contact us'}</h2><p className={`mt-2 text-sm ${muted}`}>{t('legal.supportNotice')}</p><a href="mailto:novacodetechllc@gmail.com" className={`mt-2 block break-all text-sm font-semibold ${accent} ${link}`}>novacodetechllc@gmail.com</a></div></section>
          </article>
        </div>
        <footer className={`mt-10 flex flex-wrap justify-between gap-5 border-t pt-6 text-xs ${muted} ${dark?'border-[#344154]':'border-[#DCE3ED]'}`}><span>© 2026 Novacode Tech LLC</span><nav className="flex flex-wrap gap-4"><a href="#/" className={accent}>{es?'Inicio':'Home'}</a><a href="#/terminos" className={accent}>{es?'Términos':'Terms'}</a><a href="#/privacidad" className={accent}>{es?'Privacidad':'Privacy'}</a><a href="mailto:novacodetechllc@gmail.com" className={accent}>{es?'Contacto':'Contact'}</a></nav></footer>
      </div>
    </main>
  );
}
