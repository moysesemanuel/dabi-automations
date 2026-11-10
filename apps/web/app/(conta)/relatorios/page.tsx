import type { Metadata } from "next";

export const metadata: Metadata = { title: "Relatórios de mensagens" };

export default function Page() {
  return (
    <section className="card" aria-labelledby="t">
      <h1 id="t" className="block-title">Relatórios de mensagens</h1>
      <p className="muted">Relatórios consolidados de todas as contas. Por enquanto, o histórico de cada conta fica em Histórico, dentro da conta.</p>
    </section>
  );
}
