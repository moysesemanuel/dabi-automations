import type { Metadata } from "next";
import Link from "next/link";
import { api, apiGet } from "@/lib/api";
import type { Account, ContactDetail, ContactsPage } from "@/lib/types";
import { SubscriptionBadge, contactLabel, initials } from "@/components/contact-bits";
import { RelativeTime } from "@/components/relative-time";
import { ContactDialog } from "@/components/contact-dialog";

export const metadata: Metadata = { title: "Contatos" };
type SP = { q?: string; conta?: string; status?: string; pagina?: string; contato?: string };

export default async function ContactsPage({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<SP> }) {
  const { orgId } = await params;
  const sp = await searchParams;
  const base = `/o/${orgId}`;
  const page = Math.max(1, Number(sp.pagina) || 1);
  const qs = new URLSearchParams({ page: String(page), pageSize: "20" });
  if (sp.q?.trim()) qs.set("q", sp.q.trim());
  if (sp.conta) qs.set("accountId", sp.conta);
  if (sp.status === "SUBSCRIBED" || sp.status === "NOT_SUBSCRIBED") qs.set("status", sp.status);
  // Busca, filtros e paginação são feitos pelo servidor (API), sempre dentro da organização.
  const [accounts, listRes] = await Promise.all([apiGet<Account[]>(`/orgs/${orgId}/accounts`), api<ContactsPage>(`/orgs/${orgId}/contacts?${qs}`)]);
  // Falha da API (inclusive 404 de uma versão antiga do servidor, sem a rota) é erro desta tela com "Tentar de novo", não "página não encontrada".
  if (!listRes.ok) throw new Error(listRes.message);
  const list = listRes.data;
  const filtered = Boolean(sp.q?.trim() || sp.conta || sp.status);
  const link = (over: Partial<SP>) => {
    const m: Record<string, string | undefined> = { q: sp.q, conta: sp.conta, status: sp.status, pagina: undefined, contato: undefined, ...over };
    const u = new URLSearchParams(Object.entries(m).filter(([, v]) => v) as [string, string][]);
    return `${base}/contatos${u.size ? `?${u}` : ""}`;
  };

  // Ficha aberta (?contato=): busca o detalhe no servidor. ID inexistente ou de outra organização vira só "sem modal".
  let open: ContactDetail | null = null;
  if (sp.contato) { const r = await api<ContactDetail>(`/orgs/${orgId}/contacts/${encodeURIComponent(sp.contato)}`); if (r.ok) open = r.data; }
  const keep = sp.pagina && Number(sp.pagina) > 1 ? sp.pagina : undefined; // mesma página, mesmos filtros

  return (
    <>
      {open && <ContactDialog c={open} closeHref={link({ pagina: keep })} automationHref={open.lastAutomation ? `${base}/automacoes/${open.lastAutomation.id}` : null} />}
      <p className="muted">Pessoas que comentaram uma palavra-chave e dispararam uma das suas automações.</p>
      <p className="alert warn" role="note">A inscrição ainda não é registrada: o DaBiChat processa só comentários, e um comentário ou uma mensagem enviada não tornam a pessoa inscrita. Por isso todos aparecem como “Não inscrito”.</p>

      <form className="toolbar filters" method="get" role="search" aria-label="Pesquisar e filtrar contatos">
        <label className="grow"><span className="sr-only">Pesquisar por @usuário</span><input type="search" name="q" placeholder="Pesquisar por @usuário" defaultValue={sp.q ?? ""} maxLength={64} /></label>
        <label><span className="sr-only">Conta do Instagram</span>
          <select name="conta" defaultValue={sp.conta ?? ""}><option value="">Todas as contas</option>{accounts.map((a) => <option key={a.id} value={a.id}>@{a.username}</option>)}</select></label>
        <label><span className="sr-only">Status da inscrição</span>
          <select name="status" defaultValue={sp.status ?? ""}><option value="">Todos os status</option><option value="NOT_SUBSCRIBED">Não inscrito</option><option value="SUBSCRIBED">Inscrito</option></select></label>
        <button className="btn primary">Filtrar</button>
        {filtered && <Link className="btn" href={`${base}/contatos`}>Limpar</Link>}
      </form>

      <p className="muted" role="status">{list.total} {list.total === 1 ? "contato" : "contatos"}{filtered ? " encontrados" : ""}</p>

      {list.total === 0 ? (
        <div className="card empty">
          <h2>{filtered ? "Nenhum contato encontrado" : "Ainda não há contatos"}</h2>
          <p>{filtered ? "Nenhum contato corresponde à busca ou aos filtros." : "Os contatos aparecem aqui quando alguém comenta uma palavra-chave e dispara uma automação ativa."}</p>
          {filtered ? <Link className="btn" href={`${base}/contatos`}>Limpar filtros</Link> : <Link className="btn primary" href={`${base}/automacoes/nova`}>Nova automação</Link>}
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th scope="col">Contato</th><th scope="col">Conta do Instagram</th><th scope="col">Status da inscrição</th><th scope="col">Inscrito em</th></tr></thead>
            <tbody>
              {list.items.map((c) => (
                <tr key={c.id}>
                  <td><Link id={`contact-${c.id}`} className="org-link" scroll={false} href={link({ pagina: keep, contato: c.id })}><span className="avatar sm" aria-hidden="true">{initials(c.username)}</span>{contactLabel(c.username)}</Link></td>
                  <td>@{c.account.username}</td>
                  <td><SubscriptionBadge s={c.subscription} /></td>
                  <td>{c.subscribedAt ? <RelativeTime iso={c.subscribedAt} /> : <span className="muted" title="Sem inscrição registrada">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {list.total > 0 && (
        <div className="pager">
          <span className="muted">Página {list.page} de {list.totalPages}</span>
          <div className="row">
            {list.page > 1 ? <Link className="btn small" href={link({ pagina: String(list.page - 1) })}>← Anterior</Link> : <span className="btn small" aria-disabled="true">← Anterior</span>}
            {list.page < list.totalPages ? <Link className="btn small" href={link({ pagina: String(list.page + 1) })}>Próxima →</Link> : <span className="btn small" aria-disabled="true">Próxima →</span>}
          </div>
        </div>
      )}
    </>
  );
}
