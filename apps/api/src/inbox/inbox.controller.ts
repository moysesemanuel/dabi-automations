import { BadRequestException, Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { inboxQuerySchema } from "@dabi/contracts";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { OrgGuard } from "../orgs/org.guard";
import { InboxService } from "./inbox.service";

/** Leitura da caixa de entrada: exige login e participação na organização (OrgGuard). */
@Controller("orgs/:orgId/inbox")
@UseGuards(JwtAuthGuard, OrgGuard)
export class InboxController {
  constructor(private svc: InboxService) {}

  @Get("conversations")
  list(@Param("orgId") orgId: string, @Query() query: Record<string, string>) {
    const r = inboxQuerySchema.safeParse(query);
    if (!r.success) throw new BadRequestException("Filtros inválidos.");
    return this.svc.list(orgId, r.data);
  }

  @Get("conversations/:contactId/messages")
  messages(@Param("orgId") orgId: string, @Param("contactId") contactId: string) { return this.svc.messages(orgId, contactId); }
}
