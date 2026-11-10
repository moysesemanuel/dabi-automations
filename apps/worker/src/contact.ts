import { randomUUID } from "node:crypto";
import type { Deps } from "./process-comment";

/**
 * Registra (ou atualiza) o CONTATO de quem disparou uma automação. Regras:
 *  - identidade = (conta conectada, ID do usuário do Instagram); o @usuário é só rótulo e é atualizado quando muda;
 *  - idempotente e atômico (INSERT … ON CONFLICT): reprocessar o mesmo comentário ou receber um webhook repetido não duplica;
 *  - a última interação só avança (GREATEST) e a primeira nunca muda;
 *  - NÃO altera inscrição: comentário e DM enviada não são evento elegível, então o contato fica NOT_SUBSCRIBED;
 *  - best-effort: qualquer falha (inclusive tabela ainda não migrada) é registrada no log e NÃO interrompe o envio.
 */
export async function recordContact(
  deps: Pick<Deps, "prisma" | "now" | "log">,
  a: { account: { id: string; organizationId: string }; data: { fromId?: string; eventId?: string }; automationId: string },
): Promise<void> {
  const igUserId = a.data.fromId?.trim();
  if (!igUserId) return;
  const now = (deps.now ?? (() => new Date()))();
  try {
    // O @usuário vem do evento JÁ gravado (payload do webhook), não do job: o formato do job na fila não muda e nenhum dado pessoal a mais vai para o Redis.
    const ev = a.data.eventId ? await deps.prisma.automationEvent.findUnique({ where: { id: a.data.eventId }, select: { payload: true } }) : null;
    const raw = (ev?.payload as any)?.value?.from?.username;
    const username = typeof raw === "string" ? raw.trim().replace(/^@/, "").slice(0, 64) || null : null;
    await deps.prisma.$executeRaw`
      INSERT INTO "Contact" ("id", "organizationId", "socialAccountId", "igUserId", "username", "firstInteractionAt", "lastInteractionAt", "lastAutomationId", "updatedAt")
      VALUES (${randomUUID()}, ${a.account.organizationId}, ${a.account.id}, ${igUserId}, ${username}, ${now}, ${now}, ${a.automationId}, ${now})
      ON CONFLICT ("socialAccountId", "igUserId") DO UPDATE SET
        "username" = COALESCE(EXCLUDED."username", "Contact"."username"),
        "lastAutomationId" = CASE WHEN EXCLUDED."lastInteractionAt" >= "Contact"."lastInteractionAt" THEN EXCLUDED."lastAutomationId" ELSE "Contact"."lastAutomationId" END,
        "lastInteractionAt" = GREATEST("Contact"."lastInteractionAt", EXCLUDED."lastInteractionAt"),
        "updatedAt" = EXCLUDED."updatedAt"`;
  } catch (e) {
    (deps.log ?? (() => {}))(`contato não registrado: ${(e as Error).message.slice(0, 120)}`);
  }
}
