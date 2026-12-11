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
