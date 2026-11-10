/**
 * Identificador PSEUDONIMIZADO de comentário (HMAC-SHA256) para tombstones e ledger. PREPARAÇÃO: este módulo ainda NÃO é usado pela ingestão,
 * pelo worker nem pela retenção, e nenhuma migração de schema foi aplicada (ver docs/rascunhos-legais/11-hmac-identificadores-de-comentario.md).
 *
 *  - Chave PRÓPRIA (COMMENT_ID_HMAC_KEYS), distinta de JWT_SECRET, TOKEN_ENCRYPTION_KEY, AUDIT_HMAC_KEY, RATE_LIMIT_HMAC_KEY e META_APP_SECRET.
 *  - Chaveiro versionado: `v1:<chave>,v2:<chave>`; COMMENT_ID_HMAC_ACTIVE escolhe a versão que ESCREVE. A leitura confere TODAS as versões aceitas.
 *  - Token: `<versão>.<base64url(HMAC-SHA256(chave, "dabi/comment-id/1\0" + commentId))>`. Determinístico (mesmo comentário, mesma chave → mesmo token).
 *  - FAIL-CLOSED: sem chaveiro válido, TODA operação lança CommentKeyUnavailableError. Nunca há fallback para o ID em claro nem para "sem proteção".
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export class CommentKeyUnavailableError extends Error {
  readonly code = "COMMENT_KEY_UNAVAILABLE";
  constructor(reason: string) { super(`chave de identificadores de comentário indisponível: ${reason}`); this.name = "CommentKeyUnavailableError"; }
}

export interface CommentKeyRing { active: string; keys: Map<string, Buffer> }
const DOMAIN = "dabi/comment-id/1\0";
const VERSION_RE = /^v[0-9]{1,3}$/;
const MIN_KEY_CHARS = 32;

export interface RingSource { COMMENT_ID_HMAC_KEYS?: string; COMMENT_ID_HMAC_ACTIVE?: string }

/** `others`: os demais segredos da aplicação; a chave NÃO pode ser igual (nem conter) nenhum deles. */
export function loadCommentKeyRing(src: RingSource, others: (string | undefined)[] = []): CommentKeyRing {
  const raw = src.COMMENT_ID_HMAC_KEYS?.trim();
  if (!raw) throw new CommentKeyUnavailableError("COMMENT_ID_HMAC_KEYS ausente");
  const keys = new Map<string, Buffer>();
  for (const part of raw.split(",").map((p) => p.trim()).filter(Boolean)) {
    const i = part.indexOf(":"); const v = part.slice(0, i); const k = part.slice(i + 1);
    if (i < 0 || !VERSION_RE.test(v)) throw new CommentKeyUnavailableError("entrada de chave fora do formato vN:<chave>");
    if (k.length < MIN_KEY_CHARS) throw new CommentKeyUnavailableError(`chave ${v} curta demais (mínimo ${MIN_KEY_CHARS} caracteres)`);
    if (keys.has(v)) throw new CommentKeyUnavailableError(`versão ${v} repetida`);
    for (const o of others) if (o && (o === k || o.includes(k) || k.includes(o))) throw new CommentKeyUnavailableError(`chave ${v} não é independente de outro segredo da aplicação`);
    for (const [ov, ob] of keys) if (ob.toString("utf8") === k) throw new CommentKeyUnavailableError(`chaves ${ov} e ${v} idênticas`);
    keys.set(v, Buffer.from(k, "utf8"));
  }
  if (!keys.size) throw new CommentKeyUnavailableError("nenhuma chave válida");
  const active = src.COMMENT_ID_HMAC_ACTIVE?.trim();
  if (!active) throw new CommentKeyUnavailableError("COMMENT_ID_HMAC_ACTIVE ausente");
  if (!keys.has(active)) throw new CommentKeyUnavailableError(`versão ativa ${active} não existe no chaveiro`);
  return { active, keys };
}

const tokenFor = (version: string, key: Buffer, commentId: string) => `${version}.${createHmac("sha256", key).update(DOMAIN + commentId).digest("base64url")}`;

/** Token para GRAVAR (versão ativa). */
export function commentKeyForWrite(ring: CommentKeyRing, commentId: string): string {
  if (!commentId) throw new CommentKeyUnavailableError("commentId vazio");
  return tokenFor(ring.active, ring.keys.get(ring.active)!, commentId);
}

/** Tokens para CONSULTAR: um por versão aceita (ativa primeiro). Durante uma rotação, a proteção gravada com a versão anterior continua valendo. */
export function commentKeysForLookup(ring: CommentKeyRing, commentId: string): string[] {
  if (!commentId) throw new CommentKeyUnavailableError("commentId vazio");
  const order = [ring.active, ...[...ring.keys.keys()].filter((v) => v !== ring.active).sort().reverse()];
  return order.map((v) => tokenFor(v, ring.keys.get(v)!, commentId));
}

/** Compara em tempo constante um token guardado com o comentário, em qualquer versão aceita. */
export function matchesComment(ring: CommentKeyRing, stored: string, commentId: string): boolean {
  const a = Buffer.from(stored);
  return commentKeysForLookup(ring, commentId).some((t) => { const b = Buffer.from(t); return a.length === b.length && timingSafeEqual(a, b); });
}

/** Versão de um token ("v2.abc…" → "v2"), ou null se o formato não for reconhecido. */
export const commentKeyVersion = (token: string): string | null => { const m = /^(v[0-9]{1,3})\.[A-Za-z0-9_-]{43}$/.exec(token); return m ? m[1] : null; };
