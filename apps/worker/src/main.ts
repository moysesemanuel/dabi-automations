import { Worker } from "bullmq";
import { createPrisma } from "@dabi/database";
import { QUEUES } from "@dabi/contracts";
import { loadEnv } from "@dabi/config";
import { resumePending, type Deps } from "./process-comment.js";
import { handleCommentJob } from "./job-handler.js";
import { safeErrorText } from "./safe-error.js";
import { workerQueueOptions } from "./queue-options.js";
import { assertSchemaReady } from "./schema-guard.js";
import { workerSendEnv } from "./send-env.js";

const env = loadEnv();
const { controls, env: sendEnv } = workerSendEnv(env);
const deps: Deps = {
  prisma: createPrisma(),
  env: { ...sendEnv, graphVersion: env.META_GRAPH_VERSION, encryptionKey: env.TOKEN_ENCRYPTION_KEY },
  log: (m) => console.log(`[worker] ${m}`),
};

// Falha RÁPIDA e clara se as migrações exigidas não estiverem aplicadas (em vez de falhar a cada job).
// O worker só começa a consumir jobs (autorun: false → run()) DEPOIS da verificação.

// Retenção dos registros de job no Redis: DESABILITADA por padrão (nenhum job é removido por idade). Só liga com
// JOB_RETENTION_ENABLED=true e os dois prazos válidos (ver queue-options.ts). A remoção por idade do BullMQ é preguiçosa.
const worker = new Worker(QUEUES.COMMENT_EVENTS, (job) => handleCommentJob(deps, job.data), { ...workerQueueOptions(env), autorun: false });
assertSchemaReady(deps.prisma as any).then(() => worker.run()).catch((e) => { console.error(`[worker] ${(e as Error).message}`); process.exit(1); });
// Só classe e código: nunca a mensagem original (pode conter dados do comentário).
worker.on("failed", (job, err) => console.error(`[worker] job ${job?.id ?? "?"} falhou: ${safeErrorText(err)}`));
worker.on("error", (err) => console.error(`[worker] erro do worker: ${safeErrorText(err)}`));
console.log(`worker ouvindo ${QUEUES.COMMENT_EVENTS} | trava geral: ${controls.global ? "LIGADA" : "desligada"} | DM automática: ${deps.env.sendEnabled ? "LIGADA" : "desligada"} | resposta pública: ${deps.env.publicReplyEnabled ? "LIGADA" : "desligada"} | retomada de pendentes: ${deps.env.resumeEnabled ? "LIGADA" : "desligada"}`);

// Retomada de entregas PENDING: exige as DUAS flags (envio e retomada). Nunca é implícita.
if (deps.env.sendEnabled && deps.env.resumeEnabled) {
  resumePending(deps).catch((e) => console.error(`[worker] retomada abortada: ${safeErrorText(e)}`));
}
