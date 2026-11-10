import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Ajuda" };

const ITEMS: { q: string; a: string }[] = [
  { q: "Como funciona uma automação?", a: "Quando alguém comenta, na publicação escolhida, um texto que contenha a palavra-chave, o DaBiChat envia uma mensagem privada com o seu texto e o link. Se você ativar a resposta pública, ela só é publicada depois que a mensagem privada for confirmada." },
  { q: "A palavra-chave diferencia maiúsculas e acentos?", a: "Não. \"CAFÉ\", \"café\" e \"Cafe\" contam como a mesma palavra." },
  { q: "Por que nada foi enviado?", a: "O envio pode estar desligado neste ambiente (o aviso aparece na Visão geral), a conta pode precisar de reconexão ou o recebimento de comentários pode não estar ativo. Veja a tela Contas e o Histórico." },
  { q: "Dá para editar uma automação depois?", a: "Sim. Abra a automação na lista, use Editar ou pause e reative quando quiser." },
  { q: "A imagem da publicação não aparece na prévia.", a: "A prévia mostra só o texto da legenda. A imagem ainda não é guardada." },
];

export default async function HelpPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <>
      <div className="page-head"><div><h1>Ajuda</h1><p>Respostas rápidas para começar.</p></div><Link className="btn primary" href={`/o/${orgId}/automacoes/nova`}>Nova automação</Link></div>
      <section className="card">
        {ITEMS.map((i) => (
          <details key={i.q} className="faq"><summary>{i.q}</summary><p>{i.a}</p></details>
        ))}
      </section>
    </>
  );
}
