"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { InboxBadge } from "@/components/inbox-badge";

const icons: Record<string, string> = {
  home: "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0",
  image: "M4 5h16v14H4zm3 10l3-4 3 3 2-2 3 3",
  bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  contact: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0",
  chat: "M4 5h16v11H9l-5 4z",
  users: "M16 11a3 3 0 1 0 0-6M3 20a6 6 0 0 1 12 0M17 14a5 5 0 0 1 4 5M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
};

/** Uso pessoal: Equipe/convites ficam fora do menu principal (a rota /equipe e os dados continuam existindo; `showTeam` religa o item). */
export function Nav({ orgId, canManageTeam, showTeam = false }: { orgId: string; canManageTeam: boolean; showTeam?: boolean }) {
  const path = usePathname();
  const base = `/o/${orgId}`;
  const items = [
    { href: base, label: "Visão geral", icon: "home", exact: true },
    { href: `${base}/contatos`, label: "Contatos", icon: "contact" },
    { href: `${base}/caixa-de-entrada`, label: "Caixa de entrada", icon: "chat" },
    { href: `${base}/automacoes`, label: "Automações", icon: "bolt" },
    { href: `${base}/publicacoes`, label: "Publicações", icon: "image" },
    { href: `${base}/historico`, label: "Histórico", icon: "list" },
    { href: `${base}/contas`, label: "Contas", icon: "user" },
    ...(showTeam && canManageTeam ? [{ href: `${base}/equipe`, label: "Equipe", icon: "users" }] : []),
  ];
  return (
    <nav className="nav" aria-label="Principal">
      {items.map((i) => {
        const active = i.exact ? path === i.href : path.startsWith(i.href);
        return (
          <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[i.icon]} /></svg>
            {i.label}
            {i.icon === "chat" && <InboxBadge orgId={orgId} />}
          </Link>
        );
      })}
    </nav>
  );
}
