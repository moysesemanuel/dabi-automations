"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Contas" },
  { href: "/modelos", label: "Meus Modelos" },
  { href: "/api", label: "Configurações da API" },
  { href: "/relatorios", label: "Relatórios de mensagens" },
];

/** Abas do topo; a ativa leva uma barra embaixo. */
export function PickerTabs() {
  const path = usePathname();
  return (
    <nav className="ptabs" aria-label="Seções">
      {TABS.map((t) => <Link key={t.href} href={t.href} aria-current={path === t.href ? "page" : undefined}>{t.label}</Link>)}
    </nav>
  );
}
