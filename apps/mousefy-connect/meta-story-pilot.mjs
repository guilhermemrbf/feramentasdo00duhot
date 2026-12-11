export function getMetaPilotResumeState(item, entries) {
  const saved = entries[item.scheduledAt];
  if (saved?.state === "sending" || saved?.state === "review") {
    const time = new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "America/Sao_Paulo",
    }).format(new Date(item.scheduledAt));
    throw new Error(`O horário ${time} (Brasília) está em revisão. Escolha outro horário ou confira o envio anterior na Meta.`);
  }
  if (saved?.state === "scheduled" && saved.fingerprint !== JSON.stringify(item)) {
    throw new Error("Já há um Story confirmado para esse horário.");
  }
  return saved?.state;
}

export async function runMetaStoryBatch(items, adapter) {
  for (const item of items) {
    if (item.state === "scheduled") continue;
    if (item.state === "sending" || item.state === "review") {
      throw new Error("Confira o horário na Meta. Há um envio em revisão.");
    }
    try {
      await adapter.prepare(item);
    } catch (error) {
      await adapter.saveState(item, "failed");
      throw error;
    }
    await adapter.saveState(item, "sending");
    try {
      await adapter.submit(item);
      await adapter.verify(item);
    } catch (error) {
      await adapter.saveState(item, "review");
      throw error;
    }
    await adapter.saveState(item, "scheduled");
  }
}

export function getMetaPilotScheduledStories(entries, now = Date.now()) {
  const stories = [];
  for (const [scheduledAt, entry] of Object.entries(entries ?? {})) {
    if (entry?.state !== "scheduled" || !(Date.parse(scheduledAt) > now)) continue;
    try {
      const { mediaName } = JSON.parse(entry.fingerprint);
      if (typeof mediaName === "string" && mediaName.trim()) stories.push({ mediaName, scheduledAt });
    } catch {
      // Skip records from an invalid or incomplete local installation.
    }
  }
  return stories.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}
