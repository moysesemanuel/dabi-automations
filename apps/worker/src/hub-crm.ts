import { isDemoRequest } from "./demo-request.js";
import { createHmac } from "node:crypto";
import { Queue, Worker } from "bullmq";
import { barberCampaign, normalizeKeyword } from "@dabi/contracts";
import type { PrismaClient } from "@prisma/client";
import { jobFromEventPayload } from "./job-handler.js";

type Config = { endpoint: string; secret: string; identityKey: string; org: string; account: string; automation: string };

export function crmConfig(env: NodeJS.ProcessEnv): Config | undefined {
  if (env.HUB_INSTAGRAM_ENABLED !== "true") return;
  const { HUB_INSTAGRAM_SECRET: secret, HUB_INSTAGRAM_ID_KEY: identityKey, HUB_INSTAGRAM_ORG: org,
    HUB_INSTAGRAM_ACCOUNT: account, HUB_INSTAGRAM_AUTOMATION: automation, HUB_INSTAGRAM_ORIGIN: origin } = env;
  if (!org || !account || !automation || !origin || !secret || !identityKey ||
      secret.length < 32 || identityKey.length < 32 || secret === identityKey ||
      !/^https:\/\/[a-z0-9.-]+$/.test(origin)) throw new Error("Configuração incompleta do CRM");
  return { secret, identityKey, org, account, automation, endpoint: origin + "/api/integrations/instagram" };
}

// IDs estáveis por conta e campanha. Rotacionar a chave HTTP não muda a identidade no CRM.
function opaqueId(c: Config, kind: string, id: string) {
  const hex = createHmac("sha256", c.identityKey)
    .update(JSON.stringify([c.org, c.account, "sites_barbearias", kind, id])).digest("hex");
  return [hex.slice(0,8), hex.slice(8,12), "8"+hex.slice(13,16), "a"+hex.slice(17,20), hex.slice(20,32)].join("-");
}

type DemoTarget = { commentId: string; mediaId: string; fromId: string };

export async function deliverInterest(db: PrismaClient, c: Config, eventId: string, send = fetch, target?: DemoTarget) {
  const hold = await db.retentionLease.findUnique({ where: { id: "restore-hold" } });
  if (hold?.owner) throw new Error("CRM suspenso");
  const event = await db.automationEvent.findUnique({ where: { id: eventId } });
  if (!event || event.igAccountId !== c.account || (event.organizationId && event.organizationId !== c.org)
      || Date.now() - event.receivedAt.getTime() > 86400_000) return;
  const data = jobFromEventPayload(eventId, c.account, event.payload);
  if (!data?.fromId || data.fromId === c.account || event.providerEventKey !== "comment:" + data.commentId ||
      !new RegExp("(^|[^a-z0-9_])" + normalizeKeyword(barberCampaign.keyword) + "($|[^a-z0-9_])").test(normalizeKeyword(data.text))) return;
  if (target && (target.commentId !== data.commentId || target.mediaId !== data.mediaId ||
      target.fromId !== data.fromId || !isDemoRequest(data.text))) return;
  const rule = await db.automation.findFirst({
    where: { id: c.automation, organizationId: c.org, status: "ACTIVE",
      socialAccount: { organizationId: c.org, providerAccountId: c.account, provider: "INSTAGRAM" },
      media: { organizationId: c.org, providerMediaId: data.mediaId } },
    select: { keyword: true, socialAccountId: true, dmEnabled: true },
  });
  if (!rule || (target && !rule.dmEnabled) || normalizeKeyword(rule.keyword) !== normalizeKeyword(barberCampaign.keyword)
      || (event.socialAccountId && event.socialAccountId !== rule.socialAccountId)) return;
  if (await db.idempotencyTombstone.findUnique({ where: { commentId: data.commentId } })) return;
  const username = (event.payload as { value?: { from?: { username?: unknown } } })?.value?.from?.username;
  const interactionId = opaqueId(c, "comment", data.commentId);
  const body = JSON.stringify({
    ...(target ? { requestDemo: true } : {}),
    campaign: "sites_barbearias", leadId: opaqueId(c, "profile", data.fromId),
    interactionId, receivedAt: event.receivedAt.toISOString(),
    username: typeof username === "string" && /^[a-zA-Z0-9_.]{1,30}$/.test(username) ? username : undefined,
  });
  const ts = String(Math.floor(Date.now()/1000));
  const signature = createHmac("sha256", c.secret).update(ts + "." + body).digest("hex");
  const response = await send(c.endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { "content-type": "application/json", "x-dabi-timestamp": ts, "x-dabi-signature": "v1=" + signature }, body });
  if (response.status !== 204) throw new Error("CRM não confirmou");
  return !!target && response.headers.get("x-dabi-demo") === interactionId;
}

export function startCrm(db: PrismaClient, redis: string, env: NodeJS.ProcessEnv) {
  const c = crmConfig(env);
  if (!c) return;
  const name = "hub-instagram-" + opaqueId(c, "rule", c.automation);
  const connection = { url: redis };
  const queue = new Queue(name, { connection: { ...connection, enableOfflineQueue: false, maxRetriesPerRequest: 1 } });
  const worker = new Worker(name, async job => {
    try { await deliverInterest(db, c, job.data.eventId); }
    catch { throw new Error("Falha na sincronização com CRM"); }
  }, { connection });
  const warn = () => console.error("[crm] sincronização indisponível");
  queue.on("error", warn);
  worker.on("error", warn);
  worker.on("failed", warn);
  return async (eventId: string, automationId: string, org: string, account: string) => {
    if (org !== c.org || account !== c.account || automationId !== c.automation) return;
    await queue.add("interest", { eventId }, { jobId: eventId, attempts: 6,
      backoff: { type: "exponential", delay: 15000 }, removeOnComplete: true, removeOnFail: { age: 86400, count: 100 } });
  };
}
