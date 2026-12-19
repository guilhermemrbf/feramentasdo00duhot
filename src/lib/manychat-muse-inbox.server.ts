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

type ConversationPage = {
  data?: { updated_time?: string; messages?: { data?: GraphMessage[] } }[];
  paging?: { next?: string; cursors?: { after?: string } };
};

export async function pollMuseInbox(
  read: (path: string) => Promise<unknown>,
  owner: string,
  since: number,
  now: number,
): Promise<InboxMessage[]> {
  if (!ownerIdPattern.test(owner) || !Number.isFinite(since) || !Number.isFinite(now)) return [];
  const cutoff = Math.max(since, now - dayMs);
  if (cutoff >= now) return [];

  const query = new URLSearchParams({
    platform: "instagram",
    limit: String(pageSize),
    fields: `updated_time,messages.limit(${messageLimit}){id,from,to,message,created_time}`,
  });
  const edge = owner + "/conversations?";
  const accepted = new Map<string, InboxMessage>();

  for (let index = 0; index < 2; index++) {
    const page = (await read(edge + query)) as ConversationPage;
    if (!Array.isArray(page?.data)) throw new Error("Resposta inválida na consulta de conversas.");

    for (const conversation of page.data.slice(0, pageSize)) {
      if (Date.parse(conversation?.updated_time ?? "") <= cutoff) continue;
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
          !(sent > cutoff && sent <= now)
        )
          continue;
        accepted.set(id, { id, senderId, text, timestamp: new Date(sent).toISOString() });
      }
    }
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
