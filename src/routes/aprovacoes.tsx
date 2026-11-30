import { Clock3 } from "lucide-react";
import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { TrialInviteForm } from "@/components/access/TrialInviteForm";

export const Route = createFileRoute("/aprovacoes")({
  head: () => ({
    meta: [{ title: "Convites de teste | Mousefy" }, { name: "robots", content: "noindex" }],
  }),
  component: TrialInvitesPage,
});

function TrialInvitesPage() {
  return (
    <AppShell>
      <main className="admin-workspace mx-auto max-w-7xl p-4 sm:p-8">
        <header className="operate-heading">
          <div>
            <h1>Convites de teste</h1>
            <p>Gere um link individual para experimentar as ferramentas do Mousefy.</p>
          </div>
        </header>
        <section id="convites" className="admin-section" aria-labelledby="admin-invites">
          <div className="admin-section-heading">
            <h2 id="admin-invites">
              <Clock3 size={20} aria-hidden /> Teste de 20 minutos
            </h2>
          </div>
          <div className="admin-invite-form">
            <TrialInviteForm />
          </div>
        </section>
      </main>
    </AppShell>
  );
}
