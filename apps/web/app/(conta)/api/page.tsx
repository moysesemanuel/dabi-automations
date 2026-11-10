import type { Metadata } from "next";

export const metadata: Metadata = { title: "Configurações da API" };

export default function Page() {
  return (
    <section className="card api-card" aria-labelledby="api-t">
      <span className="api-side">API</span>
      <div className="api-main">
        <h1 id="api-t">API pública com escopo de perfil</h1>
        <div className="field">
          <label htmlFor="api-key">Obtenha a chave de API</label>
          <div className="api-row">
            <input id="api-key" placeholder="Sua chave de API" disabled />
            <button type="button" className="btn primary" disabled title="Em breve">Gerar sua chave de API</button>
          </div>
        </div>
        <p className="muted">A geração de chaves ainda não está disponível nesta versão. Quando estiver, você poderá usar a API do DaBiChat para integrar suas automações a outros sistemas.</p>
      </div>
    </section>
  );
}
