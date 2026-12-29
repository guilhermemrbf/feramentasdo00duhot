import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { parseReelDirectFlow } from "./reel-schedule-direct.ts";

const uuid = z.uuid();
const timestamp = z.iso.datetime({ offset: true });
const confirmed = z.literal(true).describe("Confirme somente após o usuário aprovar a operação.");
const scheduleMedia = {
  requestId: uuid.describe("Chave única. Reutilize a mesma chave ao repetir a mesma solicitação."),
  accountId: uuid,
  assetId: uuid,
  scheduledAt: timestamp.describe("Data e hora ISO 8601 com fuso."),
  confirmed,
};
const scheduledPost = {
  postId: uuid,
  expectedScheduledAt: timestamp.describe(
    "Horário observado na fila antes de confirmar a alteração.",
  ),
  confirmed,
};
export const schemas = {
  mousefy_schedule_reel: z.strictObject({
    ...scheduleMedia,
    coverAssetId: uuid,
    caption: z.string().trim().min(1).max(2200),
    direct: z
      .strictObject({
        keyword: z.string().trim().min(1).max(80),
        openingMessage: z.string().trim().min(1).max(900),
        deliveryText: z.string().trim().min(1).max(640),
        buttons: z
          .array(
            z.strictObject({
              title: z.string().trim().min(1).max(20),
              url: z.string().trim().min(1).max(870),
            }),
          )
          .min(1)
          .max(3),
      })
      .optional(),
  }),
  mousefy_schedule_story: z.strictObject(scheduleMedia),
  mousefy_reschedule_post: z.strictObject({ ...scheduledPost, scheduledAt: timestamp }),
  mousefy_cancel_post: z.strictObject(scheduledPost),
  mousefy_set_direct_rule_active: z.strictObject({ ruleId: uuid, active: z.boolean(), confirmed }),
};
type Operation = keyof typeof schemas;
type OperationGrant = { sub: string; wid: string; gid: string; client: string };
type OperationRpc = (args: {
  p_action: Operation;
  p_args: object;
  p_user: string;
  p_space: string;
  p_grant: string;
  p_client: string;
}) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

const descriptions: Record<Operation, string> = {
  mousefy_schedule_reel:
    "Agenda um Reel normal da biblioteca com capa e legenda, com fluxo do Direct opcional.",
  mousefy_schedule_story: "Agenda um Story automático da biblioteca do Drive, sem stickers.",
  mousefy_reschedule_post:
    "Altera o horário de um Reel normal ou Story automático que está na fila.",
  mousefy_cancel_post: "Cancela um Reel normal ou Story automático que está na fila.",
  mousefy_set_direct_rule_active:
    "Ativa ou pausa uma regra do Mousefy Direct no espaço autorizado.",
};

const names = Object.keys(schemas) as Operation[];
export const operationTools = names.map((name) => {
  const { $schema, ...inputSchema } = z.toJSONSchema(schemas[name], { io: "input" });
  return { name, description: descriptions[name], inputSchema };
});

const validatedResult = z
  .object({
    postId: uuid.optional(),
    ruleId: uuid.optional(),
    scheduleId: uuid.optional(),
    scheduledAt: timestamp.optional(),
    replayed: z.boolean().optional(),
    status: z.enum(["scheduled", "cancelled"]).optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Boolean(value.postId || value.ruleId || value.scheduleId));

const errors = new Map([
  ["workspace_access", "Seu acesso ou plano atual não permite essa operação no espaço."],
  ["account_not_connected", "Reconecte a conta do Instagram antes de agendar."],
  ["direct_not_connected", "Reconecte a conta do Instagram ao Mousefy Direct."],
  ["invalid_direct_material", "Confira a palavra-chave e os links HTTPS finais de entrega."],
  [
    "invalid_account_media_or_schedule",
    "Confira se o vídeo e a capa estão disponíveis e o horário é futuro.",
  ],
  ["invalid_story_program", "Escolha uma mídia disponível e um horário futuro de até 90 dias."],
  ["story_program_pending", "A conta já tem uma programação de Stories pendente."],
  ["story_media_already_used", "A mídia já faz parte de uma programação de Stories."],
  [
    "story_cycle_media_unavailable",
    "A mídia não está disponível na biblioteca de Stories desta conta.",
  ],
  ["story_cycle_slots_unavailable", "Já existe uma publicação agendada nesse horário."],
  [
    "schedule_slot_unavailable",
    "Já existe uma publicação agendada nesse horário ou a menos de um minuto dele.",
  ],
  ["daily_limit_exceeded", "O dia escolhido atingiu o limite de 10 Reels por conta."],
  [
    "instagram_reel_retry_reserved",
    "Já existe uma nova tentativa reservada para esse Reel ou horário.",
  ],
  ["mousefy_instagram_reels_queue_quota", "A fila de Reels atingiu o limite do plano."],
  ["mousefy_instagram_stories_queue_quota", "A fila de Stories atingiu o limite do plano."],
  ["operation_conflict", "A chave da solicitação já foi usada com dados diferentes."],
  ["media_already_scheduled", "Este Reel já foi agendado ou publicado nesta conta."],
  [
    "post_state_changed",
    "O agendamento mudou ou saiu da fila. Confira o estado atual antes de repetir.",
  ],
  ["direct_rule_conflict", "Já existe uma regra ativa para essa palavra-chave e publicação."],
]);
const fail = (message: string) => ({ ok: false as const, message });
const unavailable = "Não foi possível confirmar o resultado da operação.";
const directUnavailable = "O processamento do Mousefy Direct está indisponível.";

const execute: OperationRpc = async (args) => {
  const { supabaseAdmin } = await import("../integrations/supabase/client.server.ts");
  return (supabaseAdmin as unknown as SupabaseClient).rpc("mcp_operate", args);
};

export async function runOperation(
  name: string,
  args: unknown,
  grant: OperationGrant,
  rpc: OperationRpc = execute,
) {
  if (!names.some((operation) => operation === name)) return fail("Operação desconhecida.");
  const action = name as Operation;
  const schema = schemas[action];
  const parsed = schema.safeParse(args);
  if (!parsed.success) return fail("Revise os dados e confirme a operação antes de executá-la.");
  let payload: object = parsed.data;
  if (action === "mousefy_schedule_reel") {
    const reel = schemas.mousefy_schedule_reel.parse(args);
    if (reel.direct) {
      const flow = parseReelDirectFlow(reel.direct);
      if (!flow.payload) return fail(flow.error);
      if (!process.env.MANYCHAT_WORKER_SECRET) return fail(directUnavailable);
      payload = { ...reel, direct: flow.payload };
    }
  }
  if (
    action === "mousefy_set_direct_rule_active" &&
    schemas.mousefy_set_direct_rule_active.parse(args).active &&
    !process.env.MANYCHAT_WORKER_SECRET
  )
    return fail(directUnavailable);

  try {
    const { data, error } = await rpc({
      p_action: action,
      p_args: payload,
      p_user: grant.sub,
      p_space: grant.wid,
      p_grant: grant.gid,
      p_client: grant.client,
    });
    if (error) return fail(errors.get(error.message) ?? unavailable);
    const result = validatedResult.safeParse(data);
    if (!result.success) return fail(unavailable);
    return { ok: true as const, ...result.data };
  } catch {
    return fail(unavailable);
  }
}
