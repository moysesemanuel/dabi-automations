import type { Metadata } from "next";

export const metadata: Metadata = { title: "Meus Modelos" };

export default function Page() {
  return (
    <section className="card" aria-labelledby="t">
      <h1 id="t" className="block-title">Meus Modelos</h1>
      <p className="muted">Modelos prontos de automação (por exemplo, "enviar um link por DM") para criar em um clique. Ainda não estão disponíveis.</p>
    </section>
  );
}
