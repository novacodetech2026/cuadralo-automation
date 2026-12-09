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
      className="h-[18px] w-[18px] shrink-0 text-text-primary"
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
    <div className="relative min-h-dvh bg-app-bg text-text-primary overflow-x-clip">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, #FFFFFF 0%, #F7F9FC 55%, #F4F7FB 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          backgroundImage:
            'radial-gradient(rgba(15, 23, 42, 0.068) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-44 left-1/3 h-[540px] w-[640px] -translate-x-1/2 rounded-full blur-[120px]"
        style={{
          background:
            'radial-gradient(circle, rgba(234,243,255,0.95) 0%, rgba(47,128,237,0.08) 45%, rgba(255,255,255,0) 75%)',
        }}
      />

      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-[1260px] flex-col justify-center px-5 py-8 sm:px-8 lg:py-12">
        {/* Top language selector */}
        <div className="mb-4 flex items-center justify-between lg:justify-end">
          <div className="inline-flex items-center gap-3 lg:hidden">
            <CuadraloLogoMark className="h-11 w-11 sm:h-12 sm:w-12" />
            <span className="text-[23px] font-semibold leading-none tracking-[-0.025em] text-text-primary">
              Cuadralo
            </span>
          </div>

          <label className="inline-flex items-center gap-2 rounded-[10px] border border-border bg-surface px-2.5 py-1.5 text-[12px] font-medium text-text-secondary">
            <Globe className="h-3.5 w-3.5 shrink-0 text-primary-text" aria-hidden="true" />
            <select
              aria-label={t('onboarding.languageLabel')}
              value={userLanguage}
              onChange={(e) => void setUserLanguage(e.target.value as AccountLanguage)}
              className="bg-transparent text-[12px] font-medium text-text-primary focus:outline-none cursor-pointer"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <p className="mb-6 text-[14px] text-text-muted lg:hidden">
          {t('auth.heroTitleLine1')} {t('auth.heroTitleLine2')}
        </p>

        {/* Balanced 2-column layout */}
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[1.08fr_0.92fr] xl:gap-16">
          <div className="order-2 lg:order-1">
            <div className="hidden lg:block">
              <AuthShowcaseCarousel />
            </div>
            <div className="lg:hidden">
              <AuthShowcaseCarousel compact />
            </div>
          </div>

          <div className="order-1 lg:order-2 flex justify-center lg:justify-end">
            <div className="w-full max-w-[440px]">
              <section className="rounded-[22px] border border-border bg-surface p-6 sm:p-8 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_24px_56px_-22px_rgba(15,23,42,0.12)] transition-all duration-200">
                {(view === 'signin' || view === 'signup') && (
                  <div className="space-y-5">
                    <div
                      role="tablist"
                      aria-label={t('auth.signInTab')}
                      className="grid grid-cols-2 rounded-[12px] border border-border bg-app-bg p-1"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={view === 'signin'}
                        onClick={() => switchView('signin')}
                        className={`min-h-[38px] rounded-[9px] px-3 py-1.5 text-[13px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer whitespace-nowrap ${
                          view === 'signin'
                            ? 'bg-surface text-text-primary shadow-xs'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {t('auth.signInTab')}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={view === 'signup'}
                        onClick={() => switchView('signup')}
                        className={`min-h-[38px] rounded-[9px] px-3 py-1.5 text-[13px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer whitespace-nowrap ${
                          view === 'signup'
                            ? 'bg-surface text-text-primary shadow-xs'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {t('auth.signUpTab')}
                      </button>
                    </div>

                    <header className="space-y-1.5">
                      <h2 className="text-[24px] font-semibold tracking-[-0.025em] text-text-primary">
                        {view === 'signin'
                          ? t('auth.welcomeBack')
                          : t('auth.createAccountTitle')}
                      </h2>
                      <p className="text-[14px] leading-relaxed text-text-muted">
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
                        className="flex w-full min-h-[46px] items-center justify-center gap-2.5 rounded-[12px] border border-border bg-surface px-4 text-[14px] font-medium text-text-primary shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:bg-app-bg hover:border-border-strong transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 whitespace-nowrap"
                      >
                        {oauthLoading === 'google' ? (
                          <Loader2
                            className="h-4 w-4 shrink-0 animate-spin text-primary-text"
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
                        className="flex w-full min-h-[46px] items-center justify-center gap-2.5 rounded-[12px] border border-border bg-surface px-4 text-[14px] font-medium text-text-primary shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:bg-app-bg hover:border-border-strong transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 whitespace-nowrap"
                      >
                        {oauthLoading === 'apple' ? (
                          <Loader2
                            className="h-4 w-4 shrink-0 animate-spin text-primary-text"
                            aria-hidden="true"
                          />
                        ) : (
                          <AppleLogoIcon />
                        )}
                        <span>{t('auth.continueWithApple')}</span>
                      </button>
                    </div>

                    <div className="relative flex items-center py-0.5">
                      <div className="flex-1 border-t border-border" />
                      <span className="px-3 text-[12px] font-medium text-text-secondary">
                        {t('auth.orContinueWith')}
                      </span>
                      <div className="flex-1 border-t border-border" />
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
                            className="block text-[13px] font-medium text-text-primary"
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
                            className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-border bg-surface-subtle px-3.5 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12"
                          />
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="auth-email"
                          className="block text-[13px] font-medium text-text-primary"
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
                          className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-border bg-surface-subtle px-3.5 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="auth-password"
                            className="block text-[13px] font-medium text-text-primary"
                          >
                            {t('auth.passwordLabel')}
                          </label>
                          {view === 'signin' && (
                            <button
                              type="button"
                              onClick={() => switchView('forgot-password')}
                              className="rounded-md px-1 py-0.5 text-[12px] font-medium text-primary-text hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors cursor-pointer"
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
                            className="w-full min-h-[46px] rounded-[11px] border border-border bg-surface-subtle pl-3.5 pr-11 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={t('auth.passwordLabel')}
                            aria-pressed={showPassword}
                            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-[8px] text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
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
                                  checks.minLength ? 'text-success-text font-medium' : 'text-text-secondary'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('passwordPolicy.minLength', { min: 8 })}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  checks.hasUppercase && checks.hasLowercase
                                    ? 'text-success-text font-medium'
                                    : 'text-text-secondary'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('passwordPolicy.upperLower')}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  checks.hasNumber ? 'text-success-text font-medium' : 'text-text-secondary'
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
                          className="space-y-2 rounded-[12px] border border-danger/25 bg-danger-soft px-3.5 py-3 text-[13px] text-danger-text"
                        >
                          <div className="flex items-start gap-2.5">
                            <AlertCircle
                              className="mt-0.5 h-4 w-4 shrink-0 text-danger"
                              aria-hidden="true"
                            />
                            <span>{errorMessage}</span>
                          </div>
                          {pendingEmail && (
                            <button
                              type="button"
                              onClick={() => switchView('verify-email')}
                              className="ml-6 text-[12px] font-semibold text-primary-text hover:underline cursor-pointer"
                            >
                              {t('auth.resendEmailBtn')}
                            </button>
                          )}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSubmitting || Boolean(oauthLoading)}
                        className="mt-1 flex w-full min-h-[48px] items-center justify-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgba(15,23,42,0.08),0_8px_20px_-8px_rgba(47,128,237,0.55)] hover:bg-primary-hover active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 whitespace-nowrap"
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
                      <p className="text-[11px] leading-relaxed text-text-secondary">
                        {t('auth.termsPrefix')}{' '}
                        <a
                          href="#/terminos"
                          className="text-text-secondary underline decoration-[#CBD5E1] underline-offset-2 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-xs cursor-pointer"
                        >
                          {t('auth.termsLink')}
                        </a>{' '}
                        {t('auth.termsAnd')}{' '}
                        <a
                          href="#/privacidad"
                          className="text-text-secondary underline decoration-[#CBD5E1] underline-offset-2 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-xs cursor-pointer"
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
                      className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-[13px] font-medium text-text-muted hover:text-text-primary transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('auth.backToSignIn')}</span>
                    </button>

                    <header className="space-y-1.5">
                      <h2 className="text-[23px] font-semibold tracking-[-0.025em] text-text-primary">
                        {t('auth.resetPasswordTitle')}
                      </h2>
                      <p className="text-[14px] leading-relaxed text-text-muted">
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
                          className="block text-[13px] font-medium text-text-primary"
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
                          className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-border bg-surface-subtle px-3.5 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12"
                        />
                      </div>

                      {errorMessage && (
                        <div
                          role="alert"
                          className="flex items-start gap-2.5 rounded-[12px] border border-danger/25 bg-danger-soft px-3.5 py-3 text-[13px] text-danger-text"
                        >
                          <AlertCircle
                            className="mt-0.5 h-4 w-4 shrink-0 text-danger"
                            aria-hidden="true"
                          />
                          <span>{errorMessage}</span>
                        </div>
                      )}

                      {statusMessage && (
                        <div
                          role="status"
                          className="flex items-start gap-2.5 rounded-[12px] border border-success/25 bg-success-soft px-3.5 py-3 text-[13px] text-success-text"
                        >
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0 text-success"
                            aria-hidden="true"
                          />
                          <span>{statusMessage}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgba(15,23,42,0.08),0_8px_20px_-8px_rgba(47,128,237,0.55)] hover:bg-primary-hover transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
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
                    <div className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-primary-border bg-primary-soft text-primary-text">
                      <MailCheck className="h-6 w-6" aria-hidden="true" />
                    </div>

                    <header className="space-y-2">
                      <h2 className="text-[23px] font-semibold tracking-[-0.025em] text-text-primary">
                        {t('auth.verifyEmailTitle')}
                      </h2>
                      <p className="text-[14px] leading-relaxed text-text-muted">
                        {t('auth.verifyEmailSubtitle', {
                          email: pendingEmail || email,
                        })}
                      </p>
                    </header>

                    {errorMessage && (
                      <div
                        role="alert"
                        className="flex items-start gap-2.5 rounded-[12px] border border-danger/25 bg-danger-soft px-3.5 py-3 text-[13px] text-danger-text"
                      >
                        <AlertCircle
                          className="mt-0.5 h-4 w-4 shrink-0 text-danger"
                          aria-hidden="true"
                        />
                        <span>{errorMessage}</span>
                      </div>
                    )}

                    {statusMessage && (
                      <div
                        role="status"
                        className="flex items-start gap-2.5 rounded-[12px] border border-success/25 bg-success-soft px-3.5 py-3 text-[13px] text-success-text"
                      >
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-success"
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
                        className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-[12px] border border-border bg-surface px-4 text-[14px] font-semibold text-text-primary hover:bg-app-bg hover:border-border-strong transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        {isResending && (
                          <Loader2
                            className="h-4 w-4 shrink-0 animate-spin text-primary-text"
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
                        className="flex w-full min-h-[46px] items-center justify-center rounded-[12px] bg-primary px-4 text-[14px] font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {t('auth.backToSignIn')}
                      </button>
                    </div>
                  </div>
                )}

                {view === 'reset-password' && (
                  <div className="space-y-6">
                    <div className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-primary-border bg-primary-soft text-primary-text">
                      <KeyRound className="h-6 w-6" aria-hidden="true" />
                    </div>

                    <header className="space-y-1.5">
                      <h2 className="text-[23px] font-semibold tracking-[-0.025em] text-text-primary">
                        {t('auth.newPasswordTitle')}
                      </h2>
                      <p className="text-[14px] text-text-muted">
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
                          className="block text-[13px] font-medium text-text-primary"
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
                            className="w-full min-h-[46px] rounded-[11px] border border-border bg-surface-subtle pl-3.5 pr-11 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={t('auth.passwordLabel')}
                            aria-pressed={showPassword}
                            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-[8px] text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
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
                                  checks.minLength ? 'text-success-text font-medium' : 'text-text-secondary'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('passwordPolicy.minLength', { min: 8 })}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  checks.hasUppercase && checks.hasLowercase
                                    ? 'text-success-text font-medium'
                                    : 'text-text-secondary'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('passwordPolicy.upperLower')}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  checks.hasNumber ? 'text-success-text font-medium' : 'text-text-secondary'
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
                          className="block text-[13px] font-medium text-text-primary"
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
                          className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-border bg-surface-subtle px-3.5 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12"
                        />
                      </div>

                      {errorMessage && (
                        <div
                          role="alert"
                          className="flex items-start gap-2.5 rounded-[12px] border border-danger/25 bg-danger-soft px-3.5 py-3 text-[13px] text-danger-text"
                        >
                          <AlertCircle
                            className="mt-0.5 h-4 w-4 shrink-0 text-danger"
                            aria-hidden="true"
                          />
                          <span>{errorMessage}</span>
                        </div>
                      )}

                      <div className="space-y-2.5 pt-1">
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgba(15,23,42,0.08),0_8px_20px_-8px_rgba(47,128,237,0.55)] hover:bg-primary-hover transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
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
                          className="flex w-full min-h-[42px] items-center justify-center rounded-[12px] border border-border bg-surface px-4 text-[13px] font-medium text-text-muted hover:bg-app-bg hover:text-text-primary transition-colors cursor-pointer whitespace-nowrap"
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
