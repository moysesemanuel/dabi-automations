/**
 * Verificação de inicialização: o worker usa tabelas/colunas criadas por migrações aditivas (E1, E2 e E3). Sem elas, TODO job falharia
 * em tempo de execução (o claim consulta IdempotencyTombstone e RetentionLease). Em vez disso, o worker se recusa a subir com uma mensagem clara
 * (ordem de implantação: aplicar a migração ANTES de iniciar o worker). Só LEITURA do catálogo; não altera nada.
 */
export const REQUIRED_SCHEMA: { table: string; column?: string }[] = [
  { table: "IdempotencyTombstone" },
  { table: "RetentionLease" },
  { table: "RetentionRun" },
  { table: "AutomationEvent", column: "igAccountId" },
];

export async function missingSchema(prisma: { $queryRawUnsafe: (q: string, ...a: any[]) => Promise<any> }): Promise<string[]> {
  const out: string[] = [];
  for (const r of REQUIRED_SCHEMA) {
    const rows: { n: number }[] = r.column
      ? await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`, r.table, r.column)
      : await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = $1`, r.table);
    if (!rows[0]?.n) out.push(r.column ? `${r.table}.${r.column}` : r.table);
  }
  return out;
}

export async function assertSchemaReady(prisma: Parameters<typeof missingSchema>[0]): Promise<void> {
  const m = await missingSchema(prisma);
  if (m.length) throw new Error(`banco sem as migrações exigidas por esta versão do worker (faltam: ${m.join(", ")}). Aplique as migrações ANTES de iniciar o worker.`);
}
