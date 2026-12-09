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
    <div className="min-h-dvh bg-app-bg px-5 py-10 text-text-primary flex items-center justify-center">
      <div className="w-full max-w-[520px] space-y-6">
        <div className="flex items-center justify-center gap-3.5">
          <CuadraloLogoMark className="h-12 w-12" />
          <span className="text-[26px] font-semibold leading-none tracking-[-0.025em] text-text-primary">
            Cuadralo
          </span>
        </div>

        <section className="rounded-[16px] border border-border bg-surface p-4 sm:p-7 space-y-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-warning/15 text-warning-text">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-[19px] font-semibold tracking-[-0.015em] text-text-primary">
                {t('errors.missingMigrations')}
              </h1>
              <p className="mt-1 text-[14px] leading-relaxed text-text-secondary">
                VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY
              </p>
            </div>
          </div>

          <div className="rounded-[12px] border border-border bg-surface-subtle p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-text-primary">
              <KeyRound className="h-4 w-4 text-primary-text" aria-hidden="true" />
              <span>Supabase Env</span>
            </div>
            {supabaseConfigError ? (
              <p className="rounded bg-surface px-2.5 py-2 border border-border text-[13px] text-text-primary">
                {supabaseConfigError}
              </p>
            ) : (
              <ul className="space-y-1 text-[13px] font-mono text-text-primary">
                {missingSupabaseEnvVars.map((envVar) => (
                  <li key={envVar} className="rounded bg-surface px-2.5 py-1 border border-border">
                    {envVar}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-[12px] border border-border bg-surface-subtle p-4 space-y-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-text-primary">
              <Database className="h-4 w-4 text-primary-text" aria-hidden="true" />
              <span>supabase/migrations/</span>
            </div>
            <p className="text-[13px] leading-relaxed text-text-secondary">
              {t('errors.missingMigrations')}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
