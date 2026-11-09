import type { Metadata } from "next";
import Link from "next/link";
import { normalizeKeyword } from "@dabi/contracts";
import { apiGet } from "@/lib/api";
import type { Account, Automation, MediaItem, Overview } from "@/lib/types";
import { canWrite } from "@/lib/types";
import { roleIn } from "@/lib/org";
import { AutomationWizard, type WizardMedia } from "@/components/automation-wizard";
import { SendingNotice } from "@/components/sending-notice";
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
  const head = <div className="page-head"><div><h1>Nova automação</h1><p>Em cinco passos, com a prévia da conversa ao lado.</p></div><Link className="btn" href={`${base}/automacoes`}>Cancelar</Link></div>;

  if (!canWrite(role)) return <>{head}<div className="card empty"><h2>Sem permissão</h2><p>Só administradores podem criar automações.</p></div></>;
  if (accounts.length === 0) return <>{head}<div className="card empty"><h2>Conecte uma conta primeiro</h2><p>A automação precisa de uma conta do Instagram conectada.</p><Link className="action-link" href={`${base}/contas`}>Ir para Contas</Link></div></>;
  if (media.length === 0) return <>{head}<div className="card empty"><h2>Sincronize as publicações primeiro</h2><p>A automação age sobre uma publicação específica.</p><Link className="action-link" href={`${base}/publicacoes`}>Ir para Publicações</Link></div></>;

  const options: WizardMedia[] = media.map((m) => ({
    id: m.id, socialAccountId: m.socialAccountId, label: label(m), type: m.mediaType ? TYPE[m.mediaType] ?? m.mediaType : null,
    taken: automations.filter((a) => a.mediaId === m.id).map((a) => normalizeKeyword(a.keyword)),
  }));
  return (
    <>
      {head}
      <SendingNotice sending={overview.sending} />
      <AutomationWizard action={saveWizardAutomation.bind(null, orgId)} accounts={accounts} media={options} defaultMediaId={publicacao} sending={overview.sending} />
    </>
  );
}
