"use client";
import { useEffect, useId, useRef, useState } from "react";

export interface PopupOption { value: string; label: string; /** título de grupo: selecionar o grupo vale por todos os itens dele */ group?: boolean; indent?: boolean; checked?: boolean; icon?: React.ReactNode }

/** Seletor com popup (botão + lista), fecha com Esc/clique fora; setas e Enter funcionam. */
export function PopupSelect({ label, buttonText, options, onPick, muted, keepOpen, buttonIcon }: { label: string; buttonText: string; options: PopupOption[]; onPick: (value: string) => void; muted?: boolean; /** ícone ao lado do texto do botão */ buttonIcon?: React.ReactNode; /** mantém o popup aberto ao escolher (seleção múltipla) */ keepOpen?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = Array.from(root.current?.querySelectorAll<HTMLButtonElement>("[role=option]") ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus(); e.preventDefault();
  };
  return (
    <div className="psel" ref={root} onKeyDown={move}>
      <button ref={btn} type="button" className={`psel-btn ${muted ? "muted-val" : ""}`} aria-haspopup="listbox" aria-expanded={open} aria-controls={id} aria-label={`${label}: ${buttonText}`} onClick={() => setOpen((v) => !v)}>
        <span className="psel-lbl">{buttonIcon}{buttonText}</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="psel-pop" id={id} role="listbox" aria-label={label}>
          {options.map((o) => (
            <button key={o.value} type="button" role="option" aria-selected={!!o.checked} className={`psel-opt ${o.group ? "grp" : ""} ${o.indent ? "ind" : ""}`} onClick={() => { onPick(o.value); if (!keepOpen) { setOpen(false); btn.current?.focus(); } }}>
              <span className="psel-lbl">{o.icon}{o.label}</span>{o.checked && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
