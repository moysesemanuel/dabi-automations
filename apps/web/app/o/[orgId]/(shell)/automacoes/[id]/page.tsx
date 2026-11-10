import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { apiGet } from "@/lib/api";
import type { Automation, History } from "@/lib/types";
import { canWrite } from "@/lib/types";
import { roleIn } from "@/lib/org";
import { formatDateTime, timeAgo } from "@/lib/format";
import { AutomationDialog } from "@/components/automation-dialog";
import { StatusToggle } from "@/components/status-toggle";
import { StatusBadge } from "@/components/status";
import { setAutomationStatus, updateAutomation } from "../actions";

export const metadata: Metadata = { title: "Automação" };

export default async function AutomationDetailPage({ params }: { params: Promise<{ orgId: string; id: string }> }) {
  const { orgId, id } = await params;
  const [role, all] = await Promise.all([roleIn(orgId), apiGet<Automation[]>(`/orgs/${orgId}/automations`)]);
  const a = all.find((x) => x.id === id);
  if (!a) notFound();
  const base = `/o/${orgId}`;
  const q = (path: string, extra: string) => apiGet<History>(`/orgs/${orgId}/${path}?automationId=${encodeURIComponent(id)}&page=1&pageSize=${extra}`);
  const [dmAll, dmSent, dmFail, dmRecent, prAll, prSent] = await Promise.all([
    q("deliveries", "1"), q("deliveries", "1&status=SENT"), q("deliveries", "1&status=FAILED"), q("deliveries", "5"),
    a.publicReplyEnabled ? q("public-replies", "1") : null, a.publicReplyEnabled ? q("public-replies", "1&status=SENT") : null,
  ]);
  const active = a.status === "ACTIVE";
  const writable = canWrite(role);
  const hist = (tipo: string) => `${base}/historico?tipo=${tipo}&automacao=${encodeURIComponent(id)}`;

  const sent = dmSent.total;
  const steps: { title: string; text: string; href: string; external?: boolean }[] = [];
  if (dmAll.total === 0 && a.media.permalink) steps.push({ title: "Teste sua automação", text: "Peça a um amigo para comentar a palavra-chave na publicação e veja a mensagem chegar.", href: a.media.permalink, external: true });
  if (dmFail.total > 0) steps.push({ title: "Veja as mensagens que falharam", text: `${dmFail.total} mensagem(ns) não foram entregues. Confira o motivo no histórico.`, href: hist("dm") });
  steps.push({ title: "Crie outra automação", text: "Use outra palavra-chave ou outra publicação para captar mais conversas.", href: `${base}/automacoes/nova` });

  return (
    <div className="ad">
      <aside className="ad-flow" aria-label="Configuração da automação">
        <div className="ad-flow-head">
          <Link className="ad-back" href={`${base}/automacoes`} aria-label="Voltar para Automações">‹</Link>
          <span className="ad-flow-name">{a.keyword}</span>
          <span className={`al-tag ${active ? "live" : ""}`}>{active ? "ATIVA" : "PAUSADA"}</span>
        </div>
        <div className="ad-flow-body">
          <h2>Quando alguém</h2>
          <div className="ad-box">
            <p>comenta em {a.media.permalink ? <a className="action-link" href={a.media.permalink} target="_blank" rel="noopener noreferrer">uma publicação<span className="sr-only"> (abre em nova aba)</span></a> : "uma publicação"}</p>
          </div>
          <h2>Incluindo</h2>
          <div className="ad-box"><p>a palavra-chave <strong>{a.keyword}</strong></p><p className="cell-sub">Maiúsculas e acentos não importam.</p></div>
          <h2>Eles receberão</h2>
          <div className="ad-box">
            {a.dmEnabled ? (
              <>
                <p>{a.replyFormat === "BUTTON" ? "uma mensagem privada com botão" : "uma mensagem privada"}</p>
                <p className="ad-bubble">{a.replyMessage}</p>
                {a.linkUrl && <p className="ad-btn">{a.replyFormat === "BUTTON" ? (a.buttonTitle || "Acessar") : "Link"}<span className="break cell-sub">{a.linkUrl}</span></p>}
              </>
            ) : <p className="muted">Sem mensagem privada.</p>}
          </div>
          {a.publicReplyEnabled && (<>
            <h2>E então</h2>
            <div className="ad-box"><p>uma resposta pública{a.dmEnabled ? " (depois da DM confirmada)" : ""}</p><p className="ad-bubble">{a.publicReplyMessage}</p></div>
          </>)}
        </div>
      </aside>

      <div className="ad-main">
        <div className="ad-bar">
          <div className="ptabs" role="tablist" aria-label="Seções"><span role="tab" aria-selected="true">Insights</span></div>
          {writable && (
            <div className="row">
              <AutomationDialog mode="edit" action={updateAutomation.bind(null, orgId, a.id)} initial={a} triggerLabel="Editar" triggerClass="btn small" ariaLabel={`Editar automação ${a.keyword}`} />
              <StatusToggle what={a.keyword} active={active} action={setAutomationStatus.bind(null, orgId, a.id, active ? "PAUSED" : "ACTIVE")} />
            </div>
          )}
        </div>
        <p className="cell-sub">Modificada {timeAgo(a.updatedAt ?? a.createdAt)} · criada em {formatDateTime(a.createdAt)}</p>

        <section aria-labelledby="nx-title" className="block">
          <h2 id="nx-title" className="block-title">Próximos passos recomendados</h2>
          <ul className="ad-steps">
            {steps.map((x) => (
              <li key={x.title} className="card ad-step">
                <strong>{x.title}</strong><p className="cell-sub">{x.text}</p>
                {x.external ? <a className="action-link" href={x.href} target="_blank" rel="noopener noreferrer">Abrir publicação<span className="sr-only"> (abre em nova aba)</span></a> : <Link className="action-link" href={x.href}>Ir agora</Link>}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="res-title" className="block">
          <h2 id="res-title" className="block-title">Principais métricas</h2>
          {dmAll.total === 0 && <div className="card ad-empty"><strong>Nenhum dado para mostrar… ainda!</strong><p className="cell-sub">Peça a um amigo para comentar a palavra-chave na publicação e comece a coletar dados.</p></div>}
          <div className="stats">
            <div className="card stat"><span className="label">Envios</span><span className="num">{sent}</span><span className="hint">de {dmAll.total} tentativa(s)</span></div>
            <div className="card stat"><span className="label">Falhas</span><span className="num">{dmFail.total}</span><span className="hint">mensagens privadas</span></div>
            {prAll && prSent && <div className="card stat"><span className="label">Respostas públicas</span><span className="num">{prSent.total}</span><span className="hint">de {prAll.total} tentativa(s)</span></div>}
            <div className="card stat"><span className="label">Cliques / CTR</span><span className="num">—</span><span className="hint">indisponível</span></div>
          </div>
        </section>

        <section aria-labelledby="rec-title" className="block">
          <div className="row between"><h2 id="rec-title" className="block-title">Últimas tentativas</h2>
            <span className="row"><Link className="action-link" href={hist("dm")}>Mensagens no histórico</Link>{a.publicReplyEnabled && <Link className="action-link" href={hist("publica")}>Respostas públicas</Link>}</span></div>
          {dmRecent.items.length === 0 ? <div className="card empty"><p>Ainda não houve tentativas de envio.</p></div> : (
            <ul className="card plain-list">
              {dmRecent.items.map((i) => (<li key={i.id} className="row between"><span className="cell-sub">{formatDateTime(i.createdAt)}</span><StatusBadge status={i.status} /></li>))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
