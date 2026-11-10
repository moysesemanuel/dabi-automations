import { Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { ContactsQuery } from "@dabi/contracts";
import { PrismaService } from "../prisma/prisma.module";

/**
 * Contatos (somente leitura). TODA consulta leva `organizationId` no `where`: um ID de contato, de conta ou de automação de outra
 * organização nunca retorna dado (a listagem fica vazia e o detalhe dá 404). Nada de texto de comentário nem ID do Instagram sai daqui.
 */
@Injectable()
export class ContactsService {
  constructor(private prisma: PrismaService) {}

  private view(c: any) {
    return {
      id: c.id,
      username: c.username ?? null,
      account: { id: c.socialAccount.id, username: c.socialAccount.username },
      subscription: c.subscription,
      subscribedAt: c.subscribedAt,
      subscriptionSource: c.subscriptionSource ?? null,
      firstInteractionAt: c.firstInteractionAt,
      lastInteractionAt: c.lastInteractionAt,
      lastInteraction: c.lastInteraction,
    };
  }

  /** Tabela ausente (migração ainda não aplicada): resposta clara em vez de erro genérico. */
  private async guard<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch (e: any) {
      if (e?.code === "P2021" || e?.code === "P2022") throw new ServiceUnavailableException("Contatos indisponíveis: a migração do banco ainda não foi aplicada.");
      throw e;
    }
  }

  list(organizationId: string, q: ContactsQuery) { return this.guard(() => this.listNow(organizationId, q)); }
  get(organizationId: string, id: string) { return this.guard(() => this.getNow(organizationId, id)); }

  private async listNow(organizationId: string, q: ContactsQuery) {
    const where: Record<string, unknown> = { organizationId };
    if (q.accountId) where.socialAccountId = q.accountId; // sempre combinado com a organização
    if (q.status) where.subscription = q.status;
    if (q.q) where.username = { contains: q.q, mode: "insensitive" };
    const [total, rows] = await Promise.all([
      this.prisma.contact.count({ where }),
      this.prisma.contact.findMany({
        where, orderBy: [{ lastInteractionAt: "desc" }, { id: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { socialAccount: { select: { id: true, username: true } } },
      }),
    ]);
    return { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)), items: rows.map((r) => this.view(r)) };
  }

  private async getNow(organizationId: string, id: string) {
    const c = await this.prisma.contact.findFirst({
      where: { id, organizationId },
      include: { socialAccount: { select: { id: true, username: true } }, lastAutomation: { select: { id: true, keyword: true } } },
    });
    if (!c) throw new NotFoundException("Contato não encontrado.");
    return { ...this.view(c), lastAutomation: c.lastAutomation ? { id: c.lastAutomation.id, keyword: c.lastAutomation.keyword } : null };
  }
}
