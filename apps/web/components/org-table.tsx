"use client";
import Link from "next/link";
import { useState } from "react";

export interface OrgRow { id: string; name: string; plan: string; role: string; accounts: number | null; automations: number | null }

/** Lista de contas (organizações) com busca; cada linha abre a organização. */
export function OrgTable({ rows }: { rows: OrgRow[] }) {
  const [q, setQ] = useState("");
  const shown = rows.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="orgs">
      <div className="toolbar">
        <label className="search"><span className="sr-only">Pesquisar contas</span>
          <input type="search" placeholder="Pesquisar" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">Nome</th><th scope="col">Plano</th><th scope="col">Função</th><th scope="col" className="num">Contas do Instagram</th><th scope="col" className="num">Automações ativas</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td><Link className="org-link" href={`/o/${r.id}`}><span className="avatar sm" aria-hidden="true">{(r.name.trim()[0] ?? "?").toUpperCase()}</span>{r.name}</Link></td>
                <td><span className="plan-tag">{r.plan}</span></td>
                <td>{r.role}</td>
                <td className="num">{r.accounts ?? "—"}</td>
                <td className="num">{r.automations ?? "—"}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={5} className="muted">Nenhuma conta encontrada.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
