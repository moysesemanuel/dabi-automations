"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ContactDetail } from "@/lib/types";
import { SubscriptionBadge, contactLabel, initials } from "./contact-bits";
import { RelativeTime } from "./relative-time";

/**
 * Ficha do contato em modal sobre a listagem (somente consulta). A URL da listagem carrega `?contato=`, então fechar volta para a
 * mesma URL sem o parâmetro: busca, filtros e página continuam como estavam. Fecha pelo botão ou por Esc; o foco volta ao contato.
 */
export function ContactDialog({ c, closeHref, automationHref }: { c: ContactDetail; closeHref: string; automationHref: string | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const close = () => router.replace(closeHref, { scroll: false });

  useEffect(() => {
    const d = ref.current; d?.showModal();
    const id = c.id;
    return () => { document.getElementById(`contact-${id}`)?.focus(); }; // devolve o foco ao contato selecionado
  }, [c.id]);

  return (
    <dialog ref={ref} className="contact-dialog" aria-labelledby="cd-title" onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === ref.current) close(); }}>
      <div className="cd-head">
        <h2 id="cd-title">Contato</h2>
        <button type="button" className="icon-btn" aria-label="Fechar" onClick={close}>×</button>
      </div>
      <div className="cd-grid">
        <section className="cd-side" aria-label="Resumo">
          <span className="avatar xl" aria-hidden="true">{initials(c.username)}</span>
          <strong className="cd-handle">{contactLabel(c.username)}</strong>
          <SubscriptionBadge s={c.subscription} />
          <dl className="kv cd-kv">
            <dt>Conta conectada</dt><dd>@{c.account.username}</dd>
            <dt>Canal de inscrição</dt><dd>Instagram</dd>
            <dt>@usuário</dt><dd>{c.username ? `@${c.username}` : <span className="muted">Não disponível</span>}</dd>
          </dl>
        </section>
        <section className="cd-main" aria-label="Dados do contato">
          <h3 className="cd-name">{contactLabel(c.username)}</h3>
          <dl className="kv">
            <dt>Primeiro nome</dt><dd><span className="muted">Não informado pelo Instagram</span></dd>
            <dt>Sobrenome</dt><dd><span className="muted">Não informado pelo Instagram</span></dd>
            <dt>Data de inscrição</dt><dd>{c.subscribedAt ? <RelativeTime iso={c.subscribedAt} /> : <span className="muted">Sem inscrição registrada</span>}</dd>
          </dl>
          <h4>Última interação</h4>
          <dl className="kv">
            <dt>Evento</dt><dd>{c.lastInteraction === "MESSAGE" ? "Mensagem direta" : "Comentário com palavra-chave"}</dd>
            <dt>Quando</dt><dd><RelativeTime iso={c.lastInteractionAt} /></dd>
            <dt>Automação</dt><dd>{c.lastAutomation ? (automationHref ? <Link href={automationHref}><code>{c.lastAutomation.keyword}</code></Link> : <code>{c.lastAutomation.keyword}</code>) : <span className="muted">Sem automação vinculada</span>}</dd>
          </dl>
          <h4>Inscrição</h4>
          <dl className="kv">
            <dt>Canal de inscrição</dt><dd>Instagram</dd>
            <dt>Origem da inscrição</dt><dd>{c.subscription === "SUBSCRIBED" ? (c.subscriptionSource === "INSTAGRAM_DM" ? "Mensagem direta no Instagram" : (c.subscriptionSource ?? "Desconhecida")) : <span className="muted">Nenhuma: um comentário ou uma mensagem enviada não inscrevem a pessoa</span>}</dd>
          </dl>
        </section>
      </div>
    </dialog>
  );
}
