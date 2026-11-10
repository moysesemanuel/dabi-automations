// Matriz de falhas entre o ledger (registro durável) e o PostgreSQL. Banco descartável; nenhuma chamada à Meta; nenhuma exclusão fora dele.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, appendFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REQUIRED, missingInfra, createDisposableDatabase } from "../test-infra";
import { runRetention } from "./executor";
import { FileLedger, unresolvedIntents } from "./ledger";
import { checkLedgerGate, resolvePendingIntents } from "./ledger-gate";
import { reconcileAndRelease, reconcileFromLedger, setRestoreHold, verifyReconciliation } from "./restore";

const missing = missingInfra({ pg: true });
if (REQUIRED && missing) describe("infraestrutura obrigatória (falhas do ledger)", () => { it(`precisa de ${missing}`, () => { throw new Error(`faltam ${missing}`); }); });

const D = (n: number) => n * 86400;
const TTL = 180 * 86400;
const plan = (batchSize = 10) => ({ ok: true as const, mode: "execute" as const, batchSize, maxRows: 100 });

describe.skipIf(Boolean(missing))("ledger × PostgreSQL: matriz de falhas", () => {
  let db: Awaited<ReturnType<typeof createDisposableDatabase>>; let prisma: PrismaClient;
  let dir = ""; let path = ""; let orgId = "", autoId = "";
  const TABLES = ["automationEvent", "messageDelivery", "publicReply", "idempotencyTombstone", "retentionRun", "auditLog", "retentionLease"] as const;

  beforeAll(async () => {
    db = await createDisposableDatabase("e3ledger"); prisma = new PrismaClient({ datasourceUrl: db.url });
    orgId = (await prisma.organization.create({ data: { name: "org" } })).id;
    const acc = await prisma.socialAccount.create({ data: { organizationId: orgId, providerAccountId: "ig", username: "t" } });
    const media = await prisma.media.create({ data: { organizationId: orgId, socialAccountId: acc.id, providerMediaId: "m" } });
    autoId = (await prisma.automation.create({ data: { organizationId: orgId, socialAccountId: acc.id, mediaId: media.id, keyword: "LINK", replyMessage: "Oi" } })).id;
  }, 120_000);
  afterAll(async () => { await prisma?.$disconnect(); await db?.drop(); if (dir) rmSync(dir, { recursive: true, force: true }); });
  beforeEach(async () => {
    for (const m of TABLES) await (prisma as any)[m].deleteMany({});
    dir = mkdtempSync(join(tmpdir(), "ledgerf-")); path = join(dir, "l.jsonl");
  });

  /** Comentário elegível à exclusão: DM e resposta pública terminais há 100 dias. */
  const mk = async (cid: string) => {
    await prisma.messageDelivery.create({ data: { organizationId: orgId, automationId: autoId, commentId: cid, status: "SENT", attempts: 1 } });
    await prisma.publicReply.create({ data: { organizationId: orgId, automationId: autoId, commentId: cid, status: "SENT", attempts: 1 } });
    await prisma.$executeRaw`UPDATE "MessageDelivery" SET "createdAt" = NOW() - make_interval(secs => ${D(100)}), "updatedAt" = NOW() - make_interval(secs => ${D(100)}) WHERE "commentId" = ${cid}`;
    await prisma.$executeRaw`UPDATE "PublicReply" SET "createdAt" = NOW() - make_interval(secs => ${D(100)}), "updatedAt" = NOW() - make_interval(secs => ${D(100)}) WHERE "commentId" = ${cid}`;
  };
  const alive = async (cid: string) => (await prisma.messageDelivery.count({ where: { commentId: cid } })) + (await prisma.publicReply.count({ where: { commentId: cid } }));
  const tomb = (cid: string) => prisma.idempotencyTombstone.findUnique({ where: { commentId: cid } });
  const run = (ledger: any, extra: any = {}, p = plan()) => runRetention({ prisma: extra.prisma ?? prisma, now: () => new Date(), owner: "t", leaseTtlSeconds: 30, heartbeatEveryMs: 1000, ledger, ...extra }, p);
  /** prisma cujo $transaction de LOTE (timeout 30 s) falha: simula reversão da transação depois da intenção já gravada */
  const failingBatches = (): any => new Proxy(prisma, { get: (t: any, k) => k === "$transaction" ? (fn: any, o: any) => (o?.timeout === 30_000 ? Promise.reject(new Error("falha injetada na transação")) : t.$transaction(fn, o)) : (typeof t[k] === "function" ? t[k].bind(t) : t[k]) });

  describe("1. intenção gravada, transação revertida", () => {
    it("o executor grava `abort` referenciando a intenção; nada é excluído e uma restauração não faz nada por esse lote", async () => {
      await mk("f-a");
      const ledger = new FileLedger(path);
      const r = await run(ledger, { prisma: failingBatches() });
      expect(r.status).toBe("FAILED");
      expect(ledger.read().map((l) => [l.phase, l.ref])).toEqual([["intent", undefined], ["abort", 1]]);
      expect(unresolvedIntents(ledger.read())).toHaveLength(0);
      expect(await alive("f-a")).toBe(2); expect(await tomb("f-a")).toBeNull();
      const rep = await reconcileFromLedger(prisma, ledger);
      expect(rep.commentsInWindow).toBe(0); expect(rep.plannedOnlyProtected).toBe(0);
      expect(await alive("f-a")).toBe(2); expect(await tomb("f-a")).toBeNull();
    });

    it("se o `abort` também se perder (queda total), a intenção fica NÃO RESOLVIDA e a restauração NÃO exclui nada: só cria o tombstone protetor", async () => {
      await mk("f-b");
      const ledger = new FileLedger(path); const mudo = { intent: (e: any) => ledger.intent(e), done: async () => { throw new Error("x"); }, abort: async () => { throw new Error("x"); }, head: () => ledger.head(), hashAt: (n: number) => ledger.hashAt(n) };
      await run(mudo, { prisma: failingBatches() });
      expect(unresolvedIntents(ledger.read())).toHaveLength(1);
      const rep = await reconcileFromLedger(prisma, ledger);
      expect(rep.plannedOnlyProtected).toBe(1); expect(rep.rowsReDeleted).toEqual({ events: 0, deliveries: 0, replies: 0 });
      expect(await alive("f-b")).toBe(2); // NENHUMA exclusão por causa de uma intenção isolada
      expect(await tomb("f-b")).not.toBeNull(); // protege contra reprocessamento, sem apagar dado
      const v = await verifyReconciliation(prisma, ledger);
      expect(v.ok).toBe(true); expect(v.plannedOnly).toEqual(["f-b"]); expect(v.resurrected).toEqual([]);
    });

    it("uma intenção isolada NUNCA reaplica transição de estado", async () => {
      await prisma.messageDelivery.create({ data: { organizationId: orgId, automationId: autoId, commentId: "f-h", status: "HELD", attempts: 0 } });
      const ledger = new FileLedger(path);
      await ledger.intent({ runId: "r", ttlSeconds: TTL, items: [{ commentId: "f-h", event: false, records: true }], transitions: [{ commentId: "f-h", target: "dm", to: "CANCELED", fromStatus: "HELD", fromAttempts: 0 }] });
      const rep = await reconcileFromLedger(prisma, ledger);
      expect(rep.transitionsReapplied).toBe(0);
      expect((await prisma.messageDelivery.findFirstOrThrow({ where: { commentId: "f-h" } })).status).toBe("HELD");
    });
  });

  describe("2. commit confirmado, confirmação (`done`) não gravada", () => {
    it("o executor NÃO silencia: conta a falha, interrompe as demais exclusões e termina PARTIAL", async () => {
      for (const c of ["f-1", "f-2", "f-3"]) await mk(c);
      const real = new FileLedger(path);
      const semDone = { intent: (e: any) => real.intent(e), done: async () => { throw new Error("disco cheio"); }, abort: (e: any) => real.abort(e), head: () => real.head(), hashAt: (n: number) => real.hashAt(n) };
      const r = await run(semDone, {}, plan(2)); // lote de 2 linhas = 1 comentário por lote (cada um tem DM+resposta)
      expect(r.status).toBe("PARTIAL"); expect(r.abortReason).toMatch(/sem confirmação/);
      expect(r.counts.skipped.ledgerDoneFailed).toBe(1);
      const vivos = [await alive("f-1"), await alive("f-2"), await alive("f-3")];
      expect(vivos.filter((n) => n === 0)).toHaveLength(1); // só o primeiro lote foi executado; os demais NÃO
      expect(vivos.filter((n) => n === 2)).toHaveLength(2);
      expect(unresolvedIntents(real.read())).toHaveLength(1);
    });

    it("na próxima execução a intenção órfã é RESOLVIDA pelo estado do banco (grava `done` com ref) e a execução prossegue", async () => {
      for (const c of ["f-1", "f-2"]) await mk(c);
      const real = new FileLedger(path);
      const semDone = { intent: (e: any) => real.intent(e), done: async () => { throw new Error("x"); }, abort: (e: any) => real.abort(e), head: () => real.head(), hashAt: (n: number) => real.hashAt(n) };
      await run(semDone, {}, plan(2));
      const r = await run(real, {}, plan(2));
      expect(r.status).toBe("COMPLETED"); expect(r.counts.ledger?.recovered).toEqual({ confirmed: 1, aborted: 0, ambiguous: 0 });
      expect(unresolvedIntents(real.read())).toHaveLength(0);
      expect(await alive("f-1") + await alive("f-2")).toBe(0);
      const dones = real.read().filter((l) => l.phase === "done"); expect(dones.every((l) => l.ref !== undefined)).toBe(true);
    });

    it("restauração SEM recuperação prévia: o comentário confirmado mas sem `done` é tratado como plano (protegido, não reexcluído) e a verificação o lista", async () => {
      await mk("f-1");
      const real = new FileLedger(path);
      const semDone = { intent: (e: any) => real.intent(e), done: async () => { throw new Error("x"); }, abort: (e: any) => real.abort(e), head: () => real.head(), hashAt: (n: number) => real.hashAt(n) };
      await run(semDone, {});
      await prisma.idempotencyTombstone.deleteMany({}); await mk("f-1"); // "restauração" para o estado anterior
      const rep = await reconcileFromLedger(prisma, real);
      expect(rep.plannedOnlyProtected).toBe(1);
      expect(await alive("f-1")).toBe(2); // limite conhecido: o dado ressuscitado fica (é seguro: tombstone impede envio); a próxima retenção o reexclui
      expect(await tomb("f-1")).not.toBeNull();
      expect((await verifyReconciliation(prisma, real)).plannedOnly).toEqual(["f-1"]);
    });

    it("recuperação ambígua (tombstone E registros presentes) não grava nada e o executor RECUSA executar", async () => {
      await mk("f-x");
      await prisma.idempotencyTombstone.create({ data: { commentId: "f-x", expiresAt: new Date(Date.now() + 86400_000) } });
      const ledger = new FileLedger(path);
      await ledger.intent({ runId: "r", ttlSeconds: TTL, items: [{ commentId: "f-x", event: false, records: true }] });
      const rec = await resolvePendingIntents(prisma, ledger, true);
      expect(rec).toEqual({ unresolved: 1, confirmed: 0, aborted: 0, ambiguous: 1 });
      expect(ledger.read()).toHaveLength(1);
      await prisma.retentionRun.create({ data: { mode: "EXECUTE", status: "COMPLETED", counts: { ledgerHead: await ledger.head() } as any } });
      const r = await run(ledger);
      expect(r.status).toBe("ABORTED"); expect(r.abortReason).toMatch(/ambíguo/);
      expect(await alive("f-x")).toBe(2);
    });

    it("intenção cujos itens parte foram excluídos e parte ficou ocupada: `done` só com os itens realmente excluídos", async () => {
      await mk("f-ok"); await mk("f-nao");
      await prisma.idempotencyTombstone.create({ data: { commentId: "f-ok", expiresAt: new Date(Date.now() + 86400_000) } });
      await prisma.messageDelivery.deleteMany({ where: { commentId: "f-ok" } }); await prisma.publicReply.deleteMany({ where: { commentId: "f-ok" } });
      const ledger = new FileLedger(path);
      await ledger.intent({ runId: "r", ttlSeconds: TTL, items: [{ commentId: "f-ok", event: false, records: true }, { commentId: "f-nao", event: false, records: true }] });
      const rec = await resolvePendingIntents(prisma, ledger, true);
      expect(rec.confirmed).toBe(1);
      const done = ledger.read().find((l) => l.phase === "done")!;
      expect(done.items.map((i) => i.commentId)).toEqual(["f-ok"]); expect(done.ref).toBe(1);
    });
  });

  describe("3. processo encerrado durante a gravação/fsync (linha truncada no fim)", () => {
    const base = async () => { const l = new FileLedger(path); await l.intent({ runId: "r1", ttlSeconds: TTL, items: [{ commentId: "t-1", event: false, records: true }] }); await l.done({ runId: "r1", ttlSeconds: TTL, items: [{ commentId: "t-1", event: false, records: true }], ref: 1 }); return l; };

    it("truncar a última linha em QUALQUER byte: a leitura ignora o resto, o head é o da linha anterior e a próxima gravação o remove", async () => {
      const l = await base(); const last = readFileSync(path, "utf8").split("\n").filter(Boolean);
      const full = last[1]; const prefix = last[0] + "\n";
      for (let n = 1; n < full.length; n++) {
        writeFileSync(path, prefix + full.slice(0, n)); // sem "\n": gravação interrompida
        const ins = l.inspect();
        expect(ins.lines).toHaveLength(1); expect(ins.tornTailBytes).toBe(n);
        expect((await l.head())?.seq).toBe(1);
      }
      writeFileSync(path, prefix + full.slice(0, 40));
      await l.intent({ runId: "r2", ttlSeconds: TTL, items: [{ commentId: "t-2", event: false, records: true }] });
      const depois = l.inspect(); expect(depois.lines.map((x) => x.seq)).toEqual([1, 2]); expect(depois.tornTailBytes).toBe(0);
      expect(readFileSync(path, "utf8").endsWith("\n")).toBe(true);
    });

    it("linha íntegra a que só faltou o \\n final é aceita e a próxima gravação completa o arquivo", async () => {
      const l = await base(); const txt = readFileSync(path, "utf8"); writeFileSync(path, txt.slice(0, -1));
      expect(l.read()).toHaveLength(2);
      await l.abort({ runId: "r3", ttlSeconds: TTL, items: [], ref: 99 });
      expect(l.read().map((x) => x.seq)).toEqual([1, 2, 3]);
    });

    it("linha COMPLETA (com \\n) que não confere continua sendo adulteração, e a reconciliação recusa e mantém o bloqueio", async () => {
      await base(); const lines = readFileSync(path, "utf8").split("\n").filter(Boolean);
      writeFileSync(path, lines[0].replace('"r1"', '"rX"') + "\n" + lines[1] + "\n");
      expect(() => new FileLedger(path).read()).toThrow(/adulterado/);
      const out = await reconcileAndRelease(prisma, new FileLedger(path));
      expect(out.released).toBe(false); expect(out.verify.chainError).toMatch(/adulterado/);
    });

    it("lixo no MEIO do arquivo (não só no fim) é adulteração, não escrita interrompida", async () => {
      await base(); const lines = readFileSync(path, "utf8").split("\n").filter(Boolean);
      writeFileSync(path, lines[0] + "\n{lixo\n" + lines[1] + "\n");
      expect(() => new FileLedger(path).read()).toThrow(/adulterado/);
    });

    it("o executor roda normalmente com um resto truncado no fim (o resto é descartado, o head não muda)", async () => {
      await mk("t-ok"); const l = new FileLedger(path);
      appendFileSync(path, '{"seq":1,"at":"2026-11-0'); // gravação interrompida, arquivo antes vazio
      const r = await run(l);
      expect(r.status).toBe("COMPLETED"); expect(await alive("t-ok")).toBe(0);
      expect(l.inspect().tornTailBytes).toBe(0); expect(l.read()[0].seq).toBe(1);
    });
  });

  describe("4. ledger indisponível durante a execução", () => {
    it("indisponível ANTES do lote (intent falha): nenhuma exclusão, lote contado como bloqueado", async () => {
      await mk("u-1");
      const r = await run({ intent: async () => { throw new Error("armazenamento fora"); }, done: async () => {}, abort: async () => {}, head: async () => null });
      expect(r.counts.skipped.ledgerBlocked).toBe(1); expect(await alive("u-1")).toBe(2); expect(await tomb("u-1")).toBeNull();
    });
    it("ilegível NO INÍCIO (head falha): a execução é abortada antes de qualquer lote", async () => {
      await mk("u-2");
      const r = await run({ intent: async () => 1, done: async () => {}, abort: async () => {}, head: async () => { throw new Error("EIO"); } });
      expect(r.status).toBe("ABORTED"); expect(r.abortReason).toMatch(/ilegível/); expect(await alive("u-2")).toBe(2);
    });
  });

  describe("5. divergência entre o head do ledger e o RetentionRun", () => {
    const seed = async () => { await mk("d-1"); const l = new FileLedger(path); const r = await run(l); expect(r.status).toBe("COMPLETED"); return l; };
    it("execução normal grava o head (seq e hash) no RetentionRun e o gate fica `ok`", async () => {
      const l = await seed(); const g = await checkLedgerGate(prisma, l);
      expect(g.ok).toBe(true); expect(g.ok && g.known?.seq).toBe((await l.head())!.seq); expect(g.ok && g.known?.hash).toBe((await l.head())!.hash);
    });
    it("ledger À FRENTE do banco (restauração): recusa e manda reconciliar", async () => {
      const l = await seed(); await l.abort({ runId: "x", ttlSeconds: TTL, items: [], ref: 1 });
      const g = await checkLedgerGate(prisma, l); expect(g.ok).toBe(false); expect(!g.ok && g.status).toBe("ledger_ahead");
    });
    it("ledger ATRÁS do banco (truncado abaixo do último head conhecido): recusa", async () => {
      const l = await seed(); const lines = readFileSync(path, "utf8").split("\n").filter(Boolean); writeFileSync(path, lines.slice(0, 1).join("\n") + "\n");
      const g = await checkLedgerGate(prisma, new FileLedger(path)); expect(!g.ok && g.status).toBe("ledger_behind");
      expect((await run(new FileLedger(path))).status).toBe("ABORTED");
      void l;
    });
    it("ledger SUBSTITUÍDO por outro com o mesmo seq mas conteúdo diferente (fork): recusa", async () => {
      await seed(); rmSync(path); const outro = new FileLedger(path);
      await outro.intent({ runId: "outro", ttlSeconds: TTL, items: [{ commentId: "z", event: false, records: true }] });
      await outro.done({ runId: "outro", ttlSeconds: TTL, items: [{ commentId: "z", event: false, records: true }], ref: 1 });
      const g = await checkLedgerGate(prisma, outro); expect(!g.ok && g.status).toBe("ledger_fork");
    });
    it("ledger APAGADO: recusa (o banco sabe que ele existia)", async () => {
      await seed(); rmSync(path);
      const g = await checkLedgerGate(prisma, new FileLedger(path)); expect(!g.ok && g.status).toBe("ledger_lost");
    });
    it("bloqueio pós-restauração ligado: o executor não executa", async () => {
      await mk("d-2"); await setRestoreHold(prisma, true);
      const r = await run(new FileLedger(path)); expect(r.status).toBe("ABORTED"); expect(r.abortReason).toMatch(/bloqueio/); expect(await alive("d-2")).toBe(2);
    });
    it("o DRY-RUN apenas INFORMA o estado do ledger e das intenções órfãs, sem gravar nada", async () => {
      const l = await seed(); await l.intent({ runId: "orf", ttlSeconds: TTL, items: [{ commentId: "q", event: false, records: true }] });
      const antes = await l.head();
      const r = await runRetention({ prisma, now: () => new Date(), ledger: l }, { ok: true, mode: "dry-run", batchSize: 10, maxRows: 100 });
      expect(r.counts.ledger).toEqual({ gate: "ledger_ahead", unresolvedIntents: 1 });
      expect(await l.head()).toEqual(antes); // nada gravado no ledger
    });
    it("depois de reconciliar, o gate volta a `ok` e o executor volta a funcionar", async () => {
      const l = await seed(); await l.abort({ runId: "x", ttlSeconds: TTL, items: [], ref: 1 });
      expect((await checkLedgerGate(prisma, l)).ok).toBe(false);
      const out = await reconcileAndRelease(prisma, l); expect(out.released).toBe(true);
      expect((await checkLedgerGate(prisma, l)).ok).toBe(true);
      await mk("d-3"); expect((await run(l)).status).toBe("COMPLETED");
    });
  });

  describe("6. repetição da reconciliação após interrupção", () => {
    const seedMany = async () => {
      for (const c of ["g-1", "g-2", "g-3", "g-4"]) await mk(c);
      const l = new FileLedger(path); await run(l);
      const backup = { dm: await prisma.messageDelivery.findMany(), pub: await prisma.publicReply.findMany() };
      return { l, backup };
    };
    it("interrompida no meio, a reconciliação deixa o bloqueio LIGADO; repetida, termina OK e o resultado é o mesmo de uma execução sem interrupção", async () => {
      for (const c of ["g-1", "g-2", "g-3", "g-4"]) await mk(c);
      const backup = { dm: await prisma.messageDelivery.findMany(), pub: await prisma.publicReply.findMany() };
      const l = new FileLedger(path); await run(l);
      await prisma.messageDelivery.deleteMany({}); await prisma.publicReply.deleteMany({}); await prisma.idempotencyTombstone.deleteMany({}); await prisma.retentionRun.deleteMany({}); // "restauração" do backup
      await prisma.messageDelivery.createMany({ data: backup.dm as any }); await prisma.publicReply.createMany({ data: backup.pub as any });
      await setRestoreHold(prisma, true);
      await expect(reconcileFromLedger(prisma, l, new Date(), { afterComment: (n) => { if (n === 2) throw new Error("processo morreu"); } })).rejects.toThrow(/morreu/);
      expect((await verifyReconciliation(prisma, l)).ok).toBe(false); // metade feita: a verificação NÃO aprova
      expect((await prisma.retentionLease.findUnique({ where: { id: "restore-hold" } }))?.owner).toBeTruthy(); // bloqueio continua ligado
      const out = await reconcileAndRelease(prisma, l);
      expect(out.released).toBe(true); expect(out.verify.ok).toBe(true);
      for (const c of ["g-1", "g-2", "g-3", "g-4"]) { expect(await alive(c)).toBe(0); expect(await tomb(c)).not.toBeNull(); }
      const mais = await reconcileFromLedger(prisma, l); expect(mais.rowsReDeleted).toEqual({ events: 0, deliveries: 0, replies: 0 }); // 3ª vez: nada muda
    });
    it("duas reconciliações CONCORRENTES terminam consistentes (idempotência sob concorrência)", async () => {
      const { l, backup } = await seedMany();
      await prisma.messageDelivery.deleteMany({}); await prisma.publicReply.deleteMany({}); await prisma.idempotencyTombstone.deleteMany({}); await prisma.retentionRun.deleteMany({});
      await prisma.messageDelivery.createMany({ data: backup.dm as any }); await prisma.publicReply.createMany({ data: backup.pub as any });
      const [a, b] = await Promise.all([reconcileAndRelease(prisma, l), reconcileAndRelease(prisma, l)]);
      expect(a.verify.ok && b.verify.ok).toBe(true);
      expect((await verifyReconciliation(prisma, l)).ok).toBe(true);
    });
    it("falha na VERIFICAÇÃO mantém o bloqueio ligado (fail-closed) e não grava o marcador de head", async () => {
      const { l } = await seedMany();
      await prisma.idempotencyTombstone.deleteMany({}); await prisma.retentionRun.deleteMany({});
      const spy: any = new Proxy(prisma, { get: (t: any, k) => k === "idempotencyTombstone" ? new Proxy(t.idempotencyTombstone, { get: (m: any, kk) => kk === "findUnique" ? async () => null : m[kk].bind(m) }) : (typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
      const out = await reconcileAndRelease(spy, l);
      expect(out.released).toBe(false);
      expect((await prisma.retentionLease.findUnique({ where: { id: "restore-hold" } }))?.owner).toBeTruthy();
      expect(await prisma.retentionRun.count({ where: { counts: { path: ["kind"], equals: "reconcile" } } })).toBe(0);
    });
  });

  it("o ledger nunca guarda texto, autor, token nem payload, mesmo com as novas fases", async () => {
    await mk("s-1"); const l = new FileLedger(path); await run(l, { prisma: failingBatches() });
    const raw = readFileSync(path, "utf8");
    expect(raw).not.toMatch(/LINK|username|"text"|payload|token|EAA/i);
    expect(existsSync(path)).toBe(true);
    for (const line of l.read()) expect(Object.keys(line).filter((k) => !["transitions", "ref"].includes(k)).sort()).toEqual(["at", "hash", "items", "phase", "prev", "runId", "seq", "ttlSeconds"]);
  });
});
