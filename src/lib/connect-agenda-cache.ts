import { mousefyConnectAgendaKey } from "./mousefy-connect-extension.ts";
import type { UpcomingPostkitPublication } from "./postkit-dashboard-data";

type ConnectAccount = { id: string; username: string };

export function connectAgendaPublications(
  account: ConnectAccount,
  stories: unknown,
): UpcomingPostkitPublication[] {
  if (!Array.isArray(stories)) return [];
  const rows = new Map<string, UpcomingPostkitPublication>();
  for (const story of stories) {
    if (
      typeof story?.mediaName !== "string" ||
      typeof story.scheduledAt !== "string" ||
      !(Date.parse(story.scheduledAt) > Date.now())
    )
      continue;
    const key = `connect:${account.id}:${story.scheduledAt}`;
    rows.set(key, {
      key,
      scheduledAt: story.scheduledAt,
      filename: story.mediaName,
      accountId: account.id,
      username: account.username,
      kind: "Story",
      processing: false,
    });
  }
  return [...rows.values()];
}

export function readConnectAgendaCache(
  actorId: string,
  workspaceId: string,
  account: ConnectAccount,
) {
  try {
    const cached = JSON.parse(
      localStorage.getItem(mousefyConnectAgendaKey(actorId, workspaceId, account.id)) ?? "null",
    );
    if (cached?.accountId !== account.id || !Array.isArray(cached.stories)) return null;
    return connectAgendaPublications(account, cached.stories);
  } catch {
    return null;
  }
}
