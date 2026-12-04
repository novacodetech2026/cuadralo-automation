export function clampOnboardingStep(step: number | undefined | null): number {
  if (typeof step !== 'number' || Number.isNaN(step)) return 1;
  return Math.min(5, Math.max(1, Math.trunc(step)));
}

export interface OnboardingHydrationTracker {
  hydratedUserId: string | null;
}

/**
 * Resolves whether onboarding state should hydrate the active step.
 * Hydrates at most once per authenticated user session so manual back/forward
 * navigation is never overwritten by subsequent profile state updates.
 */
export function resolveHydratedOnboardingStep(
  tracker: OnboardingHydrationTracker,
  userId: string | null | undefined,
  savedStep: number | undefined | null
): number | null {
  if (!userId) {
    tracker.hydratedUserId = null;
    return null;
  }

  if (tracker.hydratedUserId === userId) {
    return null;
  }

  if (typeof savedStep !== 'number') {
    return null;
  }

  tracker.hydratedUserId = userId;
  return clampOnboardingStep(savedStep);
}
