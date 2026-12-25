const pushDestinations = {
  promotion: "/assinatura",
  reminder: "/painel",
  update: "/vendas/notificacoes",
  automatic_post: "/automacao-instagram",
  automatic_publication: "/automacao-instagram?tab=historico",
  automatic_rescheduled: "/automacao-instagram?tab=publicacoes",
  automatic_alert: "/automacao-instagram?tab=alertas",
  automatic_story: "/automacao-instagram?tab=stories",
  security_login: "/configuracoes",
  tracking_report: "/vendas",
  sale_approved: "/vendas",
};

function validBatch(data) {
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  return [data.programId, data.accountId, data.workspaceId].every(
    (id) => typeof id === "string" && uuid.test(id),
  );
}

// Este worker só cuida de avisos e pode ser atualizado com o app aberto.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    /* The fallback remains visible. */
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Mousefy", {
      body: data.body || "Confira as novidades no painel.",
      icon: "/brand/pwa-192.png",
      badge: "/brand/push-badge.png",
      tag: data.tag || "mousehot-sales",
      data: {
        kind: data.kind,
        programId: data.programId,
        accountId: data.accountId,
        workspaceId: data.workspaceId,
      },
      ...(data.kind === "automatic_story" && validBatch(data)
        ? {
            actions: [
              { action: "repeat_story_batch", title: "Repetir lote" },
              { action: "new_story_batch", title: "Novo lote" },
            ],
          }
        : {}),
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const kind = event.notification.data?.kind;
  const path = Object.hasOwn(pushDestinations, kind) ? pushDestinations[kind] : "/vendas";
  const destination = new URL(path, self.location.origin);
  const data = event.notification.data ?? {};
  if (kind === "automatic_story" && validBatch(data)) {
    destination.searchParams.set("storyProgram", data.programId);
    destination.searchParams.set("storyAccount", data.accountId);
    destination.searchParams.set("storyWorkspace", data.workspaceId);
    if (event.action === "repeat_story_batch" || event.action === "new_story_batch")
      destination.searchParams.set("storyAction", event.action);
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const appWindows = windows.filter(
        (client) => new URL(client.url).origin === destination.origin,
      );
      const existing = appWindows.find((client) => {
        const url = new URL(client.url);
        return url.pathname === destination.pathname && url.search === destination.search;
      });
      const background = appWindows.find(
        (client) =>
          client.visibilityState === "hidden" &&
          new URL(client.url).pathname === "/painel" &&
          typeof client.navigate === "function",
      );
      try {
        const target = existing ?? (background && (await background.navigate(destination.href)));
        if (target) return await target.focus();
      } catch {
        // The window may have closed since matchAll.
      }
      return self.clients.openWindow(destination.href);
    })(),
  );
});
