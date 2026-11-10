import { ConflictException, Injectable, NotFoundException, Optional, ServiceUnavailableException, UnprocessableEntityException } from "@nestjs/common";
import { classifyMetaError, flagsCredentialForReconnect, INBOX_REPLY_WINDOW_HOURS, MESSAGE_RETENTION_DAYS, type InboxQuery } from "@dabi/contracts";
import { decryptToken, loadEnv, sendControls } from "@dabi/config";
import { AuditService } from "../audit/audit.service";
import { markNeedsReconnect } from "../instagram/credential-status";
import { PrismaService } from "../prisma/prisma.module";

/**
 * Caixa de entrada (somente leitura nesta fase). TODA consulta leva `organizationId`; mensagens vencidas (`expiresAt`) nunca saem.
 * Nenhum ID do Instagram nem URL de mídia é devolvido.
 */
@Injectable()
export class InboxService {
  constructor(
    private prisma: PrismaService, private audit: AuditService,
    @Optional() private now: () => Date = () => new Date(),
    @Optional() private deps: { fetchImpl?: typeof fetch; env?: { sendEnabled: boolean; tokenEncryptionKey: string; graphVersion: string } } = {},
  ) {}

  private cfg() {
    if (this.deps?.env) return this.deps.env;
    const e = loadEnv();
    return { sendEnabled: sendControls(e).manual, tokenEncryptionKey: e.TOKEN_ENCRYPTION_KEY, graphVersion: e.META_GRAPH_VERSION };
  }

  /** Estado do envio manual para a conversa: o interruptor global e a janela de 24 h desde a última mensagem RECEBIDA. */
  private async replyState(organizationId: string, contactId: string) {
    const last = await this.prisma.message.findFirst({ where: { contactId, organizationId, direction: "IN", expiresAt: { gt: this.now() } }, orderBy: { sentAt: "desc" }, select: { sentAt: true } });
    const until = last ? new Date(last.sentAt.getTime() + INBOX_REPLY_WINDOW_HOURS * 3_600_000) : null;
    return { sendEnabled: this.cfg().sendEnabled, windowOpen: !!until && until > this.now(), windowEndsAt: until };
  }

