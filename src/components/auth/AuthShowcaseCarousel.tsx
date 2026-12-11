import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Package,
  Pause,
  Play,
  Receipt,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CuadraloLogoMark } from '../ui';
import { formatCurrency, formatCurrencyCompact } from '../../utils/format';

interface LocalizedShowcaseScene {
  badge: string;
  title: string;
  subtitle: string;
  metricLabel: string;
  metricDelta: string;
  secondaryLabel: string;
  items: Array<{ title: string; detail: string }>;
}

const SCENE_IDS = ['ventas', 'inventario', 'finanzas', 'ia'] as const;
type SceneId = (typeof SCENE_IDS)[number];

const AUTO_ADVANCE_MS = 6000;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

function SceneSalesPreview({ scene }: { scene: LocalizedShowcaseScene }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3.5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.15fr_0.85fr]">
        <div className="rounded-[14px] border border-[#E2E8F0] bg-[#F8FAFC] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#475569]">
              {scene.metricLabel}
            </span>
            <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#15803D] tabular-nums">
              <TrendingUp className="h-3 w-3" aria-hidden="true" />
              +18.4%
            </span>
          </div>
          <p className="mt-2 text-[26px] font-semibold tracking-[-0.025em] text-[#0F172A] tabular-nums">
            {formatCurrency(28450)}
          </p>
          <p className="mt-1 text-[12px] text-[#475569] tabular-nums">
            {scene.metricDelta} · {scene.secondaryLabel} {formatCurrencyCompact(1185.42)}
          </p>
        </div>

        <div className="rounded-[14px] border border-[#BFDBFE] bg-[#F0F7FF] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#1D64D8]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#2F80ED]" aria-hidden="true" />
              {t('pos.successBadge')}
            </span>
            <span className="text-[11px] font-medium text-[#475569] tabular-nums">
              14:28
            </span>
          </div>
          <div className="mt-3">
            <p className="text-[19px] font-semibold text-[#0F172A] tabular-nums">
              {formatCurrency(1850)}
            </p>
            <p className="mt-0.5 text-[12px] text-[#334155]">
              {scene.items[0]?.title}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-[14px] border border-[#E2E8F0] bg-[#F8FAFC] p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[12px] font-semibold text-[#0F172A]">
            {t('reports.evolutionTitle')}
          </span>
          <span className="text-[11px] font-medium text-[#475569] tabular-nums">
            {t('dashboard.period7d')}
          </span>
        </div>
        <svg
          viewBox="0 0 360 96"
          className="h-[88px] w-full overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="cuadraloShowcaseAreaLight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2F80ED" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#2F80ED" stopOpacity="0" />
            </linearGradient>
          </defs>
          <line x1="0" y1="24" x2="360" y2="24" stroke="#E2E8F0" strokeDasharray="3 4" />
          <line x1="0" y1="56" x2="360" y2="56" stroke="#E2E8F0" strokeDasharray="3 4" />
          <path
            d="M0 74 C40 68, 70 52, 110 56 C150 60, 175 34, 215 38 C255 42, 290 18, 360 12 L360 92 L0 92 Z"
            fill="url(#cuadraloShowcaseAreaLight)"
          />
          <path
            d="M0 74 C40 68, 70 52, 110 56 C150 60, 175 34, 215 38 C255 42, 290 18, 360 12"
            fill="none"
            stroke="#2F80ED"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="215" cy="38" r="3.5" fill="#FFFFFF" stroke="#2F80ED" strokeWidth="2" />
          <circle cx="360" cy="12" r="4.5" fill="#2F80ED" stroke="#FFFFFF" strokeWidth="2" />
        </svg>
      </div>
    </div>
  );
}

