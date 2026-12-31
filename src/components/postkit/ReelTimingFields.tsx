import type { ReactNode } from "react";
import { dailyReelTimes, maxDailyReels } from "@/lib/postkit-reel-batch";
import { DailyTimeSlots } from "./DailyTimeSlots";
import { WorkspaceSelect } from "@/components/ui/workspace-select";

const dailyCounts = Array.from({ length: maxDailyReels }, (_, index) => ({
  value: String(index + 1),
  label: index === 0 ? "1 Reel por dia" : `${index + 1} Reels por dia`,
}));

export function ReelTimingFields({
  value,
  slots,
  onChange,
  intervalMinutes,
  onIntervalChange,
  videos = false,
  children,
}: {
  value: string;
  slots: string[];
  onChange: (value: string) => void;
  intervalMinutes: number;
  onIntervalChange: (value: number) => void;
  videos?: boolean;
  children?: ReactNode;
}) {
  const question = videos ? "Quantos vídeos por dia?" : "Quantos Reels por dia?";
  const entries = value.split(",").map((slot) => slot.trim());
  const hasEmpty = entries.includes("");
  const hasDuplicate = new Set(entries.filter(Boolean)).size < entries.filter(Boolean).length;
  const minutes = slots.map((slot) => {
    const [hours, minutes] = slot.split(":").map(Number);
    return hours * 60 + minutes;
  });
  const firstConflict = minutes.findIndex(
    (minute, index) => index > 0 && minute - minutes[index - 1] < intervalMinutes,
  );

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-3 sm:p-4">
      <div className="space-y-1.5">
        <label className="block w-full max-w-60 text-sm font-semibold text-foreground">
          {question}
          <WorkspaceSelect
            label={question}
            className="mt-1"
            value={String(entries.length)}
            options={
              videos
                ? dailyCounts.map(({ value }) => ({
                    value,
                    label: value === "1" ? "1 vídeo por dia" : value + " vídeos por dia",
                  }))
                : dailyCounts
            }
            onValueChange={(value) => onChange(dailyReelTimes(Number(value)))}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          Escolha de 1 a 10 vídeos por dia. Depois, ajuste abaixo a hora de cada{" "}
          {videos ? "vídeo" : "Reel"}.
        </p>
      </div>

      <DailyTimeSlots
        value={value}
        onChange={onChange}
        limit={maxDailyReels}
        reelLabels
        videos={videos}
      />
      {hasEmpty && (
        <p className="text-sm text-amber-200">Preencha os horários em branco para continuar.</p>
      )}
      {!hasEmpty && hasDuplicate && (
        <p className="text-sm text-amber-200">
          Há horários repetidos. Escolha um horário diferente para cada {videos ? "vídeo" : "Reel"}.
        </p>
      )}
      {!hasEmpty && !hasDuplicate && firstConflict >= 0 && (
        <p className="rounded-lg bg-amber-400/10 p-3 text-sm text-amber-200">
          {slots[firstConflict - 1]} e {slots[firstConflict]} ficam a menos de {intervalMinutes}{" "}
          minutos de distância. Separe os horários ou ajuste o intervalo entre publicações.
        </p>
      )}

      {children && <div className="space-y-3">{children}</div>}
      <details className="rounded-lg border border-border bg-card/70 p-3">
        <summary className="cursor-pointer text-sm font-semibold">
          Ajustar intervalo entre publicações
        </summary>
        <label className="mt-3 block max-w-56 text-sm font-medium">
          Intervalo mínimo (minutos)
          <input
            className="field mt-1"
            type="number"
            min={1}
            value={intervalMinutes}
            onChange={(event) => onIntervalChange(Number(event.target.value))}
          />
        </label>
        <p className="mt-2 text-xs text-muted-foreground">
          Com 120 minutos, por exemplo, um {videos ? "vídeo" : "Reel"} às 09:00 pode ser seguido por
          outro a partir das 11:00.
        </p>
      </details>
    </div>
  );
}
