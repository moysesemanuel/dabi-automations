"use server";
import { api } from "@/lib/api";

/** Quantidade de conversas não lidas (para a bolinha do menu). Em falha devolve null: o menu só não mostra a bolinha. */
export async function getUnread(orgId: string): Promise<number | null> {
  const r = await api<{ unread: number }>(`/orgs/${encodeURIComponent(orgId)}/inbox/unread`);
  return r.ok ? r.data.unread : null;
}

/** Marca a conversa como lida. Sem revalidatePath: a tela e o menu se atualizam sozinhos na próxima consulta. */
export async function markConversationRead(orgId: string, contactId: string): Promise<boolean> {
  const r = await api(`/orgs/${encodeURIComponent(orgId)}/inbox/conversations/${encodeURIComponent(contactId)}/read`, { method: "POST" });
  return r.ok;
}

export interface ReplyState { ok?: boolean; error?: string }

/** Envia a resposta. Toda regra (24 h, interruptor de envio, papel, conta) é validada pela API; aqui só se repassa e se mostra o motivo. */
export async function sendReply(orgId: string, contactId: string, text: string): Promise<ReplyState> {
  const r = await api(`/orgs/${encodeURIComponent(orgId)}/inbox/conversations/${encodeURIComponent(contactId)}/reply`, { method: "POST", body: { text } });
  return r.ok ? { ok: true } : { error: r.message };
}
