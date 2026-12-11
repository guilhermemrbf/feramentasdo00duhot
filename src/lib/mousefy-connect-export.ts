type Account = { id: string; username: string };
type Reminder = {
  id: string;
  workspace_id: string;
  instagram_account_id: string;
  filename: string;
  scheduled_at: string;
  state: string;
  audience: string;
  link_url: string | null;
  link_title: string | null;
  sticker_x: number;
  sticker_y: number;
  stickers: unknown;
};

const validId = (value: string) => /^[A-Za-z0-9_-]{1,100}$/.test(value);

export function buildMousefyConnectBatch(
  workspaceId: string,
  account: Account,
  rows: readonly Reminder[],
  now = Date.now(),
) {
  if (
    !validId(workspaceId) ||
    !validId(account.id) ||
    !/^[A-Za-z0-9._]{1,30}$/.test(account.username)
  )
    throw new Error("Conta ou operação inválida.");
  if (
    rows.some((row) => row.workspace_id !== workspaceId || row.instagram_account_id !== account.id)
  )
    throw new Error("O lote contém outra conta ou operação.");

  const pending = rows.filter((row) => row.state === "pending");
  if (pending.some((row) => !Number.isFinite(Date.parse(row.scheduled_at))))
    throw new Error("Há um horário inválido na agenda.");
  const future = pending.filter((row) => Date.parse(row.scheduled_at) > now);
  if (!future.length || future.length > 90)
    throw new Error("Escolha uma agenda com 1 a 90 Stories futuros.");

  const ids = new Set<string>();
  const times = new Set<string>();
  const items = future
    .sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at))
    .map((row) => {
      if (row.audience !== "story")
        throw new Error("Mousefy Connect não suporta Stories de melhores amigos.");
      if (!validId(row.id) || ids.has(row.id))
        throw new Error("Há um identificador inválido ou duplicado.");
      ids.add(row.id);
      const scheduledAt = new Date(row.scheduled_at).toISOString();
      if (times.has(scheduledAt)) throw new Error("Há horários duplicados na agenda.");
      times.add(scheduledAt);
      if (
        !row.filename.trim() ||
        row.filename.length > 255 ||
        /[\\/\u0000-\u001f\u007f]/.test(row.filename) ||
        !/\.(jpe?g|png|mp4|mov)$/i.test(row.filename)
      )
        throw new Error("Há uma mídia incompatível com o Mousefy Connect.");

      let sticker: { value: unknown; title?: unknown; x: unknown; y: unknown };
      if (row.stickers == null) {
        sticker = {
          value: row.link_url,
          title: row.link_title,
          x: row.sticker_x,
          y: row.sticker_y,
        };
      } else {
        if (
          typeof row.stickers !== "object" ||
          Array.isArray(row.stickers) ||
          Object.keys(row.stickers).some((key) => key !== "link")
        )
          throw new Error("Exporte somente Stories com figurinha de link.");
        const link = (row.stickers as { link?: unknown }).link;
        if (!link || typeof link !== "object" || Array.isArray(link))
          throw new Error("Cada Story precisa de uma figurinha de link.");
        sticker = link as typeof sticker;
      }
      if (typeof sticker.value !== "string" || !sticker.value.trim())
        throw new Error("Cada Story precisa de uma figurinha de link.");
      const link = new URL(sticker.value);
      if (link.protocol !== "https:" || link.username || link.password || link.href.length > 2048)
        throw new Error("Use um link HTTPS sem credenciais.");
      const title = sticker.title ?? "";
      const { x, y } = sticker;
      if (
        typeof title !== "string" ||
        [...title].length > 25 ||
        typeof x !== "number" ||
        typeof y !== "number" ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        x < 0 ||
        x > 100 ||
        y < 0 ||
        y > 100
      )
        throw new Error("Use até 25 caracteres no título e confira a posição da figurinha.");

      return {
        id: row.id,
        workspaceId,
        accountId: account.id,
        mediaName: row.filename,
        scheduledAt,
        link: link.href,
        title,
        x,
        y,
      };
    });

  return { version: 1, workspaceId, accountId: account.id, username: account.username, items };
}

export function isMousefyConnectPhoto(filename: string) {
  return /\.(jpe?g|png)$/i.test(filename);
}

export function buildMousefyConnectProgramBatch(
  workspaceId: string,
  account: Account,
  programId: string,
  expectedCount: number,
  rows: readonly (Reminder & { story_schedule_id?: string | null })[],
  now = Date.now(),
) {
  const program = rows.filter((row) => row.story_schedule_id === programId);
  if (
    program.length !== expectedCount ||
    program.some((row) => row.state !== "pending" || Date.parse(row.scheduled_at) <= now)
  )
    throw new Error("O lote salvo ainda não está completo ou um horário já passou.");
  if (program.some((row) => !isMousefyConnectPhoto(row.filename)))
    throw new Error("Use somente fotos JPG ou PNG para agendar com a figurinha de link.");
  return buildMousefyConnectBatch(workspaceId, account, program, now);
}

export type MousefyConnectReport = "scheduled-reported" | "published-reported";

export function readMousefyConnectReceipt(
  raw: string,
  workspaceId: string,
  account: Account,
  rows: readonly Reminder[],
): Record<string, MousefyConnectReport> {
  if (raw.length > 500_000) throw new Error("O comprovante é grande demais.");
  const receipt = JSON.parse(raw);
  if (
    receipt?.kind !== "mousefy-connect-receipt" ||
    receipt.version !== 1 ||
    receipt.workspaceId !== workspaceId ||
    receipt.accountId !== account.id ||
    receipt.username !== account.username ||
    !Array.isArray(receipt.items) ||
    receipt.items.length < 1 ||
    receipt.items.length > 90
  )
    throw new Error("Use um comprovante desta operação e do perfil selecionado.");

  const currentRows = new Map(rows.map((row) => [row.id, row]));
  const selected = receipt.items.map((item: { id?: string } | null) => {
    const row = item?.id && currentRows.get(item.id);
    if (!row || row.state !== "pending") throw new Error("O Story não está mais na agenda.");
    return row;
  });
  const reference = buildMousefyConnectBatch(workspaceId, account, selected, -Infinity);
  const expected = new Map(reference.items.map((item) => [item.id, item]));
  return Object.fromEntries(
    receipt.items.map((item: (typeof reference.items)[number] & { status: unknown }) => {
      const match = expected.get(item.id);
      if (
        !match ||
        (item.status !== "scheduled-reported" && item.status !== "published-reported") ||
        Object.keys(item).length !== Object.keys(match).length + 1 ||
        Object.entries(match).some(([key, value]) => item[key as keyof typeof match] !== value)
      )
        throw new Error("O comprovante diverge dos dados atuais do Story. Confira a agenda.");
      return [item.id, item.status];
    }),
  );
}
