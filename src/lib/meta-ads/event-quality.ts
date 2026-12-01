export const META_QUALITY_PARAMETERS = {
  event_id: "ID do evento",
  event_source_url: "URL do evento",
  fbc: "Identificador do clique (fbc)",
  fbp: "Identificador do navegador (fbp)",
  em: "E-mail",
  ph: "Telefone",
  external_id: "ID externo",
  client_ip_address: "Endereço IP",
  client_user_agent: "Agente do navegador",
};

type MetaQualityParameter = keyof typeof META_QUALITY_PARAMETERS;
export type MetaQualityCoverage = Partial<Record<MetaQualityParameter, number>>;

const parameters = Object.keys(META_QUALITY_PARAMETERS) as MetaQualityParameter[];

function present(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => typeof item === "string" && item.trim());
  return typeof value === "string" && Boolean(value.trim());
}

export function metaQualityFields(payload: {
  event_id?: unknown;
  event_source_url?: unknown;
  user_data?: Record<string, unknown>;
}) {
  return parameters.filter((key) =>
    present(
      key === "event_id" || key === "event_source_url" ? payload[key] : payload.user_data?.[key],
    ),
  );
}

export function metaQualityScore(sample: number, coverage: MetaQualityCoverage) {
  if (!sample) return null;
  const presentFields = parameters.reduce((sum, field) => sum + (coverage[field] ?? 0), 0);
  return Math.round((presentFields / (sample * parameters.length)) * 100);
}
