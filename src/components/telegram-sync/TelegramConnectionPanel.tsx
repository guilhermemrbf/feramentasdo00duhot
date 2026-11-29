import { useId, useState, type FormEvent } from "react";
import { Link2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { telegramDownload, type TelegramCommand } from "@/lib/api/telegram-download.functions";
import type { TelegramConnection } from "@/lib/telegram-download";

type Phase = "phone" | "code" | "password";

export function TelegramConnectionPanel({
  accounts,
  selectedId,
  select,
  refresh,
  requirePlan,
  available,
  loading,
}: {
  accounts: TelegramConnection[];
  selectedId: string;
  select: (id: string) => void;
  refresh: () => Promise<unknown>;
  requirePlan: () => boolean;
  available: boolean;
  loading: boolean;
}) {
  const fieldId = useId();
  const [phase, setPhase] = useState<Phase>("phone");
  const [loginId, setLoginId] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function send(command: TelegramCommand) {
    if (!requirePlan() || pending) return;
    setError("");
    setPending(true);
    try {
      const result = await telegramDownload({ data: command });
      if ((result.login === "code" || result.login === "password") && result.loginId) {
        setLoginId(result.loginId);
        setPhase(result.login);
      } else if (result.login === "connected" || command.action === "disconnect") {
        setShowLogin(false);
        setDisconnecting(false);
        setPhase("phone");
        setLoginId("");
        await refresh();
      } else {
        setError("O Telegram não confirmou o acesso. Tente novamente.");
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível concluir a conexão. Tente novamente.",
      );
    } finally {
      setPending(false);
    }
  }

  const active = accounts.find(({ id }) => id === selectedId);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const value = String(new FormData(form).get("entry") ?? "");
    const command: TelegramCommand =
      phase === "phone"
        ? { action: "begin_login", phone: value.trim().replace(/[\s()-]/g, "") }
        : phase === "code"
          ? { action: "verify_login", loginId, code: value.trim() }
          : { action: "verify_password", loginId, password: value };
    form.reset();
    void send(command);
  }

  function closeLogin() {
    setError("");
    setShowLogin(false);
    setLoginId("");
    setPhase("phone");
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Conexão do Telegram</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {loading
              ? "Consultando suas conexões…"
              : active
                ? "Sessão conectada"
                : "Nenhuma conta selecionada"}
          </p>
        </div>
        {!showLogin && (
          <Button
            type="button"
            variant={active ? "outline" : "default"}
            disabled={!available || loading}
            onClick={() => {
              if (!requirePlan()) return;
              setError("");
              setDisconnecting(false);
              setShowLogin(true);
            }}
          >
            <Link2 aria-hidden="true" />
            {active ? "Conectar outra conta" : "Conectar Telegram"}
          </Button>
        )}
      </div>
      {active && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block min-w-0 flex-1 space-y-1.5 text-sm sm:max-w-xs">
            <span>Conta conectada</span>
            <select
              className="h-11 w-full rounded-lg border border-input bg-background px-3 focus-visible:outline-2 focus-visible:outline-ring"
              value={active.id}
              onChange={(event) => {
                setDisconnecting(false);
                select(event.target.value);
              }}
              disabled={pending}
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                  {account.username ? ` (@${account.username})` : ""}
                </option>
              ))}
            </select>
          </label>
          {!showLogin && !disconnecting && (
            <Button type="button" variant="ghost" onClick={() => setDisconnecting(true)}>
              <LogOut aria-hidden="true" /> Desconectar
            </Button>
          )}
        </div>
      )}
      {active && disconnecting && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <p className="w-full text-sm">Desconectar esta conta do Mousefy?</p>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => void send({ action: "disconnect", connectionId: active.id })}
          >
            Confirmar desconexão
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => setDisconnecting(false)}
          >
            Voltar
          </Button>
        </div>
      )}
      {showLogin && (
        <form className="space-y-3 border-t border-border pt-4" onSubmit={submit}>
          <label htmlFor={fieldId} className="block text-sm font-medium">
            {phase === "phone"
              ? "Telefone com código do país"
              : phase === "code"
                ? "Código do Telegram"
                : "Senha de duas etapas do Telegram"}
          </label>
          <Input
            key={phase}
            id={fieldId}
            name="entry"
            type={phase === "password" ? "password" : phase === "phone" ? "tel" : "text"}
            inputMode={phase === "code" ? "numeric" : undefined}
            autoComplete={phase === "code" ? "one-time-code" : "off"}
            placeholder={phase === "phone" ? "+55 11 99999-9999" : undefined}
            className="max-w-sm"
            required
            maxLength={phase === "password" ? 256 : phase === "code" ? 8 : 27}
            pattern={phase === "code" ? "[0-9]{4,8}" : undefined}
            disabled={pending}
          />
          {phase === "code" && (
            <p className="text-sm text-muted-foreground">
              Confira o código que o Telegram enviou para sua conta.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Validando…" : phase === "phone" ? "Enviar código" : "Confirmar"}
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={closeLogin}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-brand-red">
          {error}
        </p>
      )}
    </section>
  );
}