function SceneInventoryPreview({ scene }: { scene: LocalizedShowcaseScene }) {
  const { t } = useTranslation();
  const rows = [
    {
      name: scene.items[0]?.title || 'Café Molido 500g',
      detail: scene.items[0]?.detail || '',
      status: t('dashboard.inventoryLow'),
      tone: 'text-[#B45309]',
    },
    {
      name: scene.items[1]?.title || 'Aceite Vegetal 1L',
      detail: scene.items[1]?.detail || '',
      status: t('pos.outOfStock'),
      tone: 'text-[#B91C1C]',
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[#F59E0B]/40 bg-[#FFFBEB] px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 text-[12px] font-medium text-[#92400E]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
          <span>{t('dashboard.inventoryAttentionNeeded')}</span>
        </div>
        <span className="text-[11px] font-semibold text-[#92400E] shrink-0">
          {scene.metricDelta}
        </span>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-[#E2E8F0] bg-[#F8FAFC] divide-y divide-[#E2E8F0]">
        {rows.map((item) => (
          <div
            key={item.name}
            className="flex items-center justify-between gap-3 px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[#E2E8F0] bg-[#FFFFFF] text-[#334155]">
                <Package className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-[#0F172A]">
                  {item.name}
                </p>
                <p className="text-[11.5px] text-[#475569] tabular-nums">
                  {item.detail}
                </p>
              </div>
            </div>
            <span className={`shrink-0 text-[11.5px] font-semibold ${item.tone}`}>
              {item.status}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between rounded-[12px] border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-[12px]">
        <span className="text-[#334155]">{scene.metricLabel}</span>
        <span className="font-semibold text-[#15803D] tabular-nums">
          +24 {t('common.units')}
        </span>
      </div>
    </div>
  );
}

function SceneFinancePreview({ scene }: { scene: LocalizedShowcaseScene }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3.5">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-[14px] border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
          <div className="flex items-center justify-between text-[12px] font-medium text-[#475569]">
            <span>{t('dashboard.kpiRevenue')}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 text-[20px] font-semibold text-[#0F172A] tabular-nums">
            {formatCurrencyCompact(142800)}
          </p>
        </div>

        <div className="rounded-[14px] border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
          <div className="flex items-center justify-between text-[12px] font-medium text-[#475569]">
            <span>{scene.secondaryLabel}</span>
            <ArrowDownRight className="h-3.5 w-3.5 text-[#B91C1C]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 text-[20px] font-semibold text-[#0F172A] tabular-nums">
            {formatCurrencyCompact(48300)}
          </p>
        </div>
      </div>

      <div className="rounded-[14px] border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[12px] font-medium text-[#475569]">
              {scene.metricLabel}
            </p>
            <p className="mt-0.5 text-[22px] font-semibold text-[#15803D] tabular-nums">
              {formatCurrency(94500)}
            </p>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#DCFCE7] text-[#15803D]">
            <BarChart3 className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0] flex">
            <div className="h-full w-[46%] bg-[#2F80ED]" />
            <div className="h-full w-[34%] bg-[#60A5FA]" />
            <div className="h-full w-[20%] bg-[#BFDBFE]" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[#334155] tabular-nums">
            <span>{t('pos.methods.Efectivo')} 46%</span>
            <span>{t('pos.methods.Tarjeta')} 34%</span>
            <span>{t('pos.methods.Transferencia')} 20%</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function SceneAIPreview({ scene }: { scene: LocalizedShowcaseScene }) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-[14px] rounded-br-[4px] bg-[#2F80ED] px-3.5 py-2.5 text-[13px] font-medium text-[#FFFFFF] shadow-[0_6px_16px_-6px_rgba(47,128,237,0.45)]">
          {scene.items[0]?.title}
        </div>
      </div>

      <div className="rounded-[14px] border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
        <div className="flex items-center gap-2 text-[12px] font-semibold text-[#1D64D8]">
          <Bot className="h-4 w-4 text-[#2F80ED]" aria-hidden="true" />
          <span>{scene.metricLabel}</span>
        </div>
        <p className="text-[13px] leading-relaxed text-[#1E293B]">
          {scene.items[0]?.detail}
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-[11px] border border-[#E2E8F0] bg-[#FFFFFF] p-3">
            <p className="text-[11px] font-medium text-[#475569]">
              {scene.metricDelta}
            </p>
            <p className="mt-0.5 text-[12px] font-semibold text-[#0F172A]">
              {scene.items[1]?.title}
            </p>
          </div>
          <div className="rounded-[11px] border border-[#E2E8F0] bg-[#FFFFFF] p-3">
            <p className="text-[11px] font-medium text-[#475569]">
              {scene.secondaryLabel}
            </p>
            <p className="mt-0.5 text-[12px] font-semibold text-[#0F172A]">
              {scene.items[1]?.detail}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AuthShowcaseCarousel({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const prefersReducedMotion = usePrefersReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const scenes = t('auth.showcase', {
    returnObjects: true,
  }) as LocalizedShowcaseScene[];
  const safeScenes = Array.isArray(scenes) && scenes.length >= 4 ? scenes : [];

  useEffect(() => {
    if (prefersReducedMotion || isPaused || safeScenes.length === 0) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % safeScenes.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [prefersReducedMotion, isPaused, safeScenes.length]);

  const currentScene = safeScenes[activeIndex] ?? safeScenes[0];
  const currentId: SceneId = SCENE_IDS[activeIndex] ?? 'ventas';

  function goToPrev() {
    if (safeScenes.length === 0) return;
    setActiveIndex((prev) => (prev - 1 + safeScenes.length) % safeScenes.length);
  }

  function goToNext() {
    if (safeScenes.length === 0) return;
    setActiveIndex((prev) => (prev + 1) % safeScenes.length);
  }

  if (!currentScene) return null;

  return (
    <div className="flex flex-col justify-between gap-7">
      {!compact && (
        <div className="space-y-5">
          <div className="inline-flex items-center gap-3">
            <CuadraloLogoMark className="h-12 w-12 lg:h-[50px] lg:w-[50px]" />
            <span className="text-[26px] font-semibold leading-none tracking-[-0.025em] text-[#0F172A] whitespace-nowrap">
              Cuadralo
            </span>
          </div>

          <div className="space-y-3">
            <h1 className="text-[36px] xl:text-[42px] font-semibold leading-[1.09] tracking-[-0.032em] text-[#0F172A] [text-wrap:balance]">
              {t('auth.heroTitleLine1')}
              <br />
              <span className="text-[#1D64D8]">{t('auth.heroTitleLine2')}</span>
            </h1>
            <p className="max-w-[460px] text-[15.5px] leading-[1.6] text-[#334155]">
              {t('auth.heroSubtitle')}
            </p>
          </div>
        </div>
      )}

      {/* Light showcase card matching Cuadralo's fixed light palette with brand-blue accents */}
      <div
        data-auth-showcase-card="fixed-light"
        className="rounded-[22px] border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_20px_48px_-20px_rgba(15,23,42,0.10)]"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1D64D8] whitespace-nowrap">
                {currentId === 'ventas' && (
                  <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#2F80ED]" aria-hidden="true" />
                )}
                {currentId === 'inventario' && (
                  <Package className="h-3.5 w-3.5 shrink-0 text-[#2F80ED]" aria-hidden="true" />
                )}
                {currentId === 'finanzas' && (
                  <Receipt className="h-3.5 w-3.5 shrink-0 text-[#2F80ED]" aria-hidden="true" />
                )}
                {currentId === 'ia' && (
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#2F80ED]" aria-hidden="true" />
                )}
                <span>{currentScene.badge}</span>
              </span>
              <span className="hidden sm:inline text-[#CBD5E1]" aria-hidden="true">
                ·
              </span>
              <span className="font-medium text-[#475569] tabular-nums whitespace-nowrap">
                {t('auth.slideCounter', {
                  current: activeIndex + 1,
                  total: safeScenes.length,
                })}
              </span>
            </div>
            <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[#0F172A]">
              {currentScene.title}
            </h2>
            <p className="text-[13px] leading-relaxed text-[#475569]">
              {currentScene.subtitle}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!prefersReducedMotion && (
              <button
                type="button"
                onClick={() => setIsPaused((prev) => !prev)}
                aria-label={isPaused ? 'Play' : 'Pause'}
                className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-[#CBD5E1] bg-[#FFFFFF] text-[#334155] hover:border-[#2F80ED]/50 hover:bg-[#EFF6FF] hover:text-[#1D64D8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] transition-colors cursor-pointer"
              >
                {isPaused ? (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={goToPrev}
              aria-label={t('auth.prevSlide')}
              className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-[#CBD5E1] bg-[#FFFFFF] text-[#334155] hover:border-[#2F80ED]/50 hover:bg-[#EFF6FF] hover:text-[#1D64D8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={goToNext}
              aria-label={t('auth.nextSlide')}
              className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-[#CBD5E1] bg-[#FFFFFF] text-[#334155] hover:border-[#2F80ED]/50 hover:bg-[#EFF6FF] hover:text-[#1D64D8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] transition-colors cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="min-h-[236px] transition-opacity duration-300">
          {currentId === 'ventas' && <SceneSalesPreview scene={currentScene} />}
          {currentId === 'inventario' && <SceneInventoryPreview scene={currentScene} />}
          {currentId === 'finanzas' && <SceneFinancePreview scene={currentScene} />}
          {currentId === 'ia' && <SceneAIPreview scene={currentScene} />}
        </div>

        <div className="mt-5 grid grid-cols-4 gap-2 border-t border-[#E2E8F0] pt-4">
          {safeScenes.map((scene, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={SCENE_IDS[idx] ?? idx}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={scene.badge}
                aria-current={isActive ? 'true' : undefined}
                className={`group flex flex-col gap-1.5 rounded-[8px] px-1.5 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] cursor-pointer ${
                  isActive
                    ? 'text-[#1D64D8] font-semibold'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <div className="h-1 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isActive ? 'w-full bg-[#2F80ED]' : 'w-0 bg-[#94A3B8]'
                    }`}
                  />
                </div>
                <span className="hidden sm:block truncate text-[11px] font-medium">
                  {scene.badge}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
