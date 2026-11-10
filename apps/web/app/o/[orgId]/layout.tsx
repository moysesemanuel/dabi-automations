import { notFound } from "next/navigation";
import { apiGet } from "@/lib/api";
import type { Membership } from "@/lib/types";

/** Confere a participação na organização para TODAS as telas (com menu lateral ou em tela cheia). A API também confere a cada chamada. */
export default async function OrgGuardLayout({ children, params }: { children: React.ReactNode; params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const memberships = await apiGet<Membership[]>("/me");
  if (!memberships.some((m) => m.organization.id === orgId)) notFound();
  return children;
}
