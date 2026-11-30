import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SalesPageHeader } from "@/components/sales/SalesLayout";
import { AdminPushPanel } from "@/components/sales/AdminPushPanel";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { SalesNotifications } from "@/components/sales/SalesNotifications";

export const Route = createFileRoute("/vendas/notificacoes")({
  head: () => ({ meta: [{ title: "Notificações | Mousefy" }] }),
  component: NotificationsPage,
});

function NotificationsPage() {
  const { status } = usePlatformAccess();
  const [revision, setRevision] = useState(0);
  return (
    <>
      <SalesPageHeader
        title="Notificações"
        subtitle="Escolha quais alertas você quer receber neste dispositivo."
      />
      <SalesNotifications key={revision} />
      {status === "admin" && <AdminPushPanel onReady={() => setRevision((value) => value + 1)} />}
    </>
  );
}
