import type { Metadata } from "next";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import type { AttentionEvents, Overview, Profile } from "@/lib/types";
import { SendingNotice } from "@/components/sending-notice";

export const metadata: Metadata = { title: "Visão geral" };

/** Primeiro nome; sem nome no perfil, usa o início do e-mail ("moyses.adm@…" → "Moyses"). */
const firstName = (p: Profile) => {
  const raw = p.name?.trim() ? p.name.trim().split(/\s+/)[0] : (p.email.split("@")[0].split(/[._+\-\d]/)[0] || "");
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "";
};

export default async function OverviewPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const [o, profile] = await Promise.all([apiGet<Overview>(`/orgs/${orgId}/overview`), apiGet<Profile>("/me/profile")]);
  const base = `/o/${orgId}`;
  const review = o.needsReview > 0 ? await apiGet<AttentionEvents>(`/orgs/${orgId}/events/attention?limit=10`) : null;
  const problems = o.directMessages.FAILED + o.directMessages.UNKNOWN + o.publicReplies.FAILED + o.publicReplies.UNKNOWN;
  const steps = [
    { done: o.accounts > 0, text: "Conectar uma conta do Instagram", href: `${base}/contas` },
    { done: o.media > 0, text: "Sincronizar as publicações", href: `${base}/publicacoes` },
    { done: o.automations.active + o.automations.paused > 0, text: "Criar a primeira automação", href: `${base}/automacoes/nova` },
    { done: o.automations.active > 0, text: "Deixar uma automação ativa", href: `${base}/automacoes` },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="hello">{firstName(profile) ? `Olá, ${firstName(profile)}!` : "Olá!"}</h1>
          <p>{o.accounts === 1 ? "1 conta conectada" : `${o.accounts} contas conectadas`} · <Link className="action-link" href={`${base}/contas`}>Ver contas</Link></p>
        </div>
        <Link className="btn primary" href={`${base}/automacoes/nova`}>Nova automação</Link>
      </div>

      <SendingNotice sending={o.sending} />

      {o.needsReconnect > 0 && (
        <p className="alert bad" role="alert">
          {o.needsReconnect === 1 ? "1 conta precisa" : `${o.needsReconnect} contas precisam`} ser reconectada{o.needsReconnect === 1 ? "" : "s"}: a Meta recusou o acesso. <Link className="action-link" href={`${base}/contas`}>Ver contas</Link>
        </p>
      )}
      {problems > 0 && (
        <p className="alert warn" role="status">
          {problems} {problems === 1 ? "envio precisa" : "envios precisam"} de atenção. <Link className="action-link" href={`${base}/historico`}>Ver no histórico</Link>
        </p>
      )}
      {review && review.total > 0 && (
        <section className="card" aria-labelledby="review-title">
          <h2 id="review-title">Requer análise</h2>
          <p className="muted">{review.total === 1 ? "1 comentário ficou parado" : `${review.total} comentários ficaram parados`} para investigação. Veja o detalhe de cada um e informe o código ao suporte.</p>
          <ul className="plain-list">
            {review.items.map((e) => (
              <li key={e.id}>
                <strong>{e.headline}</strong> <span className="muted">· {new Date(e.receivedAt).toLocaleString("pt-BR")}</span>
                <div className="cell-sub">{e.detail} <code>{e.id}</code></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="start-title" className="block">
        <h2 id="start-title" className="block-title">Comece aqui</h2>
        <div className="tiles">
          <Link className="tile" href={`${base}/automacoes/nova`}><strong>Enviar um link por DM quando alguém comentar</strong><span className="tag">Assistente guiado</span></Link>
          <Link className="tile" href={`${base}/publicacoes`}><strong>Sincronizar as publicações da conta</strong><span className="tag">Publicações</span></Link>
          <Link className="tile" href={`${base}/historico`}><strong>Ver o que foi enviado e o resultado de cada envio</strong><span className="tag">Histórico</span></Link>
        </div>
      </section>

      {doneCount < steps.length && (
        <section className="card" aria-labelledby="steps-title">
          <h2 id="steps-title">Primeiros passos</h2>
          <div className="progress-row"><progress max={steps.length} value={doneCount} aria-label="Progresso dos primeiros passos" /><span className="muted">{doneCount} de {steps.length} concluídos</span></div>
          <ul className="checklist">
            {steps.map((s) => (
              <li key={s.text}>
                <Link href={s.href} className={s.done ? "done" : ""}><span className="tick" aria-hidden="true">{s.done ? "✓" : ""}</span><span>{s.text}</span><span className="sr-only">{s.done ? " (concluído)" : " (pendente)"}</span></Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="res-title" className="block">
        <h2 id="res-title" className="block-title">Resultados <span className="muted small-note">totais desde o início</span></h2>
        <div className="stats">
          <div className="card stat"><span className="label">Automações ativas</span><span className="num">{o.automations.active}</span><span className="hint">{o.automations.paused} desativada(s)</span></div>
          <div className="card stat"><span className="label">Mensagens privadas enviadas</span><span className="num">{o.directMessages.SENT}</span><span className="hint">{o.directMessages.FAILED} falha(s) · {o.directMessages.UNKNOWN} incerta(s)</span></div>
          <div className="card stat"><span className="label">Respostas públicas</span><span className="num">{o.publicReplies.SENT}</span><span className="hint">{o.publicReplies.FAILED} falha(s) · {o.publicReplies.UNKNOWN} incerta(s)</span></div>
          <div className="card stat"><span className="label">Publicações sincronizadas</span><span className="num">{o.media}</span></div>
        </div>
      </section>
    </>
  );
}
