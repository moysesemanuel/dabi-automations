"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Automation } from "@/lib/types";
import { AutomationDialog } from "@/components/automation-dialog";
import { PopupSelect } from "@/components/popup-select";
import { StatusToggle } from "@/components/status-toggle";
import { timeAgo } from "@/lib/format";
import type { FormState } from "@/app/o/[orgId]/(shell)/automacoes/actions";

type Action = (prev: FormState | undefined, form: FormData) => Promise<FormState>;
type ToggleAction = (prev: FormState | undefined) => Promise<FormState>;
export interface AutomationRow { a: Automation; update: Action; toggle: ToggleAction }

/** Lista no estilo "cartões": estado em destaque, busca e filtro por estado (no navegador; poucos itens). */
export function AutomationList({ rows, writable, base }: { rows: AutomationRow[]; writable: boolean; base: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  const [trg, setTrg] = useState<"" | "instagram" | "comment">("");
  const [active, setActive] = useState(false);
  // Todas as automações de hoje são do Instagram e disparam por comentário: o filtro de gatilho aceita os dois níveis.
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter(({ a }) => (!active || a.status === "ACTIVE") && (!t || a.keyword.toLowerCase().includes(t) || a.replyMessage.toLowerCase().includes(t)));
  }, [rows, q, active]);

  return (
    <>
      <div className="al-filters" role="search">
        {open || q ? (
          <label className="srch open">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
            <input ref={input} type="search" placeholder="Pesquisar todas as automações" aria-label="Pesquisar automações" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => { if (!q) setOpen(false); }} onKeyDown={(e) => { if (e.key === "Escape") { setQ(""); setOpen(false); } }} />
          </label>
        ) : (
          <button type="button" className="srch" onClick={() => setOpen(true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>Pesquisar
          </button>
        )}
        <PopupSelect label="Gatilho" muted={!trg} buttonText={trg === "comment" ? "Comentários na publicação" : trg === "instagram" ? "Gatilhos do Instagram" : "Qualquer gatilho"}
          options={[
            { value: "instagram", label: "Gatilhos do Instagram", group: true, checked: trg !== "" },
            { value: "comment", label: "Comentários na publicação", indent: true, checked: trg !== "" },
          ]}
          onPick={(v) => setTrg((cur) => (cur === v ? "" : (v as "instagram" | "comment")))} />
        <PopupSelect label="Estado do gatilho" muted={!active} buttonText={active ? "Há gatilhos ativos" : "Estados variados do gatilho"}
          options={[
            { value: "all", label: "Estados variados do gatilho", checked: !active },
            { value: "active", label: "Há gatilhos ativos", checked: active },
          ]}
          onPick={(v) => setActive(v === "active")} />
        <span className="muted nowrap" aria-live="polite">{shown.length} de {rows.length}</span>
      </div>
      <button type="button" className="al-folder" disabled title="Pastas ainda não estão disponíveis">+ Nova pasta <small>(em breve)</small></button>

      {shown.length === 0 ? (
        <div className="card empty"><h2>Nada encontrado</h2><p>Nenhuma automação combina com a busca ou o filtro.</p><button type="button" className="btn" onClick={() => { setQ(""); setTrg(""); setActive(false); }}>Limpar filtros</button></div>
      ) : (
        <>
          <div className="al-head" aria-hidden="true"><span>Nome</span><span>Execuções</span><span>CTR</span><span>Modificado</span></div>
          <ul className="al-rows">
            {shown.map(({ a, update, toggle }) => {
              const on = a.status === "ACTIVE";
              return (
                <li key={a.id} className="al-row">
                  <div className="al-name">
                    <div className="al-title">
                      <span className={`al-tag ${on ? "live" : ""}`}>{on ? "ATIVA" : "PAUSADA"}</span>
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
                        <StatusToggle what={a.keyword} active={on} action={toggle} />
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
