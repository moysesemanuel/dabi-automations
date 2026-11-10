import type { Metadata } from "next";

export const metadata: Metadata = { title: "Configurações da API" };

export default function Page() {
  return (
    <section className="card" aria-labelledby="t">
      <h1 id="t" className="block-title">Configurações da API</h1>
      <p className="muted">Chaves e integrações para conectar o DaBiChat a outros sistemas. Ainda não estão disponíveis.</p>
    </section>
  );
}
