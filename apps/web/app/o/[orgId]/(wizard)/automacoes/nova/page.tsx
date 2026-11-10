import type { Metadata } from "next";
import Link from "next/link";
import { normalizeKeyword } from "@dabi/contracts";
import { apiGet } from "@/lib/api";
import type { Account, Automation, MediaItem, Overview } from "@/lib/types";
import { canWrite } from "@/lib/types";
import { roleIn } from "@/lib/org";
import { AutomationWizard, type WizardMedia } from "@/components/automation-wizard";
import { saveWizardAutomation } from "./actions";

export const metadata: Metadata = { title: "Nova automação" };

const TYPE: Record<string, string> = { IMAGE: "Foto", VIDEO: "Vídeo", CAROUSEL_ALBUM: "Carrossel", REELS: "Reel" };
const label = (m: MediaItem) => (m.caption ? m.caption.replace(/\s+/g, " ").slice(0, 90) : `Publicação ${m.providerMediaId}`);

export default async function NewAutomationPage({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<{ publicacao?: string }> }) {
  const { orgId } = await params;
  const { publicacao } = await searchParams;
  const [role, accounts, media, automations, overview] = await Promise.all([
    roleIn(orgId),
    apiGet<Account[]>(`/orgs/${orgId}/accounts`),
    apiGet<MediaItem[]>(`/orgs/${orgId}/media`),
    apiGet<Automation[]>(`/orgs/${orgId}/automations`),
    apiGet<Overview>(`/orgs/${orgId}/overview`),
  ]);
  const base = `/o/${orgId}`;
  const empty = (title: string, text: string, href: string, cta: string) => <div className="card empty"><h2>{title}</h2><p>{text}</p><Link className="action-link" href={href}>{cta}</Link></div>;

  if (!canWrite(role)) return empty("Sem permissão", "Só administradores podem criar automações.", `${base}/automacoes`, "Voltar às automações");
  if (accounts.length === 0) return empty("Conecte uma conta primeiro", "A automação precisa de uma conta do Instagram conectada.", `${base}/contas`, "Ir para Contas");
  if (media.length === 0) return empty("Sincronize as publicações primeiro", "A automação age sobre uma publicação específica.", `${base}/publicacoes`, "Ir para Publicações");

  const options: WizardMedia[] = media.map((m) => ({
    id: m.id, socialAccountId: m.socialAccountId, label: label(m), caption: m.caption, type: m.mediaType ? TYPE[m.mediaType] ?? m.mediaType : null,
    taken: automations.filter((a) => a.mediaId === m.id).map((a) => normalizeKeyword(a.keyword)),
  }));
  return (
    <>
      <AutomationWizard action={saveWizardAutomation.bind(null, orgId)} accounts={accounts} media={options} defaultMediaId={publicacao} sending={overview.sending} />
    </>
  );
}
