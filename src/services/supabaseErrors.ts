import { i18n } from '../i18n';

interface ExtractedSupabaseError {
  message: string;
  code: string;
  status: number | null;
}

function extractErrorDetails(error: unknown): ExtractedSupabaseError {
  if (!error) {
    return { message: '', code: '', status: null };
  }
  if (typeof error === 'string') {
    return { message: error, code: '', status: null };
  }
  if (typeof error === 'object') {
    const obj = error as {
      message?: unknown;
      msg?: unknown;
      code?: unknown;
      error_code?: unknown;
      status?: unknown;
    };
    const message =
      typeof obj.message === 'string'
        ? obj.message
        : typeof obj.msg === 'string'
          ? obj.msg
          : '';
    const code =
      typeof obj.code === 'string'
        ? obj.code
        : typeof obj.error_code === 'string'
          ? obj.error_code
          : '';
    const status = typeof obj.status === 'number' ? obj.status : null;
    return { message, code, status };
  }
  return { message: '', code: '', status: null };
}

export function isOfflineOrNetworkError(error: unknown): boolean {
  const { message } = extractErrorDetails(error);
  const msg = message.toLowerCase();
  return (
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed')
  );
}

export function translateSupabaseError(
  error: unknown,
  fallbackMessage: string
): string {
  if (isOfflineOrNetworkError(error)) {
    return i18n.t('errors.offline');
  }

  const { message: msg, code, status } = extractErrorDetails(error);
  const lower = msg.toLowerCase();
  const lowerCode = code.toLowerCase();

  if (msg.startsWith('OUT_OF_STOCK:')) {
    const name = msg.slice('OUT_OF_STOCK:'.length).trim();
    return i18n.t('errors.outOfStock', { name });
  }

  if (msg.startsWith('INSUFFICIENT_STOCK:')) {
    const [, name = 'Product', stock = '0'] = msg.split(':');
    return i18n.t('errors.insufficientStock', { name, stock });
  }

  if (msg.startsWith('NEGATIVE_STOCK_NOT_ALLOWED:')) {
    const [, current = '0', requested = '0'] = msg.split(':');
    return i18n.t('errors.negativeStock', { current, requested });
  }

  if (msg.startsWith('PRODUCT_NOT_FOUND:')) {
    return i18n.t('errors.productNotFound');
  }

  if (msg.startsWith('PRODUCT_ARCHIVED:')) {
    const name = msg.slice('PRODUCT_ARCHIVED:'.length).trim();
    return i18n.t('inventory.deleteProduct.errors.productArchived', { name });
  }

  if (msg.includes('TRIAL_EXPIRED') || msg.includes('SUBSCRIPTION_READ_ONLY')) {
    return i18n.t('subscription.expiredReadOnlyMessage');
  }

  if (msg.includes('PRODUCT_LIMIT_EXCEEDED')) {
    const [, remaining = '0', requested = '1', limit = ''] = msg.split(':');
    return Number(requested) > 1
      ? i18n.t('subscription.errors.productLimitBatchExceeded', {
          remaining,
          requested,
          limit,
        })
      : i18n.t('subscription.errors.productLimitExceeded', { limit });
  }

  if (msg.includes('TEAM_MEMBER_LIMIT_EXCEEDED')) {
    const [, , , limit = ''] = msg.split(':');
    return i18n.t('subscription.errors.teamMemberLimitExceeded', { limit });
  }

  if (msg.includes('AI_QUOTA_EXCEEDED')) {
    return i18n.t('subscription.errors.aiQuotaExceeded');
  }

  if (msg.includes('FEATURE_NOT_IN_PLAN')) {
    return i18n.t('subscription.errors.featureNotInPlan');
  }

  if (msg.includes('TRIAL_ALREADY_USED')) {
    return i18n.t('subscription.errors.trialAlreadyUsed');
  }

  if (msg.includes('OWNER_TRIAL_LIMIT_REACHED')) {
    return i18n.t('subscription.errors.ownerTrialLimitReached');
  }

  if (msg.includes('TRIAL_NOT_ACTIVE')) {
    return i18n.t('subscription.errors.trialNotActive');
  }

  if (msg.includes('FORBIDDEN_OWNER_ONLY')) {
    return i18n.t('inventory.deleteProduct.errors.ownerOnly');
  }

  if (msg.includes('INVALID_PIN_FORMAT')) {
    return i18n.t('inventory.deleteProduct.errors.invalidPinFormat');
  }

  if (msg.includes('PIN_NOT_CONFIGURED')) {
    return i18n.t('inventory.deleteProduct.errors.pinNotConfigured');
  }

  if (msg.includes('PIN_LOCKED')) {
    return i18n.t('inventory.deleteProduct.errors.pinLockedGeneric');
  }

  if (msg.includes('INVALID_PIN')) {
    return i18n.t('inventory.deleteProduct.errors.invalidPinGeneric');
  }

  if (msg.includes('IDEMPOTENCY_CONFLICT') || msg.includes('LEGACY_IDEMPOTENCY_REVIEW_REQUIRED')) {
    const messages: Record<string,string> = {"es":"La clave corresponde a una venta anterior. Revisa el historial antes de volver a cobrar.","en":"This key belongs to a previous sale. Check sales history before charging again.","pt":"Esta chave pertence a uma venda anterior. Consulte o histórico antes de cobrar novamente.","fr":"Cette clé correspond à une vente précédente. Consultez l’historique avant de facturer à nouveau.","it":"Questa chiave appartiene a una vendita precedente. Controlla lo storico prima di addebitare di nuovo.","de":"Dieser Schlüssel gehört zu einem früheren Verkauf. Prüfen Sie den Verlauf vor einer erneuten Buchung.","nl":"Deze sleutel hoort bij een eerdere verkoop. Controleer de verkoopgeschiedenis voordat u opnieuw afrekent.","ht":"Kle sa a se pou yon vant anvan. Tcheke istorik vant yo anvan ou fè kliyan an peye ankò."};
    return messages[(i18n.resolvedLanguage ?? i18n.language ?? 'es').split('-')[0]] ?? messages.en;
  }

  if (msg.includes('EMPTY_CART')) {
    return i18n.t('errors.emptyCart');
  }

  if (msg.includes('INVALID_QUANTITY_PRECISION')) {
    return i18n.t('errors.invalidQuantityPrecision');
  }

  if (msg.includes('INVALID_QUANTITY')) {
    return i18n.t('errors.invalidQuantity');
  }

  if (msg.includes('INVALID_PRICE')) {
    return i18n.t('errors.invalidPrice');
  }

  if (msg.includes('INVALID_DISCOUNT')) {
    return i18n.t('errors.invalidDiscount');
  }

  if (msg.includes('SALE_NOT_FOUND')) {
    return i18n.t('errors.saleNotFound');
  }

  if (msg.includes('SALE_ALREADY_VOIDED')) {
    return i18n.t('errors.saleAlreadyVoided');
  }

  if (msg.includes('SALE_LOCKED_EXTERNAL_OR_FISCAL')) {
    return i18n.t('errors.saleLockedExternalOrFiscal');
  }

  if (msg.includes('AUTH_REQUIRED')) {
    return i18n.t('errors.authRequired');
  }

  if (msg.includes('FORBIDDEN_BUSINESS')) {
    return i18n.t('errors.forbiddenBusiness');
  }

  if (msg.includes('BUSINESS_NOT_FOUND')) {
    return i18n.t('errors.businessNotFound');
  }

  if (
    msg.includes('IMMUTABLE_CREATED_BY') ||
    msg.includes('IMMUTABLE_BUSINESS_ID') ||
    msg.includes('IMMUTABLE_ONBOARDING_OWNER')
  ) {
    return i18n.t('errors.immutableBusinessFields');
  }

  if (msg.includes('IMMUTABLE_MEMBERSHIP_FIELDS')) {
    return i18n.t('errors.immutableMembershipFields');
  }

  if (
    msg.includes('CANNOT_SELF_DEMOTE_OWNER') ||
    msg.includes('CANNOT_DEMOTE_LAST_OWNER')
  ) {
    return i18n.t('errors.cannotDemoteOwner');
  }

  if (
    msg.includes('CANNOT_SELF_DELETE_OWNER') ||
    msg.includes('CANNOT_DELETE_LAST_OWNER')
  ) {
    return i18n.t('errors.cannotDeleteOwner');
  }

  if (msg.includes('OWNER_REQUIRED_FOR_ADMIN')) {
    return i18n.t('errors.ownerRequiredForAdmin');
  }

  if (msg.includes('ALREADY_BUSINESS_MEMBER')) {
    return i18n.t('errors.alreadyMember');
  }

  if (msg.includes('INVITATION_ALREADY_PENDING')) {
    return i18n.t('errors.invitationPending');
  }

  if (msg.includes('CANNOT_INVITE_SELF')) {
    return i18n.t('errors.cannotInviteSelf');
  }

  if (msg.includes('INVALID_INVITATION_EMAIL')) {
    return i18n.t('errors.invalidInvitationEmail');
  }

  if (msg.includes('INVITATION_NOT_FOUND')) {
    return i18n.t('errors.invitationNotFound');
  }

  if (msg.includes('OWNER_HAS_OTHER_MEMBERS')) {
    return i18n.t('errors.ownerHasOtherMembers');
  }

  if (msg.includes('CANNOT_TRANSFER_TO_SELF')) {
    return i18n.t('errors.cannotTransferToSelf');
  }

  if (msg.includes('INVALID_BUSINESS_NAME')) {
    return i18n.t('errors.invalidBusinessName');
  }

  if (
    lowerCode === 'unauthorized_invalid_api_key' ||
    lowerCode === 'unauthorized_missing_api_key' ||
    lower.includes('invalid api key') ||
    lower.includes('no api key found in request') ||
    (status === 401 && lower.includes('api key'))
  ) {
    return i18n.t('errors.invalidApiKey');
  }

  if (
    lowerCode === 'invalid_credentials' ||
    lower.includes('invalid login credentials')
  ) {
    return i18n.t('errors.invalidCredentials');
  }

  if (
    lowerCode === 'user_already_exists' ||
    lower.includes('user already registered')
  ) {
    return i18n.t('errors.userAlreadyExists');
  }

  if (
    lowerCode === 'email_not_confirmed' ||
    lower.includes('email not confirmed')
  ) {
    return i18n.t('errors.emailNotConfirmed');
  }

  if (
    lowerCode === 'email_address_invalid' ||
    (lower.includes('email address') && lower.includes('is invalid'))
  ) {
    return i18n.t('errors.emailInvalid');
  }

  if (
    lowerCode === 'signup_disabled' ||
    lower.includes('signups not allowed')
  ) {
    return i18n.t('errors.signupDisabled');
  }

  if (lowerCode === 'email_provider_disabled') {
    return i18n.t('errors.emailProviderDisabled');
  }

  if (
    lowerCode === 'unexpected_failure' &&
    lower.includes('database error saving new user')
  ) {
    return i18n.t('errors.databaseSaveNewUser');
  }

  if (
    lowerCode === 'weak_password' ||
    lower.includes('password should be at least') ||
    lower.includes('password should contain') ||
    lower.includes('weak_password') ||
    lower.includes('password is too weak')
  ) {
    return i18n.t('errors.weakPassword');
  }

  if (lower.includes('new password should be different')) {
    return i18n.t('errors.samePassword');
  }

  if (
    lower.includes('provider is not enabled') ||
    lower.includes('unsupported provider')
  ) {
    return i18n.t('errors.providerNotEnabled');
  }

  if (
    lowerCode === 'otp_expired' ||
    lower.includes('otp_expired') ||
    lower.includes('token has expired') ||
    lower.includes('auth session missing')
  ) {
    return i18n.t('errors.otpExpired');
  }

  if (
    status === 429 ||
    lowerCode === 'over_email_send_rate_limit' ||
    lowerCode === 'over_request_rate_limit' ||
    lower.includes('email rate limit exceeded') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return i18n.t('errors.rateLimit');
  }

  if (
    lower.includes('could not find the table') ||
    lower.includes('could not find the function') ||
    lower.includes('schema cache')
  ) {
    return i18n.t('errors.missingMigrations');
  }

  if (lower.includes('row-level security') || lower.includes('permission denied')) {
    return i18n.t('errors.permissionDenied');
  }

  return fallbackMessage;
}

/** Log only operation and structured code; never payloads, SQL details, JWTs or PII. */
export function queryError(operation: string, error: unknown, fallbackMessage: string): Error {
  const { code, status } = extractErrorDetails(error);
  console.error('[Cuadralo query]', { operation, code: code || 'UNKNOWN', status });
  return Object.assign(new Error(translateSupabaseError(error, i18n.t('common.errorGeneric'))), { code, operation });
}
