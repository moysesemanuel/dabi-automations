/**
 * Reconciliação APÓS RESTAURAÇÃO de backup. Fonte: o registro durável (ledger), independente do banco.
 *
 * Problema: um backup antigo não tem os tombstones criados depois dele, e traz de volta registros que a retenção já apagou. Executar só
 * o dry-run não recupera nada disso. Procedimento (runbook):
 *   0. ANTES de subir qualquer serviço: ligar o bloqueio (setRestoreHold). O claim e o handler recusam qualquer processamento.
 *   1. reconcileFromLedger: para cada entrada `done` ainda dentro da janela do tombstone, recria/renova o tombstone (GREATEST) e
 *      reexclui as partes que a retenção já havia excluído e que reapareceram (atomicamente, por comentário).
 *   2. verifyReconciliation: confere que TODA entrada dentro da janela tem tombstone válido e que não há registro "ressuscitado".
 *   3. só se a verificação passar: desligar o bloqueio. Qualquer falha mantém o bloqueio ligado.
 * Idempotente: pode ser repetida (inclusive depois de uma interrupção no meio) sem efeito colateral.
 * CONFIRMADO x PLANEJADO: só entradas `done` (e as transições nelas) autorizam excluir ou reaplicar estado. Uma `intent` SEM `done` nem `abort`
 * é apenas um plano (a queda pode ter ocorrido antes do commit): ela NUNCA exclui nem muda estado; no máximo cria um tombstone PROTETOR
 * (que só impede reprocessamento; nunca apaga dado). Uma `intent` com `abort` é ignorada.
 */
import { purgeCommentUnit } from "./purge";
import { unresolvedIntents, type FileLedger, type LedgerLine } from "./ledger";

export const RESTORE_HOLD_ID = "restore-hold";

export async function setRestoreHold(prisma: any, on: boolean, reason = "restore"): Promise<void> {
  await prisma.$executeRaw`INSERT INTO "RetentionLease" ("id", "epoch", "updatedAt") VALUES (${RESTORE_HOLD_ID}, 0, NOW()) ON CONFLICT ("id") DO NOTHING`;
  if (on) await prisma.$executeRaw`UPDATE "RetentionLease" SET "owner" = ${reason}, "heartbeatAt" = NOW(), "updatedAt" = NOW() WHERE "id" = ${RESTORE_HOLD_ID}`;
  else await prisma.$executeRaw`UPDATE "RetentionLease" SET "owner" = NULL, "updatedAt" = NOW() WHERE "id" = ${RESTORE_HOLD_ID}`;
}
export const isRestoreHoldOn = async (prisma: any) => Boolean((await prisma.retentionLease.findUnique({ where: { id: RESTORE_HOLD_ID } }))?.owner);

export interface ReconcileReport { entriesInWindow: number; commentsInWindow: number; plannedOnlyProtected: number; tombstonesRecreated: number; tombstonesRenewed: number; rowsReDeleted: { events: number; deliveries: number; replies: number }; transitionsReapplied: number }
export interface VerifyReport { ok: boolean; /** comentários só PLANEJADOS (intenção sem confirmação): protegidos por tombstone, nada excluído */ plannedOnly?: string[]; missingTombstones: string[]; resurrected: string[]; unreappliedTransitions: string[]; chainError?: string }

type Window = { commentId: string; event: boolean; records: boolean; expiresAt: Date; ttlSeconds: number };

/** Entradas ainda dentro da janela de proteção (at + ttl > now), unificadas por comentário (mantém o maior prazo e a união das partes). */
function windowed(ledger: FileLedger, now: Date): { entries: number; byComment: Map<string, Window>; plannedOnly: Map<string, Window>; transitions: NonNullable<LedgerLine["transitions"]> } {
  const lines = ledger.read(); // também verifica a cadeia: adulteração lança
  const by = new Map<string, Window>(); let entries = 0; const transitions: NonNullable<LedgerLine["transitions"]> = [];
  const planned = new Set(unresolvedIntents(lines).map((l) => l.seq)); const plannedOnly = new Map<string, Window>();
  for (const l of lines) {
    if (l.phase === "abort") continue; // transação revertida: nada a proteger nem a reaplicar
    const exp = new Date(new Date(l.at).getTime() + l.ttlSeconds * 1000);
    if (exp.getTime() <= now.getTime()) continue;
    entries++;
    if (l.phase === "intent") { // plano: protege (tombstone) se NÃO foi resolvido; se foi, a linha done/abort correspondente decide
      if (planned.has(l.seq)) for (const it of l.items) { const cur = plannedOnly.get(it.commentId); plannedOnly.set(it.commentId, { commentId: it.commentId, event: false, records: false, expiresAt: !cur || exp > cur.expiresAt ? exp : cur.expiresAt, ttlSeconds: l.ttlSeconds }); }
      continue;
    }
    for (const t of l.transitions ?? []) transitions.push(t);
    for (const it of l.items) {
      const cur = by.get(it.commentId);
      by.set(it.commentId, { commentId: it.commentId, event: (cur?.event ?? false) || it.event, records: (cur?.records ?? false) || it.records, expiresAt: !cur || exp > cur.expiresAt ? exp : cur.expiresAt, ttlSeconds: l.ttlSeconds });
    }
  }
  for (const c of by.keys()) plannedOnly.delete(c); // confirmado prevalece sobre planejado
  return { entries, byComment: by, plannedOnly, transitions };
}

