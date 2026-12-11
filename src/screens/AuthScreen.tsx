import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  MailCheck,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AuthShowcaseCarousel } from '../components/auth/AuthShowcaseCarousel';
import { CuadraloLogoMark } from '../components/ui';
import { languages, type AccountLanguage } from '../i18n';
import { useCuadralo } from '../store/CuadraloContext';
import type { OAuthProvider } from '../types/cuadralo';
import {
  evaluateNewPassword,
  validateLoginPassword,
} from '../utils/passwordPolicy';

type AuthView =
  | 'signin'
  | 'signup'
  | 'forgot-password'
  | 'verify-email'
  | 'reset-password';

const AUTH_INPUT_CLASS =
  'mt-1.5 w-full min-h-[46px] rounded-[11px] border border-[#CBD5E1] bg-[#FFFFFF] px-3.5 text-[15px] text-[#0F172A] placeholder:text-[#64748B] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors duration-150 hover:border-[#94A3B8] focus:border-[#2F80ED] focus:bg-[#FFFFFF] focus:outline-none focus:ring-4 focus:ring-[#2F80ED]/15';

const AUTH_PASSWORD_INPUT_CLASS =
  'w-full min-h-[46px] rounded-[11px] border border-[#CBD5E1] bg-[#FFFFFF] pl-3.5 pr-11 text-[15px] text-[#0F172A] placeholder:text-[#64748B] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors duration-150 hover:border-[#94A3B8] focus:border-[#2F80ED] focus:bg-[#FFFFFF] focus:outline-none focus:ring-4 focus:ring-[#2F80ED]/15';

const AUTH_PRIMARY_BUTTON_CLASS =
  'flex w-full min-h-[48px] items-center justify-center gap-2 rounded-[12px] bg-[#2F80ED] px-4 text-[15px] font-semibold text-[#FFFFFF] shadow-[0_1px_2px_rgba(15,23,42,0.08),0_10px_24px_-10px_rgba(47,128,237,0.60)] hover:bg-[#1D64D8] active:scale-[0.99] transition-all duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFFFFF] whitespace-nowrap';

const AUTH_OAUTH_BUTTON_CLASS =
  'flex w-full min-h-[46px] items-center justify-center gap-2.5 rounded-[12px] border border-[#CBD5E1] bg-[#FFFFFF] px-4 text-[14px] font-medium text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:bg-[#F8FAFC] hover:border-[#94A3B8] transition-colors duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFFFFF] whitespace-nowrap';

function GoogleLogoIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function AppleLogoIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className="h-[18px] w-[18px] shrink-0 text-[#0F172A]"
      aria-hidden="true"
    >
      <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
    </svg>
  );
}

