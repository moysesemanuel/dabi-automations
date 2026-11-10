"use client";
import { useEffect } from "react";
import { markConversationRead } from "@/app/o/[orgId]/(shell)/caixa-de-entrada/actions";
import { INBOX_CHANGED } from "@/components/inbox-badge";

/** Marca a conversa aberta como lida: ao abrir e sempre que chegar mensagem nova enquanto a aba está visível. */
export function MarkRead({ orgId, contactId, unread, count }: { orgId: string; contactId: string; unread: boolean; count: number }) {
  useEffect(() => {
    if (!unread || document.visibilityState !== "visible") return;
    markConversationRead(orgId, contactId).then((ok) => { if (ok) window.dispatchEvent(new Event(INBOX_CHANGED)); }).catch(() => {});
  }, [orgId, contactId, unread, count]);
  return null;
}
