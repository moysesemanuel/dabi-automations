// Verificação de inicialização do worker, em bancos PostgreSQL DESCARTÁVEIS.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { REQUIRED, missingInfra, createDisposableDatabase } from "./test-infra";
import { assertSchemaReady, missingSchema } from "./schema-guard";

const missing = missingInfra({ pg: true });
if (REQUIRED && missing) describe("infraestrutura obrigatória (schema-guard)", () => { it(`precisa de ${missing}`, () => { throw new Error(`faltam ${missing}`); }); });

describe.skipIf(Boolean(missing))("schema-guard: o worker não sobe sem as migrações exigidas", () => {
  let db: Awaited<ReturnType<typeof createDisposableDatabase>>; let prisma: PrismaClient;
  beforeAll(async () => { db = await createDisposableDatabase("e3guard"); prisma = new PrismaClient({ datasourceUrl: db.url }); }, 120_000);
  afterAll(async () => { await prisma?.$disconnect(); await db?.drop(); });

  it("com todas as migrações aplicadas, passa", async () => { expect(await missingSchema(prisma)).toEqual([]); await expect(assertSchemaReady(prisma)).resolves.toBeUndefined(); });

  it("sem a migração da E3 (tabela RetentionLease ausente), recusa com mensagem clara e lista o que falta", async () => {
    await prisma.$executeRawUnsafe(`ALTER TABLE "RetentionLease" RENAME TO "RetentionLease_off"`); // só neste banco descartável
    try {
      expect(await missingSchema(prisma)).toEqual(["RetentionLease"]);
      await expect(assertSchemaReady(prisma)).rejects.toThrow(/faltam: RetentionLease\).*ANTES de iniciar o worker/);
    } finally { await prisma.$executeRawUnsafe(`ALTER TABLE "RetentionLease_off" RENAME TO "RetentionLease"`); }
  });

  it("sem a coluna da E2 (AutomationEvent.igAccountId), também recusa", async () => {
    await prisma.$executeRawUnsafe(`ALTER TABLE "AutomationEvent" RENAME COLUMN "igAccountId" TO "igAccountId_off"`);
    try { expect(await missingSchema(prisma)).toEqual(["AutomationEvent.igAccountId"]); }
    finally { await prisma.$executeRawUnsafe(`ALTER TABLE "AutomationEvent" RENAME COLUMN "igAccountId_off" TO "igAccountId"`); }
  });
});
