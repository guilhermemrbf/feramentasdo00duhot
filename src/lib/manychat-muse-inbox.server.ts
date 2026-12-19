const ownerIdPattern = /^\d{1,40}$/;
const messageIdPattern = /^(?!\.{1,2}$)[A-Za-z0-9_.$+=:/-]{1,512}$/;
const allowedText =
  /^(muse|quero receber|já segui|ja segui)$|^(parar|pare|sair|stop|cancelar|descadastrar|remover)[\s\p{P}]*$/u;
const pageSize = 12;
const messageLimit = 12;
const dayMs = 24 * 60 * 60 * 1000;

type InboxMessage = {
  id: string;
  senderId: string;
  text: string;
  timestamp: string;
};

type GraphMessage = {
  id?: string;
  from?: { id?: string };
  to?: { data?: { id?: string }[] };
  message?: string;
  created_time?: string;
};

type Conversation = { id?: string; updated_time?: string; messages?: { data?: GraphMessage[] } };

type ConversationPage = {
  data?: Conversation[];
  paging?: { next?: string; cursors?: { after?: string } };
};

export async function pollMuseInbox(
  read: (path: string) => Promise<unknown>,
  owner: string,
  since: number,
  now: number,
  clock: () => number = () => now,
): Promise<InboxMessage[]> {
  if (!ownerIdPattern.test(owner) || !Number.isFinite(since) || !Number.isFinite(now)) return [];
  const cutoff = Math.max(since, now - dayMs);
  if (cutoff >= now) return [];

  const query = new URLSearchParams({
    platform: "instagram",
    limit: String(pageSize),
    fields: "id,updated_time",
  });
  const edge = owner + "/conversations?";
  const accepted = new Map<string, InboxMessage>();
  const detailFields = new URLSearchParams({
    fields: `messages.limit(${messageLimit}){id,from,to,message,created_time}`,
  });
  // A moving cursor can repeat a snapshot within one poll.
  const snapshots = new Map<string, Promise<Conversation>>();

  for (let index = 0; index < 2; index++) {
    const page = (await read(edge + query)) as ConversationPage;
    if (!Array.isArray(page?.data)) throw new Error("Resposta inválida na consulta de conversas.");

    const recent = page.data
      .slice(0, pageSize)
      .filter((conversation) => !(Date.parse(conversation?.updated_time ?? "") <= cutoff));
    const details = await Promise.allSettled(
      recent.map(async (conversation) => {
        const { id, updated_time: updatedAt } = conversation ?? {};
        if (conversation?.messages?.data || !id || !messageIdPattern.test(id)) return conversation;

        const path = encodeURIComponent(id) + "?" + detailFields;
        if (!updatedAt || !Number.isFinite(Date.parse(updatedAt))) {
          return (await read(path)) as Conversation;
        }

        const snapshot = JSON.stringify([id, updatedAt]);
        const cached = snapshots.get(snapshot);
        if (cached) return cached;

        const pending = read(path).then(
          (result) => {
            const detail = result as Conversation;
            if (!Array.isArray(detail?.messages?.data)) snapshots.delete(snapshot);
            return detail;
          },
          (error) => {
            snapshots.delete(snapshot);
            throw error;
          },
        );
        snapshots.set(snapshot, pending);
        return pending;
      }),
    );
    if (details.length && details.every(v => v.status === "rejected") && !accepted.size)
      throw new Error("Conversas indisponíveis");
    const observedAt = Math.max(now, clock());
    for (const detail of details) {
      if (detail.status !== "fulfilled") continue;
      const conversation=detail.value;
      if (!Array.isArray(conversation?.messages?.data)) continue;

      for (const item of conversation.messages.data.slice(0, messageLimit)) {
        const id = item?.id;
        const senderId = item?.from?.id;
        const text = item?.message;
        const sent = Date.parse(item?.created_time ?? "");
        if (
          typeof id !== "string" ||
          !messageIdPattern.test(id) ||
          accepted.has(id) ||
          typeof senderId !== "string" ||
          !ownerIdPattern.test(senderId) ||
          senderId === owner ||
          !Array.isArray(item.to?.data) ||
          !item.to.data.some((person) => person?.id === owner) ||
          typeof text !== "string" ||
          !allowedText.test(text.trim().normalize("NFKC").toLowerCase()) ||
          !(sent > cutoff && sent <= observedAt)
        )
          continue;
        accepted.set(id, { id, senderId, text, timestamp: new Date(sent).toISOString() });
      }
    }
    if (page.data.length && !recent.length) break;
    const cursor = page.paging?.next && page.paging?.cursors?.after;
    if (
      typeof cursor !== "string" ||
      !cursor ||
      cursor.length > 2048 ||
      query.get("after") === cursor
    )
      break;
    query.set("after", cursor);
  }

  return [...accepted.values()].sort(
    (a, b) => a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id),
  );
}
