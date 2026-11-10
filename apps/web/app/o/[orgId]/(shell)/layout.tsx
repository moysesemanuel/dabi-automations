import { notFound } from "next/navigation";
import { apiGet } from "@/lib/api";
import type { Membership, Profile } from "@/lib/types";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { TopbarTitle } from "@/components/topbar-title";
import { Nav } from "@/components/nav";
import { AccountMenu } from "@/components/account-menu";
import { ThemeDialog } from "@/components/theme-dialog";
import { logout } from "../../../actions";

export default async function OrgLayout({ children, params }: { children: React.ReactNode; params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const [memberships, profile] = await Promise.all([apiGet<Membership[]>("/me"), apiGet<Profile>("/me/profile")]);
  // Plano FICTÍCIO, só visual (ainda não existem planos nem cobrança). Trocar por dado real quando houver.
  const planLabel = "Free";
  // Só mostra organizações das quais a pessoa participa (a API também confere a cada chamada).
  const current = memberships.find((m) => m.organization.id === orgId);
  if (!current) notFound();

  return (
    <div className="shell">
      <a className="skip-link" href="#conteudo">Pular para o conteúdo</a>
      <aside className="sidebar">
        <div className="brand"><Logo height={64} /></div>
        <AccountMenu current={current.organization} orgs={memberships.map((m) => m.organization)} planLabel={planLabel} base={`/o/${orgId}`} />
        <Nav orgId={orgId} canManageTeam={current.role === "OWNER" || current.role === "ADMIN"} />
        <div className="side-foot">
          <nav className="side-links" aria-label="Conta e ajuda">
            <Link href={`/o/${orgId}/perfil`}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0" /></svg>Meu perfil</Link>
            <Link href={`/o/${orgId}/ajuda`}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01" /></svg>Ajuda</Link>
          </nav>
          <div className="row">
            <ThemeDialog />
            <form action={logout}><button className="btn ghost small">Sair</button></form>
          </div>
        </div>
      </aside>
      <div className="main-wrap">
        <header className="topbar"><TopbarTitle /></header>
        <main className="main" id="conteudo" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}
