import Link from "next/link";

const ITEMS = [
  { key: "minhas", label: "Minhas automações", path: "" },
  { key: "basico", label: "Básico", path: "/basico" },
  { key: "sequencias", label: "Sequências", path: "/sequencias" },
] as const;

/** Submenu da seção Automações; a lista de automações fica em "Minhas automações". */
export function AutomationsSubnav({ orgId, current }: { orgId: string; current: (typeof ITEMS)[number]["key"] }) {
  return (
    <nav className="asub" aria-label="Automações">
      {ITEMS.map((i) => (
        <Link key={i.key} href={`/o/${orgId}/automacoes${i.path}`} aria-current={i.key === current ? "page" : undefined}>{i.label}</Link>
      ))}
    </nav>
  );
}
