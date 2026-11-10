"use client";
import { useRef } from "react";
import { ThemeDialog } from "./theme-dialog";

export interface ProfileModalProps { name: string; email: string; initial: string; logout: () => Promise<void> }

/** Botão com nome/avatar no topo; abre o painel "Meu Perfil" colado logo abaixo do botão. */
export function ProfileModal({ name, email, initial, logout }: ProfileModalProps) {
  const dlg = useRef<HTMLDialogElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const open = () => {
    const d = dlg.current, b = btn.current; if (!d || !b) return;
    const r = b.getBoundingClientRect();
    const W = 352; // 22rem
    if (window.innerWidth - r.right >= W + 24) { // cabe ao lado do botão: painel à direita, com a seta apontando para ele
      d.dataset.place = "side";
      d.style.left = `${Math.round(r.right + 14)}px`; d.style.right = "auto"; d.style.top = "8px";
      d.style.setProperty("--arrow-y", `${Math.round(r.top + r.height / 2 - 8)}px`);
    } else { // tela estreita: abaixo do botão, alinhado à direita
      d.dataset.place = "below";
      d.style.left = "auto"; d.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`; d.style.top = `${Math.round(r.bottom + 8)}px`;
    }
    d.showModal();
  };
  return (
    <>
      <button ref={btn} type="button" className="picker-user" onClick={open} aria-haspopup="dialog">
        <span className="avatar sm" aria-hidden="true">{initial}</span><span>{name}</span>
      </button>
      <dialog ref={dlg} className="profile-dialog" aria-labelledby="pf-title" onClick={(e) => { if (e.target === dlg.current) dlg.current?.close(); }}>
        <div className="pf-head">
          <h2 id="pf-title">Meu perfil</h2>
          <form action={logout}>
            <button className="pf-out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M15 8l4 4-4 4M19 12H9" /></svg>Sair</button>
          </form>
        </div>
        <div className="pf-body">
          <span className="avatar xl" aria-hidden="true">{initial}</span>
          <div className="pf-id"><strong>{name}</strong>{name !== email && <span className="muted">{email}</span>}</div>
          <div className="pf-actions">
            <ThemeDialog />
          </div>
        </div>
      </dialog>
    </>
  );
}
