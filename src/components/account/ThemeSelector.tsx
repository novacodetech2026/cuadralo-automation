import { useId, useRef, type KeyboardEvent } from 'react';
import { Check, Contrast, Monitor, Palette } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ThemeDefinition, ThemeId } from '../../theme/themes';

interface ThemeSelectorProps {
  themes: readonly ThemeDefinition[];
  value: ThemeId | string;
  onChange: (nextTheme: ThemeId) => void;
  disabled?: boolean;
  error?: string;
}

function ThemeMiniaturePreview({ theme }: { theme: ThemeDefinition }) {
  const { preview } = theme;

  if (preview.splitDark) {
    const dark = preview.splitDark;
    return (
      <div
        aria-hidden="true"
        className="relative h-[58px] w-full overflow-hidden rounded-[8px] border"
        style={{ borderColor: preview.border }}
      >
        {/* Left half: Light */}
        <div
          className="absolute inset-y-0 left-0 w-1/2 p-1.5"
          style={{ backgroundColor: preview.bg }}
        >
          <div
            className="h-full w-full rounded-[5px] border p-1.5 flex flex-col justify-between"
            style={{
              backgroundColor: preview.surface,
              borderColor: preview.border,
            }}
          >
            <div className="space-y-1">
              <div
                className="h-1.5 w-3/4 rounded-full"
                style={{ backgroundColor: preview.textPrimary }}
              />
              <div
                className="h-1 w-1/2 rounded-full opacity-45"
                style={{ backgroundColor: preview.textSecondary }}
              />
            </div>
            <div
              className="h-2.5 w-7 rounded-[3px]"
              style={{ backgroundColor: preview.primary }}
            />
          </div>
        </div>

        {/* Right half: Dark */}
        <div
          className="absolute inset-y-0 right-0 w-1/2 p-1.5"
          style={{ backgroundColor: dark.bg }}
        >
          <div
            className="h-full w-full rounded-[5px] border p-1.5 flex flex-col justify-between"
            style={{
              backgroundColor: dark.surface,
              borderColor: dark.border,
            }}
          >
            <div className="space-y-1">
              <div
                className="h-1.5 w-3/4 rounded-full"
                style={{ backgroundColor: dark.textPrimary }}
              />
              <div
                className="h-1 w-1/2 rounded-full opacity-40"
                style={{ backgroundColor: dark.textPrimary }}
              />
            </div>
            <div
              className="h-2.5 w-7 rounded-[3px]"
              style={{ backgroundColor: dark.primary }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="h-[58px] w-full overflow-hidden rounded-[8px] border p-1.5 flex gap-1.5"
      style={{
        backgroundColor: preview.bg,
        borderColor: preview.border,
      }}
    >
      {/* Mini sidebar */}
      <div
        className="w-5 shrink-0 rounded-[4px] border p-1 flex flex-col gap-1"
        style={{
          backgroundColor: preview.surface,
          borderColor: preview.border,
        }}
      >
        <div
          className="h-1.5 w-full rounded-full"
          style={{ backgroundColor: preview.primary }}
        />
        <div
          className="h-1 w-full rounded-full opacity-35"
          style={{ backgroundColor: preview.textSecondary }}
        />
        <div
          className="h-1 w-4/5 rounded-full opacity-35"
          style={{ backgroundColor: preview.textSecondary }}
        />
      </div>

      {/* Mini workspace card */}
      <div
        className="min-w-0 flex-1 rounded-[5px] border p-1.5 flex flex-col justify-between"
        style={{
          backgroundColor: preview.surface,
          borderColor: preview.border,
        }}
      >
        <div className="flex items-center justify-between gap-1">
          <div
            className="h-1.5 w-12 rounded-full"
            style={{ backgroundColor: preview.textPrimary }}
          />
          <div className="flex items-center gap-0.5">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: preview.success }}
            />
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: preview.warning }}
            />
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: preview.danger }}
            />
          </div>
        </div>

        <div
          className="h-1 w-4/5 rounded-full opacity-55"
          style={{ backgroundColor: preview.textSecondary }}
        />

        <div className="flex items-center justify-between gap-1.5">
          <div
            className="h-2.5 w-9 rounded-[3px]"
            style={{ backgroundColor: preview.primary }}
          />
          <div
            className="h-2.5 flex-1 rounded-[3px] border"
            style={{
              backgroundColor: preview.primarySoft,
              borderColor: preview.border,
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function ThemeSelector({
  themes,
  value,
  onChange,
  disabled = false,
  error,
}: ThemeSelectorProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (disabled) return;
    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % themes.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + themes.length) % themes.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = themes.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const targetTheme = themes[nextIndex];
      onChange(targetTheme.id);
      itemRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <div className="space-y-3 border-t border-border-subtle pt-4">
      <div>
        <div className="flex items-center gap-1.5">
          <Palette className="h-4 w-4 text-primary-text shrink-0" aria-hidden="true" />
          <span
            id={labelId}
            className="text-[13px] font-medium text-text-primary"
          >
            {t('theme.sectionLabel')}
          </span>
        </div>
        <p id={hintId} className="mt-1 text-[12px] text-text-secondary">
          {t('theme.sectionHint')}
        </p>
      </div>

      <div
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={error ? `${hintId} ${errorId}` : hintId}
        aria-invalid={Boolean(error)}
        className="grid grid-cols-1 gap-2.5 md:grid-cols-2"
      >
        {themes.map((themeDef, index) => {
          const isSelected = themeDef.id === value;
          const name = t(`theme.options.${themeDef.id}.name`);
          const description = t(`theme.options.${themeDef.id}.description`);
          const descId = `${labelId}-${themeDef.id}-desc`;

          return (
            <button
              key={themeDef.id}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-describedby={descId}
              tabIndex={isSelected ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(themeDef.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={`group relative flex flex-col gap-2.5 rounded-[12px] border p-3 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50 disabled:cursor-not-allowed ${
                isSelected
                  ? 'border-primary bg-primary-soft/55 ring-1 ring-primary/25'
                  : 'border-border bg-surface-subtle hover:border-border-strong hover:bg-surface-muted'
              }`}
            >
              <ThemeMiniaturePreview theme={themeDef} />

              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13.5px] font-semibold text-text-primary">
                      {name}
                    </span>
                    {themeDef.mode === 'system' && (
                      <Monitor
                        className="h-3.5 w-3.5 shrink-0 text-text-secondary"
                        aria-hidden="true"
                      />
                    )}
                    {themeDef.isHighContrast && (
                      <Contrast
                        className="h-3.5 w-3.5 shrink-0 text-text-secondary"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <p
                    id={descId}
                    className="mt-0.5 text-[12px] leading-snug text-text-secondary"
                  >
                    {description}
                  </p>
                </div>

                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isSelected
                      ? 'border-primary bg-primary text-primary-contrast'
                      : 'border-border-strong bg-surface text-transparent'
                  }`}
                >
                  <Check className="h-3 w-3" strokeWidth={2.75} />
                </span>
              </div>
            </button>
          );
        })}
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-[12px] font-medium text-danger-text">
          {error}
        </p>
      )}
    </div>
  );
}
