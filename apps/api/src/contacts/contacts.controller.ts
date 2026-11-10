import { BadRequestException, Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { contactsQuerySchema } from "@dabi/contracts";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { OrgGuard } from "../orgs/org.guard";
import { ContactsService } from "./contacts.service";

/** Leitura de contatos: exige login e participação na organização (OrgGuard). Qualquer papel pode ler. */
@Controller("orgs/:orgId/contacts")
@UseGuards(JwtAuthGuard, OrgGuard)
export class ContactsController {
  constructor(private svc: ContactsService) {}

  @Get()
  list(@Param("orgId") orgId: string, @Query() query: Record<string, string>) {
    const r = contactsQuerySchema.safeParse(query);
    if (!r.success) throw new BadRequestException("Filtros inválidos.");
    return this.svc.list(orgId, r.data);
  }

  @Get(":id")
  get(@Param("orgId") orgId: string, @Param("id") id: string) { return this.svc.get(orgId, id); }
}
