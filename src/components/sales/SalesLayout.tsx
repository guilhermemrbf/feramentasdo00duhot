import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { NavIcon } from "@/components/NavIcon";
import { AppShell } from "@/components/AppShell";
import "./scalehot.css";

export function SalesLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell>
      <main className="scalehot-surface mx-auto w-full min-w-0 max-w-[1600px] px-4 py-4 sm:px-6">
        {children}
      </main>
    </AppShell>
  );
}

export function SalesPageHeader({
  title,
  subtitle,
  icon,
  iconName,
}: {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  iconName: string;
}) {
  return (
    <header className="operate-heading">
      <div>
        <h1 className="flex items-center gap-3">
          <NavIcon name={iconName} icon={icon} size="large" />
          {title}
        </h1>
        <p>{subtitle}</p>
      </div>
    </header>
  );
}
