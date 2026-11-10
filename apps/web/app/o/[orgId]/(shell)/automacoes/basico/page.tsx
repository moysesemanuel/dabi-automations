import type { Metadata } from "next";
import { AutomationsSubnav } from "@/components/automations-subnav";

export const metadata: Metadata = { title: "Automações básicas" };

export default async function BasicPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <div className="asub-layout">
      <AutomationsSubnav orgId={orgId} current="basico" />
      <div className="asub-content">
        <div className="page-head"><div><h1>Básico</h1><p>Automações prontas, como resposta padrão e boas-vindas.</p></div></div>
        <div className="card empty"><h2>Ainda não disponível</h2><p>Hoje o DaBiChat responde a comentários com palavra-chave. As automações básicas ainda não existem.</p></div>
      </div>
    </div>
  );
}
