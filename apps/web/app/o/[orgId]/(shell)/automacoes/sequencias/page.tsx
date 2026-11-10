import type { Metadata } from "next";
import { AutomationsSubnav } from "@/components/automations-subnav";

export const metadata: Metadata = { title: "Sequências" };

export default async function SequencesPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <div className="asub-layout">
      <AutomationsSubnav orgId={orgId} current="sequencias" />
      <div className="asub-content">
        <div className="page-head"><div><h1>Sequências</h1><p>Mensagens enviadas em etapas, ao longo do tempo.</p></div></div>
        <div className="card empty"><h2>Ainda não disponível</h2><p>Sequências de mensagens ainda não existem no DaBiChat.</p></div>
      </div>
    </div>
  );
}
