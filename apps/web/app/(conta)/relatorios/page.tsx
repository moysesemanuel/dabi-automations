import type { Metadata } from "next";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import type { History, Membership } from "@/lib/types";

export const metadata: Metadata = { title: "Relatórios de mensagens" };

/** Falhas e envios incertos dos últimos 7 dias (as 50 mais recentes de cada tipo; a API não filtra por período). */
async function problems(orgId: string): Promise<number> {
  const since = Date.now() - 7 * 86_400_000;
  const count = async (path: string) => {
    const h = await apiGet<History>(`/orgs/${orgId}/${path}?pageSize=50`).catch(() => null);
    return h ? h.items.filter((i) => (i.status === "FAILED" || i.status === "UNKNOWN") && new Date(i.createdAt).getTime() >= since).length : 0;
  };
  return (await count("deliveries")) + (await count("public-replies"));
}

export default async function Page() {
  const memberships = await apiGet<Membership[]>("/me");
  const rows = await Promise.all(memberships.map(async (m) => ({ id: m.organization.id, name: m.organization.name, n: await problems(m.organization.id) })));
  const bad = rows.filter((r) => r.n > 0);
  return (
    <section className="report" aria-labelledby="rp-t">
      <h1 id="rp-t">Monitoramento de entrega de mensagens</h1>
      <p className="muted">Este relatório ajuda a acompanhar mensagens privadas e respostas públicas que falharam ou ficaram com resultado incerto nos últimos 7 dias, somando todas as suas contas.</p>
      {bad.length === 0 ? (
        <div className="card report-card">
          <span className="report-ico" aria-hidden="true">😃</span>
          <h2>Boas notícias!</h2>
          <p>A última semana está sem falhas.</p>
          <p className="muted">Nenhum envio falhou ou ficou incerto nos últimos 7 dias. Ainda assim, vale conferir esta página de vez em quando.</p>
        </div>
      ) : (
        <div className="card report-card">
          <h2>{bad.reduce((s, r) => s + r.n, 0)} envio(s) precisam de atenção</h2>
          <ul className="plain-list report-list">
            {bad.map((r) => <li key={r.id}><span>{r.name}</span><strong>{r.n}</strong><Link href={`/o/${r.id}/historico`}>Ver histórico</Link></li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
