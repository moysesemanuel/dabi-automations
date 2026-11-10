import { appendFileSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, truncateSync, writeSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import type { LedgerEntry, LedgerLike } from "./executor";

/**
 * Registro durável e INDEPENDENTE do banco operacional dos tombstones criados (e das partes excluídas) pela retenção. É a fonte para
 * RECONCILIAR depois de uma restauração de backup: um backup antigo não tem os tombstones criados depois dele, e só este registro sabe quais são.
 *
 * Formato: JSON por linha, append-only, com NÚMERO DE SEQUÊNCIA e CADEIA DE HASHES (cada linha inclui o hash da anterior). Qualquer
 * adulteração ou remoção no meio quebra a cadeia (verifyChain). O head (seq + hash) é também gravado em RetentionRun, o que permite ao
 * executor perceber que o banco está ATRÁS do registro (restauração) e recusar executar até reconciliar.
 *
 * FASES (distinguem o que foi apenas PLANEJADO do que foi CONFIRMADO):
 *   intent : gravada e fsync'ada ANTES da transação. É só um plano: nunca autoriza exclusão numa restauração.
 *   done   : gravada DEPOIS do commit. `ref` = seq da intent que ela confirma; `items` = o que foi de fato excluído.
 *   abort  : gravada quando a transação foi revertida (ou quando a recuperação provou que ela não aconteceu). `ref` = seq da intent.
 * Uma intent sem done/abort que a referencie é "não resolvida" (queda entre as gravações): ver unresolvedIntents().
 *
 * ESCRITA TRUNCADA: cada linha é gravada num único write terminado em "\n". Se o processo morrer no meio do write/fsync, sobra um RESTO sem
 * "\n" no fim. Esse resto nunca foi confirmado (a operação que o escreveu não prosseguiu) e é IGNORADO na leitura e REMOVIDO antes da próxima
 * gravação. Uma linha COM "\n" que não confere continua sendo adulteração e faz a leitura falhar.
 *
 * Conteúdo: só IDs de comentário (identificador pseudonimizado), flags do que foi excluído, TTL, data e ID da execução. Nenhum texto,
 * username, token nem payload. Esta implementação em arquivo é para desenvolvimento e testes; a de produção deve usar armazenamento
 * externo com escrita só-anexar, imutável, criptografado e com retenção própria (decisão pendente).
 */
export type LedgerPhase = "intent" | "done" | "abort";
export interface LedgerLine { seq: number; at: string; phase: LedgerPhase; runId: string; ttlSeconds: number; items: { commentId: string; event: boolean; records: boolean }[]; transitions?: { commentId: string; target: "dm" | "pub"; to: "CANCELED" | "UNKNOWN"; fromStatus: string; fromAttempts: number }[]; ref?: number; prev: string; hash: string }
const GENESIS = "0".repeat(64);
const digest = (prev: string, body: object) => createHash("sha256").update(prev + JSON.stringify(body)).digest("hex");

export interface LedgerInspection { lines: LedgerLine[]; /** bytes de uma gravação interrompida no fim (ignorados) */ tornTailBytes: number; /** tamanho do conteúdo válido, em bytes */ validBytes: number }

export class FileLedger implements LedgerLike {
  constructor(private path: string, private now: () => Date = () => new Date()) {}

  /** Lê e VERIFICA a cadeia. Lança se houver adulteração, remoção no meio ou número de sequência fora de ordem. Ignora um resto truncado no fim. */
  inspect(): LedgerInspection {
    if (!existsSync(this.path)) return { lines: [], tornTailBytes: 0, validBytes: 0 };
    const raw = readFileSync(this.path); const text = raw.toString("utf8");
    const lastNl = text.lastIndexOf("\n");
    const complete = lastNl >= 0 ? text.slice(0, lastNl + 1) : ""; const tail = text.slice(lastNl + 1);
    const lines: LedgerLine[] = []; let prev = GENESIS; let seq = 0;
    const accept = (s: string): void => {
      const l = JSON.parse(s) as LedgerLine; const { hash, ...body } = l;
      if (l.prev !== prev || l.seq !== seq + 1 || digest(prev, body) !== hash) throw new Error(`registro durável adulterado ou fora de ordem na linha ${seq + 1}`);
      lines.push(l); prev = hash; seq = l.seq;
    };
    for (const s of complete.split("\n").filter(Boolean)) { try { accept(s); } catch (e) { throw (e as Error).message.startsWith("registro durável") ? e : new Error(`registro durável adulterado ou fora de ordem na linha ${seq + 1}`); } }
    let validBytes = Buffer.byteLength(complete);
    if (tail) { // resto sem "\n": só vale se for uma linha inteira e íntegra (faltou apenas o "\n"); caso contrário é escrita interrompida
      try { accept(tail); validBytes += Buffer.byteLength(tail); } catch { /* resto truncado: ignorado */ }
    }
    return { lines, tornTailBytes: raw.length - validBytes, validBytes };
  }

  read(): LedgerLine[] { return this.inspect().lines; }

  async head() { const l = this.read(); const last = l[l.length - 1]; return last ? { seq: last.seq, hash: last.hash } : null; }
  /** Hash da linha `seq` (para conferir o head gravado no banco contra este registro). */
  async hashAt(seq: number): Promise<string | null> { return this.read().find((l) => l.seq === seq)?.hash ?? null; }

  private append(phase: LedgerPhase, e: LedgerEntry): number {
    const { lines, tornTailBytes, validBytes } = this.inspect(); const last = lines[lines.length - 1];
    const body = { seq: (last?.seq ?? 0) + 1, at: this.now().toISOString(), phase, runId: e.runId, ttlSeconds: e.ttlSeconds, items: e.items, ...(e.transitions?.length ? { transitions: e.transitions } : {}), ...(e.ref !== undefined ? { ref: e.ref } : {}), prev: last?.hash ?? GENESIS };
    const line: LedgerLine = { ...body, hash: digest(body.prev, body) };
    mkdirSync(dirname(this.path), { recursive: true });
    if (tornTailBytes > 0) truncateSync(this.path, validBytes); // remove o resto de uma gravação interrompida ANTES de acrescentar
    else if (validBytes > 0 && !readFileSync(this.path, "utf8").endsWith("\n")) appendFileSync(this.path, "\n"); // linha íntegra sem "\n" final
    const fd = openSync(this.path, "a", 0o600);
    try { writeSync(fd, JSON.stringify(line) + "\n"); fsyncSync(fd); } finally { closeSync(fd); } // durável: fsync antes de devolver
    return line.seq;
  }
  async intent(e: LedgerEntry) { return this.append("intent", e); }
  async done(e: LedgerEntry) { this.append("done", e); }
  async abort(e: LedgerEntry) { this.append("abort", e); }
}

/**
 * Intenções SEM confirmação nem cancelamento: a queda aconteceu entre as gravações e não se sabe, só pelo registro, se a transação
 * foi confirmada. São tratadas como PLANEJADAS (nunca como executadas). Pura: opera sobre as linhas já verificadas.
 */
export function unresolvedIntents(lines: LedgerLine[]): LedgerLine[] {
  const resolved = new Set<number>();
  for (const l of lines) if ((l.phase === "done" || l.phase === "abort") && l.ref !== undefined) resolved.add(l.ref);
  return lines.filter((l) => l.phase === "intent" && !resolved.has(l.seq));
}
