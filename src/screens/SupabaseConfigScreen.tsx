import { AlertTriangle, Database, KeyRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CuadraloLogoMark } from '../components/ui';
import {
  missingSupabaseEnvVars,
  supabaseConfigError,
} from '../lib/supabaseClient';

export function SupabaseConfigScreen() {
  const { t } = useTranslation();

  return (
    <div className="min-h-dvh bg-[#F7F8FA] px-5 py-10 text-[#17191C] flex items-center justify-center">
      <div className="w-full max-w-[520px] space-y-6">
        <div className="flex items-center justify-center gap-3.5">
          <CuadraloLogoMark className="h-12 w-12" />
          <span className="text-[26px] font-semibold leading-none tracking-[-0.025em] text-[#17191C]">
            Cuadralo
          </span>
        </div>

        <section className="rounded-[16px] border border-[#E7E9ED] bg-white p-4 sm:p-7 space-y-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-[#F5A524]/15 text-[#A86804]">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-[19px] font-semibold tracking-[-0.015em] text-[#17191C]">
                {t('errors.missingMigrations')}
              </h1>
              <p className="mt-1 text-[14px] leading-relaxed text-[#667085]">
                VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY
              </p>
            </div>
          </div>

          <div className="rounded-[12px] border border-[#E7E9ED] bg-[#FAFBFD] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[#17191C]">
              <KeyRound className="h-4 w-4 text-[#2F80ED]" aria-hidden="true" />
              <span>Supabase Env</span>
            </div>
            {supabaseConfigError ? (
              <p className="rounded bg-white px-2.5 py-2 border border-[#E7E9ED] text-[13px] text-[#344054]">
                {supabaseConfigError}
              </p>
            ) : (
              <ul className="space-y-1 text-[13px] font-mono text-[#344054]">
                {missingSupabaseEnvVars.map((envVar) => (
                  <li key={envVar} className="rounded bg-white px-2.5 py-1 border border-[#E7E9ED]">
                    {envVar}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-[12px] border border-[#E7E9ED] bg-[#FAFBFD] p-4 space-y-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[#17191C]">
              <Database className="h-4 w-4 text-[#2F80ED]" aria-hidden="true" />
              <span>supabase/migrations/</span>
            </div>
            <p className="text-[13px] leading-relaxed text-[#667085]">
              {t('errors.missingMigrations')}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
