import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, KeyRound, Mail } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { AuthError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  useLoginProviders,
  providerNames,
  signInWithProvider,
  type LoginProvider,
} from "@/lib/social-sign-in";
import { claimSignupReferral } from "@/lib/referral-signup-client";
import {
  beginReferralSignup,
  bindEmailReferral,
  prepareGoogleReferral,
} from "@/lib/referral-signup";
import { usePlatformAccess } from "./PlatformAccessProvider";

export type FormMode = "register" | "password" | "email";

const openInSameBrowser =
  "Abra o link no mesmo navegador em que fez o pedido. Confira também a pasta de spam.";

function isAccountSpecificEmailError(error: AuthError): boolean {
  return (
    error.code === "user_not_found" ||
    error.code === "user_banned" ||
    error.code === "user_sso_managed" ||
    error.code === "email_not_confirmed" ||
    error.code === "over_email_send_rate_limit"
  );
}

function authErrorMessage(error: unknown, provider?: LoginProvider): string {
  const { code, status, name } =
    (error as { code?: string; status?: number; name?: string } | null) ?? {};
  if (status !== undefined && status >= 500) {
    return "O serviço de acesso está temporariamente indisponível. Tente novamente em alguns minutos.";
  }
  if (name === "AuthRetryableFetchError" || name === "NetworkError") {
    return "Não foi possível conectar ao serviço de acesso. Confira sua conexão e tente novamente.";
  }
  if (
    status === 429 ||
    code === "over_request_rate_limit" ||
    code === "over_email_send_rate_limit"
  ) {
    return "Houve muitas tentativas. Aguarde um momento e tente novamente.";
  }
  if (
    code === "invalid_credentials" ||
    code === "email_not_confirmed" ||
    code === "user_not_found" ||
    code === "user_banned" ||
    code === "user_sso_managed"
  ) {
    return "Não foi possível entrar com e-mail e senha. Confira os dados. Se você costuma usar o Google, selecione Continuar com Google. Se precisar criar uma nova senha, selecione Esqueci a senha.";
  }
  if (provider) {
    if (code === "provider_disabled") {
      return `O acesso com ${providerNames[provider]} está indisponível no momento. Escolha outra forma de acesso.`;
    }
    return `Não foi possível continuar com ${providerNames[provider]}. Tente novamente ou escolha outra forma de acesso.`;
  }
  return "Não foi possível continuar. Tente novamente.";
}

