import { describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import { crmConfig, deliverInterest } from "./hub-crm";

const env = { HUB_INSTAGRAM_ENABLED: "true", HUB_INSTAGRAM_SECRET: "s".repeat(40),
  HUB_INSTAGRAM_ID_KEY: "k".repeat(40), HUB_INSTAGRAM_ORG: "org", HUB_INSTAGRAM_ACCOUNT: "ig",
  HUB_INSTAGRAM_AUTOMATION: "rule", HUB_INSTAGRAM_ORIGIN: "https://hub.example.test" };
const config = crmConfig(env)!;

function fixture(text = "Quero BARBA197!", account = "ig") {
  const db = {
    retentionLease: { findUnique: vi.fn().mockResolvedValue(null) },
    automationEvent: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
      igAccountId: account, receivedAt: new Date(), providerEventKey: "comment:" + where.id,
      payload: { value: { id: where.id, text, media: { id: "media" }, from: { id: "visitor", username: "perfil_teste" } } },
    })) },
    automation: { findFirst: vi.fn().mockResolvedValue({ keyword: "BARBA197", socialAccountId: "a", dmEnabled: true }) },
    idempotencyTombstone: { findUnique: vi.fn().mockResolvedValue(null) },
  };
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  const run = (id = "c1") => deliverInterest(db as unknown as Parameters<typeof deliverInterest>[0], config, id, send);
  return { db, run, send };
}

describe("CRM de Barbearias", () => {
  it("exige ativação explícita, origem HTTPS e chaves distintas", () => {
    expect(crmConfig({})).toBeUndefined();
    expect(() => crmConfig({ ...env, HUB_INSTAGRAM_ORIGIN: "http://example.test" })).toThrow();
    expect(() => crmConfig({ ...env, HUB_INSTAGRAM_SECRET: env.HUB_INSTAGRAM_ID_KEY })).toThrow();
  });
  it("assina o mínimo e separa perfil de comentário", async () => {
    const { run, send } = fixture();
    await run(); await run(); await run("c2");
    const [a,b,c] = send.mock.calls.map(([, opts]) => {
      const headers = new Headers(opts!.headers);
      const body = String(opts!.body);
      expect(body).not.toMatch(/visitor|Quero|media/);
      expect(headers.get("x-dabi-signature")).toBe("v1=" + createHmac("sha256", config.secret)
        .update(headers.get("x-dabi-timestamp") + "." + body).digest("hex"));
      return JSON.parse(body);
    });
    expect(a.leadId).toBe(c.leadId);
    expect(a.interactionId).toBe(b.interactionId);
    expect(a.interactionId).not.toBe(c.interactionId);
  });
  it("não replica outra conta, chave parcial, retenção ou regra desativada", async () => {
    const held = fixture(), deleted = fixture(), paused = fixture();
    held.db.retentionLease.findUnique.mockResolvedValue({ owner: "hold" });
    await expect(held.run()).rejects.toThrow();
    expect(held.send).not.toHaveBeenCalled();
    deleted.db.idempotencyTombstone.findUnique.mockResolvedValue({});
    paused.db.automation.findFirst.mockResolvedValue(null);
    for (const t of [deleted, paused, fixture("BARBA1970"), fixture("BARBA197", "outra")]) {
      await t.run();
      expect(t.send).not.toHaveBeenCalled();
    }
  });
  it("não confirma redirecionamento para login nem resposta ambígua", async () => {
    const { send, run } = fixture();
    send.mockResolvedValue(new Response("login"));
    await expect(run()).rejects.toThrow();
  });
});

it("exige confirmação do Hub para o mesmo comentário e confere o destinatário", async () => {
  const { db, send } = fixture();
  const target = { fromId: "visitor", mediaId: "media", commentId: "c1" };
  const run = (expected = target) => deliverInterest(db as unknown as Parameters<typeof deliverInterest>[0], config, "c1", send, expected);
  await run({ ...target, fromId: "other" });
  expect(send).not.toHaveBeenCalled();
  expect(await run()).toBe(false);
  send.mockImplementation(async (_, options) => {
    const body = JSON.parse(String(options?.body));
    expect(body.requestDemo).toBe(true);
    return new Response(null, { status: 204, headers: { "x-dabi-demo": body.interactionId } });
  });
  expect(await run()).toBe(true);
});
