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
  data?: { id?: string; updated_time?: string; messages?: { data?: GraphMessage[] } }[];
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
    fields: "id,updated_time",
  });
  const edge = owner + "/conversations?";
  const accepted = new Map<string, InboxMessage>();

  for (let index = 0; index < 2; index++) {
    const page = (await read(edge + query)) as ConversationPage;
    if (!Array.isArray(page?.data)) throw new Error("Resposta inválida na consulta de conversas.");

    const recent = page.data.slice(0,pageSize).filter(c => !(Date.parse(c?.updated_time ?? "") <= cutoff));
    const details = await Promise.allSettled(recent.map(async c => {
      if (c?.messages?.data || !c?.id || !messageIdPattern.test(c.id) || /^\.{1,2}$/.test(c.id)) return c;
      const fields = new URLSearchParams({fields:`messages.limit(${messageLimit}){id,from,to,message,created_time}`});
      return await read(encodeURIComponent(c.id)+"?"+fields) as {messages?:{data?:GraphMessage[]}};
    }));
    if (details.length && details.every(v => v.status === "rejected") && !accepted.size)
      throw new Error("Conversas indisponíveis");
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
          !(sent > cutoff && sent <= now)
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
