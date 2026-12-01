type HealthGroup = "operational" | "attention" | "interrupted" | "unchecked";
type Explanation = {
  group: HealthGroup;
  label: string;
  reason: string;
  action?: string;
};

const permission: Explanation = {
  group: "attention",
  label: "Permissão de métricas",
  reason:
    "A Meta não concedeu ao Mousefy a permissão necessária para uma consulta de métricas. A conta pode continuar acessível no Instagram e apta a publicar.",
  action: "Em Resultados, confira a opção Autorizar métricas para esta conta.",
};

const interrupted: Explanation = {
  group: "interrupted",
  label: "Reconexão necessária",
  reason: "A autorização salva para esta conta não permite mais que o Mousefy a acesse.",
  action: "Abra Contas do Instagram e reconecte a conta.",
};

const pending: Explanation = {
  group: "unchecked",
  label: "Aguardando verificação",
  reason: "Ainda não há uma verificação recente para informar a saúde desta conta.",
  action: "Aguarde a próxima sincronização automática.",
};

const review: Explanation = {
  group: "attention",
  label: "Verificação necessária",
  reason:
    "O Mousefy não conseguiu confirmar o estado da conexão. A Meta pode exigir uma confirmação na própria conta.",
  action: "Entre na conta no Instagram, confira o Status da Conta e as solicitações de segurança.",
};

const explanations: Record<string, Explanation> = {
  connected: {
    group: "operational",
    label: "Acesso verificado",
    reason: "O Mousefy conseguiu consultar dados desta conta na última verificação registrada.",
  },
  pending,
  permission,
  missing_permissions: permission,
  reconnect: interrupted,
  expired: {
    ...interrupted,
    label: "Autorização expirada",
    reason: "A autorização entre o Mousefy e o Instagram expirou.",
  },
  revoked: {
    ...interrupted,
    label: "Autorização revogada",
    reason:
      "O acesso da integração foi revogado. O registro disponível não informa quem retirou a autorização.",
  },
  disconnected: {
    ...interrupted,
    label: "Conta desconectada",
    reason: "A conta consta como desconectada no Mousefy.",
  },
  account_unavailable: {
    ...review,
    label: "Conta indisponível para consulta",
    reason:
      "A Meta não disponibilizou o perfil para esta consulta. A causa e o estado da conta no Instagram ainda precisam ser confirmados.",
  },
  manual_review: review,
  rate_limited: {
    group: "attention",
    label: "Limite temporário de consultas",
    reason: "A Meta aplicou um limite à frequência das consultas feitas pelo Mousefy.",
    action: "Aguarde a próxima tentativa automática.",
  },
  request_blocked: {
    ...review,
    label: "Consulta bloqueada pela Meta",
    reason:
      "A Meta bloqueou temporariamente esta consulta. A resposta não informa o motivo específico nem confirma uma suspensão da conta.",
  },
  temporary: {
    group: "attention",
    label: "Consulta temporariamente indisponível",
    reason: "A última tentativa de coleta não pôde ser concluída com a resposta disponível.",
    action: "Aguarde a próxima tentativa automática.",
  },
  publishing_restricted: {
    ...review,
    label: "Restrição de publicação confirmada",
    reason:
      "A Meta confirmou uma limitação de publicação para esta conta. Consulte o Status da Conta para ver o motivo, se a Meta o informar.",
  },
  account_suspended_confirmed: {
    ...review,
    group: "interrupted",
    label: "Suspensão confirmada",
    reason:
      "O registro indica que a Meta confirmou a suspensão. O motivo detalhado depende do aviso oficial no Instagram.",
  },
  publication_failure: {
    group: "attention",
    label: "Falha de publicação",
    reason:
      "O Automatic Post registrou uma falha ou uma resposta inconclusiva para uma publicação desta conta.",
    action:
      "Confira a fila e o Instagram para verificar se a publicação saiu antes de tentar novamente.",
  },
};

export function explainInstagramAlert(health: string) {
  return Object.hasOwn(explanations, health) ? explanations[health] : pending;
}

type HealthObservation = { health?: string | null; last_profile_at?: string | null };

export function instagramAccountObservation(profile: HealthObservation, now: number) {
  const sampled = Date.parse(profile.last_profile_at ?? "");
  if (
    profile.health === "connected" &&
    (!Number.isFinite(sampled) || now - sampled > 24 * 60 * 60 * 1000)
  ) {
    return pending;
  }
  return explainInstagramAlert(profile.health ?? "pending");
}

export function instagramOperationSummary(profiles: HealthObservation[], now: number) {
  const counts = { operational: 0, attention: 0, interrupted: 0, unchecked: 0 };
  for (const profile of profiles) {
    counts[instagramAccountObservation(profile, now).group]++;
  }
  const checked = profiles.length - counts.unchecked;
  return {
    ...counts,
    checked,
    percent: checked === 0 ? null : Math.round((counts.operational / checked) * 100),
  };
}
