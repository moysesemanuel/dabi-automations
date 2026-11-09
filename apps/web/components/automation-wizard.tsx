"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { BUTTON_TITLE_MAX, PUBLIC_REPLY_MAX, TEMPLATE_TITLE_MAX, validateReplyShape } from "@dabi/contracts";
import type { Account } from "@/lib/types";
import type { FormState } from "@/app/o/[orgId]/automacoes/actions";
import type { MediaOption } from "@/components/automation-dialog";
import { ConversationPreview } from "@/components/conversation-preview";

type Action = (prev: FormState | undefined, form: FormData) => Promise<FormState>;
export interface WizardMedia extends MediaOption { type: string | null; taken: string[] }
interface Props { action: Action; accounts: Pick<Account, "id" | "username">[]; media: WizardMedia[]; defaultMediaId?: string; sending: { directMessages: boolean; publicReplies: boolean } }

const STEPS = ["Conta", "Publicação", "Gatilho", "Mensagens", "Revisar"] as const;

export function AutomationWizard({ action, accounts, media, defaultMediaId, sending }: Props) {
  const def = media.find((m) => m.id === defaultMediaId);
  const [state, run, pending] = useActionState(action, undefined);
  const [step, setStep] = useState(def ? 2 : 0);
  const [reached, setReached] = useState(def ? 2 : 0);
  const [accountId, setAccountId] = useState(def?.socialAccountId ?? accounts[0]?.id ?? "");
  const [mediaId, setMediaId] = useState(def?.id ?? "");
  const [keyword, setKeyword] = useState("");
  const [dm, setDm] = useState(true);
  const [format, setFormat] = useState<"TEXT" | "BUTTON">("TEXT");
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [btn, setBtn] = useState("");
  const [pub, setPub] = useState(false);
  const [pubMsg, setPubMsg] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const headRef = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } headRef.current?.focus(); }, [step]);

  const account = accounts.find((a) => a.id === accountId);
  const accountMedia = media.filter((m) => m.socialAccountId === accountId);
  const chosen = media.find((m) => m.id === mediaId);
  const kwTrim = keyword.trim();
  const dupKeyword = Boolean(chosen && kwTrim && chosen.taken.includes(kwTrim.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()));
  // MESMA função de validação da API (regra única em @dabi/contracts) + a mensagem obrigatória quando a DM está ligada.
  const shape = validateReplyShape({ replyFormat: format, replyMessage: message, linkUrl: link.trim() || null, buttonTitle: btn.trim() || null, dmEnabled: dm, publicReplyEnabled: pub, publicReplyMessage: pubMsg });
  const messagesError = shape ?? (dm && !message.trim() ? "Escreva a mensagem privada." : null);
  const stepError = [
    !accountId ? "Escolha uma conta." : null,
    !mediaId ? "Escolha uma publicação." : null,
    !kwTrim ? "Informe a palavra-chave." : dupKeyword ? "Esta publicação já tem uma automação com essa palavra-chave." : null,
    messagesError,
    null,
  ];
  const go = (n: number) => { setStep(n); setReached((r) => Math.max(r, n)); };
  const next = () => { if (!stepError[step]) go(step + 1); };
  const allValid = stepError.slice(0, 4).every((e) => !e);
  const showPreview = step >= 2;
  const offAll = !sending.directMessages && !sending.publicReplies;

  return (
    <form action={run} className="wiz-form" noValidate>
      {/* Todos os valores ficam no estado e são enviados daqui: voltar/avançar etapas nunca perde dados. */}
      <input type="hidden" name="socialAccountId" value={accountId} /><input type="hidden" name="mediaId" value={mediaId} />
      <input type="hidden" name="keyword" value={keyword} /><input type="hidden" name="replyFormat" value={format} />
      <input type="hidden" name="replyMessage" value={message} /><input type="hidden" name="linkUrl" value={link} /><input type="hidden" name="buttonTitle" value={btn} />
      <input type="hidden" name="publicReplyMessage" value={pubMsg} />
      {dm && <input type="hidden" name="dmEnabled" value="on" />}{pub && <input type="hidden" name="publicReplyEnabled" value="on" />}

      <ol className="stepper" aria-label="Etapas">
        {STEPS.map((s, i) => (
          <li key={s}><button type="button" aria-current={i === step ? "step" : undefined} disabled={i > reached} onClick={() => setStep(i)}><span className="n" aria-hidden="true">{i + 1}</span>{s}<span className="sr-only">{i === step ? " (etapa atual)" : ""}</span></button></li>
        ))}
      </ol>

      <div className={`wiz${showPreview ? "" : " solo"}`} style={{ marginBlockStart: "1rem" }}>
        <div className="card" style={{ display: "grid", gap: "1rem" }}>
          <h2 ref={headRef} tabIndex={-1} style={{ marginBlockEnd: 0 }}>{step + 1}. {["Conta do Instagram", "Publicação", "Palavra-chave", "Mensagens e respostas", "Revisar e salvar"][step]}</h2>
          {state?.error && <p className="alert bad" role="alert">{state.error}</p>}

          {step === 0 && (
            <fieldset className="pick" style={{ border: 0, padding: 0 }}>
              <legend className="sr-only">Conta do Instagram</legend>
              {accounts.map((a) => (
                <label key={a.id}><input type="radio" name="_acc" checked={a.id === accountId} onChange={() => { setAccountId(a.id); if (chosen && chosen.socialAccountId !== a.id) setMediaId(""); }} /><strong>@{a.username}</strong><span className="muted">Conta conectada</span></label>
              ))}
            </fieldset>
          )}

          {step === 1 && (accountMedia.length === 0
            ? <p className="muted">Esta conta ainda não tem publicações sincronizadas. Sincronize em “Publicações”.</p>
            : (
              <fieldset className="pick scroll" style={{ border: 0, padding: 0 }} tabIndex={0}>
                <legend className="sr-only">Publicação</legend>
                {accountMedia.map((m) => (
                  <label key={m.id}><input type="radio" name="_media" checked={m.id === mediaId} onChange={() => setMediaId(m.id)} />
                    <span className="badge accent">{m.type ?? "Publicação"}</span>
                    <span className="cap">{m.label}</span>
                    {m.taken.length > 0 && <span className="muted" style={{ fontSize: ".8125rem" }}>Já tem {m.taken.length} automação(ões)</span>}
                  </label>
                ))}
              </fieldset>
            ))}

          {step === 2 && (
            <div className="field"><label htmlFor="w-kw">Palavra-chave</label>
              <input id="w-kw" type="text" maxLength={50} value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Ex.: LINK" aria-describedby="w-kw-h" />
              <span id="w-kw-h" className="help">A automação age quando o comentário <strong>contém</strong> esta palavra. Maiúsculas e acentos não importam. Não há outros gatilhos disponíveis.</span>
              {dupKeyword && <span className="alert bad" role="alert">Esta publicação já tem uma automação com essa palavra-chave.</span>}
            </div>
          )}

          {step === 3 && (
            <>
              <fieldset>
                <legend>Mensagem privada (DM)</legend>
                <label className="check"><input type="checkbox" checked={dm} onChange={(e) => setDm(e.target.checked)} /><span>Enviar uma mensagem privada para quem comentou</span></label>
                <div className="field"><span className="label" id="w-fmt">Formato</span>
                  <label className="check"><input type="radio" name="_fmt" checked={format === "TEXT"} onChange={() => setFormat("TEXT")} disabled={!dm} /><span>Texto (o link vai junto da mensagem)</span></label>
                  <label className="check"><input type="radio" name="_fmt" checked={format === "BUTTON"} onChange={() => setFormat("BUTTON")} disabled={!dm} /><span>Cartão com botão clicável</span></label>
                </div>
                <div className="field"><label htmlFor="w-msg">Mensagem</label>
                  <textarea id="w-msg" value={message} onChange={(e) => setMessage(e.target.value)} disabled={!dm} maxLength={1000} />
                  {format === "BUTTON" && dm && <span className="counter">{message.length}/{TEMPLATE_TITLE_MAX} (limite do formato com botão)</span>}
                </div>
                <div className="field"><label htmlFor="w-link">Link {format === "TEXT" && "(opcional)"}</label>
                  <input id="w-link" type="url" value={link} onChange={(e) => setLink(e.target.value)} disabled={!dm} placeholder="https://…" />
                </div>
                {format === "BUTTON" && (
                  <div className="field"><label htmlFor="w-btn">Texto do botão</label>
                    <input id="w-btn" type="text" value={btn} onChange={(e) => setBtn(e.target.value)} disabled={!dm} maxLength={BUTTON_TITLE_MAX} placeholder="Acessar" />
                    <span className="counter">{btn.length}/{BUTTON_TITLE_MAX}</span>
                  </div>
                )}
              </fieldset>
              <fieldset>
                <legend>Resposta pública</legend>
                <label className="check"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} /><span>Responder publicamente ao comentário</span></label>
                <div className="field"><label htmlFor="w-pub">Mensagem da resposta</label>
                  <textarea id="w-pub" value={pubMsg} onChange={(e) => setPubMsg(e.target.value)} disabled={!pub} maxLength={PUBLIC_REPLY_MAX} placeholder="Prontinho! Te enviei o link no direct." />
                  <span className="counter">{pubMsg.length}/{PUBLIC_REPLY_MAX}</span>
                </div>
              </fieldset>
              {messagesError && message.length + pubMsg.length + link.length > 0 && <p className="alert warn" role="status">{messagesError}</p>}
            </>
          )}

          {step === 4 && (
            <>
              <dl className="summary">
                <dt>Conta</dt><dd>@{account?.username}</dd>
                <dt>Publicação</dt><dd>{chosen?.label}</dd>
                <dt>Palavra-chave</dt><dd><strong>{kwTrim}</strong></dd>
                <dt>Mensagem privada</dt><dd>{dm ? (format === "BUTTON" ? "Cartão com botão" : "Texto") : "Desligada"}</dd>
                <dt>Resposta pública</dt><dd>{pub ? "Ligada" : "Desligada"}</dd>
              </dl>
              <div className="mode" role="group" aria-label="Estado ao salvar">
                <p><span className="badge ok">Ativa</span> responde aos próximos comentários que contenham a palavra-chave.</p>
                <p><span className="badge">Desativada</span> fica salva e não responde a nada até você ativá-la na lista.</p>
                {offAll
                  ? <p className="alert warn" role="status">Envio <strong>bloqueado</strong> no servidor: mesmo ativa, nada será enviado agora. A automação fica pronta para quando o envio for liberado.</p>
                  : (!sending.directMessages || !sending.publicReplies) && <p className="alert warn" role="status">Parte do envio está bloqueada no servidor ({!sending.directMessages ? "mensagens privadas" : "respostas públicas"}).</p>}
              </div>
            </>
          )}

          {stepError[step] && step < 3 && !(step === 2 && (!kwTrim || dupKeyword)) && <p className="alert warn" role="status">{stepError[step]}</p>}

          <div className="wiz-actions">
            <button type="button" className="btn" onClick={() => setStep(step - 1)} disabled={step === 0 || pending}>Voltar</button>
            <span className="row">
              {showPreview && <button type="button" className="btn pv-toggle" aria-expanded={previewOpen} aria-controls="wiz-preview" onClick={() => setPreviewOpen((o) => !o)}>{previewOpen ? "Ocultar prévia" : "Ver prévia"}</button>}
              {step < 4
                ? <button type="button" className="btn primary" onClick={next} disabled={Boolean(stepError[step])}>Continuar</button>
                : <>
                    <button className="btn" name="activate" value="0" disabled={pending || !allValid}>{pending ? "Salvando…" : "Salvar desativada"}</button>
                    <button className="btn primary" name="activate" value="1" disabled={pending || !allValid}>{pending ? "Salvando…" : "Salvar e ativar"}</button>
                  </>}
            </span>
          </div>
        </div>

        {showPreview && (
          <aside id="wiz-preview" className="wiz-preview" data-open={previewOpen} aria-label="Prévia">
            <ConversationPreview d={{ username: account?.username ?? "", keyword, dmEnabled: dm, replyFormat: format, replyMessage: message, linkUrl: link, buttonTitle: btn, publicReplyEnabled: pub, publicReplyMessage: pubMsg }} />
          </aside>
        )}
      </div>
    </form>
  );
}
