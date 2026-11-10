"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { Automation } from "@/lib/types";
import { AutomationDialog } from "@/components/automation-dialog";
import { StatusToggle } from "@/components/status-toggle";
import { timeAgo } from "@/lib/format";
import type { FormState } from "@/app/o/[orgId]/(shell)/automacoes/actions";

type Action = (prev: FormState | undefined, form: FormData) => Promise<FormState>;
type ToggleAction = (prev: FormState | undefined) => Promise<FormState>;
export interface AutomationRow { a: Automation; update: Action; toggle: ToggleAction }

/** Lista no estilo "cartões": estado em destaque, busca e filtro por estado (no navegador; poucos itens). */
export function AutomationList({ rows, writable, base }: { rows: AutomationRow[]; writable: boolean; base: string }) {
  const [q, setQ] = useState("");
  const [st, setSt] = useState<"ALL" | "ACTIVE" | "PAUSED">("ALL");
  const [kind, setKind] = useState<"ALL" | "TEXT" | "BUTTON" | "PUBLIC">("ALL");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter(({ a }) => (st === "ALL" || a.status === st) && (kind === "ALL" || (kind === "PUBLIC" ? a.publicReplyEnabled : a.dmEnabled && a.replyFormat === kind)) && (!t || a.keyword.toLowerCase().includes(t) || a.replyMessage.toLowerCase().includes(t)));
  }, [rows, q, st, kind]);

  return (
    <>
      <div className="al-filters" role="search">
        <div className="al-search"><label htmlFor="al-q" className="sr-only">Pesquisar automações</label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input id="al-q" type="search" placeholder="Pesquisar todas as automações" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="field"><label htmlFor="al-st" className="sr-only">Estado</label>
          <select id="al-st" value={st} onChange={(e) => setSt(e.target.value as typeof st)}>
            <option value="ALL">Qualquer estado</option><option value="ACTIVE">Ativas</option><option value="PAUSED">Pausadas</option>
          </select></div>
        <div className="field"><label htmlFor="al-trg" className="sr-only">Gatilho</label>
          <select id="al-trg" defaultValue="comment">
            <option value="comment">Comentário em publicação</option>
          </select></div>
        <div className="field"><label htmlFor="al-kind" className="sr-only">Resposta</label>
          <select id="al-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="ALL">Qualquer resposta</option><option value="TEXT">DM com texto</option><option value="BUTTON">DM com botão</option><option value="PUBLIC">Resposta pública</option>
          </select></div>
        <span className="muted nowrap" aria-live="polite">{shown.length} de {rows.length}</span>
      </div>
      <button type="button" className="al-folder" disabled title="Pastas ainda não estão disponíveis">+ Nova pasta <small>(em breve)</small></button>

      {shown.length === 0 ? (
        <div className="card empty"><h2>Nada encontrado</h2><p>Nenhuma automação combina com a busca ou o filtro.</p><button type="button" className="btn" onClick={() => { setQ(""); setSt("ALL"); setKind("ALL"); }}>Limpar filtros</button></div>
      ) : (
        <>
          <div className="al-head" aria-hidden="true"><span>Nome</span><span>Execuções</span><span>CTR</span><span>Modificado</span></div>
          <ul className="al-rows">
            {shown.map(({ a, update, toggle }) => {
              const active = a.status === "ACTIVE";
              return (
                <li key={a.id} className="al-row">
                  <div className="al-name">
                    <div className="al-title">
                      <span className={`al-tag ${active ? "live" : ""}`}>{active ? "ATIVA" : "PAUSADA"}</span>
                      <Link className="arow-title" href={`${base}/${a.id}`}><strong>{a.keyword}</strong><span className="sr-only"> — ver detalhes</span></Link>
                    </div>
                    <p className="al-trigger">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /></svg>
                      Quando alguém comenta {a.media.permalink ? <a className="action-link" href={a.media.permalink} target="_blank" rel="noopener noreferrer">em uma publicação<span className="sr-only"> (abre em nova aba)</span></a> : "em uma publicação"} com “{a.keyword}”
                    </p>
                    <div className="row">
                      {a.dmEnabled && <span className="badge accent">{a.replyFormat === "BUTTON" ? "DM com botão" : "DM com texto"}</span>}
                      {a.publicReplyEnabled && <span className="badge accent">Resposta pública</span>}
                    </div>
                  </div>
                  <div className="al-num"><span>—</span><small>indisponível</small></div>
                  <div className="al-num"><span>N/A</span><small>indisponível</small></div>
                  <div className="al-mod">
                    <span>{timeAgo(a.updatedAt ?? a.createdAt)}</span>
                    {writable && (
                      <div className="row">
                        <AutomationDialog mode="edit" action={update} initial={a} triggerLabel="Editar" triggerClass="btn small" ariaLabel={`Editar automação ${a.keyword}`} />
                        <StatusToggle what={a.keyword} active={active} action={toggle} />
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}
