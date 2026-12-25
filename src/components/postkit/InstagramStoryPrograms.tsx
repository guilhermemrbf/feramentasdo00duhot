import { instagramQueueQuotaMessage } from "@/lib/instagram-queue-capacity";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import type { SupabaseClient } from "@supabase/supabase-js";

import { CalendarDays, Link2 } from "lucide-react";

import { ScheduleDate } from "@/components/postkit/DailyTimeSlots";

import { supabase } from "@/integrations/supabase/client";

import type { PostkitDatabase } from "@/lib/postkit-database";

import { storyProgramDailyLimit, storyProgramInput } from "@/lib/instagram-story-program";

import { stickerPositions } from "@/lib/instagram-story-layout";

import { instagramPublishFailureMessage } from "@/lib/instagram-publish-feedback";

import { drivePublishMessages } from "@/lib/instagram-drive";

import { calendarDateInZone } from "@/lib/scheduling";

const db = supabase as unknown as SupabaseClient<PostkitDatabase>;

const button =
  "rounded-md border border-border px-3 py-2 text-sm font-semibold disabled:opacity-50";

const primary = "workspace-primary-action disabled:opacity-50";

type Program = {
  id: string;

  enabled: boolean;

  daily_limit: number;

  story_source: "drive" | "library";

  story_days: number;

  story_link: string | null;
  assisted?: number;
  story_editor?: boolean;

  time_slots: string[];

  pending: number;
  cancellable: number;
  story_cancelled_at: string | null;
  total: number;

  published: number;

  confirmed: number;

  next_at: string | null;

  upcoming: { scheduled_at: string; filename: string }[];

  failures: { id: string; scheduled_at: string; status: string; last_error_code: string | null }[];
};

function problem(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };

  const quotaMessage = instagramQueueQuotaMessage(message);
  if (quotaMessage) return quotaMessage;

  if (code === "PGRST202")
    return "A programação de Stories ainda não foi habilitada no banco de dados.";

  if (code === "42501") return "Seu acesso não permite mudar esta programação.";

  if (message === "story_program_empty")
    return "Nenhum arquivo novo e compatível para os horários escolhidos. Confira a biblioteca, a data e os horários.";

  if (message === "story_cycle_already_repeated")
    return "Este lote já foi substituído ou repetido. Confira a programação atual.";
  if (message === "story_cycle_media_unavailable")
    return "Alguns arquivos do lote anterior não estão mais disponíveis. Reconecte a pasta original ou adicione um novo lote.";
  if (message === "story_cycle_not_complete")
    return "O lote anterior ainda tem itens não confirmados. Confira o histórico antes de repetir.";
  if (message === "story_cycle_slots_unavailable")
    return "Não há horários livres suficientes para repetir o lote sem alterar a programação.";

  if (message === "story_program_pending")
    return "Esta conta já tem uma programação com itens pendentes. Confira a fila antes de ativar outra.";

  if (message === "story_retry_unavailable")
    return "Retome a programação ou reconecte a conta antes de reagendar.";

  if (message === "account_not_connected")
    return "Reconecte esta conta do Instagram para ativar a programação.";

  if (message === "invalid_story_start")
    return "Escolha uma data de início entre hoje e os próximos 90 dias.";

  return "Não foi possível confirmar a programação. Atualize a fila antes de tentar novamente.";
}

export function StoryLinkPosition({
  x,

  y,

  onChange,
}: {
  x: number;

  y: number;

  onChange?: (x: number, y: number) => void;
}) {
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[96px_minmax(0,1fr)]">
      <div
        className="relative mx-auto aspect-[9/16] w-24 rounded-lg border border-border bg-background"
        aria-label="Prévia da posição da figurinha"
      >
        <span
          className="absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-0.5 whitespace-nowrap rounded bg-white px-1 py-0.5 text-[8px] font-semibold text-black"
          style={{ left: x + "%", top: y + "%" }}
        >
          <Link2 className="size-2" aria-hidden /> Saiba mais
        </span>
      </div>

      {onChange ? (
        <div className="space-y-2">
          <label className="block text-sm">
            Posição horizontal ({x}%)
            <input
              className="block w-full accent-primary"
              type="range"
              min={15}
              max={85}
              value={x}
              onChange={(event) => onChange(Number(event.target.value), y)}
            />
          </label>

          <label className="block text-sm">
            Posição vertical ({y}%)
            <input
              className="block w-full accent-primary"
              type="range"
              min={10}
              max={90}
              value={y}
              onChange={(event) => onChange(x, Number(event.target.value))}
            />
          </label>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Posição salva da figurinha de link.</p>
      )}
    </div>
  );
}

