import { createFileRoute } from "@tanstack/react-router";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { SalesNotifications } from "@/components/sales/SalesNotifications";
import { Bell } from "lucide-react";
import { SalesPageHeader } from "@/components/sales/SalesLayout";
import { SettingsNotifications } from "@/components/settings/SettingsNotifications";
import { mouseHotDashboardName } from "@/lib/mousehot-notice-preferences";
import "./mousehot-settings.css";

export const Route = createFileRoute("/vendas/notificacoes")({
  head: () => ({ meta: [{ title: "Notificações | Mousefy" }] }),
  component: NotificationsPage,
});

function NotificationsPage() {
  const { user } = usePlatformAccess();
  return (
    <div className="settings-page">
      <SalesPageHeader
        icon={Bell}
        iconName="/vendas/notificacoes"
        title="Notificações"
        subtitle="Ative os avisos neste dispositivo e ajuste suas preferências."
      />
      {user && (
        <SalesNotifications
          key={user.id}
          renderSettings={({ approved, device, test }) => (
            <SettingsNotifications
              dashboard={mouseHotDashboardName(user.user_metadata)}
              metadata={user.user_metadata}
              approved={approved}
              device={device}
              pushTest={test}
            />
          )}
        />
      )}
    </div>
  );
}
