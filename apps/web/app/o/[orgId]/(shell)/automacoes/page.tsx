import type { Metadata } from "next";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import type { Account, Automation, MediaItem, Overview } from "@/lib/types";
import { canWrite } from "@/lib/types";
import { roleIn } from "@/lib/org";
import { AutomationList } from "@/components/automation-list";
import { AutomationsSubnav } from "@/components/automations-subnav";
import { SendingNotice } from "@/components/sending-notice";
import { setAutomationStatus, updateAutomation } from "./actions";

export const metadata: Metadata = { title: "Automações" };

export default async function AutomationsPage({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<{ publicacao?: string; salva?: string }> }) {
  const { orgId } = await params;
  const { publicacao, salva } = await searchParams;
  const [role, automations, accounts, media, overview] = await Promise.all([
    roleIn(orgId),
    apiGet<Automation[]>(`/orgs/${orgId}/automations`),
    apiGet<Account[]>(`/orgs/${orgId}/accounts`),
    apiGet<MediaItem[]>(`/orgs/${orgId}/media`),
    apiGet<Overview>(`/orgs/${orgId}/overview`),
  ]);
  const writable = canWrite(role);
  const canCreate = writable && accounts.length > 0 && media.length > 0;

  return (
    <div className="asub-layout">
      <AutomationsSubnav orgId={orgId} current="minhas" />
      <div className="asub-content">
      <div className="page-head">
        <div><h1>Minhas automações</h1><p>O que acontece quando alguém comenta uma palavra-chave.</p></div>
        {canCreate && <Link className="btn primary" href={`/o/${orgId}/automacoes/nova${publicacao ? `?publicacao=${encodeURIComponent(publicacao)}` : ""}`}>Nova automação</Link>}
      </div>

      {salva && <p className="alert ok" role="status">Automação salva como {salva === "ativa" ? "ativa" : "desativada"}.</p>}
      <SendingNotice sending={overview.sending} />
      {!writable && <p className="alert">Você pode ver as automações, mas só administradores podem criar ou alterar.</p>}

      {automations.length === 0 ? (
        <div className="card empty">
          <h2>Nenhuma automação ainda</h2>
          <p>{accounts.length === 0 ? "Primeiro conecte uma conta do Instagram." : media.length === 0 ? "Primeiro sincronize as publicações." : "Crie a primeira para responder automaticamente a um comentário."}</p>
          {accounts.length === 0 ? <Link className="action-link" href={`/o/${orgId}/contas`}>Ir para Contas</Link> : media.length === 0 ? <Link className="action-link" href={`/o/${orgId}/publicacoes`}>Ir para Publicações</Link> : <Link className="btn primary" href={`/o/${orgId}/automacoes/nova`}>Criar automação</Link>}
        </div>
      ) : (
        <AutomationList base={`/o/${orgId}/automacoes`} writable={writable} rows={automations.map((a) => ({ a, update: updateAutomation.bind(null, orgId, a.id), toggle: setAutomationStatus.bind(null, orgId, a.id, a.status === "ACTIVE" ? "PAUSED" : "ACTIVE") }))} />
      )}
      </div>
    </div>
  );
}
