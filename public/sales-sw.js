const pushDestinations = {
  promotion: "/assinatura",
  reminder: "/painel",
  update: "/vendas/notificacoes",
  automatic_post: "/automacao-instagram",
  automatic_alert: "/automacao-instagram?tab=alertas",
  automatic_story: "/automacao-instagram?tab=stories",
  tracking_report: "/vendas",
};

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
      const existing = windows.find(
        (client) =>
          new URL(client.url).pathname === destination.pathname &&
          new URL(client.url).search === destination.search,
      );
      if (existing) return existing.focus();
      return self.clients.openWindow(destination.href);
    })(),
  );
});
