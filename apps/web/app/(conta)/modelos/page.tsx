import type { Metadata } from "next";

export const metadata: Metadata = { title: "Meus Modelos" };

export default function Page() {
  return (
    <>
      <div className="page-head">
        <h1>Meus Modelos</h1>
        <button type="button" className="btn primary" disabled title="Em breve">+ Novo modelo</button>
      </div>
      <section className="card empty-big" aria-label="Nenhum modelo">
        <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 10h26l10 10v34H14z" /><path d="M40 10v10h10M22 32h20M22 42h14" /><path d="M52 6v6M49 9h6" /></svg>
        <h2>Você ainda não criou nenhum modelo</h2>
        <p className="muted">Com os modelos, você poderá salvar uma automação pronta (palavra-chave, mensagem e resposta pública) e reutilizá-la em outras publicações e contas.</p>
        <p className="muted">Este recurso ainda não está disponível nesta versão.</p>
        <button type="button" className="btn primary" disabled title="Em breve">Criar meu primeiro modelo</button>
      </section>
    </>
  );
}
