import { useMemo, useState } from "react";
import { calendarDateInZone } from "@/lib/scheduling";
import {
  buildReelSchedule,
  captionWithHashtags,
  maxReelsPerBatch,
  reelHashtags,
} from "@/lib/postkit-reel-batch";
import { Button } from "@/components/ui/button";
import { ScheduleDate } from "./DailyTimeSlots";
import { ReelTimingFields } from "./ReelTimingFields";
import { ReelCaptionFields } from "./ReelCaptionFields";

export type SocialPlanItem = { id: string; when: string; caption: string; hashtags: string };

export function SocialPlanner({
  provider,
  videos,
  onApply,
}: {
  provider: "youtube" | "tiktok";
  videos: readonly { id: string; name: string }[];
  onApply: (items: SocialPlanItem[]) => void;
}) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [date, setDate] = useState(() => calendarDateInZone(timezone, 1));
  const [times, setTimes] = useState("18:00");
  const [interval, setIntervalMinutes] = useState(1);
  const [caption, setCaption] = useState("");
  const [hashtags, setHashtags] = useState("");
  const [error, setError] = useState("");
  const slots = useMemo(
    () =>
      times
        .split(",")
        .map((t) => t.trim())
        .sort(),
    [times],
  );
  const schedule = useMemo(() => {
    if (
      !Number.isInteger(interval) ||
      interval < 1 ||
      videos.length > maxReelsPerBatch ||
      slots.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
      new Set(slots).size !== slots.length
    )
      return [];
    try {
      const rows = buildReelSchedule(videos, videos.length, date, slots, timezone);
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
  }, [videos, date, slots, interval, timezone]);
  const tooLong = captionWithHashtags(caption, hashtags).length > 2200;
  return (
    <section className="min-w-0 space-y-4" aria-label="Planejar publicações">
      <h2 className="text-lg font-bold">Planejar publicações</h2>
      <p className="text-sm text-muted-foreground">
        Os horários se repetem a cada dia até o fim da seleção. Cada vídeo entra uma vez. Fuso do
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
      <ReelCaptionFields
        network={provider === "youtube" ? "YouTube" : "TikTok"}
        caption={caption}
        hashtags={hashtags}
        onCaptionChange={setCaption}
        onHashtagsChange={setHashtags}
      />
      <h3 className="font-semibold">Prévia da programação</h3>
      {schedule.length ? (
        <ol className="max-h-64 overflow-y-auto divide-y divide-border">
          {schedule.map(({ video, date, time }) => (
            <li key={video.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
              <span className="break-all">{video.name}</span>
              <strong>
                {date} · {time}
              </strong>
            </li>
          ))}
        </ol>
      ) : (
        <p role="alert">
          {videos.length > maxReelsPerBatch
            ? "Escolha até 1.000 vídeos."
            : "Confira a data, os horários e o intervalo entre publicações."}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Na próxima etapa você pode editar o texto e escolher a capa de cada vídeo antes de
        confirmar.
      </p>
      {tooLong && <p role="alert">Reduza o texto com as hashtags para até 2.200 caracteres.</p>}
      {error && <p role="alert">{error}</p>}
      <Button
        type="button"
        disabled={!schedule.length || tooLong}
        onClick={() => {
          if (Date.parse(schedule[0].scheduledAt) <= Date.now())
            return setError("Escolha uma data e um horário no futuro.");
          setError("");
          onApply(
            schedule.map(({ video, scheduledAt, time }) => ({
              id: video.id,
              when: calendarDateInZone(timezone, 0, new Date(scheduledAt)) + "T" + time,
              caption: caption.trim(),
              hashtags: reelHashtags(hashtags).join(" "),
            })),
          );
        }}
      >
        Aplicar horários
      </Button>
    </section>
  );
}
