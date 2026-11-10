"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export interface OrgRow { id: string; name: string; plan: string; role: string; accounts: number | null }
type Key = "name" | "plan" | "role" | "inbox" | "accounts" | "pin" | "hide";

const STORE = "dabi-orgs-prefs";
const read = (): { pinned: string[]; hidden: string[] } => {
  try { const v = JSON.parse(localStorage.getItem(STORE) ?? "{}"); return { pinned: Array.isArray(v.pinned) ? v.pinned : [], hidden: Array.isArray(v.hidden) ? v.hidden : [] }; } catch { return { pinned: [], hidden: [] }; }
};

const Chevron = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="chev"><path d="M6 9l6 6 6-6" /></svg>;
const Pin = ({ on }: { on: boolean }) => <svg viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 4l5 5-3 1-3.5 3.5.5 4-1.5 1.5-3.5-3.5L5 20l-1-1 4.5-4-3.5-3.5L6.5 10l4 .5L14 7z" /></svg>;
const EyeOff = ({ on }: { on: boolean }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{on ? <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></> : <><path d="M3 3l18 18M10.6 6.1A9.7 9.7 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.7M6.6 7.6A17 17 0 0 0 2 12s4 7 10 7c1.5 0 2.9-.4 4.1-1M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>}</svg>;

/** Lista de contas: busca que expande ao clicar, colunas ordenáveis, fixar e ocultar (preferências guardadas neste navegador). */
export function OrgTable({ rows, helpHref }: { rows: OrgRow[]; helpHref: string }) {
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [prefs, setPrefs] = useState<{ pinned: string[]; hidden: string[] }>({ pinned: [], hidden: [] });
  const [showHidden, setShowHidden] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { setPrefs(read()); }, []);
  useEffect(() => { if (searching) input.current?.focus(); }, [searching]);
  const save = (p: typeof prefs) => { setPrefs(p); try { localStorage.setItem(STORE, JSON.stringify(p)); } catch { /* sem armazenamento: vale só nesta visita */ } };
  const toggle = (list: "pinned" | "hidden", id: string) => save({ ...prefs, [list]: prefs[list].includes(id) ? prefs[list].filter((x) => x !== id) : [...prefs[list], id] });

  const val = (r: OrgRow, k: Key): string | number => k === "name" ? r.name.toLowerCase() : k === "plan" ? r.plan : k === "role" ? r.role : k === "inbox" ? 0 : k === "accounts" ? (r.accounts ?? -1) : k === "pin" ? Number(prefs.pinned.includes(r.id)) : Number(prefs.hidden.includes(r.id));
  const needle = q.trim().toLowerCase();
  const hiddenCount = rows.filter((r) => prefs.hidden.includes(r.id)).length;
  const shown = rows
    .filter((r) => r.name.toLowerCase().includes(needle) && (showHidden || !prefs.hidden.includes(r.id)))
    .sort((a, b) => {
      const pa = Number(prefs.pinned.includes(a.id)), pb = Number(prefs.pinned.includes(b.id));
      if (sort.key !== "pin" && pa !== pb) return pb - pa; // fixadas primeiro
      const x = val(a, sort.key), y = val(b, sort.key);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });

  const Th = ({ k, children, center }: { k: Key; children: React.ReactNode; center?: boolean }) => (
    <th scope="col" className={center ? "num" : undefined} aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className="th-btn" onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? (s.dir === 1 ? -1 : 1) : 1 }))}>{children}<Chevron /></button>
    </th>
  );

  return (
    <div className="orgs">
      <div className="orgs-bar">
        {searching || q ? (
          <label className="srch open">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
            <input ref={input} type="search" placeholder="Pesquisar" aria-label="Pesquisar" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => { if (!q) setSearching(false); }} onKeyDown={(e) => { if (e.key === "Escape") { setQ(""); setSearching(false); } }} />
          </label>
        ) : (
          <button type="button" className="srch" onClick={() => setSearching(true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>Pesquisar
          </button>
        )}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr>
            <Th k="name">Nome</Th><Th k="plan">Assinatura</Th><Th k="role">Função</Th>
            <Th k="inbox" center>Conversas da caixa de entrada atribuídas</Th><Th k="accounts" center>Contas do Instagram</Th>
            <Th k="pin" center>Fixar</Th><Th k="hide" center>Ocultar</Th>
          </tr></thead>
          <tbody>
            {shown.map((r) => {
              const pinned = prefs.pinned.includes(r.id), hidden = prefs.hidden.includes(r.id);
              return (
                <tr key={r.id} className={hidden ? "is-hidden" : undefined}>
                  <td><Link className="org-link" href={`/o/${r.id}`}><span className="avatar sm" aria-hidden="true">{(r.name.trim()[0] ?? "?").toUpperCase()}</span>{r.name}</Link></td>
                  <td><span className="plan-tag">{r.plan}</span></td>
                  <td>{r.role}</td>
                  <td className="num">0</td>
                  <td className="num">{r.accounts ?? "—"}</td>
                  <td className="num"><button type="button" className="ic-btn" aria-pressed={pinned} aria-label={`${pinned ? "Desafixar" : "Fixar"} ${r.name}`} onClick={() => toggle("pinned", r.id)}><Pin on={pinned} /></button></td>
                  <td className="num"><button type="button" className="ic-btn" aria-pressed={hidden} aria-label={`${hidden ? "Mostrar" : "Ocultar"} ${r.name}`} onClick={() => toggle("hidden", r.id)}><EyeOff on={hidden} /></button></td>
                </tr>
              );
            })}
            {shown.length === 0 && <tr><td colSpan={7} className="muted">Nenhuma conta encontrada.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="orgs-foot">
        <Link className="picker-help" href={helpHref}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8M12 16.8h.01" /></svg>Ajuda
        </Link>
        {hiddenCount > 0 && <button type="button" className="linklike" onClick={() => setShowHidden((v) => !v)}>{showHidden ? "Esconder contas ocultas" : `Mostrar contas ocultas (${hiddenCount})`}</button>}
      </div>
    </div>
  );
}
