import { Fragment, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, ChevronUp, Minus } from 'lucide-react';
import type {
  SubscriptionPlan,
  SubscriptionPlanCode,
} from '../../types/cuadralo';

interface PlanComparisonTableProps {
  plans: SubscriptionPlan[];
  currentPlanCode?: SubscriptionPlanCode | null;
  locale: string;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}

type CellValue =
  | { kind: 'boolean'; included: boolean }
  | { kind: 'text'; text: string };

interface ComparisonRow {
  id: string;
  label: string;
  getValue: (plan: SubscriptionPlan) => CellValue;
}

interface ComparisonGroup {
  id: string;
  title: string;
  rows: ComparisonRow[];
}

export function PlanComparisonTable({
  plans,
  currentPlanCode,
  locale,
  defaultExpanded = false,
  expanded: controlledExpanded,
  onExpandedChange,
}: PlanComparisonTableProps) {
  const { t } = useTranslation();
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);

  const isExpanded =
    controlledExpanded !== undefined ? controlledExpanded : internalExpanded;

  const toggleExpanded = () => {
    const next = !isExpanded;
    if (controlledExpanded === undefined) {
      setInternalExpanded(next);
    }
    onExpandedChange?.(next);
  };

  const sortedPlans = useMemo(
    () => [...plans].sort((a, b) => a.sortOrder - b.sortOrder),
    [plans]
  );

  // All numbers and feature booleans come strictly from backend SubscriptionPlan[]
  const groups = useMemo<ComparisonGroup[]>(
    () => [
      {
        id: 'catalog',
        title: t('subscription.comparison.groups.catalog'),
        rows: [
          {
            id: 'products',
            label: t('subscription.comparison.rows.activeProducts'),
            getValue: (plan) => {
              const feat = plan.features.products;
              if (!feat) return { kind: 'boolean', included: false };
              if (feat.unlimited) {
                return { kind: 'text', text: t('subscription.unlimited') };
              }
              return {
                kind: 'text',
                text: (feat.limit ?? 0).toLocaleString(locale),
              };
            },
          },
          {
            id: 'inventory',
            label: t('subscription.comparison.rows.inventoryControl'),
            getValue: (plan) => ({
              kind: 'boolean',
              included: Boolean(plan.features.inventory?.enabled),
            }),
          },
          {
            id: 'bulk_import',
            label: t('subscription.comparison.rows.bulkImport'),
            getValue: (plan) => ({
              kind: 'boolean',
              included: Boolean(plan.features.bulk_import?.enabled),
            }),
          },
        ],
      },
      {
        id: 'team',
        title: t('subscription.comparison.groups.team'),
        rows: [
          {
            id: 'team_members',
            label: t('subscription.comparison.rows.includedUsers'),
            getValue: (plan) => {
              const feat = plan.features.team_members;
              if (!feat) return { kind: 'text', text: '1' };
              if (feat.unlimited) {
                return { kind: 'text', text: t('subscription.unlimited') };
              }
              return {
                kind: 'text',
                text: (feat.limit ?? 1).toLocaleString(locale),
              };
            },
          },
          {
            id: 'role_permissions',
            label: t('subscription.comparison.rows.rolePermissions'),
            getValue: (plan) => ({
              kind: 'boolean',
              included: Boolean(plan.features.team_members?.enabled),
            }),
          },
        ],
      },
      {
        id: 'ai',
        title: t('subscription.comparison.groups.ai'),
        rows: [
          {
            id: 'ai_queries',
            label: t('subscription.comparison.rows.monthlyAiQueries'),
            getValue: (plan) => {
              const feat = plan.features.ai_queries;
              if (!feat) return { kind: 'boolean', included: false };
              if (feat.unlimited) {
                return { kind: 'text', text: t('subscription.unlimited') };
              }
              return {
                kind: 'text',
                text: `${(feat.limit ?? 0).toLocaleString(locale)}${t('subscription.perMonthShort')}`,
              };
            },
          },
        ],
      },
      {
        id: 'operations',
        title: t('subscription.comparison.groups.operations'),
        rows: [
          {
            id: 'sales',
            label: t('subscription.comparison.rows.unlimitedSales'),
            getValue: (plan) => ({
              kind: 'boolean',
              included: Boolean(plan.features.sales?.enabled),
            }),
          },
          {
            id: 'expenses',
            label: t('subscription.comparison.rows.unlimitedExpenses'),
            getValue: (plan) => ({
              kind: 'boolean',
              included: Boolean(plan.features.expenses?.enabled),
            }),
          },
        ],
      },
      {
        id: 'reports',
        title: t('subscription.comparison.groups.reports'),
        rows: [
          {
            id: 'basic_reports',
            label: t('subscription.comparison.rows.basicReports'),
            getValue: (plan) => ({
              kind: 'boolean',
              included: Boolean(plan.features.basic_reports?.enabled),
            }),
          },
          {
            id: 'advanced_reports',
            label: t('subscription.comparison.rows.advancedReports'),
            getValue: (plan) => ({
              kind: 'boolean',
              included: Boolean(plan.features.advanced_reports?.enabled),
            }),
          },
          {
            id: 'advanced_export',
            label: t('subscription.comparison.rows.advancedExport'),
            getValue: (plan) => ({
              kind: 'boolean',
              included: Boolean(plan.features.advanced_export?.enabled),
            }),
          },
        ],
      },
      {
        id: 'support',
        title: t('subscription.comparison.groups.support'),
        rows: [
          {
            id: 'standard_support',
            label: t('subscription.comparison.rows.standardSupport'),
            getValue: () => ({ kind: 'boolean', included: true }),
          },
          {
            id: 'priority_support',
            label: t('subscription.comparison.rows.prioritySupport'),
            getValue: (plan) => ({
              kind: 'boolean',
              included: Boolean(plan.features.priority_support?.enabled),
            }),
          },
        ],
      },
    ],
    [locale, t]
  );

  if (sortedPlans.length === 0) return null;

  const renderCell = (val: CellValue) => {
    if (val.kind === 'text') {
      return (
        <span className="text-[13px] font-semibold text-text-primary tabular-nums">
          {val.text}
        </span>
      );
    }
    if (val.included) {
      return (
        <span className="inline-flex items-center justify-center text-success-text">
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">{t('subscription.comparison.included')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center justify-center text-text-subtle">
        <Minus className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="sr-only">{t('subscription.comparison.notIncluded')}</span>
      </span>
    );
  };

  return (
    <div className="rounded-[16px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
      <button
        type="button"
        onClick={toggleExpanded}
        aria-expanded={isExpanded}
        aria-controls="plan-comparison-content"
        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-app-bg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <div>
          <span className="text-[14px] font-semibold text-text-primary">
            {t('subscription.comparison.toggleTitle')}
          </span>
          <p className="text-[12px] text-text-secondary">
            {t('subscription.comparison.toggleSubtitle')}
          </p>
        </div>
        {isExpanded ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
        )}
      </button>

      {isExpanded && (
        <div
          id="plan-comparison-content"
          className="border-t border-border"
        >
          {/* Desktop crisp comparison table */}
          <div className="hidden md:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border bg-surface-subtle">
                  <th
                    scope="col"
                    className="w-[40%] px-5 py-3.5 text-[12px] font-semibold uppercase tracking-[0.04em] text-text-secondary"
                  >
                    {t('subscription.comparison.featureHeader')}
                  </th>
                  {sortedPlans.map((plan) => (
                    <th
                      key={plan.code}
                      scope="col"
                      className={`w-[20%] px-4 py-3.5 text-center text-[13px] font-semibold ${
                        plan.code === 'pro'
                          ? 'bg-primary-soft text-primary-text'
                          : 'text-text-primary'
                      }`}
                    >
                      <div className="inline-flex flex-col items-center gap-0.5">
                        <span>{plan.name}</span>
                        {currentPlanCode === plan.code && (
                          <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-primary-text">
                            {t('subscription.currentBadge')}
                          </span>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <Fragment key={group.id}>
                    <tr className="border-y border-border-subtle bg-app-bg">
                      <th
                        colSpan={sortedPlans.length + 1}
                        scope="colgroup"
                        className="px-5 py-2.5 text-[12px] font-semibold text-text-primary"
                      >
                        {group.title}
                      </th>
                    </tr>
                    {group.rows.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-[#F1F3F6] last:border-b-0"
                      >
                        <th
                          scope="row"
                          className="px-5 py-3 text-[13px] font-medium text-text-primary"
                        >
                          {row.label}
                        </th>
                        {sortedPlans.map((plan) => (
                          <td
                            key={plan.code}
                            className={`px-4 py-3 text-center ${
                              plan.code === 'pro' ? 'bg-primary-soft/55' : ''
                            }`}
                          >
                            {renderCell(row.getValue(plan))}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile overflow-free comparison view (320px+ friendly) */}
          <div className="divide-y divide-border-subtle md:hidden">
            {groups.map((group) => (
              <div key={group.id} className="p-4 space-y-3">
                <h4 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-text-secondary">
                  {group.title}
                </h4>
                <div className="space-y-3">
                  {group.rows.map((row) => (
                    <div
                      key={row.id}
                      className="rounded-[10px] border border-border-subtle bg-surface-subtle p-3 space-y-2"
                    >
                      <p className="text-[13px] font-medium text-text-primary">
                        {row.label}
                      </p>
                      <div className="grid grid-cols-3 gap-2 border-t border-border-subtle pt-2">
                        {sortedPlans.map((plan) => (
                          <div
                            key={plan.code}
                            className="flex flex-col items-center gap-1 text-center"
                          >
                            <span
                              className={`text-[11px] font-semibold ${
                                plan.code === 'pro'
                                  ? 'text-primary-text'
                                  : 'text-text-secondary'
                              }`}
                            >
                              {plan.name}
                            </span>
                            {renderCell(row.getValue(plan))}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
