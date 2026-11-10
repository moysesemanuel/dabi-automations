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

  return (
    <>
      <div className="page-head">
        <div>
          <p><Link className="action-link" href={`${base}/automacoes`}>← Automações</Link></p>
          <h1 className="row" style={{ gap: ".75rem" }}>{a.keyword} <span className={`badge ${active ? "ok" : ""}`}>{active ? "Ativa" : "Desativada"}</span></h1>
          <p className="cell-sub">Modificada {timeAgo(a.updatedAt ?? a.createdAt)} · criada em {formatDateTime(a.createdAt)}</p>
        </div>
        {writable && (
          <div className="row">
            <AutomationDialog mode="edit" action={updateAutomation.bind(null, orgId, a.id)} initial={a} triggerLabel="Editar" triggerClass="btn" ariaLabel={`Editar automação ${a.keyword}`} />
            <StatusToggle what={a.keyword} active={active} action={setAutomationStatus.bind(null, orgId, a.id, active ? "PAUSED" : "ACTIVE")} />
          </div>
        )}
      </div>

      <div className="detail">
        <section className="card detail-cfg" aria-labelledby="cfg-title">
          <h2 id="cfg-title" className="sr-only">Configuração</h2>
          <div className="cfg-block"><h3>Quando alguém</h3>
            <p>comenta em {a.media.permalink ? <a className="action-link" href={a.media.permalink} target="_blank" rel="noopener noreferrer">uma publicação<span className="sr-only"> (abre em nova aba)</span></a> : "uma publicação"}</p></div>
          <div className="cfg-block"><h3>Incluindo</h3><p>a palavra-chave <strong>{a.keyword}</strong></p><p className="cell-sub">Maiúsculas e acentos não importam.</p></div>
          <div className="cfg-block"><h3>Eles receberão</h3>
            {a.dmEnabled ? (
              <>
                <p className="cell-sub">{a.replyFormat === "BUTTON" ? "Mensagem privada com botão" : "Mensagem privada (texto)"}</p>
                <p className="quote">{a.replyMessage}</p>
                {a.linkUrl && <p className="cell-sub">{a.replyFormat === "BUTTON" ? `Botão “${a.buttonTitle || "Acessar"}” → ` : "Link: "}<span className="break">{a.linkUrl}</span></p>}
              </>
            ) : <p className="muted">Sem mensagem privada.</p>}
            {a.publicReplyEnabled && (<><p className="cell-sub" style={{ marginBlockStart: ".75rem" }}>Resposta pública{a.dmEnabled ? " (depois da DM confirmada)" : ""}</p><p className="quote">{a.publicReplyMessage}</p></>)}
          </div>
        </section>

        <div className="detail-res">
          <section aria-labelledby="res-title" className="block">
            <h2 id="res-title" className="block-title">Resultados</h2>
            <div className="stats">
              <div className="card stat"><span className="label">Mensagens enviadas</span><span className="num">{dmSent.total}</span><span className="hint">de {dmAll.total} tentativa(s)</span></div>
              <div className="card stat"><span className="label">Falhas</span><span className="num">{dmFail.total}</span><span className="hint">mensagens privadas</span></div>
              {prAll && prSent && <div className="card stat"><span className="label">Respostas públicas</span><span className="num">{prSent.total}</span><span className="hint">de {prAll.total} tentativa(s)</span></div>}
            </div>
            {dmAll.total === 0 && <p className="muted">Nenhum dado ainda. Peça a um amigo para comentar a palavra-chave na publicação e acompanhe aqui.</p>}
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
    </>
  );
}
