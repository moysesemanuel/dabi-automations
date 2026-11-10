"use client";
import { useRef } from "react";

export interface ProfileModalProps { name: string; email: string; initial: string; logout: () => Promise<void> }

/** Botão com nome/avatar no topo; abre o modal "Meu Perfil" com os dados e o Sair. */
export function ProfileModal({ name, email, initial, logout }: ProfileModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="picker-user" onClick={() => ref.current?.showModal()} aria-haspopup="dialog">
        <span className="avatar sm" aria-hidden="true">{initial}</span><span>{name}</span>
      </button>
      <dialog ref={ref} className="profile-dialog" aria-labelledby="pf-title" onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
        <div className="pf-head">
          <h2 id="pf-title">Meu Perfil</h2>
          <form action={logout}>
            <button className="pf-out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M15 8l4 4-4 4M19 12H9" /></svg>Sair</button>
          </form>
        </div>
        <div className="pf-body">
          <span className="avatar xl" aria-hidden="true">{initial}</span>
          <div className="field"><label htmlFor="pf-name">Nome</label><input id="pf-name" value={name} readOnly /></div>
          <div className="field"><label htmlFor="pf-email">E-mail</label><input id="pf-email" value={email} readOnly /></div>
          <button type="button" className="btn ghost small" onClick={() => ref.current?.close()}>Fechar</button>
        </div>
      </dialog>
    </>
  );
}
