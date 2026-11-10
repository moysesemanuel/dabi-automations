import { apiGet } from "@/lib/api";
import type { Membership, Overview } from "@/lib/types";
import { OrgTable, type OrgRow } from "@/components/org-table";

const ROLE = { OWNER: "Proprietário", ADMIN: "Administrador", MEMBER: "Membro" } as const;
const PLAN = "Free"; // plano FICTÍCIO, só visual (ainda não há planos)

/** Depois de entrar: escolha da conta (organização). */
export default async function Home() {
  const memberships = await apiGet<Membership[]>("/me");
  const rows: OrgRow[] = await Promise.all(memberships.map(async (m) => {
    const o = await apiGet<Overview>(`/orgs/${m.organization.id}/overview`).catch(() => null);
    return { id: m.organization.id, name: m.organization.name, plan: PLAN, role: ROLE[m.role], accounts: o?.accounts ?? null };
  }));
  return (
    <>
      <h1 className="sr-only">Suas contas</h1>
      {rows.length > 0 ? <OrgTable rows={rows} helpHref={`/o/${rows[0].id}/ajuda`} /> : (
        <div className="card"><p className="muted">Sua conta ainda não faz parte de nenhuma organização. Peça acesso a quem administra o DaBiChat.</p></div>
      )}
    </>
  );
}
