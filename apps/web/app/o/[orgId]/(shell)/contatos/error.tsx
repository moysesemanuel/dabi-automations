"use client";

export default function ContactsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card empty" role="alert">
      <h2>Não foi possível carregar os contatos</h2>
      <p>Tente novamente em instantes. Se continuar, a atualização do banco de dados pode estar pendente.</p>
      <button className="btn primary" onClick={reset}>Tentar de novo</button>
    </div>
  );
}