export async function reconcileFromLedger(prisma: any, ledger: FileLedger, now = new Date(), hooks?: { /** SOMENTE TESTES: simula interrupção entre dois comentários */ afterComment?: (n: number) => void | Promise<void> }): Promise<ReconcileReport> {
  const { entries, byComment, plannedOnly, transitions } = windowed(ledger, now);
  const rep: ReconcileReport = { entriesInWindow: entries, commentsInWindow: byComment.size, plannedOnlyProtected: 0, tombstonesRecreated: 0, tombstonesRenewed: 0, rowsReDeleted: { events: 0, deliveries: 0, replies: 0 }, transitionsReapplied: 0 };
  for (const w of byComment.values()) {
    // Preserva a expiração ORIGINAL como data absoluta (não depende de relógio; nunca encurta: GREATEST)
    const had = await prisma.idempotencyTombstone.findUnique({ where: { commentId: w.commentId } });
    const res = await prisma.$transaction((tx: any) => purgeCommentUnit(tx, w.commentId, { event: w.event, records: w.records }, w.expiresAt));
    if (!had) rep.tombstonesRecreated++; else rep.tombstonesRenewed++;
    rep.rowsReDeleted.events += res.events; rep.rowsReDeleted.deliveries += res.deliveries; rep.rowsReDeleted.replies += res.replies;
    await hooks?.afterComment?.(rep.tombstonesRecreated + rep.tombstonesRenewed);
  }
  // Só PLANEJADO (intenção sem confirmação): tombstone protetor, NENHUMA exclusão (parts vazias) e nenhuma transição.
  for (const w of plannedOnly.values()) { await prisma.$transaction((tx: any) => purgeCommentUnit(tx, w.commentId, {}, w.expiresAt)); rep.plannedOnlyProtected++; }
  // Transições de estado: a restauração traz de volta o estado ANTERIOR (ex.: HELD já cancelada). Reaplica por compare-and-set.
  for (const t of transitions) {
    const model = t.target === "dm" ? "messageDelivery" : "publicReply";
    const r = await prisma[model].updateMany({ where: { commentId: t.commentId, status: t.fromStatus, attempts: t.fromAttempts }, data: { status: t.to, error: t.to === "CANCELED" ? "retention.canceled" : "retention.unknown_after_stall" } });
    rep.transitionsReapplied += r.count;
  }
  return rep;
}

export async function verifyReconciliation(prisma: any, ledger: FileLedger, now = new Date()): Promise<VerifyReport> {
  let byComment: Map<string, Window>; let plannedOnly: Map<string, Window>; let transitions: NonNullable<LedgerLine["transitions"]>;
  try { const w = windowed(ledger, now); byComment = w.byComment; plannedOnly = w.plannedOnly; transitions = w.transitions; } catch (e) { return { ok: false, missingTombstones: [], resurrected: [], unreappliedTransitions: [], chainError: (e as Error).message }; }
  const missing: string[] = []; const resurrected: string[] = []; const unreapplied: string[] = [];
  for (const w of byComment.values()) {
    const t = await prisma.idempotencyTombstone.findUnique({ where: { commentId: w.commentId } });
    if (!t || new Date(t.expiresAt).getTime() < w.expiresAt.getTime() - 1000) missing.push(w.commentId);
    const [e, d, p] = await Promise.all([w.event ? prisma.automationEvent.count({ where: { providerEventKey: `comment:${w.commentId}` } }) : 0, w.records ? prisma.messageDelivery.count({ where: { commentId: w.commentId } }) : 0, w.records ? prisma.publicReply.count({ where: { commentId: w.commentId } }) : 0]);
    if (e + d + p > 0) resurrected.push(w.commentId);
  }
  for (const w of plannedOnly.values()) { // planejado: precisa só do tombstone protetor; NÃO se exige (nem se faz) ausência de registros
    const t = await prisma.idempotencyTombstone.findUnique({ where: { commentId: w.commentId } });
    if (!t || new Date(t.expiresAt).getTime() < w.expiresAt.getTime() - 1000) missing.push(w.commentId);
  }
  // uma transição registrada cujo estado de ORIGEM ainda existe = estado antigo restaurado e não reaplicado
  for (const t of transitions) {
    const model = t.target === "dm" ? "messageDelivery" : "publicReply";
    if (await prisma[model].count({ where: { commentId: t.commentId, status: t.fromStatus, attempts: t.fromAttempts } })) unreapplied.push(t.commentId);
  }
  return { ok: missing.length === 0 && resurrected.length === 0 && unreapplied.length === 0, plannedOnly: [...plannedOnly.keys()], missingTombstones: missing, resurrected, unreappliedTransitions: unreapplied };
}

/** Fluxo completo e fail-closed: o bloqueio só é desligado se a verificação passar. */
export async function reconcileAndRelease(prisma: any, ledger: FileLedger, now = new Date()): Promise<{ reconcile: ReconcileReport | null; verify: VerifyReport; released: boolean }> {
  await setRestoreHold(prisma, true, "reconciliation");
  let reconcile: ReconcileReport | null = null; let verify: VerifyReport;
  try { reconcile = await reconcileFromLedger(prisma, ledger, now); verify = await verifyReconciliation(prisma, ledger, now); }
  catch (e) { verify = { ok: false, missingTombstones: [], resurrected: [], unreappliedTransitions: [], chainError: (e as Error).message }; }
  if (verify.ok) {
    // Marca o head conhecido: sem isto o gate continuaria vendo o registro à frente do banco. Gravado ANTES de liberar o bloqueio.
    const head = await ledger.head();
    await prisma.retentionRun.create({ data: { mode: "EXECUTE", status: "COMPLETED", finishedAt: new Date(), counts: { kind: "reconcile", ledgerHead: head, reconcile } as any } });
    await setRestoreHold(prisma, false);
  }
  return { reconcile, verify, released: verify.ok };
}
