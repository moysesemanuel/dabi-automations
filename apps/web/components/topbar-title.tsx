"use client";
import { usePathname } from "next/navigation";

const TITLES: [string, string][] = [
  ["/contatos", "Contatos"], ["/caixa-de-entrada", "Caixa de entrada"], ["/automacoes", "Automações"], ["/publicacoes", "Publicações"], ["/historico", "Histórico"],
  ["/contas", "Contas"], ["/equipe", "Equipe"], ["/perfil", "Meu perfil"], ["/ajuda", "Ajuda"], ["/conectar", "Contas"],
];

/** Nome da seção atual na barra do topo (como o "Inicial" da referência). */
export function TopbarTitle() {
  const path = usePathname();
  const rest = path.replace(/^\/o\/[^/]+/, "");
  const title = rest === "" || rest === "/" ? "Visão geral" : (TITLES.find(([p]) => rest.startsWith(p))?.[1] ?? "");
  return <p className="topbar-title" aria-hidden="true">{title}</p>;
}
