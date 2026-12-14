import { requestMousefyConnect } from "./mousefy-connect-extension";

export const connectWindow = 29 * 86_400_000;
const minLead = 20 * 60_000;

export type ConnectStory = {
  id: string;
  accountId: string;
  workspaceId: string;
  mediaName: string;
  scheduledAt: string;
  link: string;
  title: string;
  x: number;
  y: number;
};

export type StoryQueue = {
  pending: ConnectStory[];
  total: number;
  error?: string;
};

type Status = { active: boolean; error: string | null; states: Array<string | null> };

export async function sendStoryQueue(
  queue: StoryQueue,
  actorId: string,
  username: string,
  loadPhoto: (story: ConnectStory) => Promise<string>,
  current: () => boolean,
  update: (queue: StoryQueue) => void,
) {
  let pending = queue.pending;
  const total = queue.total;
  try {
    while (current() && pending.length) {
      const now = Date.now();
      const items = pending
        .slice(0, 2)
        .filter((item) => Date.parse(item.scheduledAt) <= now + connectWindow);
      if (!items.length) break;
      if (Date.parse(items[0].scheduledAt) < now + minLead)
        throw new Error(
          "O próximo horário precisa de pelo menos 20 minutos de antecedência. Revise as datas restantes.",
        );
      const { accountId, workspaceId } = items[0];
      const context = { actorId, workspaceId, accountId };
      const photos: Record<string, string> = {};
      for (const item of items) {
        if (!current()) return;
        photos[item.id] = await loadPhoto(item);
      }
      if (!current()) return;
      await requestMousefyConnect({
        kind: "meta-pilot-deliver",
        ...context,
        photos,
        batch: { version: 1, workspaceId, accountId, username, items },
      });
      const slots = items.map((item) => item.scheduledAt);
      const rest = pending.slice(items.length);
      const deadline = Date.now() + 5 * 60_000;
      while (current()) {
        const report = await requestMousefyConnect<Status | null>({
          kind: "meta-pilot-status",
          ...context,
          slots,
        });
        if (!current()) return;
        if (!report || report.states.length !== items.length)
          throw new Error("Confira a agenda da Meta antes de retomar.");
        const remaining = items.filter((_, i) => report.states[i] !== "scheduled");
        if (remaining.length + rest.length < pending.length) {
          pending = [...remaining, ...rest];
          update({ total, pending });
        }
        if (!report.active) {
          if (remaining.length)
            throw new Error(report.error || "O Connect não confirmou o agendamento.");
          break;
        }
        if (Date.now() >= deadline)
          throw new Error("O Connect ainda está ocupado. Confira a agenda antes de retomar.");
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
      }
    }
  } catch (error) {
    if (current() && pending.length) {
      update({
        total,
        pending,
        error: error instanceof Error ? error.message : "Confira a conexão com a Meta.",
      });
    }
    throw error;
  }
}
