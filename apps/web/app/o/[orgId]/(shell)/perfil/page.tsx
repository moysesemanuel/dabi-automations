import type { Metadata } from "next";
import { apiGet } from "@/lib/api";
import type { Membership, Profile } from "@/lib/types";
import { ThemeDialog } from "@/components/theme-dialog";
import { logout } from "../../../../actions";

export const metadata: Metadata = { title: "Meu perfil" };
const ROLE = { OWNER: "Proprietário", ADMIN: "Administrador", MEMBER: "Membro" } as const;

export default async function ProfilePage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const [profile, memberships] = await Promise.all([apiGet<Profile>("/me/profile"), apiGet<Membership[]>("/me")]);
  const current = memberships.find((m) => m.organization.id === orgId);
  return (
    <>
      <div className="page-head"><div><h1>Meu perfil</h1><p>Seus dados de acesso e preferências.</p></div></div>
      <section className="card" aria-labelledby="p-id">
        <h2 id="p-id">Dados</h2>
        <dl className="kv">
          <dt>Nome</dt><dd>{profile.name ?? <span className="muted">não informado</span>}</dd>
          <dt>E-mail</dt><dd>{profile.email}</dd>
          <dt>Organização</dt><dd>{current?.organization.name}</dd>
          <dt>Papel</dt><dd>{current ? ROLE[current.role] : ""}</dd>
        </dl>
      </section>
      <section className="card" aria-labelledby="p-pref">
        <h2 id="p-pref">Preferências</h2>
        <div className="row"><span>Aparência</span><ThemeDialog /></div>
      </section>
      <form action={logout}><button className="btn">Sair da conta</button></form>
    </>
  );
}
