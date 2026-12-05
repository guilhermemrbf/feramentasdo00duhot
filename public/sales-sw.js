const pushDestinations = {
  promotion: "/assinatura",
  reminder: "/painel",
  update: "/vendas/notificacoes",
  automatic_post: "/automacao-instagram",
  automatic_alert: "/automacao-instagram?tab=alertas",
  automatic_story: "/automacao-instagram?tab=stories",
  security_login: "/configuracoes",
  tracking_report: "/vendas",
  sale_approved: "/vendas",
};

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
      data: { kind: data.kind },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const kind = event.notification.data?.kind;
  const path = Object.hasOwn(pushDestinations, kind) ? pushDestinations[kind] : "/vendas";
  const destination = new URL(path, self.location.origin);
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