export function AccessForm({
  invitation = false,
  selectedMode: controlledMode,
  headingId,
  onModeChange,
}: {
  invitation?: boolean;
  selectedMode?: FormMode;
  headingId?: string;
  onModeChange?: (mode: FormMode) => void;
}) {
  const { isLoading } = usePlatformAccess();
  const loginProviders = useLoginProviders();
  const [localMode, setLocalMode] = useState<FormMode>("register");
  const reducedMotion = useReducedMotion();
  const mode = controlledMode ?? localMode;
  const [pending, setPending] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending && !isLoading) return;
    const timer = window.setTimeout(() => setSlow(true), 7000);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [pending, isLoading]);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const returnUrl = () => new URL(invitation ? "/convite" : "/", window.location.origin).href;

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const problem = query.get("error") || fragment.get("error");
    if (problem) {
      setMessage({
        text:
          problem === "access_denied"
            ? "A autorização não foi concluída. Tente novamente ou entre com e-mail e senha."
            : "Não conseguimos concluir o acesso. Tente novamente ou escolha outra forma de entrar.",
        error: true,
      });
      document.getElementById("acesso")?.scrollIntoView();
    }
    function resumeForm(event: PageTransitionEvent) {
      if (event.persisted) setPending(false);
    }
    window.addEventListener("pageshow", resumeForm);
    return () => window.removeEventListener("pageshow", resumeForm);
  }, []);

  async function authenticate(
    event?: FormEvent<HTMLFormElement>,
    provider: LoginProvider = "google",
  ) {
    event?.preventDefault();
    setPending(true);
    setMessage(null);
    const googleAttempt = !event && provider === "google";
    if (!invitation) prepareGoogleReferral(googleAttempt ? beginReferralSignup() : null);
    try {
      if (!event) {
        await signInWithProvider(provider, returnUrl());
        return;
      }

      const fields = new FormData(event.currentTarget);
      const email = String(fields.get("email")).trim();
      const password = String(fields.get("password") ?? "");
      if (mode === "register") {
        const name = String(fields.get("name")).trim();
        if (!name) {
          setMessage({ text: "Informe seu nome.", error: true });
          return;
        }
        const referral = invitation ? null : beginReferralSignup();
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: name }, emailRedirectTo: returnUrl() },
        });
        if (
          error &&
          error.code !== "user_already_exists" &&
          error.code !== "email_exists" &&
          !isAccountSpecificEmailError(error)
        ) {
          throw error;
        }
        if (!error && referral && data.user?.identities?.length) {
          bindEmailReferral(referral, data.user.id);
          if (data.session) void claimSignupReferral("email", data.session);
        }
        if (!data.session)
          setMessage({
            text: `Se for possível confirmar o cadastro com esse endereço, você receberá um e-mail. ${openInSameBrowser}`,
            error: false,
          });
      } else if (mode === "password") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: returnUrl(), shouldCreateUser: false },
        });
        if (error && error.code !== "otp_disabled" && !isAccountSpecificEmailError(error)) {
          throw error;
        }
        setMessage({
          text: `Se esse endereço puder entrar por e-mail, você receberá um link de acesso. ${openInSameBrowser}`,
          error: false,
        });
      }
    } catch (error) {
      if (!invitation && googleAttempt) prepareGoogleReferral(null);
      setMessage({ text: authErrorMessage(error, event ? undefined : provider), error: true });
    } finally {
      setPending(false);
    }
  }

  async function requestPasswordReset(button: HTMLButtonElement) {
    const email = button.form?.elements.namedItem("email");
    if (!(email instanceof HTMLInputElement) || !email.reportValidity()) {
      if (email instanceof HTMLInputElement) email.focus();
      return;
    }
    setPending(true);
    setMessage(null);
    if (!invitation) prepareGoogleReferral(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.value.trim(), {
        redirectTo: new URL("/", window.location.origin).href,
      });
      if (error && !isAccountSpecificEmailError(error)) throw error;
      setMessage({
        text: `Se for possível redefinir a senha desse endereço, você receberá um link. ${openInSameBrowser}`,
        error: false,
      });
    } catch (error) {
      setMessage({ text: authErrorMessage(error), error: true });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="access-form-panel">
      <h2 id={headingId}>
        {invitation
          ? "Entre para usar seu convite"
          : mode === "register"
            ? "Crie sua conta e teste por 3 dias grátis"
            : "Acesse sua conta"}
      </h2>
      {loginProviders.map((provider) => {
        const label = `Continuar com ${providerNames[provider]}`;
        const showRecommendation = provider === "google" && !invitation;

        return (
          <button
            key={provider}
            type="button"
            className={`saas-button saas-button-outline w-full justify-center ${showRecommendation ? "access-google-recommended" : "flex-wrap"}`}
            aria-label={showRecommendation ? label : undefined}
            aria-description={showRecommendation ? "Recomendado" : undefined}
            disabled={pending || isLoading}
            onClick={() => void authenticate(undefined, provider)}
          >
            <span className="inline-flex min-w-0 items-center gap-2">
              {provider === "google" && (
                <img
                  className="shrink-0"
                  src="/brand/google-signin.svg"
                  width={18}
                  height={18}
                  alt=""
                />
              )}
              <span>{label}</span>
            </span>
            {showRecommendation && (
              <span className="rounded-full border border-current/20 px-2 py-0.5 text-[0.625rem] leading-none font-semibold">
                Recomendado
              </span>
            )}
          </button>
        );
      })}
      <div className="access-mode-list" aria-label="Formas de acesso">
        {(
          [
            ["register", "Criar conta"],
            ["password", "Entrar"],
            ["email", "Link por e-mail"],
          ] as const
        ).map(([value, label]) => (
          <button
            type="button"
            aria-pressed={mode === value}
            disabled={pending || isLoading}
            key={value}
            onClick={() => {
              if (!onModeChange) setLocalMode(value);
              onModeChange?.(value);
              setMessage(null);
            }}
          >
            {mode === value && (
              <motion.span
                className="command-access-indicator"
                layoutId={
                  reducedMotion
                    ? undefined
                    : invitation
                      ? "invite-access-mode"
                      : "landing-access-mode"
                }
                aria-hidden
                transition={{ duration: reducedMotion ? 0 : 0.22 }}
              />
            )}
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={authenticate} className="access-fields">
        {mode === "register" && (
          <label>
            <input name="name" autoComplete="name" maxLength={120} required placeholder=" " />
            <span>Nome</span>
          </label>
        )}
        <label>
          <input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            placeholder=" "
          />
          <span>E-mail</span>
        </label>
        {mode !== "email" && (
          <label>
            <input
              name="password"
              type="password"
              placeholder=" "
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              minLength={mode === "register" ? 8 : undefined}
              required
            />
            <span>Senha</span>
          </label>
        )}
        <button
          type="submit"
          disabled={pending || isLoading}
          className="saas-button saas-button-primary w-full justify-center"
        >
          {pending
            ? "Aguarde…"
            : mode === "register"
              ? "Criar minha conta"
              : mode === "password"
                ? "Entrar"
                : "Enviar link de acesso"}
          {mode === "email" ? (
            <Mail size={17} aria-hidden />
          ) : mode === "password" ? (
            <KeyRound size={17} aria-hidden />
          ) : (
            <ArrowRight size={17} aria-hidden />
          )}
        </button>
        {mode === "password" && (
          <button
            type="button"
            className="text-sm font-semibold underline"
            disabled={pending || isLoading}
            onClick={(event) => void requestPasswordReset(event.currentTarget)}
          >
            Esqueci a senha
          </button>
        )}
        {slow && (
          <p className="access-message" role="status">
            O serviço de acesso está demorando mais que o normal. Aguarde a resposta antes de tentar
            de novo.
          </p>
        )}
        {message && (
          <p className="access-message" role={message.error ? "alert" : "status"}>
            {message.text}
          </p>
        )}
      </form>
    </div>
  );
}
