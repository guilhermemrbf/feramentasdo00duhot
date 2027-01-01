import { ScheduleSteps } from "./ScheduleSteps";
import { useMemo, useState, useRef, type ReactNode } from "react";
import { calendarDateInZone } from "@/lib/scheduling";
import {
  buildReelSchedule,
  orderReelVideos,
  type ReelOrder,
  captionWithHashtags,
  maxReelsPerBatch,
  reelHashtags,
} from "@/lib/postkit-reel-batch";
import { Button } from "@/components/ui/button";
import { ScheduleDate } from "./DailyTimeSlots";
import { ReelTimingFields } from "./ReelTimingFields";
import { ReelCaptionFields } from "./ReelCaptionFields";

import { readPreferences } from "./SocialPreferences";
export type SocialPlanItem = { occurrence: number; id: string; when: string; caption: string; hashtags: string };

export function SocialPlanner({
  provider,
  workspaceId,
  accountId,
  videos,
  jobs,
  children,
  onApply,
  onBackToVideos,
  applyingDisabled = false,
}: {
  children?: ReactNode;
  workspaceId: string;
  accountId: string;
  provider: "youtube" | "tiktok";
  jobs: readonly { accountId: string; mediaAssetId: string; state: string }[];
  videos: readonly { id: string; name: string }[];
  onApply: (items: SocialPlanItem[]) => void;
  onBackToVideos?: () => void;
  applyingDisabled?: boolean;
}) {
  const [timing, setTiming] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  function changeStep(next: boolean) {
    setTiming(next);
    setError("");
    requestAnimationFrame(() => heading.current?.focus());
  }
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [date, setDate] = useState(() => calendarDateInZone(timezone, 1));
  const [prefs] = useState(() => readPreferences({ provider, workspaceId, accountId }));
  const [times, setTimes] = useState(prefs.times);
  const [skipExisting, setSkipExisting] = useState(true);
  const remaining = useMemo(() => {
    const used = new Set(
      jobs
        .filter(
          (j) =>
            j.accountId === accountId &&
            ["published", "queued", "processing", "remote_scheduled", "sending"].includes(j.state),
        )
        .map((j) => j.mediaAssetId),
    );
    return videos.filter((v) => !used.has(v.id));
  }, [jobs, accountId, videos]);
  const candidates = skipExisting ? remaining : videos;
  const [order, setOrder] = useState<ReelOrder>("selection");
  const [shuffle, setShuffle] = useState<string[]>([]);
  const sorted = useMemo(() => {
    if (order === "selection") return candidates;
    if (order === "numeric")
      return orderReelVideos(
        candidates.map((v) => ({ ...v, importPosition: null })),
        order,
        false,
      );
    const rank = new Map(shuffle.map((id, i) => [id, i]));
    return [...candidates].sort(
      (a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity),
    );
  }, [candidates, order, shuffle]);
  const [interval, setIntervalMinutes] = useState(prefs.interval);
  const [caption, setCaption] = useState(prefs.caption);
  const [hashtags, setHashtags] = useState(prefs.hashtags);
  const [error, setError] = useState("");
  const slots = useMemo(
    () =>
      times
        .split(",")
        .map((t) => t.trim())
        .sort(),
    [times],
  );
  const [cycles, setCycles] = useState(1);
  const total = sorted.length * cycles;
  const schedule = useMemo(() => {
    if (
      !Number.isInteger(interval) ||
      interval < 1 ||
      !Number.isSafeInteger(cycles) || cycles < 1 || total > maxReelsPerBatch ||
      slots.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
      new Set(slots).size !== slots.length
    )
      return [];
    try {
      const rows = buildReelSchedule(sorted, total, date, slots, timezone);
      if (
        rows.some(
          (r, i) =>
            i > 0 &&
            Date.parse(r.scheduledAt) - Date.parse(rows[i - 1].scheduledAt) < interval * 60000,
        )
      )
        return [];
      return rows;
    } catch {
      return [];
    }
  }, [sorted, date, slots, interval, timezone, total, cycles]);
  const limit = provider === "youtube" ? 5000 : 2200;
  const tooLong = captionWithHashtags(caption, hashtags).length > limit;
  return (
    <section className="min-w-0 space-y-4" aria-label="Planejar publicações">
      <ScheduleSteps step={timing ? "timing" : "content"} />
      <h2 className="text-lg font-bold" tabIndex={-1} ref={heading}>
        {timing ? "Dias e horários" : "Legenda e capa"}
      </h2>
      <div hidden={timing} className="space-y-4">
        <label className="grid gap-2 text-sm font-semibold">
          Ordem dos vídeos
          <select
            className="rounded-xl border border-border bg-background p-3"
            value={order}
            onChange={(e) => {
              const next = e.target.value as ReelOrder;
              if (next === "random")
                setShuffle(
                  orderReelVideos(
                    videos.map((v) => ({ ...v, importPosition: null })),
                    next,
                    false,
                  ).map((v) => v.id),
                );
              setOrder(next);
            }}
          >
            <option value="selection">Ordem da seleção</option>
            <option value="numeric">Ordem numérica</option>
            <option value="random">Ordem aleatória</option>
          </select>
        </label>
        {remaining.length < videos.length && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={skipExisting}
              onChange={(e) => setSkipExisting(e.target.checked)}
            />
            Pular vídeos já publicados ou na fila desta conta ({videos.length - remaining.length})
          </label>
        )}
        {skipExisting && videos.length > 0 && remaining.length === 0 && (
          <p role="status" className="text-sm text-muted-foreground">
            Esses vídeos já foram publicados ou estão na fila. Para programá-los de novo,
            desmarque “Pular vídeos” acima. Os agendamentos atuais serão mantidos.
          </p>
        )}
        <ReelCaptionFields
          network={provider === "youtube" ? "YouTube" : "TikTok"}
          caption={caption}
          hashtags={hashtags}
          onCaptionChange={setCaption}
          onHashtagsChange={setHashtags}
        />
        {children}
        <p className="text-sm text-muted-foreground">
          {provider === "tiktok"
            ? "Escolha o quadro de capa de cada vídeo durante a revisão."
            : "Na revisão, você pode ajustar a descrição e a capa de cada Short."}
        </p>
        {tooLong && (
          <p role="alert">
            Reduza o texto com as hashtags para até {limit.toLocaleString("pt-BR")} caracteres.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {onBackToVideos && (
            <Button type="button" variant="outline" disabled={applyingDisabled} onClick={onBackToVideos}>
              Voltar à seleção de vídeos
            </Button>
          )}
          <Button type="button" disabled={!candidates.length || tooLong || applyingDisabled} onClick={() => changeStep(true)}>
            Próximo: dias e horários
          </Button>
        </div>
      </div>
      <div hidden={!timing} className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Os horários se repetem a cada dia até o fim da programação. Fuso do
          dispositivo · {timezone}
        </p>
        <ScheduleDate value={date} timezone={timezone} onChange={setDate} />
        <ReelTimingFields
          videos
          value={times}
          slots={slots}
          onChange={setTimes}
          intervalMinutes={interval}
          onIntervalChange={setIntervalMinutes}
        />
        <label className="block space-y-2 font-semibold">
          Repetir a sequência
          <input type="number" min={1} max={Math.floor(maxReelsPerBatch / Math.max(1, sorted.length))}
            className="field block w-full max-w-40" value={cycles || ""}
            onChange={(e) => setCycles(Number(e.target.value))} />
        </label>
        <p role="status" className="text-sm text-muted-foreground">
          {cycles === 1 ? "1 vez, sem repetição" : cycles + " vezes no total"} · {sorted.length} vídeo(s) por sequência.
          Cada publicação será revisada e confirmada separadamente.
        </p>
        <h3 className="font-semibold">Prévia da programação · {schedule.length} publicações</h3>
        {schedule.length ? (
          <ol aria-label="Horários planejados" className="max-h-64 overflow-y-auto divide-y divide-border">
            {schedule.map(({ video, date, time }) => (
              <li key={video.id + date + time} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <span className="break-all">{video.name}</span>
                <strong>
                  {date} · {time}
                </strong>
              </li>
            ))}
          </ol>
        ) : (
          <p role="alert">
            {!sorted.length
              ? "Volte à legenda e capa e desmarque “Pular vídeos” para programar novamente."
              : total > maxReelsPerBatch
                ? "Reduza as repetições ou a seleção para até " + maxReelsPerBatch + " publicações."
                : !Number.isSafeInteger(cycles) || cycles < 1 ? "Escolha um número inteiro a partir de 1."
                : "Confira a data, os horários e o intervalo entre publicações."}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Na próxima etapa você pode editar o texto e escolher a capa de cada vídeo antes de
          confirmar.
        </p>
        {tooLong && (
          <p role="alert">
            Reduza o texto com as hashtags para até {limit.toLocaleString("pt-BR")} caracteres.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => changeStep(false)}>
            Voltar à legenda e capa
          </Button>
          <Button
            type="button"
            disabled={!schedule.length || tooLong || applyingDisabled}
            onClick={() => {
              if (Date.parse(schedule[0].scheduledAt) <= Date.now())
                return setError("Escolha uma data e um horário no futuro.");
              setError("");
              onApply(
                schedule.map(({ video, scheduledAt, time }, occurrence) => ({
                  occurrence,
                  id: video.id,
                  when: calendarDateInZone(timezone, 0, new Date(scheduledAt)) + "T" + time,
                  caption: caption.trim(),
                  hashtags: reelHashtags(hashtags).join(" "),
                })),
              );
            }}
          >
            {provider === "youtube" ? "Próximo: revisar e agendar" : "Aplicar horários"}
          </Button>
        </div>
      </div>
    </section>
  );
}
