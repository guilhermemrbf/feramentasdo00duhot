import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ReelTimingFields } from "./ReelTimingFields";
import { ReelCaptionFields } from "./ReelCaptionFields";

type Scope = { workspaceId: string; provider: "youtube" | "tiktok"; accountId: string };
const defaults = { times: "18:00", interval: 1, caption: "", hashtags: "" };
const storageKey = ({ workspaceId, provider, accountId }: Scope) =>
  JSON.stringify(["mousefy-social", workspaceId, provider, accountId]);
export function readPreferences(scope: Scope) {
  try {
    const v = JSON.parse(localStorage.getItem(storageKey(scope)) || "null");
    if (
      v &&
      typeof v.times === "string" &&
      Number.isInteger(v.interval) &&
      typeof v.caption === "string" &&
      typeof v.hashtags === "string"
    )
      return v as typeof defaults;
  } catch {
    /* Storage disabled or unavailable during server rendering. */
  }
  return defaults;
}

export function SocialPreferences(props: Scope & { section: "content" | "settings" }) {
  const [v, set] = useState(() => readPreferences(props));
  const [message, notify] = useState("");
  const text = props.section === "content";
  const slots = v.times
    .split(",")
    .map((t) => t.trim())
    .sort();
  function change(update: Partial<typeof defaults>) {
    set({ ...v, ...update });
    notify("");
  }
  function save(reset: boolean) {
    const next = reset ? defaults : v;
    if (
      !reset &&
      !text &&
      (!Number.isInteger(v.interval) ||
        v.interval < 1 ||
        slots.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
        new Set(slots).size !== slots.length)
    )
      return notify("Confira os horários e o intervalo.");
    const saved = {
      ...readPreferences(props),
      ...(text
        ? { caption: next.caption, hashtags: next.hashtags }
        : { times: next.times, interval: next.interval }),
    };
    try {
      localStorage.setItem(storageKey(props), JSON.stringify(saved));
      set(saved);
      notify("Preferências salvas para o próximo planejamento.");
    } catch {
      notify("Não foi possível salvar neste navegador.");
    }
  }
  if (!props.accountId) return <p>Selecione uma conta para definir os padrões.</p>;
  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5" key={props.section}>
      <h2 className="text-lg font-bold">{text ? "Legendas e hashtags" : "Horários padrão"}</h2>
      <p className="text-sm text-muted-foreground">
        Vale apenas para esta conta neste navegador. Os agendamentos existentes continuam iguais.
      </p>
      {text ? (
        <ReelCaptionFields
          network={props.provider === "youtube" ? "YouTube" : "TikTok"}
          caption={v.caption}
          hashtags={v.hashtags}
          onCaptionChange={(caption) => change({ caption })}
          onHashtagsChange={(hashtags) => change({ hashtags })}
        />
      ) : (
        <ReelTimingFields
          videos
          value={v.times}
          slots={slots}
          intervalMinutes={v.interval}
          onChange={(times) => change({ times })}
          onIntervalChange={(interval) => change({ interval })}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => save(false)}>
          Salvar padrão
        </Button>
        <Button type="button" variant="outline" onClick={() => save(true)}>
          Restaurar padrão
        </Button>
      </div>
      <p role="status">{message}</p>
    </section>
  );
}
