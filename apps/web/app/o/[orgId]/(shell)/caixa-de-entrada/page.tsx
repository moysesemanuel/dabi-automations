import type { Metadata } from "next";
import Link from "next/link";
import { api, apiGet } from "@/lib/api";
import type { Account, InboxPage, InboxThread, InboxUnread } from "@/lib/types";
import { contactLabel, initials, SubscriptionBadge } from "@/components/contact-bits";
import { InstagramGlyph } from "@/components/instagram-glyph";
import { RelativeTime } from "@/components/relative-time";
import { AutoRefresh } from "@/components/auto-refresh";
import { MarkRead } from "@/components/mark-read";
import { ScrollEnd } from "@/components/scroll-end";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Caixa de entrada" };
type SP = { q?: string; conta?: string; conversa?: string; pagina?: string };

const KIND: Record<string, string> = { image: "uma foto", video: "um vídeo", audio: "um áudio", ig_reel: "um reel", reel: "um reel", share: "uma publicação", story_mention: "uma menção em story", story: "um story", file: "um arquivo", like_heart: "um coração" };
const attach = (k: string) => `Enviou ${KIND[k] ?? "um anexo"}`;

export default async function InboxPageView({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<SP> }) {
  const { orgId } = await params;
  const sp = await searchParams;
  const base = `/o/${orgId}/caixa-de-entrada`;
  const page = Math.max(1, Number(sp.pagina) || 1);
  const qs = new URLSearchParams({ page: String(page), pageSize: "30" });
  if (sp.q?.trim()) qs.set("q", sp.q.trim());
  if (sp.conta) qs.set("accountId", sp.conta);
  const [accounts, listRes, unreadRes] = await Promise.all([apiGet<Account[]>(`/orgs/${orgId}/accounts`), api<InboxPage>(`/orgs/${orgId}/inbox/conversations?${qs}`), api<InboxUnread>(`/orgs/${orgId}/inbox/unread`)]);
  const byAccount = unreadRes.ok ? unreadRes.data.byAccount : {};
  if (!listRes.ok) throw new Error(listRes.message);
  const list = listRes.data;
  const href = (o: Partial<SP>) => { const u = new URLSearchParams(); const m = { ...sp, ...o } as SP; for (const k of ["q", "conta", "conversa", "pagina"] as const) if (m[k]) u.set(k, String(m[k])); const s = u.toString(); return s ? `${base}?${s}` : base; };

  let thread: InboxThread | null = null;
  if (sp.conversa) {
    const t = await api<InboxThread>(`/orgs/${orgId}/inbox/conversations/${encodeURIComponent(sp.conversa)}/messages`);
    if (t.ok) thread = t.data;
  }
  const filtered = Boolean(sp.q?.trim() || sp.conta);

  return (
    <div className="inbox">
      <AutoRefresh seconds={5} />
      <section className="inbox-list" aria-label="Conversas">
        <form className="inbox-filters" method="get" role="search">
          <label className="sr-only" htmlFor="ib-q">Pesquisar conversas por @usuário</label>
          <input id="ib-q" type="search" name="q" defaultValue={sp.q ?? ""} placeholder="Pesquisar por @usuário" />
          <button className="btn small">Filtrar</button>
          {filtered && <Link className="btn small" href={base}>Limpar</Link>}
        </form>
        {accounts.length > 1 && (
          <nav className="inbox-accounts" aria-label="Conta do Instagram">
            <Link href={href({ conta: "", conversa: "", pagina: "" })} aria-current={!sp.conta ? "true" : undefined}>Todas{Object.keys(byAccount).length > 0 && <span className="unread-dot" role="img" aria-label="Há conversas não lidas" />}</Link>
            {accounts.map((a) => (
              <Link key={a.id} href={href({ conta: a.id, conversa: "", pagina: "" })} aria-current={sp.conta === a.id ? "true" : undefined}>@{a.username}{byAccount[a.id] > 0 && <span className="unread-count" role="img" aria-label={`${byAccount[a.id]} não lida(s)`}>{byAccount[a.id]}</span>}</Link>
            ))}
          </nav>
        )}
        {list.items.length === 0 ? (
          <div className="inbox-empty">
            <strong>{filtered ? "Nenhuma conversa encontrada" : "Nenhuma conversa ainda"}</strong>
            <p className="cell-sub">{filtered ? "Ajuste a busca ou a conta." : "As mensagens diretas recebidas pelas suas contas aparecem aqui. Mensagens dos últimos 90 dias são mantidas."}</p>
          </div>
        ) : (
          <ul className="plain-list inbox-items">
            {list.items.map((c) => {
              const cur = c.contactId === sp.conversa;
              return (
                <li key={c.contactId}>
                  <Link href={href({ conversa: c.contactId })} aria-current={cur ? "true" : undefined} className={`inbox-item ${c.unread ? "unread" : ""}`}>
                    <span className="avatar sm" aria-hidden="true">{initials(c.username)}</span>
                    <span className="inbox-item-main">
                      <span className="inbox-item-top"><strong>{contactLabel(c.username)}</strong>{c.unread && <span className="unread-dot" role="img" aria-label="Não lida" />}{c.last && <span className="cell-sub"><RelativeTime iso={c.last.sentAt} /></span>}</span>
                      <span className="cell-sub clamp1">{c.last ? `${c.last.direction === "OUT" ? "Você: " : ""}${c.last.text ?? (c.last.attachmentKind ? attach(c.last.attachmentKind) : "")}` : ""}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {list.totalPages > 1 && (
          <nav className="inbox-pager" aria-label="Páginas">
            {page > 1 ? <Link className="btn small" href={href({ pagina: String(page - 1) })}>Anterior</Link> : <span />}
            <span className="cell-sub">Página {page} de {list.totalPages}</span>
            {page < list.totalPages ? <Link className="btn small" href={href({ pagina: String(page + 1) })}>Próxima</Link> : <span />}
          </nav>
        )}
      </section>

      <section className="inbox-thread" aria-label="Conversa">
        {!thread ? (
          <div className="inbox-empty center"><strong>{sp.conversa ? "Conversa não encontrada" : "Selecione uma conversa"}</strong><p className="cell-sub">{sp.conversa ? "Ela pode ter passado do prazo de 90 dias." : "Escolha uma conversa na lista para ver as mensagens."}</p></div>
        ) : (
          <>
            <header className="inbox-thread-head">
              <span className="avatar sm" aria-hidden="true">{initials(thread.contact.username)}</span>
              <div><strong>{contactLabel(thread.contact.username)}</strong><span className="cell-sub"> · conta @{thread.contact.account.username}</span></div>
              <SubscriptionBadge s={thread.contact.subscription} />
            </header>
            <MarkRead orgId={orgId} contactId={thread.contact.id} unread={list.items.find((x) => x.contactId === thread.contact.id)?.unread ?? false} count={thread.messages.length} />
            <div className="inbox-channel"><InstagramGlyph size={18} /> Instagram</div>
            <ScrollEnd className="inbox-msgs" conversation={thread.contact.id} count={thread.messages.length}>
              {thread.messages.map((m) => (
                <div key={m.id} className={`msg ${m.direction === "OUT" ? "out" : "in"}`}>
                  {m.attachmentKind && <p className="msg-att">{attach(m.attachmentKind)}<br /><small>Conteúdo indisponível</small></p>}
                  {m.text && <p className="msg-text">{m.text}</p>}
                  <time dateTime={m.sentAt} className="msg-time">{formatDateTime(m.sentAt)}</time>
                </div>
              ))}
            </ScrollEnd>
            <div className="inbox-reply">
              <label className="sr-only" htmlFor="ib-reply">Responder</label>
              <textarea id="ib-reply" rows={2} disabled placeholder="Responder pelo DaBiChat estará disponível em breve" />
              <button type="button" className="btn primary" disabled>Enviar para o Instagram</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