  private async guard<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch (e: any) {
      if (e?.code === "P2021" || e?.code === "P2022") throw new ServiceUnavailableException("Caixa de entrada indisponível: a migração do banco ainda não foi aplicada.");
      throw e;
    }
  }

  /** Conversas com mensagem RECEBIDA (e ainda válida) depois da última leitura: total e por conta. */
  unreadCount(organizationId: string) {
    return this.guard(async () => {
      const rows: any[] = await this.prisma.$queryRaw`SELECT c."socialAccountId" AS acc, count(DISTINCT c.id)::int AS n FROM "Contact" c JOIN "Message" m ON m."contactId" = c.id WHERE c."organizationId" = ${organizationId} AND m.direction = 'IN' AND m."expiresAt" > ${this.now()} AND (c."inboxReadAt" IS NULL OR m."sentAt" > c."inboxReadAt") GROUP BY c."socialAccountId"`;
      const byAccount: Record<string, number> = {};
      let unread = 0;
      for (const r of rows) { byAccount[r.acc] = Number(r.n); unread += Number(r.n); }
      return { unread, byAccount };
    });
  }

  /** Marca a conversa como lida agora (ou até a última mensagem, se ela for mais nova que o relógio). Só dentro da organização. */
  markRead(organizationId: string, contactId: string) {
    return this.guard(async () => {
      const c = await this.prisma.contact.findFirst({ where: { id: contactId, organizationId }, select: { id: true, lastMessageAt: true } });
      if (!c) throw new NotFoundException("Conversa não encontrada.");
      const now = this.now();
      const at = c.lastMessageAt && c.lastMessageAt > now ? c.lastMessageAt : now;
      await this.prisma.contact.updateMany({ where: { id: contactId, organizationId }, data: { inboxReadAt: at } });
      return { ok: true };
    });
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
    const ids = rows.map((r: any) => r.id);
    const un: any[] = ids.length ? await this.prisma.$queryRaw`SELECT DISTINCT c.id FROM "Contact" c JOIN "Message" m ON m."contactId" = c.id WHERE c."organizationId" = ${organizationId} AND c.id = ANY(${ids}) AND m.direction = 'IN' AND m."expiresAt" > ${this.now()} AND (c."inboxReadAt" IS NULL OR m."sentAt" > c."inboxReadAt")` : [];
    const unread = new Set(un.map((u) => u.id));
    return {
      page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
      items: rows.map((c: any) => ({ contactId: c.id, unread: unread.has(c.id), username: c.username ?? null, account: { id: c.socialAccount.id, username: c.socialAccount.username }, last: c.messages[0] ? { direction: c.messages[0].direction, text: c.messages[0].text, attachmentKind: c.messages[0].attachmentKind, sentAt: c.messages[0].sentAt } : null })),
    };
  }

  private async messagesNow(organizationId: string, contactId: string) {
    const c = await this.prisma.contact.findFirst({ where: { id: contactId, organizationId }, include: { socialAccount: { select: { id: true, username: true } } } });
    if (!c) throw new NotFoundException("Conversa não encontrada.");
    const rows = await this.prisma.message.findMany({
      where: { contactId, organizationId, expiresAt: { gt: this.now() } }, orderBy: { sentAt: "desc" }, take: 200,
      select: { id: true, direction: true, text: true, attachmentKind: true, sentAt: true },
    });
    return { reply: await this.replyState(organizationId, contactId), contact: { id: c.id, username: c.username ?? null, account: { id: c.socialAccount.id, username: c.socialAccount.username }, subscription: c.subscription }, messages: rows.reverse() };
  }

  /**
   * Envia uma resposta de TEXTO. Recusa (sem chamar a Meta) se: o envio estiver desligado (INSTAGRAM_SEND_ENABLED e INSTAGRAM_MANUAL_SEND_ENABLED), a janela de 24 h
   * tiver vencido, a conta estiver sem credencial ou precisando reconectar. Só grava a mensagem se a Meta confirmar (message_id);
   * erro de rede/5xx é incerto e NÃO grava nem reenvia às cegas. O token nunca sai daqui e o texto não vai para o log nem para a auditoria.
   */
  reply(organizationId: string, userId: string, contactId: string, text: string) {
    return this.guard(async () => {
      const c = await this.prisma.contact.findFirst({ where: { id: contactId, organizationId }, include: { socialAccount: { include: { credential: true } } } });
      if (!c) throw new NotFoundException("Conversa não encontrada.");
      const st = await this.replyState(organizationId, contactId);
      if (!st.sendEnabled) throw new ConflictException("O envio manual de mensagens está desativado neste ambiente.");
      if (!st.windowOpen) throw new ConflictException(`A janela de ${INBOX_REPLY_WINDOW_HOURS} horas para responder terminou. Só é possível responder depois que a pessoa escrever de novo.`);
      const acc = c.socialAccount; const cred = acc.credential;
      if (!cred || acc.disconnectedAt) throw new ConflictException("A conta não está conectada. Reconecte-a em Contas.");
      if (cred.status === "NEEDS_RECONNECT") throw new ConflictException("A Meta recusou o acesso desta conta. Reconecte-a em Contas.");
      const env = this.cfg(); let token: string;
      try { token = decryptToken({ encrypted: cred.encryptedToken, iv: cred.tokenIv, tag: cred.tokenTag }, env.tokenEncryptionKey); }
      catch { throw new ConflictException("Não foi possível ler a credencial da conta. Reconecte-a em Contas."); }

      const f = this.deps?.fetchImpl ?? fetch;
      let res: Response;
      try {
        res = await f(`https://graph.facebook.com/${env.graphVersion}/${encodeURIComponent(acc.providerAccountId)}/messages`, {
          method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ recipient: { id: c.igUserId }, message: { text } }), signal: AbortSignal.timeout(15_000),
        });
      } catch { throw new ServiceUnavailableException("Não foi possível confirmar o envio (rede ou tempo esgotado). Confira a conversa antes de tentar de novo."); }
      const body: any = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status >= 500) throw new ServiceUnavailableException("A Meta não confirmou o envio. Confira a conversa antes de tentar de novo.");
        if (flagsCredentialForReconnect(classifyMetaError({ http: res.status, code: body?.error?.code, subcode: body?.error?.error_subcode, operation: "send" }))) {
          await markNeedsReconnect(this.prisma, { socialAccountId: acc.id, encryptedToken: cred.encryptedToken }, this.now);
          throw new ConflictException("A Meta recusou o acesso desta conta. Reconecte-a em Contas.");
        }
        throw new UnprocessableEntityException(`A Meta recusou o envio (código ${body?.error?.code ?? res.status}).`);
      }
      const mid = body?.message_id ? String(body.message_id) : "";
      if (!mid) throw new ServiceUnavailableException("A Meta respondeu sem confirmar o envio. Confira a conversa antes de tentar de novo.");

      const sentAt = this.now();
      let id: string | null = null;
      try {
        const m = await this.prisma.message.create({ data: { organizationId, socialAccountId: acc.id, contactId, providerMessageId: mid, direction: "OUT", text, sentAt, expiresAt: new Date(sentAt.getTime() + MESSAGE_RETENTION_DAYS * 86_400_000) }, select: { id: true } });
        id = m.id;
      } catch (e: any) { if (e?.code !== "P2002") throw e; /* o eco do webhook chegou primeiro: a mensagem já está gravada */ }
      await this.prisma.contact.updateMany({ where: { id: contactId, organizationId, OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: sentAt } }] }, data: { lastMessageAt: sentAt } });
      await this.audit.log({ action: "inbox.reply_sent", organizationId, userId, entityType: "Contact", entityId: contactId });
      return { ok: true, id, sentAt };
    });
  }
}
