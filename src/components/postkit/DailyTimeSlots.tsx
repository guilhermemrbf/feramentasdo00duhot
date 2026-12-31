import { Plus, X } from "lucide-react";
import { calendarDateInZone } from "@/lib/scheduling";
import { WorkspaceDate } from "@/components/ui/workspace-date";

export function ScheduleDate({
  value,
  timezone,
  onChange,
}: {
  value: string;
  timezone: string;
  onChange: (value: string) => void;
}) {
  const now = new Date();
  const today = calendarDateInZone(timezone, 0, now);
  const tomorrow = calendarDateInZone(timezone, 1, now);
  return (
    <div className="space-y-2 rounded-xl border border-border bg-card p-3">
      <div className="text-sm font-semibold">
        Quando começa?
        <WorkspaceDate
          label="Quando começa"
          className="mt-1"
          min={today}
          value={value}
          onValueChange={onChange}
        />
      </div>
      <div className="flex gap-2">
        {[
          ["Hoje", today],
          ["Amanhã", tomorrow],
        ].map(([label, date]) => (
          <button
            key={label}
            type="button"
            aria-pressed={value === date}
            onClick={() => onChange(date)}
            className="filter-chip"
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function DailyTimeSlots({
  value,
  onChange,
  limit,
  reelLabels = false,
  videos = false,
}: {
  value: string;
  onChange: (value: string) => void;
  limit: number;
  reelLabels?: boolean;
  videos?: boolean;
}) {
  const slots = value.split(",").map((slot) => slot.trim());

  return (
    <fieldset
      className="min-w-0"
      onBlur={
        reelLabels
          ? (event) => {
              if (event.currentTarget.contains(event.relatedTarget) || slots.includes("")) return;
              const ordered = [...slots].sort();
              if (ordered.some((slot, index) => slot !== slots[index]))
                onChange(ordered.join(", "));
            }
          : undefined
      }
    >
      <legend className="text-sm font-semibold">A que horas cada vídeo será publicado?</legend>
      <ol
        className={
          reelLabels ? "mt-2 space-y-2" : "mt-2 grid gap-2 min-[440px]:grid-cols-2 xl:grid-cols-3"
        }
      >
        {slots.map((slot, index) => (
          <li
            key={index}
            className={`flex gap-3 rounded-lg border border-border bg-card p-2.5 ${reelLabels ? "items-center" : "items-end"}`}
          >
            {reelLabels && (
              <span className="shrink-0 rounded-lg bg-primary/15 px-2.5 py-1.5 text-sm font-semibold text-foreground">
                {videos ? "Vídeo" : "Reel"} {index + 1}
              </span>
            )}
            <label className="min-w-0 flex-1 text-xs font-semibold text-muted-foreground">
              {!reelLabels && `Horário ${index + 1}`}
              <input
                type="time"
                value={slot}
                aria-label={
                  reelLabels
                    ? `Horário de publicação do ${videos ? "vídeo" : "Reel"} ${index + 1}`
                    : undefined
                }
                className={`field min-w-0 text-base tabular-nums${reelLabels ? "" : " mt-1"}`}
                onChange={(event) =>
                  onChange(
                    slots.map((item, i) => (i === index ? event.target.value : item)).join(","),
                  )
                }
              />
            </label>
            {!reelLabels && slots.length > 1 && (
              <button
                type="button"
                aria-label={`Remover horário ${index + 1}`}
                className="mb-0.5 shrink-0 rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground"
                onClick={() => onChange(slots.filter((_, i) => i !== index).join(","))}
              >
                <X className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ol>
      {!reelLabels && slots.length < limit && !slots.includes("") && (
        <button
          type="button"
          className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary"
          onClick={() => onChange(value + ",")}
        >
          <Plus className="size-3.5" /> Adicionar horário
        </button>
      )}
    </fieldset>
  );
}
