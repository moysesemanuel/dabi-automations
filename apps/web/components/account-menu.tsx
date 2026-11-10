"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export interface AccountMenuProps {
  current: { id: string; name: string };
  orgs: { id: string; name: string }[];
  roleLabel: string;
  base: string;
}

/** Bloco da conta no topo do menu: avatar com etiqueta do papel, nome e um popup para trocar de organização ou adicionar conta do Instagram. */
export function AccountMenu({ current, orgs, roleLabel, base }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const initial = (current.name.trim()[0] ?? "?").toUpperCase();
  return (
    <div className="acct" ref={root}>
      <button ref={btn} type="button" className="acct-btn" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="avatar" aria-hidden="true">{initial}<span className="avatar-tag">{roleLabel}</span></span>
        <span className="acct-name">{current.name}</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="chev"><path d="M6 9l6 6 6-6" /></svg>
        <span className="sr-only">, {roleLabel}. Trocar de conta ou adicionar</span>
      </button>
      {open && (
        <div className="acct-pop" role="group" aria-label="Contas">
          <p className="acct-cap">Organizações</p>
          <ul className="plain-list">
            {orgs.map((o) => (
              <li key={o.id}>
                <Link href={`/o/${o.id}`} onClick={() => setOpen(false)} aria-current={o.id === current.id ? "true" : undefined}>
                  <span className="avatar sm" aria-hidden="true">{(o.name.trim()[0] ?? "?").toUpperCase()}</span>
                  <span>{o.name}</span>
                  {o.id === current.id && <span className="check" aria-hidden="true">✓</span>}
                  {o.id === current.id && <span className="sr-only"> (atual)</span>}
                </Link>
              </li>
            ))}
          </ul>
          <Link className="acct-add" href={`${base}/contas`} onClick={() => setOpen(false)}>+ Adicionar conta do Instagram</Link>
        </div>
      )}
    </div>
  );
}
