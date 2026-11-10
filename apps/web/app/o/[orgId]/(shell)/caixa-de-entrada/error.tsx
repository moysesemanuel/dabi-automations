"use client";
export default function InboxError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card empty" role="alert">
      <h2>Não foi possível carregar a caixa de entrada</h2>
      <p>Tente novamente em instantes.</p>
      <button type="button" className="btn" onClick={reset}>Tentar de novo</button>
    </div>
  );
}
