import type { Metadata } from "next";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import type { AttentionEvents, History, Overview, Profile } from "@/lib/types";
import { SendingNotice } from "@/components/sending-notice";
import { Carousel } from "@/components/carousel";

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
  // Últimos 7 dias: a API não filtra por período; conta as 50 mais recentes de cada tipo (se todas couberem na janela, mostra "50+").
  const since = Date.now() - 7 * 86_400_000;
  const week = async (path: string) => {
    const h = await apiGet<History>(`/orgs/${orgId}/${path}?pageSize=50`);
    const inWin = h.items.filter((i) => new Date(i.createdAt).getTime() >= since);
    const byKeyword = new Map<string, number>();
    for (const i of inWin) if (i.status === "SENT") byKeyword.set(i.automation.keyword, (byKeyword.get(i.automation.keyword) ?? 0) + 1);
    return { top: [...byKeyword.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3), sent: inWin.filter((i) => i.status === "SENT").length, failed: inWin.filter((i) => i.status === "FAILED" || i.status === "UNKNOWN").length, capped: h.total > h.items.length && inWin.length === h.items.length };
  };
  const [dm7, pr7] = await Promise.all([week("deliveries"), week("public-replies")]);
  const plus = (n: number, capped: boolean) => (capped ? `${n}+` : String(n));
  const next: { eyebrow: string; title: string; href: string; cta: string }[] = [];
  if (o.needsReconnect > 0) next.push({ eyebrow: "Atenção", title: "Reconecte a conta que perdeu o acesso para voltar a receber comentários.", href: `${base}/contas`, cta: "Ver contas" });
  if (o.accounts === 0) next.push({ eyebrow: "Primeiros passos", title: "Conecte uma conta do Instagram para começar.", href: `${base}/contas`, cta: "Conectar conta" });
  else if (o.media === 0) next.push({ eyebrow: "Primeiros passos", title: "Sincronize as publicações para escolher em qual criar a automação.", href: `${base}/publicacoes`, cta: "Ir para Publicações" });
  if (o.accounts > 0 && o.automations.active + o.automations.paused === 0) next.push({ eyebrow: "Próximo passo", title: "Crie sua primeira automação com o assistente guiado.", href: `${base}/automacoes/nova`, cta: "Criar automação" });
  if (o.automations.paused > 0 && o.automations.active === 0) next.push({ eyebrow: "Desativadas", title: "Você tem automações desativadas. Reative para voltar a responder.", href: `${base}/automacoes`, cta: "Ver automações" });
  if (problems > 0) next.push({ eyebrow: "Envios", title: `${problems} ${problems === 1 ? "envio precisa" : "envios precisam"} de atenção. Veja o motivo de cada um.`, href: `${base}/historico`, cta: "Ver histórico" });
  if (!o.sending.directMessages) next.push({ eyebrow: "Ambiente", title: "O envio de mensagens está desligado. Você configura tudo, mas nada é enviado até ser ativado.", href: `${base}/ajuda`, cta: "Saiba mais" });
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

      <section aria-labelledby="next-title" className="block">
        <h2 id="next-title" className="block-title">Suas próximas melhores ações</h2>
        <div className="next-grid">
          {next.slice(0, 1).map((n) => (
            <div className="card next" key={n.title}><span className="eyebrow">{n.eyebrow}</span><strong>{n.title}</strong><Link className="btn primary" href={n.href}>{n.cta}</Link></div>
          ))}
          {next.length === 0 && <div className="card next"><span className="eyebrow">Tudo em ordem</span><strong>Nenhuma ação pendente. Crie outra automação para responder a mais publicações.</strong><Link className="btn primary" href={`${base}/automacoes/nova`}>Nova automação</Link></div>}
          <div className="card next" aria-labelledby="steps-title">
            <span className="eyebrow">Primeiros passos</span>
            <strong id="steps-title">{doneCount === steps.length ? "Tudo pronto! Sua conta está configurada." : "Conclua a configuração para começar a responder comentários."}</strong>
            <div className="progress-row"><progress max={steps.length} value={doneCount} aria-label="Progresso dos primeiros passos" /><span className="muted">{doneCount} de {steps.length} concluídos</span></div>
            <ul className="checklist">
              {steps.map((s) => (
                <li key={s.text}>
                  <Link href={s.href} className={s.done ? "done" : ""}><span className="tick" aria-hidden="true">{s.done ? "✓" : ""}</span><span>{s.text}</span><span className="chev-r" aria-hidden="true">›</span><span className="sr-only">{s.done ? " (concluído)" : " (pendente)"}</span></Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section aria-labelledby="w7-title" className="block">
        <h2 id="w7-title" className="block-title">Seus últimos 7 dias</h2>
        <p className="muted">Desempenho das suas automações, atualizado em {new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(/\.$/, "")}.</p>
        <Carousel label="Últimos 7 dias">
          <li className="card w7"><strong>Mensagens privadas</strong><span className="num">{plus(dm7.sent, dm7.capped)}</span><span className="hint">enviadas · {dm7.failed} falha(s) ou incerta(s)</span></li>
          <li className="card w7"><strong>Respostas públicas</strong><span className="num">{plus(pr7.sent, pr7.capped)}</span><span className="hint">publicadas · {pr7.failed} falha(s) ou incerta(s)</span></li>
          <li className="card w7">
            <strong>Top engajamento</strong>
            {dm7.top.length === 0 ? <span className="hint">Sem envios nos últimos 7 dias. <Link href={`${base}/automacoes/nova`}>Criar automação</Link></span> : (
              <ol className="top-list">{dm7.top.map(([k, n]) => <li key={k}><code>{k}</code><span className="muted">{n} {n === 1 ? "envio" : "envios"}</span></li>)}</ol>
            )}
          </li>
          <li className="card w7"><strong>Tempo economizado</strong><span className="num">{dm7.sent + pr7.sent === 0 ? "—" : `~${plus(dm7.sent + pr7.sent, dm7.capped || pr7.capped)} min`}</span><span className="hint">Estimativa: 1 minuto por mensagem ou resposta enviada.</span></li>
          <li className="card w7 off"><strong>Contatos captados</strong><span className="hint">Ainda não disponível: a captura de e-mail e telefone não faz parte desta versão.</span></li>
        </Carousel>
      </section>
    </>
  );
}
