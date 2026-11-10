import { MESSAGE_RETENTION_DAYS } from "@dabi/contracts";

const MAX_TEXT = 2000;
export type IngestResult = "stored" | "duplicate" | "ignored";

/**
 * Grava UMA mensagem do webhook de mensagens (entry.messaging[]). Regras:
 *  - só conta CONECTADA e vinculada a uma organização (senão "ignored", nada é gravado);
 *  - mensagem sem `mid`, deletada ou sem texto/anexo é ignorada; reentrega (mesmo mid na conta) é "duplicate" e não altera nada;
 *  - eco (`is_echo`: a própria conta escreveu, ex.: pelo app do Instagram) vira direção OUT, contato = destinatário;
 *  - mensagem RECEBIDA é interação elegível: o contato passa a "Inscrito" (origem INSTAGRAM_DM) se ainda não era;
 *  - guarda só texto (cortado) e o TIPO do anexo, nunca URL de mídia nem o payload bruto.
 */
export async function ingestInstagramMessage(prisma: any, entryId: string, ev: any, now: () => Date = () => new Date()): Promise<IngestResult> {
  const m = ev?.message;
  const mid = m?.mid ? String(m.mid) : "";
  if (!mid || m.is_deleted) return "ignored";
  const text = typeof m.text === "string" && m.text ? m.text.slice(0, MAX_TEXT) : null;
  const att = Array.isArray(m.attachments) && m.attachments[0]?.type ? String(m.attachments[0].type).slice(0, 32) : null;
  if (!text && !att) return "ignored";

  const echo = m.is_echo === true || String(ev?.sender?.id) === entryId;
  const igUserId = String(echo ? ev?.recipient?.id : ev?.sender?.id ?? "");
  if (!igUserId || igUserId === "undefined" || igUserId === entryId) return "ignored";

  const account = await prisma.socialAccount.findUnique({
    where: { provider_providerAccountId: { provider: "INSTAGRAM", providerAccountId: entryId } },
    select: { id: true, organizationId: true, disconnectedAt: true, credential: { select: { id: true } } },
  });
  if (!account?.organizationId || account.disconnectedAt || !account.credential) return "ignored";

  const sentAt = Number(ev.timestamp) > 0 ? new Date(Number(ev.timestamp)) : now();
  const expiresAt = new Date(sentAt.getTime() + MESSAGE_RETENTION_DAYS * 86_400_000);
  if (expiresAt.getTime() <= now().getTime()) return "ignored"; // já nasceu vencida

  return prisma.$transaction(async (tx: any) => {
    const dup = await tx.message.findUnique({ where: { socialAccountId_providerMessageId: { socialAccountId: account.id, providerMessageId: mid } }, select: { id: true } });
    if (dup) return "duplicate" as const;
    const base = { organizationId: account.organizationId, socialAccountId: account.id, igUserId };
    const found = await tx.contact.findUnique({ where: { socialAccountId_igUserId: { socialAccountId: account.id, igUserId } } });
    const contact = found ?? (await tx.contact.create({ data: { ...base, firstInteractionAt: sentAt, lastInteractionAt: sentAt, lastInteraction: echo ? "COMMENT" : "MESSAGE", lastMessageAt: sentAt, ...(echo ? {} : { subscription: "SUBSCRIBED", subscribedAt: sentAt, subscriptionSource: "INSTAGRAM_DM" }) } }));
    await tx.message.create({ data: { organizationId: account.organizationId, socialAccountId: account.id, contactId: contact.id, providerMessageId: mid, direction: echo ? "OUT" : "IN", text, attachmentKind: att, sentAt, expiresAt } });
    const newer = (d: Date | null) => !d || d.getTime() < sentAt.getTime();
    const data: Record<string, unknown> = {};
    if (newer(contact.lastMessageAt)) data.lastMessageAt = sentAt;
    if (!echo) {
      if (newer(contact.lastInteractionAt) || !found) { data.lastInteractionAt = sentAt; data.lastInteraction = "MESSAGE"; }
      if (contact.subscription === "NOT_SUBSCRIBED") { data.subscription = "SUBSCRIBED"; data.subscribedAt = sentAt; data.subscriptionSource = "INSTAGRAM_DM"; }
    }
    if (found && Object.keys(data).length) await tx.contact.update({ where: { id: contact.id }, data });
    return "stored" as const;
  });
}
