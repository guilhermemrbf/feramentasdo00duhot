import { salesService as db, processSalesPush } from "./sales.server";
import { unprotect } from "./payment-adapters.server";
import { receivePayment } from "./payment-receiver.server";

export async function paymentKeys(id: string) {
  const { data, error } = await db.rpc("payment_keys", { p_id: id });
  if (error || !/^[a-f0-9]{64}$/.test(data?.key) || !/^[a-f0-9]{64}$/.test(data?.fingerprint))
    throw new Error("Proteção de pagamentos indisponível.");
  return {
    encryptionKey: Buffer.from(data.key, "hex"),
    fingerprintKey: Buffer.from(data.fingerprint, "hex"),
  };
}

export async function processPayment(event: string, connection: string, owner: string) {
  const { data, error } = await db.rpc("payment_process", {
    p_event: event,
    p_connection: connection,
    p_owner: owner,
  });
  if (error || !data) throw new Error("Não foi possível processar o evento.");
  if (data.sale) await processSalesPush(data.sale).catch(() => undefined);
  return data.status as string;
}

export function receiveSignedPayment(request: Request, id: string) {
  let owner = "";
  return receivePayment(request, id, {
    async reserve() {
      const { data: status, error } = await db.rpc("payment_reserve", { p_id: id });
      if (error) throw error;
      if (status !== "ok") return status === "limited" ? "limited" : null;
      const res = await db
        .from("payment_integrations")
        .select("gateway,user_id,encrypted_secret,revision")
        .eq("id", id)
        .single();
      if (res.error) throw res.error;
      const row = res.data;
      owner = row.user_id;
      const { encryptionKey } = await paymentKeys(id);
      return {
        id,
        gateway: row.gateway,
        revision: row.revision,
        encryptionKey,
        secret: unprotect(row.encrypted_secret, [owner, id, row.gateway].join(":"), encryptionKey),
      };
    },
    async reject() {
      await db.from("payment_integration_logs").insert({ integration_id: id, action: "rejected" });
    },
    async save(connection, kind, dedup, body, payload) {
      const { data, error } = await db.rpc("payment_receive", {
        p_id: id,
        p_revision: connection.revision,
        p_kind: kind,
        p_dedup: dedup,
        p_body: body,
        p_data: payload,
      });
      if (error) throw error;
      return data;
    },
    process: (event) => processPayment(event, id, owner),
  });
}
