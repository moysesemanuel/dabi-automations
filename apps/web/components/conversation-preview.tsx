import { DEFAULT_BUTTON_TITLE } from "@dabi/contracts";

export interface PreviewData {
  username: string;
  keyword: string;
  dmEnabled: boolean;
  replyFormat: "TEXT" | "BUTTON";
  replyMessage: string;
  linkUrl: string;
  buttonTitle: string;
  publicReplyEnabled: boolean;
  publicReplyMessage: string;
}

/**
 * Prévia fiel ao que o backend faz hoje (worker: buildMessagePayload):
 *  - comentário que CONTÉM a palavra-chave (sem diferenciar maiúsculas/acentos);
 *  - DM em texto = mensagem + " " + link; ou cartão com título (a mensagem) e UM botão com link;
 *  - resposta pública opcional, publicada só depois que a DM for confirmada (quando a DM está ligada).
 * Não simula respostas da pessoa, vários passos, atrasos nem condições.
 */
export function ConversationPreview({ d }: { d: PreviewData }) {
  const kw = d.keyword.trim();
  const dmText = d.linkUrl.trim() ? `${d.replyMessage.trim()} ${d.linkUrl.trim()}`.trim() : d.replyMessage.trim();
  return (
    <div className="preview" role="group" aria-label="Prévia da conversa">
      <div className="preview-note">Exemplo ilustrativo. O comentário real pode ter outras palavras, desde que contenha a palavra-chave.</div>

      <section className="pv-block" aria-label="Comentário na publicação">
        <h3 className="pv-title">Na publicação</h3>
        <div className="pv-comment"><strong>@pessoa</strong> <span>{kw ? `Quero! ${kw}` : <em className="muted">comentário com a palavra-chave</em>}</span></div>
        {d.publicReplyEnabled && (
          <div className="pv-comment pv-reply">
            <strong>@{d.username || "sua_conta"}</strong>{" "}
            <span>{d.publicReplyMessage.trim() || <em className="muted">escreva a resposta pública</em>}</span>
            {d.dmEnabled && <div className="pv-hint">Publicada somente depois que a mensagem privada for confirmada como enviada.</div>}
          </div>
        )}
      </section>

      {d.dmEnabled && (
        <section className="pv-block" aria-label="Mensagem privada">
          <h3 className="pv-title">No direct</h3>
          {d.replyFormat === "TEXT" ? (
            <div className="pv-bubble">{dmText || <em className="muted">escreva a mensagem</em>}</div>
          ) : (
            <div className="pv-card">
              <div className="pv-card-title">{d.replyMessage.trim() || <em className="muted">escreva a mensagem</em>}</div>
              <div className="pv-card-btn">{d.buttonTitle.trim() || DEFAULT_BUTTON_TITLE}</div>
              <div className="pv-hint">{d.linkUrl.trim() || "link do botão (https://…)"}</div>
            </div>
          )}
        </section>
      )}
      {!d.dmEnabled && !d.publicReplyEnabled && <p className="muted">Ative a mensagem privada ou a resposta pública para ver a prévia.</p>}
    </div>
  );
}
