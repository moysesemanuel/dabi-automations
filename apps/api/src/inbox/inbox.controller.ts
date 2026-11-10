import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { inboxQuerySchema, inboxReplySchema, type InboxReplyDto } from "@dabi/contracts";
import { ZodPipe } from "../auth/zod.pipe";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { OrgGuard, Roles } from "../orgs/org.guard";
import { InboxService } from "./inbox.service";

/** Leitura da caixa de entrada: exige login e participação na organização (OrgGuard). */
@Controller("orgs/:orgId/inbox")
@UseGuards(JwtAuthGuard, OrgGuard)
export class InboxController {
  constructor(private svc: InboxService) {}

  @Get("unread")
  unread(@Param("orgId") orgId: string) { return this.svc.unreadCount(orgId); }

  @Post("conversations/:contactId/read")
  @HttpCode(200)
  read(@Param("orgId") orgId: string, @Param("contactId") contactId: string) { return this.svc.markRead(orgId, contactId); }

  @Post("conversations/:contactId/reply") @Roles("OWNER", "ADMIN") @HttpCode(200)
  reply(@Param("orgId") orgId: string, @Param("contactId") contactId: string, @Req() req: any, @Body(new ZodPipe(inboxReplySchema)) dto: InboxReplyDto) {
    return this.svc.reply(orgId, req.user.id, contactId, dto.text);
  }

  @Get("conversations")
  list(@Param("orgId") orgId: string, @Query() query: Record<string, string>) {
    const r = inboxQuerySchema.safeParse(query);
    if (!r.success) throw new BadRequestException("Filtros inválidos.");
    return this.svc.list(orgId, r.data);
  }

  @Get("conversations/:contactId/messages")
  messages(@Param("orgId") orgId: string, @Param("contactId") contactId: string) { return this.svc.messages(orgId, contactId); }
}
