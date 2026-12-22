import { useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Link, Navigate } from "@tanstack/react-router";
import { OrganicLanding } from "@/components/landing/OrganicLanding";
import { BRAND_MARK, BRAND_NAME } from "@/lib/brand";
import { AccessForm, type FormMode } from "./AccessForm";
import {
  isRecoveryPasswordValid,
  recoveryPasswordLength,
  type AccessLinkIssue,
} from "./access-callback";
import { usePlatformAccess } from "./PlatformAccessProvider";

export function PublicBrand() {
  return (
    <Link to="/" className="launch-brand" aria-label={`${BRAND_NAME}, página inicial`}>
      <img src={BRAND_MARK} width={36} height={36} alt="" />
      <strong>{BRAND_NAME}</strong>
    </Link>
  );
}

export function LaunchPage() {
  const access = usePlatformAccess();
  if (access.passwordRecovery && access.user) return <PasswordRecoveryForm />;
  if (access.checkingAccessLink) {
    return (
      <main className="mx-auto max-w-md space-y-5 px-4 py-12">
        <PublicBrand />
        <p role="status">Validando o link de acesso…</p>
      </main>
    );
  }
  if (access.accessLinkError)
    return <FailedAccessLink issue={access.accessLinkError} signedIn={!!access.user} />;
  if (access.user) return <Navigate to="/painel" replace />;
  return <OrganicLanding />;
}

const accessLinkMessages: Record<AccessLinkIssue, string> = {
  browser: "Abra o link no mesmo navegador em que você fez a solicitação ou peça um novo link.",
  expired: "O link pode ter expirado ou já ter sido usado. Peça um novo link para continuar.",
  failed: "Tente entrar novamente ou peça um novo link.",
};

function FailedAccessLink({ issue, signedIn }: { issue: AccessLinkIssue; signedIn: boolean }) {
  const [mode, setMode] = useState<FormMode>("password");
  return (
    <main className="mx-auto max-w-md space-y-5 px-4 py-12">
      <PublicBrand />
      <h1 className="font-display text-2xl font-semibold">Não foi possível validar o link</h1>
      <p role="alert">{accessLinkMessages[issue]}</p>
      {signedIn ? (
        <Link to="/painel" className="saas-button saas-button-primary">
          Ir ao painel
        </Link>
      ) : (
        <AccessForm selectedMode={mode} onModeChange={setMode} />
      )}
    </main>
  );
}

function PasswordRecoveryForm() {
  const [pending, setPending] = useState(false);
  const [changed, setChanged] = useState(false);
  const [message, setMessage] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setMessage("");
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get("password") ?? "");
    try {
      if (!changed) {
        if (!isRecoveryPasswordValid(password, fields.get("confirmation"))) {
          setMessage(
            `Use de ${recoveryPasswordLength.min} a ${recoveryPasswordLength.max} caracteres e confirme a mesma senha.`,
          );
          return;
        }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) {
          setMessage("Não foi possível alterar a senha. Confira a senha ou solicite um novo link.");
          return;
        }
        setChanged(true);
      }
      const { error } = await supabase.auth.signOut({ scope: "global" });
      if (error) setMessage("Senha alterada. Tente encerrar as sessões novamente para concluir.");
    } catch {
      setMessage("Não foi possível concluir. Tente novamente.");
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="mx-auto max-w-md space-y-5 px-4 py-12">
      <PublicBrand />
      <h1 className="font-display text-2xl font-semibold">Defina uma nova senha</h1>
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {!changed && (
          <>
            <label className="block text-sm">
              Nova senha
              <input
                name="password"
                className="field mt-1"
                type="password"
                autoComplete="new-password"
                minLength={recoveryPasswordLength.min}
                maxLength={recoveryPasswordLength.max}
                required
              />
            </label>
            <label className="block text-sm">
              Confirme a nova senha
              <input
                name="confirmation"
                className="field mt-1"
                type="password"
                autoComplete="new-password"
                minLength={recoveryPasswordLength.min}
                maxLength={recoveryPasswordLength.max}
                required
              />
            </label>
          </>
        )}
        <button type="submit" className="saas-button saas-button-primary" disabled={pending}>
          {pending ? "Aguarde…" : changed ? "Encerrar sessões" : "Salvar nova senha"}
        </button>
        {message && (
          <p role="alert" className="text-sm">
            {message}
          </p>
        )}
      </form>
    </main>
  );
}