export function InstagramStoryPrograms({
  workspaceId,

  accountId,

  username,

  timezone,

  workerActive,

  batchNotice,
  editorOnly = false,
  revision = 0,

  onChange,

  onEnabled,
}: {
  workspaceId: string;

  accountId: string;

  username: string;

  timezone: string;

  workerActive: boolean;

  batchNotice?: { programId: string; action?: "repeat_story_batch" | "new_story_batch" };
  editorOnly?: boolean;
  revision?: number;

  onChange: () => void;

  onEnabled: (ids: string[]) => void;
}) {
  const [start, setStart] = useState(() => calendarDateInZone(timezone));

  const [days, setDays] = useState(30);

  const [times, setTimes] = useState(["12:00"]);

  const [link, setLink] = useState("");

  const [position, setPosition] = useState(stickerPositions.link);

  const [programs, setPrograms] = useState<Program[]>([]);

  const [feedback, setFeedback] = useState("");

  const [loadError, setLoadError] = useState("");

  const [loading, setLoading] = useState(true);

  const [busy, setBusy] = useState(false);

  const requestId = useRef<string | undefined>(undefined);

  const lock = useRef(false);
  const repeatRequest = useRef<{ programId: string; newId: string } | undefined>(undefined);
  const latest = programs[0];
  const finished =
    latest &&
    !latest.story_cancelled_at &&
    latest.pending === 0 &&
    latest.total > 0 &&
    latest.published + latest.confirmed === latest.total;
  const handledNotice = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!batchNotice || loading || loadError || handledNotice.current === batchNotice.programId)
      return;
    handledNotice.current = batchNotice.programId;
    if (batchNotice.programId === latest?.id && finished) {
      const target =
        batchNotice.action === "new_story_batch" ? "story-drive-library" : "story-batch-finished";
      document.getElementById(target)?.scrollIntoView({ block: "center" });
    } else {
      setFeedback("Esse aviso corresponde a um lote anterior. Confira a programação atual.");
    }
  }, [batchNotice, loading, loadError, latest, finished]);

  const format = (value: string) =>
    new Intl.DateTimeFormat("pt-BR", {
      timeZone: timezone,

      dateStyle: "short",

      timeStyle: "short",
    }).format(new Date(value));

  const refresh = useCallback(async () => {
    try {
      const { data, error } = await db.rpc("list_story_programs", {
        p_workspace: workspaceId,

        p_account: accountId,
      });

      if (error) throw error;

      const next = (data ?? []) as unknown as Program[];

      setPrograms(next);

      onEnabled(next.filter((program) => program.enabled).map((program) => program.id));

      setLoadError("");
    } catch (error) {
      setLoadError(problem(error));
    } finally {
      setLoading(false);
    }
  }, [accountId, onEnabled, workspaceId]);

  useEffect(() => {
    void refresh();

    const interval = window.setInterval(() => void refresh(), 30_000);

    return () => window.clearInterval(interval);
  }, [refresh]);

  useEffect(() => {
    if (revision) void refresh();
  }, [revision, refresh]);

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (lock.current) return;

    let input;

    try {
      input = storyProgramInput(times, link);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Confira os horários e o link.");

      return;
    }

    lock.current = true;

    setBusy(true);

    setFeedback("");

    requestId.current ??= crypto.randomUUID();

    try {
      const { data, error } = await db.rpc("activate_story_program", {
        p_id: requestId.current,

        p_workspace: workspaceId,

        p_account: accountId,

        p_source: "drive",

        p_start: start,

        p_days: days,

        p_times: input.times,

        p_link: input.link,

        p_x: position.x,

        p_y: position.y,
      });

      if (error) throw error;

      requestId.current = undefined;

      setFeedback(
        input.mode === "reminder"
          ? "Lembretes agendados: " +
              data +
              ". Finalize cada Story no Instagram no horário marcado."
          : "Programação ativada. Stories na fila: " + data + ".",
      );

      await refresh();

      onChange();
    } catch (error) {
      setFeedback(problem(error));
    } finally {
      lock.current = false;

      setBusy(false);
    }
  }

  async function repeat(program: Program) {
    if (
      lock.current ||
      !window.confirm("Repetir os mesmos Stories, horários e configurações a partir de amanhã?")
    )
      return;
    lock.current = true;
    setBusy(true);
    setFeedback("");
    try {
      if (repeatRequest.current?.programId !== program.id)
        repeatRequest.current = { programId: program.id, newId: crypto.randomUUID() };
      const { data, error } = await db.rpc("repeat_story_program", {
        p_id: program.id,
        p_new_id: repeatRequest.current.newId,
      });
      if (error) throw error;
      repeatRequest.current = undefined;
      setFeedback(
        "Novo ciclo ativado: " + data + " Stories. Os horários e configurações foram preservados.",
      );
      await refresh();
      onChange();
    } catch (error) {
      setFeedback(problem(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function cancelProgram(program: Program) {
    if (lock.current || !window.confirm(
      "Cancelar a programação de Stories de @" + username +
      "? Os itens pendentes serão cancelados. Os que já estão em processamento ainda podem ser publicados. Os arquivos e o histórico serão preservados."
    )) return;
    lock.current = true;
    setBusy(true);
    setFeedback("");
    try {
      const { data, error } = await db.rpc("cancel_story_program", { p_id: program.id });
      if (error) throw error;
      setFeedback(data ? data + " Stories com agendamento cancelado. Confira o histórico." : "Não há mais Stories pendentes para cancelar.");
      await refresh();
      onChange();
    } catch (error) {
      setFeedback(problem(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function toggle(program: Program) {
    if (lock.current) return;

    lock.current = true;

    setBusy(true);

    setFeedback("");

    try {
      const { data, error } = await db.rpc("set_story_program_enabled", {
        p_id: program.id,

        p_enabled: !program.enabled,
      });

      if (error) throw error;

      setFeedback(
        data ? "Programação retomada. Confira os próximos horários." : "Programação pausada.",
      );

      await refresh();

      onChange();
    } catch (error) {
      setFeedback(problem(error));
    } finally {
      lock.current = false;

      setBusy(false);
    }
  }

  async function retry(postId: string) {
    if (lock.current) return;

    lock.current = true;

    setBusy(true);

    try {
      const { data, error } = await db.rpc("retry_story_program_post", { p_post: postId });

      if (error) throw error;

      setFeedback(
        data
          ? "Story reagendado. Confira a fila."
          : "Este Story não pode mais ser reagendado por aqui.",
      );

      await refresh();

      onChange();
    } catch (error) {
      setFeedback(problem(error));
    } finally {
      lock.current = false;

      setBusy(false);
    }
  }

  return (
    <section
      className="space-y-5 rounded-lg border border-border bg-card p-4 sm:p-6"
      aria-labelledby="story-program-title"
    >
      <header>
        <h3
          id="story-program-title"
          className="flex items-center gap-2 font-display text-lg font-semibold"
        >
          <CalendarDays className="size-5 text-brand-red" aria-hidden /> Programação de Stories
        </h3>

        <p className="mt-1 text-sm text-muted-foreground">
          Escolha uma biblioteca de @{username}. A Mousefy distribui os arquivos disponíveis pelo
          período.
        </p>
      </header>

      {!workerActive && (
        <p className="text-sm text-muted-foreground">
          A fila pode ser salva. A execução automática ainda não foi confirmada para esta conta.
        </p>
      )}

      {loading && (
        <p role="status" className="text-sm">
          Carregando programação…
        </p>
      )}

      {loadError && (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      )}

      {!loading && !loadError && finished && latest && (
        <div
          id="story-batch-finished"
          className="space-y-3 rounded-lg border border-border bg-background p-4"
          role="status"
        >
          <p className="font-semibold">Seu lote de Stories acabou!</p>
          <p className="text-sm text-muted-foreground">
            Todos os {latest.total} Stories de @{username} foram confirmados. Repita a programação
            ou coloque um novo lote para rodar.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primary}
              disabled={busy}
              onClick={() => void repeat(latest)}
            >
              Repetir lote
            </button>
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() => {
                document
                  .getElementById("story-drive-library")
                  ?.scrollIntoView({ block: "center", behavior: "smooth" });
                setFeedback(
                  "Adicione os novos arquivos no Drive, atualize a biblioteca e ative a nova programação abaixo.",
                );
              }}
            >
              Novo lote
            </button>
          </div>
        </div>
      )}
      {programs.filter((program) => !program.story_cancelled_at).map((program) => (
        <article key={program.id} className="space-y-3 border-b border-border pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold">
                {program.story_editor
                  ? "Lote editado"
                  : program.story_link
                    ? "Lembretes com link"
                    : "Publicação automática"}
              </p>

              <p className="text-sm text-muted-foreground">
                {program.pending ? (program.enabled ? "Ativa" : "Pausada") : "Fila encerrada"} ·{" "}
                {program.daily_limit} por dia ·{" "}
                {program.story_source === "drive" ? "Google Drive" : "Biblioteca de Stories"}
              </p>
            </div>

            {!program.story_cancelled_at && (
              <div className="flex flex-wrap gap-2">
                {!!program.pending && (
                  <button type="button" className={button} disabled={busy} onClick={() => void toggle(program)}>
                    {program.enabled ? "Pausar programação" : "Retomar programação"}
                  </button>
                )}
                {program.cancellable > 0 && (
                  <button type="button" disabled={busy} onClick={() => void cancelProgram(program)}
                    className={button + " border-destructive/40 text-destructive"}>
                    Cancelar agendamento
                  </button>
                )}
              </div>
            )}
          </div>

          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Próximo na fila</dt>

              <dd>{program.enabled && program.next_at ? format(program.next_at) : "—"}</dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Arquivos pendentes</dt>

              <dd>{program.pending}</dd>
            </div>

            <div>
              <dt className="text-muted-foreground">
                {program.story_editor
                  ? "Publicados / confirmados"
                  : program.story_link
                    ? "Marcados como publicados"
                    : "Publicados no Instagram"}
              </dt>

              <dd>
                {program.story_editor
                  ? program.published + program.confirmed
                  : program.story_link
                    ? program.confirmed
                    : program.published}
              </dd>
            </div>
          </dl>

          {program.enabled && !!program.upcoming.length && (
            <details className="text-sm">
              <summary className="cursor-pointer">Próximos Stories</summary>

              <ul className="mt-2 space-y-1 text-muted-foreground">
                {program.upcoming.map((item) => (
                  <li key={item.scheduled_at} className="break-all">
                    {format(item.scheduled_at)} · {item.filename}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {!!program.failures.length && (
            <details className="text-sm">
              <summary className="cursor-pointer">
                Histórico recente de falhas ({program.failures.length})
              </summary>

              <ul className="mt-2 space-y-1 text-muted-foreground">
                {program.failures.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2">
                    <span>
                      {format(item.scheduled_at)} ·{" "}
                      {item.status === "needs_review"
                        ? "Confira o Instagram antes de publicar novamente. A confirmação foi interrompida."
                        : (instagramPublishFailureMessage(item.last_error_code) ??
                          drivePublishMessages[
                            item.last_error_code as keyof typeof drivePublishMessages
                          ] ??
                          "Confira a mídia e a conexão em Publicações.")}
                    </span>
                    {item.status === "failed" && program.enabled && (
                      <button
                        type="button"
                        className={button}
                        disabled={busy}
                        onClick={() => void retry(item.id)}
                      >
                        Reagendar Story
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </article>
      ))}

      {feedback && (
        <p className="text-sm" role="status">
          {feedback}
        </p>
      )}

      {!editorOnly &&
        !loading &&
        !loadError &&
        !programs.some((program) => program.pending > 0) && (
          <form
            className="space-y-5"
            onSubmit={(event) => void activate(event)}
            onChange={() => {
              if (!lock.current) requestId.current = undefined;
            }}
          >
            <fieldset className="space-y-5" disabled={busy}>
              <p className="text-sm text-muted-foreground">
                Origem dos arquivos: pasta do Google Drive vinculada à conta.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-semibold">
                  Stories por dia
                  <select
                    className="field mt-1"
                    value={times.length}
                    onChange={(event) =>
                      setTimes((previous) =>
                        Array.from(
                          { length: Number(event.target.value) },

                          (_, i) => previous[i] ?? "",
                        ),
                      )
                    }
                  >
                    {Array.from({ length: storyProgramDailyLimit }, (_, i) => (
                      <option key={i + 1}>{i + 1}</option>
                    ))}
                  </select>
                </label>

                <label className="block text-sm font-semibold">
                  Duração
                  <select
                    className="field mt-1"
                    value={days}
                    onChange={(event) => setDays(Number(event.target.value))}
                  >
                    {[7, 15, 30, 45, 60, 90].map((day) => (
                      <option key={day} value={day}>
                        {day} dias
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {times.map((time, i) => (
                  <label key={i} className="block text-sm font-semibold">
                    {times.length === 1 ? "Horário diário" : "Horário diário " + (i + 1)}

                    <input
                      className="field mt-1"
                      required
                      type="time"
                      value={time}
                      onChange={(event) =>
                        setTimes((previous) =>
                          previous.map((value, index) =>
                            index === i ? event.target.value : value,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
              </div>

              <ScheduleDate
                timezone={timezone}
                value={start}
                onChange={(value) => {
                  setStart(value);

                  requestId.current = undefined;
                }}
              />

              <p className="text-xs text-muted-foreground">
                Horários no fuso {timezone}. A fila usa os arquivos disponíveis na ativação.
              </p>

              <label className="block text-sm font-semibold">
                Link da programação (opcional)
                <input
                  className="field mt-1"
                  type="url"
                  maxLength={2048}
                  placeholder="https://exemplo.com.br/oferta"
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                />
              </label>

              {!!link.trim() && (
                <>
                  <StoryLinkPosition {...position} onChange={(x, y) => setPosition({ x, y })} />

                  <p className="text-sm text-muted-foreground">
                    O mesmo link e a mesma posição são salvos em cada lembrete. A Meta exige que a
                    figurinha clicável seja adicionada no Instagram.
                  </p>
                </>
              )}

              <button type="submit" className={primary}>
                {busy
                  ? "Salvando…"
                  : link.trim()
                    ? "Ativar lembretes com link"
                    : "Ativar programação automática"}
              </button>
            </fieldset>
          </form>
        )}
    </section>
  );
}
