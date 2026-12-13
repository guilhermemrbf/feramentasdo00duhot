import { adapters, readPaymentBody, protect } from "./payment-adapters.server.ts";
import { isLookupProvider, type NativeProvider } from "./payment-gateways.ts";
import { createHash } from "node:crypto";

type Connection = {
  id: string;
  gateway: NativeProvider;
  revision: string;
  secret: string;
  encryptionKey?: Buffer;
};
type Store = {
  fetchTransaction?: typeof fetch;
  reserve: (id: string) => Promise<Connection | "limited" | null>;
  reject: (id: string) => Promise<void>;
  save: (
    connection: Connection,
    kind: string,
    dedup: string,
    encrypted: string,
    data: object | null,
  ) => Promise<string | null>;
  process: (id: string) => Promise<string>;
};
export async function receivePayment(request: Request, id: string, store: Store) {
  const reply = (status: number) =>
    new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) return reply(401);
  try {
    const connection = await store.reserve(id);
    // These providers stop retrying on 4xx. Temporary saturation must allow redelivery.
    if (connection === "limited") return reply(503);
    if (!connection) return reply(401);
    const body = await readPaymentBody(request);
    if (typeof body === "number") {
      await store.reject(id);
      return reply(body);
    }
    if (isLookupProvider(connection.gateway)) {
      const { confirmTransaction } = await import("./payment-lookup.server.ts");
      const verified = await confirmTransaction(
        connection.gateway,
        body,
        connection.secret,
        store.fetchTransaction,
      );
      if (!verified) {
        await store.reject(id);
        return reply(422);
      }
      const kind = "lookup." + verified.status;
      const digest = createHash("sha256")
        .update(JSON.stringify([id, connection.gateway, kind, verified.transaction]))
        .digest("hex");
      const eventId = await store.save(
        connection,
        kind,
        digest,
        protect(body.toString("base64"), id + ":" + digest, connection.encryptionKey),
        verified,
      );
      if (!eventId) return reply(401);
      return reply(["processed", "ignored"].includes(await store.process(eventId)) ? 200 : 503);
    }
    const result = adapters[connection.gateway].read(
      body,
      request.headers.get("x-webhook-signature"),
      connection.secret,
    );
    if (result.kind === "invalid" || result.kind === "unauthorized") {
      await store.reject(id);
      return reply(result.kind === "unauthorized" ? 401 : 422);
    }
    const data = result.kind === "payment.confirmed" ? result : null;
    const event = data?.kind ?? (JSON.parse(body.toString("utf8")).event as string);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          id,
          connection.gateway,
          event,
          data?.transaction ?? body.toString("base64"),
        ]),
      )
      .digest("hex");
    const eventId = await store.save(
      connection,
      result.kind === "review" && (event === "payment.confirmed" || event.startsWith("lookup."))
        ? "review"
        : event,
      digest,
      protect(body.toString("base64"), id + ":" + digest, connection.encryptionKey),
      data,
    );
    if (!eventId) return reply(401);
    if (data && (await store.process(eventId)) !== "processed") return reply(503);
    return reply(200);
  } catch {
    return reply(503);
  }
}
