import { crmConfig, deliverInterest, startCrm } from "./hub-crm.js";
import { Worker } from "bullmq";
import { createPrisma } from "@dabi/database";
import { QUEUES } from "@dabi/contracts";
import { loadEnv } from "@dabi/config";
import { resumePending, type Deps } from "./process-comment.js";
import { handleCommentJob } from "./job-handler.js";
import { safeErrorText } from "./safe-error.js";
import { workerQueueOptions } from "./queue-options.js";

const env = loadEnv();
const crm = crmConfig(process.env);
const autoDemo = process.env.HUB_INSTAGRAM_AUTO_DEMO === "true";
if (autoDemo && !crm) throw new Error("A demonstração automática requer integração com o Hub");
const prisma = createPrisma();
const deps: Deps = {
  prisma,
  authorizeDemo: autoDemo && crm ? async (data, org) => {
    if (crm.org !== org || crm.account !== data.igAccountId || !data.fromId) return false;
    return (await deliverInterest(prisma, crm, data.eventId, fetch, {
      commentId: data.commentId, mediaId: data.mediaId, fromId: data.fromId,
    })) === true;
  } : undefined,
  reviewAutomationId: process.env.HUB_INSTAGRAM_AUTOMATION,
  env: { sendEnabled: env.INSTAGRAM_SEND_ENABLED === "true", resumeEnabled: env.INSTAGRAM_RESUME_PENDING_ENABLED === "true", publicReplyEnabled: env.INSTAGRAM_PUBLIC_REPLY_ENABLED === "true", graphVersion: env.META_GRAPH_VERSION, encryptionKey: env.TOKEN_ENCRYPTION_KEY },
  log: (m) => console.log(`[worker] ${m}`),
};

deps.enqueueInterest = startCrm(deps.prisma, env.REDIS_URL, process.env);

// Retenção dos registros de job no Redis: DESABILITADA por padrão (nenhum job é removido por idade). Só liga com
// JOB_RETENTION_ENABLED=true e os dois prazos válidos (ver queue-options.ts). A remoção por idade do BullMQ é preguiçosa.
const worker = new Worker(QUEUES.COMMENT_EVENTS, (job) => handleCommentJob(deps, job.data), workerQueueOptions(env));
// Só classe e código: nunca a mensagem original (pode conter dados do comentário).
worker.on("failed", (job, err) => console.error(`[worker] job ${job?.id ?? "?"} falhou: ${safeErrorText(err)}`));
worker.on("error", (err) => console.error(`[worker] erro do worker: ${safeErrorText(err)}`));
console.log(`worker ouvindo ${QUEUES.COMMENT_EVENTS} | envio real: ${deps.env.sendEnabled ? "LIGADO" : "desligado"} | resposta pública: ${deps.env.publicReplyEnabled ? "LIGADA" : "desligada"} | retomada de pendentes: ${deps.env.resumeEnabled ? "LIGADA" : "desligada"}`);

// Retomada de entregas PENDING: exige as DUAS flags (envio e retomada). Nunca é implícita.
if (deps.env.sendEnabled && deps.env.resumeEnabled) {
  resumePending(deps).catch((e) => console.error(`[worker] retomada abortada: ${safeErrorText(e)}`));
}