export function AuthScreen() {
  const { t } = useTranslation();
  const {
    authRecoveryMode,
    clearAuthRecoveryMode,
    userLanguage,
    setUserLanguage,
    signIn,
    signUp,
    signInWithOAuth,
    requestPasswordReset,
    completePasswordReset,
    resendVerificationEmail,
    signOut,
  } = useCuadralo();

  const [view, setView] = useState<AuthView>(() =>
    authRecoveryMode ? 'reset-password' : 'signin'
  );
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [pendingEmail, setPendingEmail] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<OAuthProvider | null>(null);
  const [isResending, setIsResending] = useState(false);

  useEffect(() => {
    if (authRecoveryMode) {
      setView('reset-password');
      setErrorMessage(null);
      setStatusMessage(null);
    }
  }, [authRecoveryMode]);

  function switchView(nextView: AuthView) {
    setView(nextView);
    setErrorMessage(null);
    setStatusMessage(null);
    setShowPassword(false);
  }

  async function handleOAuth(provider: OAuthProvider) {
    if (isSubmitting || oauthLoading) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setOauthLoading(provider);

    try {
      await signInWithOAuth(provider);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : t('auth.errors.oauthFailed', {
              provider: provider === 'google' ? 'Google' : 'Apple',
            })
      );
      setOauthLoading(null);
    }
  }

  async function handleSignInOrSignUp(e: FormEvent) {
    e.preventDefault();
    if (isSubmitting || oauthLoading) return;

    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage(t('auth.errors.invalidEmail'));
      return;
    }

    if (view === 'signin') {
      const loginErr = validateLoginPassword(password);
      if (loginErr) {
        setErrorMessage(loginErr);
        return;
      }
    } else {
      const passwordCheck = evaluateNewPassword(password);
      if (!passwordCheck.valid && passwordCheck.firstError) {
        setErrorMessage(passwordCheck.firstError);
        return;
      }
    }

    if (view === 'signup' && !displayName.trim()) {
      setErrorMessage(t('auth.errors.missingName'));
      return;
    }

    setIsSubmitting(true);
    try {
      if (view === 'signin') {
        await signIn(trimmedEmail, password);
      } else {
        const result = await signUp(
          trimmedEmail,
          password,
          displayName.trim(),
          userLanguage
        );
        if (result.needsEmailConfirmation) {
          setPendingEmail(trimmedEmail);
          setPassword('');
          switchView('verify-email');
        }
      }
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : t('common.errorGeneric');

      if (msg === t('errors.emailNotConfirmed')) {
        setPendingEmail(trimmedEmail);
      }
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleForgotPassword(e: FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;

    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage(t('auth.errors.invalidEmail'));
      return;
    }

    setIsSubmitting(true);
    try {
      await requestPasswordReset(trimmedEmail);
      setStatusMessage(t('auth.recoverySentSuccess'));
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;

    setErrorMessage(null);
    setStatusMessage(null);

    const passwordCheck = evaluateNewPassword(password);
    if (!passwordCheck.valid && passwordCheck.firstError) {
      setErrorMessage(passwordCheck.firstError);
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage(t('auth.errors.passwordMismatch'));
      return;
    }

    setIsSubmitting(true);
    try {
      await completePasswordReset(password);
      setPassword('');
      setConfirmPassword('');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResendVerification() {
    if (isResending || !pendingEmail) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsResending(true);

    try {
      await resendVerificationEmail(pendingEmail);
      setStatusMessage(t('auth.emailResentSuccess'));
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      setIsResending(false);
    }
  }

  async function handleCancelRecovery() {
    clearAuthRecoveryMode();
    await signOut();
    switchView('signin');
  }

  return (
    <div
      data-auth-surface="fixed-light"
      className="relative min-h-dvh bg-[#F8FAFC] text-[#0F172A] [color-scheme:light] overflow-x-clip selection:bg-[#DBEAFE] selection:text-[#1D4ED8]"
    >
      {/* Fixed light canvas layers — completely isolated from app theme preferences */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[linear-gradient(180deg,#FFFFFF_0%,#F8FAFC_54%,#F1F5F9_100%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(rgba(15,23,42,0.055)_1px,transparent_1px)] bg-[length:24px_24px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-40 left-[22%] h-[520px] w-[660px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(219,234,254,0.92)_0%,rgba(47,128,237,0.12)_42%,rgba(255,255,255,0)_74%)] blur-[96px]"
      />

      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-[1220px] flex-col justify-center px-5 py-6 sm:px-8 lg:px-10 lg:py-10">
        {/* Top bar: mobile brand + light-styled language selector */}
        <header className="mb-6 flex items-center justify-between gap-4 lg:mb-8 lg:justify-end">
          <div className="inline-flex items-center gap-2.5 lg:hidden">
            <CuadraloLogoMark className="h-10 w-10 sm:h-11 sm:w-11" />
            <span className="text-[22px] font-semibold leading-none tracking-[-0.025em] text-[#0F172A] whitespace-nowrap">
              Cuadralo
            </span>
          </div>

          <label className="inline-flex min-h-[38px] items-center gap-2 rounded-[10px] border border-[#CBD5E1] bg-[#FFFFFF] px-3 py-1.5 text-[12.5px] font-medium text-[#334155] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-[#94A3B8] focus-within:border-[#2F80ED] focus-within:ring-2 focus-within:ring-[#2F80ED]/20">
            <Globe className="h-3.5 w-3.5 shrink-0 text-[#1D64D8]" aria-hidden="true" />
            <select
              aria-label={t('onboarding.languageLabel')}
              value={userLanguage}
              onChange={(e) => void setUserLanguage(e.target.value as AccountLanguage)}
              className="bg-[#FFFFFF] text-[12.5px] font-medium text-[#0F172A] focus:outline-none cursor-pointer"
            >
              {languages.map((lang) => (
                <option
                  key={lang.code}
                  value={lang.code}
                  className="bg-[#FFFFFF] text-[#0F172A]"
                >
                  {lang.name}
                </option>
              ))}
            </select>
          </label>
        </header>

        {/* Mobile concise hero intro */}
        <div className="mb-6 space-y-1.5 lg:hidden">
          <h1 className="text-[26px] sm:text-[30px] font-semibold leading-[1.15] tracking-[-0.028em] text-[#0F172A] [text-wrap:balance]">
            {t('auth.heroTitleLine1')}
            <br />
            <span className="text-[#1D64D8]">{t('auth.heroTitleLine2')}</span>
          </h1>
          <p className="text-[14px] leading-relaxed text-[#334155]">
            {t('auth.heroSubtitle')}
          </p>
        </div>

        {/* Balanced 2-column layout: Login card first on mobile, vertically aligned with hero/showcase on desktop */}
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[1.08fr_0.92fr] lg:gap-12 xl:gap-16">
          <div className="order-2 min-w-0 lg:order-1">
            <div className="hidden lg:block">
              <AuthShowcaseCarousel />
            </div>
            <div className="lg:hidden">
              <AuthShowcaseCarousel compact />
            </div>
          </div>

          <div className="order-1 flex w-full justify-center lg:order-2 lg:justify-end">
            <div className="w-full max-w-[448px]">
              <section className="rounded-[22px] border border-[#E2E8F0] bg-[#FFFFFF] p-6 sm:p-8 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_20px_48px_-20px_rgba(15,23,42,0.12)]">
                {(view === 'signin' || view === 'signup') && (
                  <div className="space-y-5">
                    <div
                      role="tablist"
                      aria-label={t('auth.signInTab')}
                      className="grid grid-cols-2 rounded-[12px] border border-[#E2E8F0] bg-[#F1F5F9] p-1"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={view === 'signin'}
                        onClick={() => switchView('signin')}
                        className={`min-h-[38px] rounded-[9px] px-3 py-1.5 text-[13px] font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/50 cursor-pointer whitespace-nowrap ${
                          view === 'signin'
                            ? 'bg-[#FFFFFF] text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {t('auth.signInTab')}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={view === 'signup'}
                        onClick={() => switchView('signup')}
                        className={`min-h-[38px] rounded-[9px] px-3 py-1.5 text-[13px] font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/50 cursor-pointer whitespace-nowrap ${
                          view === 'signup'
                            ? 'bg-[#FFFFFF] text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {t('auth.signUpTab')}
                      </button>
                    </div>

                    <header className="space-y-1.5">
                      <h2 className="text-[24px] font-semibold leading-tight tracking-[-0.025em] text-[#0F172A]">
                        {view === 'signin'
                          ? t('auth.welcomeBack')
                          : t('auth.createAccountTitle')}
                      </h2>
                      <p className="text-[14px] leading-relaxed text-[#475569]">
                        {view === 'signin'
                          ? t('auth.signInSubtitle')
                          : t('auth.signUpSubtitle')}
                      </p>
                    </header>

                    <div className="space-y-2.5">
                      <button
                        type="button"
                        disabled={Boolean(oauthLoading) || isSubmitting}
                        onClick={() => void handleOAuth('google')}
                        className={AUTH_OAUTH_BUTTON_CLASS}
                      >
                        {oauthLoading === 'google' ? (
                          <Loader2
                            className="h-4 w-4 shrink-0 animate-spin text-[#1D64D8]"
                            aria-hidden="true"
                          />
                        ) : (
                          <GoogleLogoIcon />
                        )}
                        <span>{t('auth.continueWithGoogle')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(oauthLoading) || isSubmitting}
                        onClick={() => void handleOAuth('apple')}
                        className={AUTH_OAUTH_BUTTON_CLASS}
                      >
                        {oauthLoading === 'apple' ? (
                          <Loader2
                            className="h-4 w-4 shrink-0 animate-spin text-[#1D64D8]"
                            aria-hidden="true"
                          />
                        ) : (
                          <AppleLogoIcon />
                        )}
                        <span>{t('auth.continueWithApple')}</span>
                      </button>
                    </div>

                    <div className="relative flex items-center py-0.5">
                      <div className="flex-1 border-t border-[#E2E8F0]" />
                      <span className="px-3 text-[12px] font-medium text-[#64748B]">
                        {t('auth.orContinueWith')}
                      </span>
                      <div className="flex-1 border-t border-[#E2E8F0]" />
                    </div>

                    <form
                      onSubmit={(e) => void handleSignInOrSignUp(e)}
                      noValidate
                      className="space-y-4"
                    >
                      {view === 'signup' && (
                        <div>
                          <label
                            htmlFor="auth-display-name"
                            className="block text-[13px] font-medium text-[#1E293B]"
                          >
                            {t('auth.fullNameLabel')}
                          </label>
                          <input
                            id="auth-display-name"
                            type="text"
                            autoComplete="name"
                            value={displayName}
                            onChange={(e) => {
                              setDisplayName(e.target.value);
                              if (errorMessage) setErrorMessage(null);
                            }}
                            placeholder={t('auth.fullNamePlaceholder')}
                            className={AUTH_INPUT_CLASS}
                          />
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="auth-email"
                          className="block text-[13px] font-medium text-[#1E293B]"
                        >
                          {t('auth.emailLabel')}
                        </label>
                        <input
                          id="auth-email"
                          type="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (errorMessage) setErrorMessage(null);
                          }}
                          placeholder={t('auth.emailPlaceholder')}
                          className={AUTH_INPUT_CLASS}
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="auth-password"
                            className="block text-[13px] font-medium text-[#1E293B]"
                          >
                            {t('auth.passwordLabel')}
                          </label>
                          {view === 'signin' && (
                            <button
                              type="button"
                              onClick={() => switchView('forgot-password')}
                              className="rounded-md px-1 py-0.5 text-[12.5px] font-medium text-[#1D64D8] hover:text-[#154EB3] hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 transition-colors cursor-pointer"
                            >
                              {t('auth.forgotPassword')}
                            </button>
                          )}
                        </div>
                        <div className="relative mt-1.5">
                          <input
                            id="auth-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete={
                              view === 'signin'
                                ? 'current-password'
                                : 'new-password'
                            }
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (errorMessage) setErrorMessage(null);
                            }}
                            placeholder={
                              view === 'signin'
                                ? t('auth.passwordPlaceholder')
                                : t('auth.newPasswordPlaceholder')
                            }
                            className={AUTH_PASSWORD_INPUT_CLASS}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={t('auth.passwordLabel')}
                            aria-pressed={showPassword}
                            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-[8px] text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 cursor-pointer"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        {view === 'signup' && (() => {
                          const { checks } = evaluateNewPassword(password);
                          return (
                            <div className="mt-2.5 grid grid-cols-1 gap-1.5 text-[12px] sm:grid-cols-3">
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  checks.minLength
                                    ? 'text-[#15803D] font-medium'
                                    : 'text-[#475569]'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('passwordPolicy.minLength', { min: 8 })}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  checks.hasUppercase && checks.hasLowercase
                                    ? 'text-[#15803D] font-medium'
                                    : 'text-[#475569]'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('passwordPolicy.upperLower')}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  checks.hasNumber
                                    ? 'text-[#15803D] font-medium'
                                    : 'text-[#475569]'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('passwordPolicy.number')}</span>
                              </span>
                            </div>
                          );
                        })()}
                      </div>

                      {errorMessage && (
                        <div
                          role="alert"
                          className="space-y-2 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 text-[13px] text-[#991B1B]"
                        >
                          <div className="flex items-start gap-2.5">
                            <AlertCircle
                              className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]"
                              aria-hidden="true"
                            />
                            <span>{errorMessage}</span>
                          </div>
                          {pendingEmail && (
                            <button
                              type="button"
                              onClick={() => switchView('verify-email')}
                              className="ml-6 text-[12px] font-semibold text-[#1D64D8] hover:underline cursor-pointer"
                            >
                              {t('auth.resendEmailBtn')}
                            </button>
                          )}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSubmitting || Boolean(oauthLoading)}
                        className={`mt-1 ${AUTH_PRIMARY_BUTTON_CLASS}`}
                      >
                        {isSubmitting && (
                          <Loader2
                            className="h-4 w-4 shrink-0 animate-spin"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {isSubmitting
                            ? view === 'signin'
                              ? t('auth.signingIn')
                              : t('auth.creatingAccount')
                            : view === 'signin'
                              ? t('auth.signInBtn')
                              : t('auth.signUpBtn')}
                        </span>
                      </button>
                    </form>

                    <div className="pt-1 text-center">
                      <p className="text-[12px] leading-relaxed text-[#475569]">
                        {t('auth.termsPrefix')}{' '}
                        <a
                          href="#/terminos"
                          className="text-[#334155] underline decoration-[#94A3B8] underline-offset-2 hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 rounded-xs cursor-pointer"
                        >
                          {t('auth.termsLink')}
                        </a>{' '}
                        {t('auth.termsAnd')}{' '}
                        <a
                          href="#/privacidad"
                          className="text-[#334155] underline decoration-[#94A3B8] underline-offset-2 hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 rounded-xs cursor-pointer"
                        >
                          {t('auth.privacyLink')}
                        </a>
                        .
                      </p>
                    </div>
                  </div>
                )}

                {view === 'forgot-password' && (
                  <div className="space-y-6">
                    <button
                      type="button"
                      onClick={() => switchView('signin')}
                      className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md py-0.5 text-[13px] font-medium text-[#475569] hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('auth.backToSignIn')}</span>
                    </button>

                    <header className="space-y-1.5">
                      <h2 className="text-[23px] font-semibold tracking-[-0.025em] text-[#0F172A]">
                        {t('auth.resetPasswordTitle')}
                      </h2>
                      <p className="text-[14px] leading-relaxed text-[#475569]">
                        {t('auth.resetPasswordSubtitle')}
                      </p>
                    </header>

                    <form
                      onSubmit={(e) => void handleForgotPassword(e)}
                      noValidate
                      className="space-y-4"
                    >
                      <div>
                        <label
                          htmlFor="forgot-email"
                          className="block text-[13px] font-medium text-[#1E293B]"
                        >
                          {t('auth.emailLabel')}
                        </label>
                        <input
                          id="forgot-email"
                          type="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (errorMessage) setErrorMessage(null);
                          }}
                          placeholder={t('auth.emailPlaceholder')}
                          className={AUTH_INPUT_CLASS}
                        />
                      </div>

                      {errorMessage && (
                        <div
                          role="alert"
                          className="flex items-start gap-2.5 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 text-[13px] text-[#991B1B]"
                        >
                          <AlertCircle
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]"
                            aria-hidden="true"
                          />
                          <span>{errorMessage}</span>
                        </div>
                      )}

                      {statusMessage && (
                        <div
                          role="status"
                          className="flex items-start gap-2.5 rounded-[12px] border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-3 text-[13px] text-[#166534]"
                        >
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]"
                            aria-hidden="true"
                          />
                          <span>{statusMessage}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className={AUTH_PRIMARY_BUTTON_CLASS}
                      >
                        {isSubmitting && (
                          <Loader2
                            className="h-4 w-4 shrink-0 animate-spin"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {isSubmitting
                            ? t('auth.sendingRecovery')
                            : t('auth.sendRecoveryBtn')}
                        </span>
                      </button>
                    </form>
                  </div>
                )}

                {view === 'verify-email' && (
                  <div className="space-y-6">
                    <div className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D64D8]">
                      <MailCheck className="h-6 w-6" aria-hidden="true" />
                    </div>

                    <header className="space-y-2">
                      <h2 className="text-[23px] font-semibold tracking-[-0.025em] text-[#0F172A]">
                        {t('auth.verifyEmailTitle')}
                      </h2>
                      <p className="text-[14px] leading-relaxed text-[#475569]">
                        {t('auth.verifyEmailSubtitle', {
                          email: pendingEmail || email,
                        })}
                      </p>
                    </header>

                    {errorMessage && (
                      <div
                        role="alert"
                        className="flex items-start gap-2.5 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 text-[13px] text-[#991B1B]"
                      >
                        <AlertCircle
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]"
                          aria-hidden="true"
                        />
                        <span>{errorMessage}</span>
                      </div>
                    )}

                    {statusMessage && (
                      <div
                        role="status"
                        className="flex items-start gap-2.5 rounded-[12px] border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-3 text-[13px] text-[#166534]"
                      >
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]"
                          aria-hidden="true"
                        />
                        <span>{statusMessage}</span>
                      </div>
                    )}

                    <div className="space-y-2.5">
                      <button
                        type="button"
                        disabled={isResending || !(pendingEmail || email)}
                        onClick={() => void handleResendVerification()}
                        className={AUTH_OAUTH_BUTTON_CLASS}
                      >
                        {isResending && (
                          <Loader2
                            className="h-4 w-4 shrink-0 animate-spin text-[#1D64D8]"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {isResending
                            ? t('auth.resendingEmail')
                            : t('auth.resendEmailBtn')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => switchView('signin')}
                        className={AUTH_PRIMARY_BUTTON_CLASS}
                      >
                        {t('auth.backToSignIn')}
                      </button>
                    </div>
                  </div>
                )}

                {view === 'reset-password' && (
                  <div className="space-y-6">
                    <div className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D64D8]">
                      <KeyRound className="h-6 w-6" aria-hidden="true" />
                    </div>

                    <header className="space-y-1.5">
                      <h2 className="text-[23px] font-semibold tracking-[-0.025em] text-[#0F172A]">
                        {t('auth.newPasswordTitle')}
                      </h2>
                      <p className="text-[14px] text-[#475569]">
                        {t('auth.newPasswordSubtitle')}
                      </p>
                    </header>

                    <form
                      onSubmit={(e) => void handleResetPassword(e)}
                      noValidate
                      className="space-y-4"
                    >
                      <div>
                        <label
                          htmlFor="reset-password"
                          className="block text-[13px] font-medium text-[#1E293B]"
                        >
                          {t('auth.newPasswordTitle')}
                        </label>
                        <div className="relative mt-1.5">
                          <input
                            id="reset-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (errorMessage) setErrorMessage(null);
                            }}
                            placeholder={t('auth.newPasswordPlaceholder')}
                            className={AUTH_PASSWORD_INPUT_CLASS}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={t('auth.passwordLabel')}
                            aria-pressed={showPassword}
                            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-[8px] text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 cursor-pointer"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        {(() => {
                          const { checks } = evaluateNewPassword(password);
                          return (
                            <div className="mt-2.5 grid grid-cols-1 gap-1.5 text-[12px] sm:grid-cols-3">
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  checks.minLength
                                    ? 'text-[#15803D] font-medium'
                                    : 'text-[#475569]'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('passwordPolicy.minLength', { min: 8 })}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  checks.hasUppercase && checks.hasLowercase
                                    ? 'text-[#15803D] font-medium'
                                    : 'text-[#475569]'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('passwordPolicy.upperLower')}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  checks.hasNumber
                                    ? 'text-[#15803D] font-medium'
                                    : 'text-[#475569]'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('passwordPolicy.number')}</span>
                              </span>
                            </div>
                          );
                        })()}
                      </div>

                      <div>
                        <label
                          htmlFor="reset-password-confirm"
                          className="block text-[13px] font-medium text-[#1E293B]"
                        >
                          {t('auth.confirmPasswordLabel')}
                        </label>
                        <input
                          id="reset-password-confirm"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (errorMessage) setErrorMessage(null);
                          }}
                          placeholder={t('auth.confirmPasswordPlaceholder')}
                          className={AUTH_INPUT_CLASS}
                        />
                      </div>

                      {errorMessage && (
                        <div
                          role="alert"
                          className="flex items-start gap-2.5 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 text-[13px] text-[#991B1B]"
                        >
                          <AlertCircle
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]"
                            aria-hidden="true"
                          />
                          <span>{errorMessage}</span>
                        </div>
                      )}

                      <div className="space-y-2.5 pt-1">
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className={AUTH_PRIMARY_BUTTON_CLASS}
                        >
                          {isSubmitting && (
                            <Loader2
                              className="h-4 w-4 shrink-0 animate-spin"
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {isSubmitting
                              ? t('auth.savingPassword')
                              : t('auth.savePasswordBtn')}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleCancelRecovery()}
                          className="flex w-full min-h-[42px] items-center justify-center rounded-[12px] border border-[#CBD5E1] bg-[#FFFFFF] px-4 text-[13px] font-medium text-[#334155] hover:bg-[#F8FAFC] hover:border-[#94A3B8] hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {t('common.cancel')}
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
