"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendReply } from "@/app/o/[orgId]/(shell)/caixa-de-entrada/actions";
import { formatDateTime } from "@/lib/format";

/** Caixa de resposta: texto, Enter envia (Shift+Enter quebra linha). Bloqueada, com o motivo, quando não dá para responder. */
export function ReplyBox({ orgId, contactId, canWrite, reply }: { orgId: string; contactId: string; canWrite: boolean; reply: { sendEnabled: boolean; windowOpen: boolean; windowEndsAt: string | null } }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const area = useRef<HTMLTextAreaElement>(null);

  const blocked = !canWrite ? "Só administradores podem responder."
    : !reply.sendEnabled ? "O envio manual de mensagens está desativado neste ambiente."
    : !reply.windowOpen ? "A janela de 24 horas para responder terminou. Só é possível responder depois que a pessoa escrever de novo."
    : null;
  const bytes = new TextEncoder().encode(text).length;
  const can = !blocked && !pending && text.trim().length > 0 && bytes <= 1000;

  const submit = () => {
    if (!can) return;
    setError(null);
    start(async () => {
      const r = await sendReply(orgId, contactId, text.trim());
      if (r.ok) { setText(""); router.refresh(); area.current?.focus(); } else setError(r.error ?? "Não foi possível enviar.");
    });
  };

  return (
    <form className="inbox-reply" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label className="sr-only" htmlFor="ib-reply">Responder</label>
      <textarea id="ib-reply" ref={area} rows={2} value={text} disabled={!!blocked} placeholder={blocked ?? "Responda aqui"} aria-describedby="ib-reply-note"
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
      <div className="inbox-reply-bar">
        <span id="ib-reply-note" className="cell-sub" role={error ? "alert" : undefined} style={error ? { color: "var(--bad)" } : undefined}>
          {error ?? (blocked ? "" : bytes > 1000 ? "O texto passa do limite de 1000 bytes." : reply.windowEndsAt ? `Você pode responder até ${formatDateTime(reply.windowEndsAt)}.` : "")}
        </span>
        <button type="submit" className="btn primary" disabled={!can}>{pending ? "Enviando…" : "Enviar para o Instagram"}</button>
      </div>
    </form>
  );
}
