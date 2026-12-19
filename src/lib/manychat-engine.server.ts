import { timingSafeEqual } from "node:crypto";

export function authorizedWorker(header: string | null, secret?: string) {
  if (!secret || !header) return false;
  const actual = Buffer.from(header);
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

type Claim = {
  id: string;
  lease: string;
  connectionId: string;
  type: "private" | "message";
  recipient: string;
  text: string;
  follow?: boolean;
  directOpen?: boolean;
  quickReplies?: string[];
  buttons?: { title: string; url: string }[] | null;
};

type Result = "accepted" | "failed" | "uncertain" | "retry";

export async function runManychatStep(
  rpc: (name: string, args?: Record<string, unknown>) => Promise<unknown>,
  send: (
    action: Omit<Claim, "lease" | "id" | "buttons"> & { buttons?: NonNullable<Claim["buttons"]> },
    check: () => Promise<boolean>,
  ) => Promise<string | { pending: string }>,
) {
  const job = (await rpc("manychat_claim")) as Claim | { status: "blocked" } | null;
  if (!job) return "idle";
  if ("status" in job) return job.status;

  let result: Result = "uncertain";
  let mid: string | null = null;
  let retryAfter = 0;
  let pending = false;
  let windowClosed = false;
  try {
    const { connectionId, type, recipient, text } = job;
    const sent = await send(
      {
        connectionId,
        type,
        recipient,
        text,
        ...(job.quickReplies ? { quickReplies: job.quickReplies } : {}),
        ...(job.directOpen ? { directOpen: true } : {}),
        ...(job.follow ? { follow: true } : {}),
        ...(job.buttons ? { buttons: job.buttons } : {}),
      },
      async () => (await rpc("manychat_can_send", { p_id: job.id, p_lease: job.lease })) === true,
    );
    if (typeof sent !== "string" && sent?.pending) {
      mid = sent.pending;
      pending = true;
    } else mid = typeof sent === "string" ? sent : null;
    if (mid) result = "accepted";
  } catch (error) {
    const failure = error as { kind?: string; retryAfter?: number; reason?: string } | null;
    windowClosed = failure?.reason === "window_closed";
    if (failure?.kind === "permanent") result = "failed";
    if (failure?.kind === "retry") {
      result = "retry";
      const seconds = failure.retryAfter;
      if (seconds && Number.isFinite(seconds) && seconds > 0) {
        retryAfter = Math.min(2147483647, Math.ceil(seconds));
      }
    }
  }
  // Never retry the send on a database error. An abandoned lease requires review.
  const saved = await rpc("manychat_finish", {
    p_id: job.id,
    p_lease: job.lease,
    p_result: pending ? "waiting_follow" : windowClosed ? "window_closed" : result,
    p_mid: mid,
    p_retry_after: retryAfter,
  });
  if (saved !== true) throw new Error("Não foi possível confirmar o processamento.");
  return result;
}

// A mesma rotina de envio, com reserva e verificação próprias do piloto.
export function runGmrStep(
  rpc: Parameters<typeof runManychatStep>[0],
  send: Parameters<typeof runManychatStep>[1],
  rule: string,
) {
  return runManychatStep((name, args) => {
    if (name === "manychat_claim") return rpc("gmr_claim", { p_rule: rule });
    if (name === "manychat_can_send") return rpc("gmr_can_send", { ...args, p_rule: rule });
    if (name === "manychat_finish") return rpc("gmr_finish", args);
    throw new Error("Operação de fila inválida.");
  }, send);
}
