import Link from "next/link";
import { apiGet } from "@/lib/api";
import type { Membership, Overview, Profile } from "@/lib/types";
import { Logo } from "@/components/logo";
import { OrgTable, type OrgRow } from "@/components/org-table";
import { logout } from "./actions";

const ROLE = { OWNER: "Proprietário", ADMIN: "Administrador", MEMBER: "Membro" } as const;
const PLAN = "Free"; // plano FICTÍCIO, só visual (ainda não há planos)

/** Depois de entrar: escolha da conta (organização). */
export default async function Home() {
  const [memberships, profile] = await Promise.all([apiGet<Membership[]>("/me"), apiGet<Profile>("/me/profile")]);
  const rows: OrgRow[] = await Promise.all(memberships.map(async (m) => {
    const o = await apiGet<Overview>(`/orgs/${m.organization.id}/overview`).catch(() => null);
    return { id: m.organization.id, name: m.organization.name, plan: PLAN, role: ROLE[m.role], accounts: o?.accounts ?? null, automations: o?.automations.active ?? null };
  }));
  const who = profile.name ?? profile.email;
  return (
    <div className="picker">
      <header className="picker-top">
        <Logo height={40} />
        <div className="picker-user">
          <span className="avatar sm" aria-hidden="true">{(who.trim()[0] ?? "?").toUpperCase()}</span>
          <span>{who}</span>
          <form action={logout}><button className="btn ghost small">Sair</button></form>
        </div>
      </header>
      <main className="picker-main">
        <h1>Suas contas</h1>
        {rows.length > 0 ? <OrgTable rows={rows} /> : (
          <div className="card"><p className="muted">Sua conta ainda não faz parte de nenhuma organização. Peça acesso a quem administra o DaBiChat.</p></div>
        )}
        {rows.length > 0 && <Link className="picker-help" href={`/o/${rows[0].id}/ajuda`}>Ajuda</Link>}
      </main>
    </div>
  );
}
