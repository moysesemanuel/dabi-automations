// Caixa de entrada em PostgreSQL REAL: gravação do webhook, idempotência, inscrição, isolamento por organização e retenção.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@dabi/database";
import { inboxQuerySchema, MESSAGE_RETENTION_DAYS } from "@dabi/contracts";
import { NotFoundException } from "@nestjs/common";
import { encryptToken } from "@dabi/config";
import { ingestInstagramMessage } from "./inbox-ingest";
import { InboxService } from "./inbox.service";

const PG = process.env.TEST_DATABASE_URL;
const REQUIRED = process.env.REQUIRE_INTEGRATION === "1" || process.env.CI === "true";
if (REQUIRED && !PG) describe("infraestrutura obrigatória (caixa de entrada)", () => { it("precisa de TEST_DATABASE_URL", () => { throw new Error("falta TEST_DATABASE_URL"); }); });

const run = `ib${Date.now()}`;
const NOW = new Date(Date.UTC(2026, 10, 10, 12, 0));
const t = (min: number) => NOW.getTime() - min * 60_000;
const q = (o: Record<string, string> = {}) => inboxQuerySchema.parse(o);

describe.skipIf(!PG)("Caixa de entrada (PostgreSQL real)", () => {
  const prisma = new PrismaClient({ datasourceUrl: PG });
  const KEY = Buffer.alloc(32, 7).toString("base64");
  const audit = { log: async () => {} } as any;
  const calls: { url: string; init: any }[] = [];
  let metaReply: () => Response = () => new Response(JSON.stringify({ message_id: "mid-out-1", recipient_id: "x" }), { status: 200 });
  const fetchImpl = (async (url: string, init: any) => { calls.push({ url, init }); return metaReply(); }) as any;
  const env = (sendEnabled: boolean) => ({ sendEnabled, tokenEncryptionKey: KEY, graphVersion: "v23.0" });
  const svc = new InboxService(prisma as any, audit, () => NOW, { fetchImpl, env: env(true) });
  const ing = (entry: string, ev: any) => ingestInstagramMessage(prisma, entry, ev, () => NOW);
  let orgA = "", orgB = "", accA = "", accB = "", accOff = "";
  const IGA = `${run}ga`, IGB = `${run}gb`, IGOFF = `${run}goff`;
  const inMsg = (from: string, to: string, mid: string, min: number, extra: object = {}) => ({ sender: { id: from }, recipient: { id: to }, timestamp: t(min), message: { mid, text: "oi", ...extra } });

  beforeAll(async () => {
    orgA = (await prisma.organization.create({ data: { name: `${run}A` } })).id; orgB = (await prisma.organization.create({ data: { name: `${run}B` } })).id;
    const enc = encryptToken("TOKEN-SECRETO", KEY); const cred = { encryptedToken: enc.encrypted, tokenIv: enc.iv, tokenTag: enc.tag, scopes: [] as string[] };
    accA = (await prisma.socialAccount.create({ data: { organizationId: orgA, providerAccountId: IGA, username: "conta_a", credential: { create: cred } } })).id;
    accB = (await prisma.socialAccount.create({ data: { organizationId: orgB, providerAccountId: IGB, username: "conta_b", credential: { create: cred } } })).id;
    accOff = (await prisma.socialAccount.create({ data: { organizationId: orgA, providerAccountId: IGOFF, username: "conta_off", disconnectedAt: NOW, credential: { create: cred } } })).id;
  }, 60_000);
  afterAll(async () => { await prisma.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } }); await prisma.$disconnect(); });

  it("grava a mensagem, cria o contato e marca como Inscrito (origem INSTAGRAM_DM)", async () => {
    expect(await ing(IGA, inMsg("u1", IGA, "m1", 30))).toBe("stored");
    const c = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accA, igUserId: "u1" } });
    expect(c).toMatchObject({ subscription: "SUBSCRIBED", subscriptionSource: "INSTAGRAM_DM", lastInteraction: "MESSAGE" });
    expect(c.lastMessageAt?.getTime()).toBe(t(30));
    const m = await prisma.message.findFirstOrThrow({ where: { contactId: c.id } });
    expect(m).toMatchObject({ direction: "IN", text: "oi" });
    expect(m.expiresAt.getTime()).toBe(t(30) + MESSAGE_RETENTION_DAYS * 86_400_000);
  });

  it("reentrega do mesmo mid não duplica nem altera", async () => {
    expect(await ing(IGA, inMsg("u1", IGA, "m1", 30))).toBe("duplicate");
    expect(await prisma.message.count({ where: { socialAccountId: accA, providerMessageId: "m1" } })).toBe(1);
  });

  it("eco (a conta escreveu) vira OUT e não muda a inscrição de quem não era inscrito", async () => {
    expect(await ing(IGA, { sender: { id: IGA }, recipient: { id: "u2" }, timestamp: t(20), message: { mid: "m2", text: "resposta", is_echo: true } })).toBe("stored");
    const c = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accA, igUserId: "u2" } });
    expect(c.subscription).toBe("NOT_SUBSCRIBED");
    expect((await prisma.message.findFirstOrThrow({ where: { contactId: c.id } })).direction).toBe("OUT");
  });

  it("guarda só o tipo do anexo; ignora mensagem sem conteúdo, sem mid, apagada e conta desconhecida/desconectada", async () => {
    expect(await ing(IGA, { sender: { id: "u3" }, recipient: { id: IGA }, timestamp: t(10), message: { mid: "m3", attachments: [{ type: "ig_reel", payload: { url: "https://x" } }] } })).toBe("stored");
    const m = await prisma.message.findFirstOrThrow({ where: { socialAccountId: accA, providerMessageId: "m3" } });
    expect(m).toMatchObject({ text: null, attachmentKind: "ig_reel" });
    expect(JSON.stringify(m)).not.toContain("https://x");
    expect(await ing(IGA, inMsg("u4", IGA, "", 5))).toBe("ignored");
    expect(await ing(IGA, { sender: { id: "u4" }, recipient: { id: IGA }, timestamp: t(5), message: { mid: "m4" } })).toBe("ignored");
    expect(await ing(IGA, inMsg("u4", IGA, "m5", 5, { is_deleted: true }))).toBe("ignored");
    expect(await ing(`${run}desconhecida`, inMsg("u4", "x", "m6", 5))).toBe("ignored");
    expect(await ing(IGOFF, inMsg("u4", IGOFF, "m7", 5))).toBe("ignored");
    expect(await prisma.contact.count({ where: { igUserId: "u4", organizationId: orgA } })).toBe(0);
  });

  it("mensagem mais antiga que o prazo de retenção nem é gravada", async () => {
    expect(await ing(IGA, { sender: { id: "u5" }, recipient: { id: IGA }, timestamp: NOW.getTime() - (MESSAGE_RETENTION_DAYS + 1) * 86_400_000, message: { mid: "m8", text: "velha" } })).toBe("ignored");
  });

  it("lista conversas da organização (mais recente primeiro) com a última mensagem; outra organização não aparece", async () => {
    await ing(IGB, inMsg("uB", IGB, "mb1", 1));
    const r = await svc.list(orgA, q());
    const names = r.items.map((i: any) => i.account.username);
    expect(new Set(names)).toEqual(new Set(["conta_a"]));
    expect(r.total).toBe(3);
    expect(r.items[0].last).toMatchObject({ attachmentKind: "ig_reel" }); // u3, a mais recente
    expect(JSON.stringify(r)).not.toContain("uB");
  });

  it("conversa: mensagens em ordem cronológica; contato de outra organização dá 404", async () => {
    const c1 = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accA, igUserId: "u1" } });
    await ing(IGA, inMsg("u1", IGA, "m9", 15, { text: "segunda" }));
    const r = await svc.messages(orgA, c1.id);
    expect(r.messages.map((m: any) => m.text)).toEqual(["oi", "segunda"]);
    const cb = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accB } });
    await expect(svc.messages(orgA, cb.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.messages(orgB, c1.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("mensagens vencidas somem da lista e da conversa", async () => {
    const later = new InboxService(prisma as any, audit, () => new Date(NOW.getTime() + (MESSAGE_RETENTION_DAYS + 1) * 86_400_000), { env: env(true) });
    expect((await later.list(orgA, q())).total).toBe(0);
    const c1 = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accA, igUserId: "u1" } });
    expect((await later.messages(orgA, c1.id)).messages).toHaveLength(0);
  });

  it("busca por @usuário e filtro de conta", async () => {
    await prisma.contact.updateMany({ where: { socialAccountId: accA, igUserId: "u1" }, data: { username: "Maria.Silva" } });
    expect((await svc.list(orgA, q({ q: "@maria" }))).total).toBe(1);
    expect((await svc.list(orgA, q({ accountId: accB }))).total).toBe(0);
  });

  it("não lidas: conta conversas com mensagem recebida após a leitura; marcar como lida zera; nova mensagem volta a contar", async () => {
    const before = (await svc.unreadCount(orgA)).unread;
    expect(before).toBeGreaterThan(0);
    const l = await svc.list(orgA, q());
    expect(l.items.filter((i: any) => i.unread).length).toBe(before);
    const u = await svc.unreadCount(orgA);
    expect(u.byAccount[accA]).toBe(before); expect(Object.keys(u.byAccount)).toEqual([accA]); // só contas da própria organização
    const c1 = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accA, igUserId: "u1" } });
    await svc.markRead(orgA, c1.id);
    expect((await svc.unreadCount(orgA)).unread).toBe(before - 1);
    expect(await ing(IGA, inMsg("u1", IGA, "m10", -5, { text: "nova" }))).toBe("stored"); // timestamp no futuro: ainda assim conta
    expect((await svc.unreadCount(orgA)).unread).toBe(before);
    // eco (resposta da conta) não gera não lida
    const c2 = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accA, igUserId: "u2" } });
    await svc.markRead(orgA, c2.id);
    await ing(IGA, { sender: { id: IGA }, recipient: { id: "u2" }, timestamp: t(-1), message: { mid: "m11", text: "eco", is_echo: true } });
    expect((await svc.unreadCount(orgA)).unread).toBe(before);
  });

  it("não lidas respeita a organização: ler/contar de outra organização é negado ou zerado", async () => {
    const cb = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accB } });
    await expect(svc.markRead(orgA, cb.id)).rejects.toBeInstanceOf(NotFoundException);
    expect((await svc.unreadCount(orgB)).unread).toBe(1);
  });

  it("resposta: envia por POST /{conta}/messages com recipient.id, grava a mensagem OUT e não vaza o token", async () => {
    calls.length = 0;
    const c = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accA, igUserId: "u1" } });
    await ing(IGA, inMsg("u1", IGA, "m20", 60, { text: "recente" })); // dentro da janela
    const r: any = await svc.reply(orgA, "user1", c.id, "Olá!");
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://graph.facebook.com/v23.0/${IGA}/messages`);
    expect(JSON.parse(calls[0].init.body)).toEqual({ recipient: { id: "u1" }, message: { text: "Olá!" } });
    expect(calls[0].init.headers.authorization).toBe("Bearer TOKEN-SECRETO");
    expect(calls[0].url).not.toContain("TOKEN");
    const m = await prisma.message.findFirstOrThrow({ where: { socialAccountId: accA, providerMessageId: "mid-out-1" } });
    expect(m).toMatchObject({ direction: "OUT", text: "Olá!" });
    // o eco do mesmo mid, que chega depois pelo webhook, não duplica
    expect(await ing(IGA, { sender: { id: IGA }, recipient: { id: "u1" }, timestamp: NOW.getTime(), message: { mid: "mid-out-1", text: "Olá!", is_echo: true } })).toBe("duplicate");
  });

  it("resposta recusada SEM chamar a Meta: envio desligado, janela vencida, conta de outra organização", async () => {
    calls.length = 0;
    const c = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accA, igUserId: "u1" } });
    const off = new InboxService(prisma as any, audit, () => NOW, { fetchImpl, env: env(false) });
    await expect(off.reply(orgA, "u", c.id, "x")).rejects.toThrow(/desativado/);
    const later = new InboxService(prisma as any, audit, () => new Date(NOW.getTime() + 25 * 3_600_000), { fetchImpl, env: env(true) });
    await expect(later.reply(orgA, "u", c.id, "x")).rejects.toThrow(/24 horas/);
    const cb = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accB } });
    await expect(svc.reply(orgA, "u", cb.id, "x")).rejects.toBeInstanceOf(NotFoundException);
    expect(calls).toHaveLength(0);
  });

  it("resposta: token recusado marca a conta para reconectar; 5xx é incerto e não grava; sem message_id não grava", async () => {
    const c = await prisma.contact.findFirstOrThrow({ where: { socialAccountId: accA, igUserId: "u1" } });
    const n0 = await prisma.message.count({ where: { contactId: c.id } });
    metaReply = () => new Response(JSON.stringify({ error: { code: 1 } }), { status: 500 });
    await expect(svc.reply(orgA, "u", c.id, "a")).rejects.toThrow(/não confirmou/);
    metaReply = () => new Response(JSON.stringify({}), { status: 200 });
    await expect(svc.reply(orgA, "u", c.id, "b")).rejects.toThrow(/sem confirmar/);
    expect(await prisma.message.count({ where: { contactId: c.id } })).toBe(n0);
    metaReply = () => new Response(JSON.stringify({ error: { code: 190 } }), { status: 400 });
    await expect(svc.reply(orgA, "u", c.id, "c")).rejects.toThrow(/Reconecte/);
    expect((await prisma.socialCredential.findFirstOrThrow({ where: { socialAccountId: accA } })).status).toBe("NEEDS_RECONNECT");
    await expect(svc.reply(orgA, "u", c.id, "d")).rejects.toThrow(/Reconecte/); // agora recusa antes de chamar a Meta
  });
});
