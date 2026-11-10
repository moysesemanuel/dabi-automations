// Registro de contatos em PostgreSQL REAL (banco descartável).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { REQUIRED, missingInfra, createDisposableDatabase } from "./test-infra";
import { recordContact } from "./contact";

const missing = missingInfra({ pg: true });
if (REQUIRED && missing) describe("infraestrutura obrigatória (contatos)", () => { it(`precisa de ${missing}`, () => { throw new Error(`faltam ${missing}`); }); });

describe.skipIf(Boolean(missing))("recordContact", () => {
  let db: Awaited<ReturnType<typeof createDisposableDatabase>>; let prisma: PrismaClient;
  let acc1 = { id: "", organizationId: "" }; let acc2 = { id: "", organizationId: "" }; let auto = "";
  beforeAll(async () => {
    db = await createDisposableDatabase("contact"); prisma = new PrismaClient({ datasourceUrl: db.url });
    const o1 = await prisma.organization.create({ data: { name: "A" } });
    const o2 = await prisma.organization.create({ data: { name: "B" } });
    const s1 = await prisma.socialAccount.create({ data: { organizationId: o1.id, providerAccountId: "ig1", username: "conta1" } });
    const s2 = await prisma.socialAccount.create({ data: { organizationId: o2.id, providerAccountId: "ig2", username: "conta2" } });
    acc1 = { id: s1.id, organizationId: o1.id }; acc2 = { id: s2.id, organizationId: o2.id };
    const m = await prisma.media.create({ data: { organizationId: o1.id, socialAccountId: s1.id, providerMediaId: "m1" } });
    auto = (await prisma.automation.create({ data: { organizationId: o1.id, socialAccountId: s1.id, mediaId: m.id, keyword: "link", replyMessage: "oi" } })).id;
  }, 120_000);
  afterAll(async () => { await prisma?.$disconnect(); await db?.drop(); });

  const t = (iso: string) => ({ prisma, now: () => new Date(iso) });
  let n = 0;
  /** Evento como o webhook o grava (payload com o autor); devolve o `data` que o job leva (fromId + eventId). */
  const ev = async (fromId: string | undefined, username?: string) => {
    const e = await prisma.automationEvent.create({ data: { providerEventKey: `comment:t${++n}`, payload: { field: "comments", value: { id: `t${n}`, text: "link", ...(fromId ? { from: { id: fromId, ...(username ? { username } : {}) } } : {}) } } } });
    return { fromId, eventId: e.id };
  };

  it("cria o contato NÃO inscrito, com primeira e última interação", async () => {
    await recordContact(t("2026-11-10T10:00:00Z"), { account: acc1, data: await ev("u1", "maria"), automationId: auto });
    const c = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: acc1.id, igUserId: "u1" } });
    expect(c).toMatchObject({ username: "maria", subscription: "NOT_SUBSCRIBED", subscribedAt: null, subscriptionSource: null, lastInteraction: "COMMENT", lastAutomationId: auto });
    expect(c.firstInteractionAt.toISOString()).toBe("2026-11-10T10:00:00.000Z");
  });

  it("reprocessar ou repetir não duplica; a última interação só avança e a primeira não muda", async () => {
    await recordContact(t("2026-11-10T12:00:00Z"), { account: acc1, data: await ev("u1", "maria"), automationId: auto });
    await recordContact(t("2026-11-10T09:00:00Z"), { account: acc1, data: await ev("u1", "maria"), automationId: auto }); // evento antigo reprocessado
    expect(await prisma.contact.count({ where: { socialAccountId: acc1.id, igUserId: "u1" } })).toBe(1);
    const c = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: acc1.id, igUserId: "u1" } });
    expect(c.firstInteractionAt.toISOString()).toBe("2026-11-10T10:00:00.000Z");
    expect(c.lastInteractionAt.toISOString()).toBe("2026-11-10T12:00:00.000Z");
  });

  it("concorrência: duas gravações simultâneas do mesmo contato geram uma única linha", async () => {
    const d = await ev("u2", "joao");
    await Promise.all(Array.from({ length: 8 }, () => recordContact(t("2026-11-10T13:00:00Z"), { account: acc1, data: d, automationId: auto })));
    expect(await prisma.contact.count({ where: { socialAccountId: acc1.id, igUserId: "u2" } })).toBe(1);
  });

  it("o @usuário pode mudar (atualiza) e a ausência dele não apaga o que já se sabe", async () => {
    await recordContact(t("2026-11-10T14:00:00Z"), { account: acc1, data: await ev("u1", "maria.nova"), automationId: auto });
    expect((await prisma.contact.findFirstOrThrow({ where: { socialAccountId: acc1.id, igUserId: "u1" } })).username).toBe("maria.nova");
    await recordContact(t("2026-11-10T15:00:00Z"), { account: acc1, data: await ev("u1"), automationId: auto });
    expect((await prisma.contact.findFirstOrThrow({ where: { socialAccountId: acc1.id, igUserId: "u1" } })).username).toBe("maria.nova");
  });

  it("o mesmo usuário em outra conta (outra organização) é outro contato", async () => {
    await recordContact(t("2026-11-10T10:00:00Z"), { account: acc2, data: await ev("u1", "maria"), automationId: auto });
    expect(await prisma.contact.count({ where: { igUserId: "u1" } })).toBe(2);
    expect((await prisma.contact.findFirstOrThrow({ where: { socialAccountId: acc2.id } })).organizationId).toBe(acc2.organizationId);
  });

  it("sem ID do autor não cria contato; falha do banco não lança (não bloqueia o envio)", async () => {
    const before = await prisma.contact.count();
    await recordContact(t("2026-11-10T10:00:00Z"), { account: acc1, data: await ev(undefined), automationId: auto });
    expect(await prisma.contact.count()).toBe(before);
    const logs: string[] = [];
    await expect(recordContact({ prisma: { $executeRaw: async () => { throw new Error("relation \"Contact\" does not exist"); } }, log: (m) => logs.push(m) }, { account: acc1, data: { fromId: "x", eventId: "inexistente" }, automationId: auto })).resolves.toBeUndefined();
    expect(logs[0]).toMatch(/contato não registrado/);
  });

  it("uma primeira DM (comentário + automação) NUNCA marca o contato como inscrito", async () => {
    expect(await prisma.contact.count({ where: { subscription: "SUBSCRIBED" } })).toBe(0);
  });
});
