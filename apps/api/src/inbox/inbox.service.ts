import { Injectable, NotFoundException, Optional, ServiceUnavailableException } from "@nestjs/common";
import type { InboxQuery } from "@dabi/contracts";
import { PrismaService } from "../prisma/prisma.module";

/**
 * Caixa de entrada (somente leitura nesta fase). TODA consulta leva `organizationId`; mensagens vencidas (`expiresAt`) nunca saem.
 * Nenhum ID do Instagram nem URL de mídia é devolvido.
 */
@Injectable()
export class InboxService {
  constructor(private prisma: PrismaService, @Optional() private now: () => Date = () => new Date()) {}

  private async guard<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch (e: any) {
      if (e?.code === "P2021" || e?.code === "P2022") throw new ServiceUnavailableException("Caixa de entrada indisponível: a migração do banco ainda não foi aplicada.");
      throw e;
    }
  }

  list(organizationId: string, q: InboxQuery) { return this.guard(() => this.listNow(organizationId, q)); }
  messages(organizationId: string, contactId: string) { return this.guard(() => this.messagesNow(organizationId, contactId)); }

  private async listNow(organizationId: string, q: InboxQuery) {
    const live = { expiresAt: { gt: this.now() } };
    const where: Record<string, unknown> = { organizationId, messages: { some: live } };
    if (q.accountId) where.socialAccountId = q.accountId;
    if (q.q) where.username = { contains: q.q, mode: "insensitive" };
    const [total, rows] = await Promise.all([
      this.prisma.contact.count({ where }),
      this.prisma.contact.findMany({
        where, orderBy: [{ lastMessageAt: "desc" }, { id: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { socialAccount: { select: { id: true, username: true } }, messages: { where: live, orderBy: { sentAt: "desc" }, take: 1, select: { direction: true, text: true, attachmentKind: true, sentAt: true } } },
      }),
    ]);
    return {
      page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
      items: rows.map((c: any) => ({ contactId: c.id, username: c.username ?? null, account: { id: c.socialAccount.id, username: c.socialAccount.username }, last: c.messages[0] ? { direction: c.messages[0].direction, text: c.messages[0].text, attachmentKind: c.messages[0].attachmentKind, sentAt: c.messages[0].sentAt } : null })),
    };
  }

  private async messagesNow(organizationId: string, contactId: string) {
    const c = await this.prisma.contact.findFirst({ where: { id: contactId, organizationId }, include: { socialAccount: { select: { id: true, username: true } } } });
    if (!c) throw new NotFoundException("Conversa não encontrada.");
    const rows = await this.prisma.message.findMany({
      where: { contactId, organizationId, expiresAt: { gt: this.now() } }, orderBy: { sentAt: "desc" }, take: 200,
      select: { id: true, direction: true, text: true, attachmentKind: true, sentAt: true },
    });
    return { contact: { id: c.id, username: c.username ?? null, account: { id: c.socialAccount.id, username: c.socialAccount.username }, subscription: c.subscription }, messages: rows.reverse() };
  }
}
