/**
 * Conferências entre o registro durável (ledger) e o banco ANTES de qualquer execução real, e recuperação de intenções órfãs.
 * Tudo aqui é fail-closed: na dúvida, o executor NÃO executa.
 */
import { unresolvedIntents, type FileLedger, type LedgerLine } from "./ledger";
import { isRestoreHoldOn } from "./restore";

export type GateStatus =
  | { ok: true; status: "ok" | "empty"; ledgerHead: { seq: number; hash: string } | null; known: { seq: number; hash?: string } | null }
  | { ok: false; status: "restore_hold" | "ledger_ahead" | "ledger_behind" | "ledger_fork" | "ledger_lost" | "ledger_unreadable"; reason: string };

const ACCEPTED = ["COMPLETED", "PARTIAL"] as const;

/**
 * Compara o head do ledger com o último head gravado em RetentionRun (execuções e reconciliações):
 *  - ledger À FRENTE do banco: banco restaurado (ou execução que morreu antes de registrar o head) → reconciliar.
 *  - ledger ATRÁS do banco (seq menor), ou mesmo seq com hash diferente, ou o hash da linha conhecida não confere: ledger truncado,
 *    substituído ou de outra origem → não executa. (Isto detecta truncamento ABAIXO do último head conhecido; truncar só depois dele
 *    continua indetectável sem âncora externa.)
 *  - restore-hold ligado: reconciliação em curso → não executa.
 */
export async function checkLedgerGate(prisma: any, ledger: { head: () => Promise<{ seq: number; hash: string } | null>; hashAt?: (seq: number) => Promise<string | null | undefined> }): Promise<GateStatus> {
  if (await isRestoreHoldOn(prisma)) return { ok: false, status: "restore_hold", reason: "bloqueio pós-restauração ligado: reconciliação em curso ou pendente" };
  let head: { seq: number; hash: string } | null;
  try { head = await ledger.head(); } catch (e) { return { ok: false, status: "ledger_unreadable", reason: `registro durável ilegível: ${(e as Error).message}` }; }
  const last = await prisma.retentionRun.findFirst({ where: { mode: "EXECUTE", status: { in: [...ACCEPTED] } }, orderBy: { startedAt: "desc" }, select: { counts: true } });
  const k = (last?.counts as any)?.ledgerHead as { seq: number; hash?: string } | undefined;
  const known = k && Number(k.seq) > 0 ? { seq: Number(k.seq), hash: k.hash } : null;
  if (!head) return known ? { ok: false, status: "ledger_lost", reason: `o banco conhece o registro até seq ${known.seq}, mas o registro durável está vazio ou ausente` } : { ok: true, status: "empty", ledgerHead: null, known };
  if (!known) return head.seq > 0 ? { ok: false, status: "ledger_ahead", reason: `o registro durável (seq ${head.seq}) está à frente do banco (nenhum head conhecido): reconciliar após restauração antes de executar` } : { ok: true, status: "empty", ledgerHead: head, known };
  if (head.seq < known.seq) return { ok: false, status: "ledger_behind", reason: `o registro durável (seq ${head.seq}) está ATRÁS do que o banco conhece (seq ${known.seq}): truncado ou substituído` };
  if (known.hash && ledger.hashAt) {
    const h = await ledger.hashAt(known.seq);
    if (h !== known.hash) return { ok: false, status: "ledger_fork", reason: `o hash do registro na seq ${known.seq} não confere com o gravado no banco: registro divergente` };
  }
  if (head.seq > known.seq) return { ok: false, status: "ledger_ahead", reason: `o registro durável (seq ${head.seq}) está à frente do banco (seq ${known.seq}): reconciliar após restauração antes de executar` };
  return { ok: true, status: "ok", ledgerHead: head, known };
}

export interface RecoveryReport { unresolved: number; confirmed: number; aborted: number; ambiguous: number }

/**
 * Resolve intenções órfãs olhando o ESTADO REAL do banco (só no banco vivo, sob a trava; nunca depois de uma restauração, onde o gate recusa antes):
 *  - tombstone válido E partes planejadas ausentes  → a transação FOI confirmada: grava `done` (reparo da confirmação perdida);
 *  - sem tombstone, partes ainda presentes          → a transação foi revertida: grava `abort`;
 *  - qualquer outra combinação                      → ambígua: não grava nada (o executor recusa executar).
 * `write=false` (dry-run) só conta.
 */
export async function resolvePendingIntents(prisma: any, ledger: FileLedger & { abort: FileLedger["abort"] }, write: boolean, now = new Date()): Promise<RecoveryReport> {
  const pend = unresolvedIntents(ledger.read());
  const rep: RecoveryReport = { unresolved: pend.length, confirmed: 0, aborted: 0, ambiguous: 0 };
  for (const l of pend) {
    const committed: LedgerLine["items"] = []; let rolledBack = 0;
    for (const it of l.items) {
      const t = await prisma.idempotencyTombstone.findUnique({ where: { commentId: it.commentId } });
      const hasTomb = Boolean(t && new Date(t.expiresAt).getTime() > now.getTime());
      const [e, d, p] = await Promise.all([it.event ? prisma.automationEvent.count({ where: { providerEventKey: `comment:${it.commentId}` } }) : 0, it.records ? prisma.messageDelivery.count({ where: { commentId: it.commentId } }) : 0, it.records ? prisma.publicReply.count({ where: { commentId: it.commentId } }) : 0]);
      const present = e + d + p > 0;
      if (hasTomb && !present) committed.push(it); else if (!hasTomb && present) rolledBack++;
    }
    const entry = { runId: l.runId, ttlSeconds: l.ttlSeconds, ref: l.seq };
    if (!l.items.length || committed.length + rolledBack !== l.items.length) rep.ambiguous++; // algum item não é nem confirmado nem revertido
    else if (committed.length) { rep.confirmed++; if (write) await ledger.done({ ...entry, items: committed }); } // só os itens realmente excluídos
    else { rep.aborted++; if (write) await ledger.abort({ ...entry, items: [] }); }
  }
  return rep;
}

export type { LedgerLine };
