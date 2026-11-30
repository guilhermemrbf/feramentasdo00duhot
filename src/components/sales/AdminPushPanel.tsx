import { useState, type FormEvent } from "react";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  pushAudiences,
  pushKinds,
  type PushAudience,
  type PushKind,
  type PushRequest,
} from "../../../supabase/functions/platform-push/push-contract";

const audiences: Record<PushAudience, string> = {
  self: "Meus dispositivos",
  free: "Contas Free e em teste",
  paid: "Assinantes com plano ativo",
  all: "Todas as contas inscritas",
};
const categories: Record<PushKind, string> = {
  promotion: "Promoção",
  reminder: "Lembrete",
  update: "Atualização",
};

type Preview = { count: number; limit: number; ready: boolean };

async function invoke<T>(body: PushRequest) {
  const { data, error } = await supabase.functions.invoke<T>("platform-push", { body });
  if (error instanceof FunctionsHttpError) {
    const result = await error.context.json().catch(() => null);
    if (typeof result?.error === "string") throw new Error(result.error);
  }
  if (error || !data) throw new Error("Não foi possível acessar o serviço de notificações.");
  return data;
}

export function AdminPushPanel({ onReady }: { onReady: () => void }) {
  const [kind, setKind] = useState<PushKind>("update");
  const [audience, setAudience] = useState<PushAudience>("self");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [pending, setPending] = useState<PushRequest["action"]>();
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();

  async function run(action: PushRequest["action"]) {
    if (pending) return;
    setPending(action);
    setMessage(undefined);
    try {
      if (action === "setup") {
        await invoke<{ ready: boolean }>({ action });
        setPreview(undefined);
        setMessage({ text: "Serviço de notificações ativado." });
        onReady();
      } else if (action === "preview") {
        setPreview(await invoke<Preview>({ action, kind, audience }));
      } else if (preview?.ready && preview.count > 0 && preview.count <= preview.limit) {
        const { sent, failed } = await invoke<{ sent: number; failed: number }>({
          action,
          kind,
          audience,
          title,
          body,
          count: preview.count,
        });
        setPreview(undefined);
        setMessage({
          text: `O serviço de push aceitou ${sent} de ${sent + failed} envios.`,
          error: failed > 0,
        });
      }
    } catch (error) {
      setPreview(undefined);
      setMessage({
        text: error instanceof Error ? error.message : "Não foi possível concluir a ação.",
        error: true,
      });
    } finally {
      setPending(undefined);
    }
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (title.trim() && body.trim()) void run("preview");
  }

  return (
    <section className="sales-panel mt-6 max-w-6xl p-6" aria-labelledby="platform-push-admin">
      <h2 id="platform-push-admin" className="font-display text-lg font-semibold">
        Enviar notificações
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Cada envio é limitado aos dispositivos que aceitaram a categoria escolhida.
      </p>
      <form className="mt-4 grid gap-4" onSubmit={review}>
        <fieldset className="grid gap-4 sm:grid-cols-2" disabled={Boolean(pending)}>
          <label className="grid gap-1 text-sm">
            Categoria
            <select
              className="field"
              value={kind}
              onChange={(event) => {
                setKind(event.target.value as PushKind);
                setPreview(undefined);
              }}
            >
              {pushKinds.map((key) => (
                <option key={key} value={key}>
                  {categories[key]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Público
            <select
              className="field"
              value={audience}
              onChange={(event) => {
                setAudience(event.target.value as PushAudience);
                setPreview(undefined);
              }}
            >
              {pushAudiences.map((key) => (
                <option key={key} value={key}>
                  {audiences[key]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">
            Título
            <input
              className="field"
              required
              maxLength={65}
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                setPreview(undefined);
              }}
            />
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">
            Mensagem
            <textarea
              className="field min-h-24"
              required
              maxLength={240}
              value={body}
              onChange={(event) => {
                setBody(event.target.value);
                setPreview(undefined);
              }}
            />
          </label>
        </fieldset>
        {preview && (
          <div className="rounded-xl border border-border p-3 text-sm" role="status">
            {!preview.ready
              ? "Ative o serviço para disponibilizar o envio."
              : preview.count > preview.limit
                ? `O segmento excede ${preview.limit} dispositivos. Escolha um público menor.`
                : preview.count === 0
                  ? "Nenhum dispositivo inscrito nesta categoria para o público selecionado."
                  : `${preview.count} dispositivo(s) receberão a tentativa de envio.`}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            className="sales-button sales-button-outline"
            disabled={Boolean(pending)}
          >
            {pending === "preview" ? "Consultando…" : "Conferir público"}
          </button>
          {preview && !preview.ready && (
            <button
              type="button"
              className="sales-button"
              disabled={Boolean(pending)}
              onClick={() => void run("setup")}
            >
              {pending === "setup" ? "Ativando…" : "Ativar serviço de push"}
            </button>
          )}
          {preview?.ready && preview.count > 0 && preview.count <= preview.limit && (
            <button
              type="button"
              className="sales-button"
              disabled={Boolean(pending)}
              onClick={() => void run("send")}
            >
              {pending === "send" ? "Enviando…" : "Confirmar envio"}
            </button>
          )}
        </div>
        {message && (
          <p className="text-sm" role={message.error ? "alert" : "status"}>
            {message.text}
          </p>
        )}
      </form>
    </section>
  );
}
