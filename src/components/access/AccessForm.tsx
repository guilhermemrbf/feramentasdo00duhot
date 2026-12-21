import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, KeyRound, Mail } from "lucide-react";
import { useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  useLoginProviders,
  providerNames,
  signInWithProvider,
  type LoginProvider,
} from "@/lib/social-sign-in";
import { usePlatformAccess } from "./PlatformAccessProvider";

export type FormMode = "register" | "password" | "email";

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
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const returnUrl = () => new URL(invitation ? "/convite" : "/", window.location.origin).href;

  async function authenticate(
    event?: FormEvent<HTMLFormElement>,
    provider: LoginProvider = "google",
  ) {
    event?.preventDefault();
    setPending(true);
    setMessage(null);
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
        if (!name) throw new Error("Informe seu nome.");
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: name }, emailRedirectTo: returnUrl() },
        });
        if (error) throw error;
        if (!data.session)
          setMessage({
            text: "Verifique seu e-mail para confirmar o cadastro. Abra o link neste navegador.",
            error: false,
          });
      } else if (mode === "password") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: returnUrl() },
        });
        if (error) throw error;
        setMessage({
          text: "Enviamos um link de acesso. Abra-o neste navegador para continuar.",
          error: false,
        });
      }
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      const copy =
        code === "invalid_credentials"
          ? "E-mail ou senha inválidos. Confira os dados ou use o link por e-mail."
          : code === "email_not_confirmed"
            ? "Confirme seu e-mail pelo link enviado no cadastro."
            : code === "over_email_send_rate_limit" || code === "over_request_rate_limit"
              ? "Aguarde um momento antes de solicitar outro e-mail."
              : "Não foi possível continuar. Confira seus dados e tente novamente.";
      setMessage({ text: copy, error: true });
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
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.value.trim(), {
        redirectTo: new URL("/", window.location.origin).href,
      });
      const limited = error?.status === 429;
      setMessage(
        limited
          ? { text: "Aguarde antes de pedir outro link.", error: true }
          : {
              text: "Se o endereço puder recuperar uma conta, você receberá um link. Abra-o neste mesmo navegador.",
              error: false,
            },
      );
    } catch {
      setMessage({ text: "Não foi possível enviar a solicitação. Tente de novo.", error: true });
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
      {loginProviders.map((provider) => (
        <button
          key={provider}
          type="button"
          className="saas-button saas-button-outline w-full justify-center"
          disabled={pending || isLoading}
          onClick={() => void authenticate(undefined, provider)}
        >
          {provider === "google" && (
            <img src="/brand/google-signin.svg" width={18} height={18} alt="" />
          )}
          Continuar com {providerNames[provider]}
        </button>
      ))}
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
        {message && (
          <p className="access-message" role={message.error ? "alert" : "status"}>
            {message.text}
          </p>
        )}
      </form>
    </div>
  );
}
