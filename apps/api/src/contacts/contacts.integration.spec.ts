// Listagem/detalhe de contatos em PostgreSQL REAL: isolamento por organização, busca, filtros e paginação.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@dabi/database";
import { contactsQuerySchema } from "@dabi/contracts";
import { NotFoundException } from "@nestjs/common";
import { ContactsService } from "./contacts.service";

const PG = process.env.TEST_DATABASE_URL;
const REQUIRED = process.env.REQUIRE_INTEGRATION === "1" || process.env.CI === "true";
if (REQUIRED && !PG) describe("infraestrutura obrigatória (contatos)", () => { it("precisa de TEST_DATABASE_URL", () => { throw new Error("falta TEST_DATABASE_URL"); }); });

const run = `ct${Date.now()}`;
const q = (o: Record<string, string> = {}) => contactsQuerySchema.parse(o);

describe.skipIf(!PG)("ContactsService (PostgreSQL real)", () => {
  const prisma = new PrismaClient({ datasourceUrl: PG });
  const svc = new ContactsService(prisma as any);
  let orgA = "", orgB = "", accA1 = "", accA2 = "", accB = "", idB = "", idA = "";
  const at = (m: number) => new Date(Date.UTC(2026, 10, 10, 12, m));

  beforeAll(async () => {
    orgA = (await prisma.organization.create({ data: { name: `${run}A` } })).id; orgB = (await prisma.organization.create({ data: { name: `${run}B` } })).id;
    accA1 = (await prisma.socialAccount.create({ data: { organizationId: orgA, providerAccountId: `${run}a1`, username: "conta_a1" } })).id;
    accA2 = (await prisma.socialAccount.create({ data: { organizationId: orgA, providerAccountId: `${run}a2`, username: "conta_a2" } })).id;
    accB = (await prisma.socialAccount.create({ data: { organizationId: orgB, providerAccountId: `${run}b1`, username: "conta_b" } })).id;
    const mk = (organizationId: string, socialAccountId: string, igUserId: string, username: string | null, min: number, extra: object = {}) =>
      prisma.contact.create({ data: { organizationId, socialAccountId, igUserId, username, firstInteractionAt: at(0), lastInteractionAt: at(min), ...extra } });
    for (let i = 1; i <= 25; i++) await mk(orgA, accA1, `u${i}`, `fulano${i}`, i);
    idA = (await mk(orgA, accA2, "uMaria", "Maria.Silva", 40)).id;
    await mk(orgA, accA2, "uSub", "inscrita", 41, { subscription: "SUBSCRIBED", subscribedAt: at(41), subscriptionSource: "teste" });
    await mk(orgA, accA2, "uSem", null, 42);
    idB = (await mk(orgB, accB, "uMaria", "Maria.Silva", 50)).id;
  }, 60_000);
  afterAll(async () => { await prisma.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } }); await prisma.$disconnect(); });

  it("lista só a organização informada, mais recentes primeiro, e a contagem não inclui outra organização", async () => {
    const r = await svc.list(orgA, q());
    expect(r.total).toBe(28); expect(r.items).toHaveLength(20); expect(r.totalPages).toBe(2);
    expect(r.items[0].username).toBeNull(); // uSem: a mais recente
    expect(r.items.every((c: any) => c.id !== idB)).toBe(true);
    expect((await svc.list(orgB, q())).total).toBe(1);
  });

  it("paginação: a página 2 traz o restante, sem repetir", async () => {
    const p1 = await svc.list(orgA, q({ pageSize: "20" })); const p2 = await svc.list(orgA, q({ page: "2", pageSize: "20" }));
    expect(p2.items).toHaveLength(8);
    expect(new Set([...p1.items, ...p2.items].map((c: any) => c.id)).size).toBe(28);
  });

  it("busca por @usuário (sem diferenciar maiúsculas, com ou sem @) e só dentro da organização", async () => {
    expect((await svc.list(orgA, q({ q: "maria" }))).items.map((c: any) => c.id)).toEqual([idA]); // a Maria da org B não aparece
    expect((await svc.list(orgA, q({ q: "@MARIA.silva" }))).total).toBe(1);
    expect((await svc.list(orgA, q({ q: "fulano2" }))).total).toBe(7); // fulano2, fulano20…fulano25
    expect((await svc.list(orgA, q({ q: "inexistente" }))).total).toBe(0);
  });

  it("filtra por conta conectada; ID de conta de outra organização não retorna nada", async () => {
    expect((await svc.list(orgA, q({ accountId: accA1 }))).total).toBe(25);
    expect((await svc.list(orgA, q({ accountId: accA2 }))).total).toBe(3);
    expect((await svc.list(orgA, q({ accountId: accB }))).total).toBe(0);
  });

  it("filtra por status da inscrição e combina filtros", async () => {
    expect((await svc.list(orgA, q({ status: "SUBSCRIBED" }))).total).toBe(1);
    expect((await svc.list(orgA, q({ status: "NOT_SUBSCRIBED" }))).total).toBe(27);
    expect((await svc.list(orgA, q({ status: "NOT_SUBSCRIBED", accountId: accA2, q: "maria" }))).total).toBe(1);
  });

  it("detalhe: devolve o contato da organização; ID de outra organização é 404", async () => {
    const d = await svc.get(orgA, idA);
    expect(d).toMatchObject({ id: idA, username: "Maria.Silva", subscription: "NOT_SUBSCRIBED", subscribedAt: null, lastInteraction: "COMMENT", account: { username: "conta_a2" } });
    await expect(svc.get(orgA, idB)).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.get(orgB, idA)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("a resposta não expõe o ID do Instagram nem texto de comentário", async () => {
    const r = JSON.stringify([await svc.list(orgA, q()), await svc.get(orgA, idA)]);
    expect(r).not.toContain("uMaria"); expect(r).not.toMatch(/igUserId|text|payload/);
  });

  it("filtros inválidos são rejeitados pelo contrato", () => {
    expect(contactsQuerySchema.safeParse({ status: "ATIVO" }).success).toBe(false);
    expect(contactsQuerySchema.safeParse({ pageSize: "500" }).success).toBe(false);
    expect(contactsQuerySchema.safeParse({ page: "0" }).success).toBe(false);
  });
});
