type HealthCopy = {
  label: string;
  action?: string;
  reconnect?: boolean;
};

export const instagramHealthLabels: Record<string, HealthCopy> = {
  connected: { label: "Conta operacional" },
  disconnected: { label: "Conta desconectada" },
  pending: { label: "Aguardando a primeira sincronização" },
  permission: {
    label: "Permissão necessária",
    action: "Autorize o acesso às métricas.",
    reconnect: true,
  },
  missing_permissions: {
    label: "Permissão necessária",
    action: "Autorize o acesso às métricas.",
    reconnect: true,
  },
  reconnect: {
    label: "Reconexão necessária",
    action: "Reconecte sua conta do Instagram.",
    reconnect: true,
  },
  token_expired: {
    label: "Autorização expirada",
    action: "Reconecte sua conta do Instagram.",
    reconnect: true,
  },
  authorization_revoked: {
    label: "Autorização revogada",
    action: "Reconecte sua conta do Instagram.",
    reconnect: true,
  },
  temporary: { label: "Atualização pendente", action: "A próxima tentativa será automática." },
  temporary_error: {
    label: "Atualização pendente",
    action: "A próxima tentativa será automática.",
  },
  rate_limited: {
    label: "Limite de requisições",
    action: "Aguarde a próxima tentativa automática.",
  },
  publishing_restricted: {
    label: "Restrição de publicação confirmada",
    action: "Confira o Status da Conta no Instagram.",
  },
  account_unavailable: {
    label: "Conta temporariamente indisponível",
    action: "Confira o Status da Conta no Instagram.",
  },
  account_suspended_confirmed: {
    label: "Suspensão confirmada",
    action: "Confira o Status da Conta no Instagram.",
  },
  manual_review_required: {
    label: "Aguardando verificação",
    action: "Confira o Status da Conta no Instagram.",
  },
  publishing_failed: {
    label: "Falha de publicação",
    action: "Confira os detalhes da tarefa de publicação.",
  },
  publication_failed: {
    label: "Falha de publicação",
    action: "Confira os detalhes da tarefa de publicação.",
  },
  stale: { label: "Sincronização atrasada", action: "Solicite uma atualização das métricas." },
};

export function instagramHealthCopy(health: string) {
  const known = Object.hasOwn(instagramHealthLabels, health)
    ? instagramHealthLabels[health]
    : undefined;
  return {
    reconnect: false,
    ...(known ?? {
      label: "Aguardando verificação",
      action: "Confira o Status da Conta no Instagram.",
    }),
  };
}

type ProfileMetrics = {
  username: string;
  connection_status?: string;
  followers: number | null;
  reel_views: number | null;
};

export function summarizeInstagramProfiles<T extends ProfileMetrics>(profiles: readonly T[]) {
  const connected = profiles.filter((profile) => profile.connection_status === "connected");
  const summarize = (key: "followers" | "reel_views") => {
    let measured = 0;
    let total = 0;
    let leader: T | undefined;
    let highest = -1;
    for (const profile of connected) {
      const value = profile[key];
      if (value == null) continue;
      measured++;
      total += value;
      if (value > highest) {
        leader = profile;
        highest = value;
      }
    }
    return { measured, total: measured ? total : null, leader };
  };
  return {
    connected: connected.length,
    followers: summarize("followers"),
    reel_views: summarize("reel_views"),
  };
}

export function instagramCdnImage(raw: string | null | undefined) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    if (!/(^|\.)(cdninstagram\.com|fbcdn\.net|instagram\.com)$/.test(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}
