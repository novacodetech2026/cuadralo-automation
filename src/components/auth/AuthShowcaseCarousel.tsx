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
        <div className="rounded-[14px] border border-[#E6EAF2] bg-[#F8FAFC] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#64748B]">
              {scene.metricLabel}
            </span>
            <span className="inline-flex items-center gap-1 rounded-[7px] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#117A50] tabular-nums">
              <TrendingUp className="h-3 w-3" aria-hidden="true" />
              +18.4%
            </span>
          </div>
          <p className="mt-2 text-[26px] font-semibold tracking-[-0.025em] text-[#17191C] tabular-nums">
            {formatCurrency(28450)}
          </p>
          <p className="mt-1 text-[12px] text-[#64748B] tabular-nums">
            {scene.metricDelta} · {scene.secondaryLabel} {formatCurrencyCompact(1185.42)}
          </p>
        </div>

        <div className="rounded-[14px] border border-[#CFE2FF] bg-[#EAF3FF]/75 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#1D64D8]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#2F80ED]" aria-hidden="true" />
              {t('pos.successBadge')}
            </span>
            <span className="text-[11px] font-medium text-[#64748B] tabular-nums">
              14:28
            </span>
          </div>
          <div className="mt-3">
            <p className="text-[19px] font-semibold text-[#17191C] tabular-nums">
              {formatCurrency(1850)}
            </p>
            <p className="mt-0.5 text-[12px] text-[#475569]">
              {scene.items[0]?.title}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-[14px] border border-[#E6EAF2] bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[12px] font-semibold text-[#17191C]">
            {t('reports.evolutionTitle')}
          </span>
          <span className="text-[11px] font-medium text-[#64748B] tabular-nums">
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
              <stop offset="0%" stopColor="#2F80ED" stopOpacity="0.18" />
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
      tone: 'bg-[#FFFBEB] text-[#B45309]',
    },
    {
      name: scene.items[1]?.title || 'Aceite Vegetal 1L',
      detail: scene.items[1]?.detail || '',
      status: t('pos.outOfStock'),
      tone: 'bg-[#FEF2F2] text-[#B42328]',
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[#F59E0B]/25 bg-[#FFFBEB] px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 text-[12px] font-medium text-[#92400E]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
          <span>{t('dashboard.inventoryAttentionNeeded')}</span>
        </div>
        <span className="text-[11px] font-semibold text-[#B45309] shrink-0">
          {scene.metricDelta}
        </span>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-[#E6EAF2] bg-white divide-y divide-[#EFF2F6]">
        {rows.map((item) => (
          <div
            key={item.name}
            className="flex items-center justify-between gap-3 px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[#E6EAF2] bg-[#F8FAFC] text-[#475569]">
                <Package className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-[#17191C]">
                  {item.name}
                </p>
                <p className="text-[11px] text-[#64748B] tabular-nums">
                  {item.detail}
                </p>
              </div>
            </div>
            <span
              className={`shrink-0 rounded-[7px] px-2.5 py-1 text-[11px] font-semibold ${item.tone}`}
            >
              {item.status}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between rounded-[12px] border border-[#E6EAF2] bg-[#F8FAFC] px-3.5 py-2.5 text-[12px]">
        <span className="text-[#475569]">{scene.metricLabel}</span>
        <span className="font-semibold text-[#117A50] tabular-nums">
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
        <div className="rounded-[14px] border border-[#E6EAF2] bg-[#F8FAFC] p-3.5">
          <div className="flex items-center justify-between text-[12px] font-medium text-[#64748B]">
            <span>{t('dashboard.kpiRevenue')}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[#16A36A]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 text-[20px] font-semibold text-[#17191C] tabular-nums">
            {formatCurrencyCompact(142800)}
          </p>
        </div>

        <div className="rounded-[14px] border border-[#E6EAF2] bg-[#F8FAFC] p-3.5">
          <div className="flex items-center justify-between text-[12px] font-medium text-[#64748B]">
            <span>{scene.secondaryLabel}</span>
            <ArrowDownRight className="h-3.5 w-3.5 text-[#E5484D]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 text-[20px] font-semibold text-[#17191C] tabular-nums">
            {formatCurrencyCompact(48300)}
          </p>
        </div>
      </div>

      <div className="rounded-[14px] border border-[#CFE2FF] bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[12px] font-medium text-[#64748B]">
              {scene.metricLabel}
            </p>
            <p className="mt-0.5 text-[22px] font-semibold text-[#117A50] tabular-nums">
              {formatCurrency(94500)}
            </p>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#ECFDF5] text-[#16A36A]">
            <BarChart3 className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF2F7] flex">
            <div className="h-full bg-[#2F80ED]" style={{ width: '46%' }} />
            <div className="h-full bg-[#60A5FA]" style={{ width: '34%' }} />
            <div className="h-full bg-[#BFDBFE]" style={{ width: '20%' }} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[#64748B] tabular-nums">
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
        <div className="max-w-[85%] rounded-[14px] rounded-br-[4px] bg-[#2F80ED] px-3.5 py-2.5 text-[13px] font-medium text-white shadow-[0_6px_18px_-6px_rgba(47,128,237,0.45)]">
          {scene.items[0]?.title}
        </div>
      </div>

      <div className="rounded-[14px] border border-[#E6EAF2] bg-[#F8FAFC] p-4 space-y-3">
        <div className="flex items-center gap-2 text-[12px] font-semibold text-[#1D64D8]">
          <Bot className="h-4 w-4 text-[#2F80ED]" aria-hidden="true" />
          <span>{scene.metricLabel}</span>
        </div>
        <p className="text-[13px] leading-relaxed text-[#334155]">
          {scene.items[0]?.detail}
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-[11px] border border-[#E6EAF2] bg-white p-3">
            <p className="text-[11px] font-medium text-[#64748B]">
              {scene.metricDelta}
            </p>
            <p className="mt-0.5 text-[12px] font-semibold text-[#17191C]">
              {scene.items[1]?.title}
            </p>
          </div>
          <div className="rounded-[11px] border border-[#E6EAF2] bg-white p-3">
            <p className="text-[11px] font-medium text-[#64748B]">
              {scene.secondaryLabel}
            </p>
            <p className="mt-0.5 text-[12px] font-semibold text-[#17191C]">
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
    <div className="flex flex-col justify-between gap-8">
      {!compact && (
        <div className="space-y-6">
          <div className="inline-flex items-center gap-3.5">
            <CuadraloLogoMark className="h-12 w-12 lg:h-[52px] lg:w-[52px]" />
            <span className="text-[26px] font-semibold leading-none tracking-[-0.025em] text-[#17191C]">
              Cuadralo
            </span>
          </div>

          <div className="space-y-3">
            <h1 className="text-[38px] xl:text-[44px] font-semibold leading-[1.08] tracking-[-0.032em] text-[#17191C]">
              {t('auth.heroTitleLine1')}
              <br />
              <span className="text-[#2F80ED]">{t('auth.heroTitleLine2')}</span>
            </h1>
            <p className="max-w-[460px] text-[15px] leading-relaxed text-[#526075]">
              {t('auth.heroSubtitle')}
            </p>
          </div>
        </div>
      )}

      <div className="rounded-[22px] border border-[#E4E9F1] bg-white/95 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_20px_48px_-20px_rgba(15,23,42,0.10)] backdrop-blur-sm">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2F80ED]/20 bg-[#EAF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D64D8]">
                {currentId === 'ventas' && (
                  <TrendingUp className="h-3 w-3 text-[#2F80ED]" aria-hidden="true" />
                )}
                {currentId === 'inventario' && (
                  <Package className="h-3 w-3 text-[#2F80ED]" aria-hidden="true" />
                )}
                {currentId === 'finanzas' && (
                  <Receipt className="h-3 w-3 text-[#2F80ED]" aria-hidden="true" />
                )}
                {currentId === 'ia' && (
                  <Sparkles className="h-3 w-3 text-[#2F80ED]" aria-hidden="true" />
                )}
                <span>{currentScene.badge}</span>
              </span>
              <span className="text-[11px] font-medium text-[#64748B] tabular-nums">
                {t('auth.slideCounter', {
                  current: activeIndex + 1,
                  total: safeScenes.length,
                })}
              </span>
            </div>
            <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[#17191C]">
              {currentScene.title}
            </h2>
            <p className="text-[13px] leading-relaxed text-[#526075]">
              {currentScene.subtitle}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!prefersReducedMotion && (
              <button
                type="button"
                onClick={() => setIsPaused((prev) => !prev)}
                aria-label={isPaused ? 'Play' : 'Pause'}
                className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-[#E4E9F1] bg-[#F8FAFC] text-[#475569] hover:bg-[#EFF3F8] hover:text-[#17191C] transition-colors cursor-pointer"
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
              className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-[#E4E9F1] bg-[#F8FAFC] text-[#475569] hover:bg-[#EFF3F8] hover:text-[#17191C] transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={goToNext}
              aria-label={t('auth.nextSlide')}
              className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-[#E4E9F1] bg-[#F8FAFC] text-[#475569] hover:bg-[#EFF3F8] hover:text-[#17191C] transition-colors cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="min-h-[234px] transition-opacity duration-300">
          {currentId === 'ventas' && <SceneSalesPreview scene={currentScene} />}
          {currentId === 'inventario' && <SceneInventoryPreview scene={currentScene} />}
          {currentId === 'finanzas' && <SceneFinancePreview scene={currentScene} />}
          {currentId === 'ia' && <SceneAIPreview scene={currentScene} />}
        </div>

        <div className="mt-5 grid grid-cols-4 gap-2 pt-4 border-t border-[#EFF2F6]">
          {safeScenes.map((scene, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={SCENE_IDS[idx] ?? idx}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={scene.badge}
                aria-current={isActive ? 'true' : undefined}
                className={`group flex flex-col gap-1.5 rounded-[8px] px-1.5 py-1 text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#17191C] font-semibold'
                    : 'text-[#64748B] hover:text-[#17191C]'
                }`}
              >
                <div className="h-1 w-full overflow-hidden rounded-full bg-[#E9EEF5]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isActive ? 'w-full bg-[#2F80ED]' : 'w-0 bg-[#94A3B8]'
                    }`}
                  />
                </div>
                <span className="truncate text-[11px] font-medium">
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
