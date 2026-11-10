import { z } from "zod";
import { jobRetentionProblems } from "@dabi/contracts";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Inteiro opcional vindo de texto: vazio/ausente = indefinido; outro valor é validado (a faixa é checada na habilitação). */
const optInt = z.preprocess((v) => (v === undefined || v === "" ? undefined : v), z.coerce.number().int().optional());

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  // Formato do job de comentário que a API enfileira. "legacy" (padrão) = comportamento anterior; "minimal" = só { eventId }.
  // Mudar para "minimal" exige autorização explícita e o worker novo já publicado.
  COMMENT_JOB_FORMAT: z.enum(["legacy", "minimal"]).default("legacy"),
  // Retenção dos REGISTROS de job no Redis (BullMQ). DESABILITADA por padrão: sem JOB_RETENTION_ENABLED=true nenhum job é removido.
  // Habilitada, exige os DOIS prazos (segundos, de 1 hora a 2 anos); não existe prazo padrão. A remoção por idade é preguiçosa.
  JOB_RETENTION_ENABLED: z.enum(["true", "false"]).default("false"),
  COMPLETED_JOB_MAX_AGE_SECONDS: optInt,
  FAILED_JOB_MAX_AGE_SECONDS: optInt,
  META_APP_ID: z.string().default(""),
  META_APP_SECRET: z.string().min(1),
  META_WEBHOOK_VERIFY_TOKEN: z.string().min(8),
  META_GRAPH_VERSION: z.string().default("v23.0"),
  // Unified Login (Facebook Login for Business): id da configuração criada no painel da Meta.
  META_LOGIN_CONFIG_ID: z.string().default(""),
  // URL HTTPS de retorno do OAuth do Instagram. Vazio => WEB_URL + /instagram/callback.
  INSTAGRAM_OAUTH_REDIRECT_URI: z.string().default(""),
  TOKEN_ENCRYPTION_KEY: z.string().min(1),
  // Chaves HMAC independentes (ver apps/api/src/security/hmac.ts). Opcionais fora de produção; a API exige as duas em
  // produção e que sejam distintas entre si e de JWT_SECRET e TOKEN_ENCRYPTION_KEY.
  AUDIT_HMAC_KEY: z.string().min(32).optional(),
  RATE_LIMIT_HMAC_KEY: z.string().min(32).optional(),
  NODE_ENV: z.string().optional(),
  JWT_SECRET: z.string().min(16),
  API_PORT: z.coerce.number().default(3001),
  // Se o Redis cair: "local" (contador em memória, padrão) ou "closed" (login responde 503).
  LOGIN_THROTTLE_REDIS_DOWN: z.enum(["local", "closed"]).default("local"),
  // Quem pode informar o IP do cliente via X-Forwarded-For (formato do "trust proxy" do Express).
  TRUST_PROXY: z.string().default("loopback"),
  // E-mail de ajuda assistida exibido no assistente de conexão. Vazio => o botão de ajuda não aparece.
  SUPPORT_EMAIL: z.union([z.literal(""), z.string().email()]).default(""),
  WEB_URL: z.string().default("http://localhost:3000"),
  // Registro público desligado por padrão; só o 1º usuário pode se cadastrar.
  // Controles de envio (todos desligados por padrão). Cada tipo de envio exige a trava geral E o seu próprio controle (ver `sendControls`).
  // Trava geral: com false, nada é enviado à Meta, de nenhum tipo.
  INSTAGRAM_SEND_ENABLED: z.enum(["true", "false"]).default("false"),
  // Resposta manual pela caixa de entrada (feita por uma pessoa, no app).
  INSTAGRAM_MANUAL_SEND_ENABLED: z.enum(["true", "false"]).default("false"),
  // DMs automáticas disparadas por comentários (worker).
  INSTAGRAM_AUTO_DM_ENABLED: z.enum(["true", "false"]).default("false"),
  // Resposta pública automática nos comentários (worker).
  INSTAGRAM_PUBLIC_REPLY_ENABLED: z.enum(["true", "false"]).default("false"),
  // Retomada de entregas PENDING antigas (reenvia DMs automáticas: exige trava geral E INSTAGRAM_AUTO_DM_ENABLED). Desligada por padrão.
  INSTAGRAM_RESUME_PENDING_ENABLED: z.enum(["true", "false"]).default("false"),
  // Assinatura de webhooks por conta: vazio = desligado; "*" = qualquer conta; ou lista de IDs do Instagram separados por vírgula.
  INSTAGRAM_WEBHOOK_SUBSCRIBE_ACCOUNTS: z.string().default(""),
  ALLOW_REGISTRATION: z.enum(["true", "false"]).default("false"),
}).superRefine((env, ctx) => {
  // Retenção habilitada: prazos obrigatórios e válidos (mesma regra que API e worker aplicam em jobRetention).
  if (env.JOB_RETENTION_ENABLED === "true") {
    for (const m of jobRetentionProblems({ enabled: true, completedMaxAgeSeconds: env.COMPLETED_JOB_MAX_AGE_SECONDS, failedMaxAgeSeconds: env.FAILED_JOB_MAX_AGE_SECONDS }))
      ctx.addIssue({ code: "custom", message: m, path: ["JOB_RETENTION_ENABLED"] });
  }
});
export type Env = z.infer<typeof schema>;

/** Estado efetivo de cada tipo de envio: trava geral E controle próprio. Um controle nunca liga outro. */
export interface SendControls { global: boolean; manual: boolean; autoDm: boolean; publicReply: boolean; resume: boolean }
export function sendControls(e: Partial<Pick<Env, "INSTAGRAM_SEND_ENABLED" | "INSTAGRAM_MANUAL_SEND_ENABLED" | "INSTAGRAM_AUTO_DM_ENABLED" | "INSTAGRAM_PUBLIC_REPLY_ENABLED" | "INSTAGRAM_RESUME_PENDING_ENABLED">>): SendControls {
  const on = (v?: string) => v === "true";
  const global = on(e.INSTAGRAM_SEND_ENABLED);
  const autoDm = global && on(e.INSTAGRAM_AUTO_DM_ENABLED);
  return { global, manual: global && on(e.INSTAGRAM_MANUAL_SEND_ENABLED), autoDm, publicReply: global && on(e.INSTAGRAM_PUBLIC_REPLY_ENABLED), resume: autoDm && on(e.INSTAGRAM_RESUME_PENDING_ENABLED) };
}
export const loadEnv = (source: NodeJS.ProcessEnv = process.env): Env => schema.parse(source);

/** AES-256-GCM. A chave (32 bytes, base64) vem do ambiente, nunca do banco. */
export function encryptToken(plain: string, keyB64: string) {
  const key = Buffer.from(keyB64, "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY deve ter 32 bytes (base64)");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return { encrypted: enc.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64") };
}

export function decryptToken(p: { encrypted: string; iv: string; tag: string }, keyB64: string) {
  const d = createDecipheriv("aes-256-gcm", Buffer.from(keyB64, "base64"), Buffer.from(p.iv, "base64"));
  d.setAuthTag(Buffer.from(p.tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(p.encrypted, "base64")), d.final()]).toString("utf8");
}
export * from "./comment-key.ts";
