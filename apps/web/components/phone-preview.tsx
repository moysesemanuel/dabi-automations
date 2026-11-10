import { DEFAULT_BUTTON_TITLE } from "@dabi/contracts";

export type PreviewTab = "post" | "comments" | "dm";
export interface PreviewData {
  username: string;
  mediaType: string | null;
  caption: string | null;
  keyword: string;
  dmEnabled: boolean;
  replyFormat: "TEXT" | "BUTTON";
  replyMessage: string;
  linkUrl: string;
  buttonTitle: string;
  publicReplyEnabled: boolean;
  publicReplyMessage: string;
}

const TABS: { id: PreviewTab; label: string }[] = [{ id: "post", label: "Publicação" }, { id: "comments", label: "Comentários" }, { id: "dm", label: "Direct" }];
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const Avatar = ({ name }: { name: string }) => <span className="ph-avatar" aria-hidden="true">{(name || "?").slice(0, 1).toUpperCase()}</span>;

/**
 * Celular simulado. Mostra SOMENTE o que o backend faz hoje (worker: buildMessagePayload):
 *  - o comentário que CONTÉM a palavra-chave (sem diferenciar maiúsculas/acentos);
 *  - a DM em texto (mensagem + " " + link) ou um cartão com título (a mensagem) e UM botão com link;
 *  - a resposta pública opcional, publicada só depois que a DM for confirmada (quando a DM está ligada).
 * Não simula respostas da pessoa, vários passos, atrasos nem condições. A imagem da publicação não é guardada: aparece um espaço reservado.
 */
export function PhonePreview({ d, tab, onTab }: { d: PreviewData; tab: PreviewTab; onTab?: (t: PreviewTab) => void }) {
  return (
    <div className="phone-wrap">
      <div className="ph-tabs" role="tablist" aria-label="O que mostrar no celular">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`ph-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="ph-screen" tabIndex={tab === t.id ? 0 : -1} onClick={() => onTab?.(t.id)}>{t.label}</button>
        ))}
      </div>
      <div className="phone">
        <div className="ph-notch" aria-hidden="true" />
        <div className="ph-screen" id="ph-screen" role="tabpanel" aria-labelledby={`ph-tab-${tab}`}>
          {tab === "post" && <PostScreen d={d} />}
          {tab === "comments" && <CommentsScreen d={d} />}
          {tab === "dm" && <DmScreen d={d} />}
        </div>
      </div>
      <p className="ph-note">Exemplo ilustrativo. O comentário real pode ter outras palavras, desde que contenha a palavra-chave.</p>
    </div>
  );
}

function PostScreen({ d }: { d: PreviewData }) {
  return (
    <>
      <div className="ph-bar"><Avatar name={d.username} /><strong>{d.username || "sua_conta"}</strong><span className="ph-dots" aria-hidden="true">···</span></div>
      <div className="ph-media"><Icon d="M4 5h16v14H4zm3 10l3-4 3 3 2-2 3 3" /><span>{d.mediaType ?? "Publicação"}</span><small>A imagem não aparece na prévia</small></div>
      <div className="ph-actions" aria-hidden="true"><Icon d="M12 21s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z" /><Icon d="M21 12a8 8 0 0 1-12 7l-5 1 1-5a8 8 0 1 1 16-3z" /><Icon d="M22 3L11 14M22 3l-7 18-4-7-7-4z" /></div>
      <p className="ph-caption"><strong>{d.username || "sua_conta"}</strong> {d.caption?.trim() ? d.caption : <em>Sem legenda</em>}</p>
    </>
  );
}

function CommentsScreen({ d }: { d: PreviewData }) {
  const kw = d.keyword.trim();
  return (
    <>
      <div className="ph-bar center"><strong>Comentários</strong></div>
      <div className="ph-list">
        <div className="ph-comment"><span className="ph-avatar alt" aria-hidden="true">P</span><div><strong>pessoa</strong> <span>{kw ? `Quero! ${kw}` : <em>comentário com a palavra-chave</em>}</span></div></div>
        {d.publicReplyEnabled && (
          <div className="ph-comment reply"><Avatar name={d.username} /><div><strong>{d.username || "sua_conta"}</strong> <span>{d.publicReplyMessage.trim() || <em>escreva a resposta pública</em>}</span>
            {d.dmEnabled && <small>Publicada somente depois que a mensagem privada for confirmada como enviada.</small>}</div></div>
        )}
        {!d.publicReplyEnabled && <p className="ph-empty">Sem resposta pública nesta automação.</p>}
      </div>
      <div className="ph-input" aria-hidden="true">Adicione um comentário…</div>
    </>
  );
}

function DmScreen({ d }: { d: PreviewData }) {
  const msg = d.replyMessage.trim();
  const text = d.linkUrl.trim() ? `${msg} ${d.linkUrl.trim()}`.trim() : msg;
  return (
    <>
      <div className="ph-bar"><span aria-hidden="true">‹</span><Avatar name={d.username} /><strong>{d.username || "sua_conta"}</strong></div>
      <div className="ph-chat">
        {!d.dmEnabled ? <p className="ph-empty">A mensagem privada está desligada nesta automação.</p>
          : d.replyFormat === "TEXT"
            ? <div className="ph-bubble">{text || <em>escreva a mensagem</em>}</div>
            : (
              <div className="ph-card">
                <div className="ph-card-title">{msg || <em>escreva a mensagem</em>}</div>
                <div className="ph-card-btn">{d.buttonTitle.trim() || DEFAULT_BUTTON_TITLE}</div>
                <small>{d.linkUrl.trim() || "link do botão (https://…)"}</small>
              </div>
            )}
      </div>
      <div className="ph-input" aria-hidden="true">Mensagem…</div>
    </>
  );
}
