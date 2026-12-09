import { i18n } from '../i18n';
import { requireSupabase } from '../lib/supabaseClient';
import { translateSupabaseError } from '../services/supabaseErrors';
import { isValidBusinessEntitlements } from '../utils/subscriptionEntitlements';
import { isMissingSchemaObjectError } from './businessRepository';
import type {
  BusinessEntitlements,
  PlanDowngradePreview,
  SubscriptionBillingInterval,
  SubscriptionFeatureKey,
  SubscriptionPlan,
  SubscriptionPlanCode,
} from '../types/cuadralo';

export const subscriptionRepository = {
  async getSubscriptionPlans(): Promise<SubscriptionPlan[]> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_subscription_plans');

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return [];
      }
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    return Array.isArray(data) ? (data as SubscriptionPlan[]) : [];
  },

  async getBusinessEntitlements(businessId: string): Promise<BusinessEntitlements | null> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_business_entitlements', {
      p_business_id: businessId,
    });

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return null;
      }
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    return isValidBusinessEntitlements(data) ? data : null;
  },

  async startBusinessTrial(params: {
    businessId: string;
    planCode: SubscriptionPlanCode;
    billingInterval?: SubscriptionBillingInterval;
    idempotencyKey?: string;
  }): Promise<BusinessEntitlements> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('start_business_trial', {
      p_business_id: params.businessId,
      p_plan_code: params.planCode,
      p_billing_interval: params.billingInterval ?? 'monthly',
      p_idempotency_key: params.idempotencyKey ?? null,
    });

    if (error || !data) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    return data as BusinessEntitlements;
  },

  async changeTrialPlan(params: {
    businessId: string;
    planCode: SubscriptionPlanCode;
    billingInterval?: SubscriptionBillingInterval;
  }): Promise<BusinessEntitlements> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('change_trial_plan', {
      p_business_id: params.businessId,
      p_plan_code: params.planCode,
      p_billing_interval: params.billingInterval ?? null,
    });

    if (error || !data) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    return data as BusinessEntitlements;
  },

  async checkFeatureAccess(
    businessId: string,
    featureKey: SubscriptionFeatureKey
  ): Promise<{ allowed: boolean; reason: string; planCode?: string }> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('check_feature_access', {
      p_business_id: businessId,
      p_feature_key: featureKey,
    });

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return { allowed: true, reason: 'PRE_MIGRATION' };
      }
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    return (data as { allowed: boolean; reason: string; planCode?: string }) ?? {
      allowed: false,
      reason: 'UNKNOWN',
    };
  },

  async checkPlanLimit(
    businessId: string,
    featureKey: 'products' | 'team_members' | 'ai_queries',
    increment = 1
  ): Promise<{
    allowed: boolean;
    unlimited: boolean;
    used: number;
    limit: number | null;
    remaining: number | null;
    reason: string;
  }> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('check_plan_limit', {
      p_business_id: businessId,
      p_feature_key: featureKey,
      p_increment: increment,
    });

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return { allowed: true, unlimited: true, used: 0, limit: null, remaining: null, reason: 'PRE_MIGRATION' };
      }
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    return data as {
      allowed: boolean;
      unlimited: boolean;
      used: number;
      limit: number | null;
      remaining: number | null;
      reason: string;
    };
  },

  async getDowngradePreview(
    businessId: string,
    targetPlanCode: SubscriptionPlanCode
  ): Promise<PlanDowngradePreview | null> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('plan_downgrade_preview', {
      p_business_id: businessId,
      p_target_plan_code: targetPlanCode,
    });

    if (error) {
      if (isMissingSchemaObjectError(error)) return null;
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    return (data as PlanDowngradePreview | null) ?? null;
  },

  async syncTrialNotifications(
    businessId: string
  ): Promise<{ emitted: string; notificationId: string | null }> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('sync_trial_notifications', {
      p_business_id: businessId,
    });
    if (error) {
      if (!isMissingSchemaObjectError(error)) {
        console.warn('[Cuadralo subscription] trial notification sync skipped');
      }
      return { emitted: 'none', notificationId: null };
    }
    const parsed = (data as { emitted?: string; notificationId?: string | null } | null) ?? {};
    return {
      emitted: parsed.emitted ?? 'none',
      notificationId: parsed.notificationId ?? null,
    };
  },
};
