# E3 — Migração `20261109163124_retention_run_and_lease`: SQL integral e plano de aplicação

> **Não foi aplicada ao `dabi`.** O banco `dabi` continua com **15 migrações aplicadas (última: `20261109140416_event_ig_account_id`), 0 falhas, sem as tabelas `RetentionRun` e `RetentionLease`** (verificado por consulta somente-leitura). Aqui está o conteúdo exato, o ensaio feito em uma **cópia descartável do `dabi`** e o procedimento que proponho seguir, para você autorizar.

## 1. Identificação

- Arquivo: `packages/database/prisma/migrations/20261109163124_retention_run_and_lease/migration.sql` (já no `main`, commit `61d3b80`).
- SHA-256 do arquivo: `f93d251d4e3bd5112afdf47de0234a7a8918d181d157d2411253e4b41cea833d` (conferir antes de aplicar).
- É a **16ª** migração. As 15 anteriores: `init`, `credential_login_mode`, `reply_format`, `public_reply`, `invitations`, `held_status`, `held_backfill`, `connection_onboarding`, `webhook_subscription`, `credential_status`, `delivery_canceled_status`, `deletion_state_columns`, `tombstone_and_deletion_request`, `retention_indexes`, `event_ig_account_id`.

## 2. SQL integral

```sql
-- CreateEnum
CREATE TYPE "RetentionMode" AS ENUM ('DRY_RUN', 'EXECUTE');

-- CreateEnum
CREATE TYPE "RetentionRunStatus" AS ENUM ('RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'ABORTED');

-- CreateTable
CREATE TABLE "RetentionRun" (
    "id" TEXT NOT NULL,
    "mode" "RetentionMode" NOT NULL,
    "status" "RetentionRunStatus" NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "leaseEpoch" INTEGER,
    "limits" JSONB,
    "counts" JSONB,
    "error" TEXT,

    CONSTRAINT "RetentionRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetentionLease" (
    "id" TEXT NOT NULL,
    "owner" TEXT,
    "epoch" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetentionLease_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RetentionRun_startedAt_idx" ON "RetentionRun"("startedAt");

-- CreateIndex
CREATE INDEX "RetentionRun_status_startedAt_idx" ON "RetentionRun"("status", "startedAt");
```

## 3. O que cria

| Objeto | Tipo | Observação |
|---|---|---|
| `RetentionMode` (`DRY_RUN`, `EXECUTE`) | enum novo | — |
| `RetentionRunStatus` (`RUNNING`, `COMPLETED`, `PARTIAL`, `FAILED`, `ABORTED`) | enum novo | — |
| `RetentionRun` | tabela nova | histórico administrativo das execuções (contagens agregadas, sem dado pessoal; retenção de 12 meses) |
| `RetentionLease` | tabela nova | trava com fencing (uma linha `retention` quando houver execução) e a linha `restore-hold` (criada só numa restauração) |
| `RetentionRun_startedAt_idx`, `RetentionRun_status_startedAt_idx` | índices novos | — |
| chaves primárias | `RetentionRun_pkey`, `RetentionLease_pkey` | — |

## 4. Ausência de operações destrutivas

- O arquivo tem **somente** `CREATE TYPE`, `CREATE TABLE` e `CREATE INDEX`. Verificado por busca: **0** ocorrências de `DROP`, `DELETE`, `TRUNCATE` e `ALTER`.
- Não toca em nenhuma tabela existente (nem coluna, nem índice, nem constraint, nem dado), não cria chave estrangeira para tabelas existentes e não faz `UPDATE`/`INSERT`.
- Criar tabelas novas não bloqueia leituras nem escritas nas tabelas atuais.

## 5. Ensaio realizado (cópia descartável do `dabi`)

Feito com `pg_dump` somente-leitura do `dabi` restaurado num banco temporário `e3_rehearsal` (já removido):

| Verificação | Antes | Depois |
|---|---|---|
| Linhas `MessageDelivery` / `PublicReply` / `AutomationEvent` / `IdempotencyTombstone` / `AuditLog` / `Organization` | 9 / 2 / 20 / 0 / 68 / 1 | 9 / 2 / 20 / 0 / 68 / 1 |
| Migrações aplicadas | 15 | 16, **0 falhas** |
| Impressão digital do schema existente (colunas, tipos, nulidade, defaults, fora as tabelas novas) | `de2e59dd9aead69d641b121aa24c81b5` | `de2e59dd9aead69d641b121aa24c81b5` (**idêntica**) |
| Tabelas criadas | — | `RetentionLease`, `RetentionRun` (com os 2 enums e os índices acima) |
| `prisma migrate diff` (banco migrado × `schema.prisma`) | — | **sem diferenças** |
| Linhas em `RetentionLease` | — | 0 |

Também validada do zero em bancos descartáveis em cada arquivo de teste e no CI (16 migrações).

## 6. Compatibilidade com as 15 migrações atuais

- É estritamente **posterior** e independente: não referencia nada criado por elas.
- **Compatível para frente e para trás em tempo de execução:** o código atualmente em execução (API e worker de dev, anteriores à E3) **não referencia** as tabelas novas; portanto aplicar a migração **não altera** o comportamento deles.
- A API (código da E2/E3) só usa `IdempotencyTombstone`, já existente.

## 7. Necessidades de inicialização do worker

- O **worker com o código da E3** consulta `RetentionLease` no claim e no handler. Sem a migração, **todo job falharia**. Por isso:
  1. **Aplicar a migração ANTES de reiniciar o worker.** O worker de dev em execução usa o código antigo em memória e **não será reiniciado** antes da migração (confirmado nas suas instruções).
  2. Novo: o worker agora tem **verificação de inicialização** (`apps/worker/src/schema-guard.ts`, 3 testes em banco descartável). Se faltar `IdempotencyTombstone`, `RetentionLease`, `RetentionRun` ou `AutomationEvent.igAccountId`, ele **recusa subir** com mensagem clara ("aplique as migrações ANTES de iniciar o worker") e só começa a consumir jobs depois da verificação (`autorun: false` → `run()`).
- Nenhuma variável de ambiente nova é necessária. Não há agendador. A retenção **não roda sozinha**: só existe como função chamada com plano autorizado (DRY_RUN por padrão).
- `COMMENT_JOB_FORMAT=minimal` e as três flags de envio/retomada permanecem como estão.

## 8. Procedimento proposto (NÃO executado; aguarda sua autorização)

1. **Pré-condições:** `migrate status` no `dabi` mostra exatamente 1 pendente (a E3); flags desligadas; nenhum job em processamento relevante.
2. **Backup pré-E3** (`pg_dump -Fc`, permissão 600), **validado** com `pg_restore --list` e com restauração em banco descartável; os backups E1/E2 permanecem intactos.
3. **Instantâneo** de contagens e da impressão digital do schema existente.
4. **Conferir** o SHA-256 do arquivo da migração.
5. `prisma migrate deploy` contra o `dabi` (aplica somente a E3).
6. **Verificações:** 16 migrações / 0 falhas; as 2 tabelas e 2 índices existem; contagens e impressão digital do schema existente **idênticas** ao instantâneo; `RetentionLease` vazia; `RetentionRun` vazia.
7. **Só então** reiniciar o worker (com o código da E3), conferindo no log que a verificação de inicialização passou e que as flags continuam desligadas.
8. Reprodução do cenário mínimo com os eventos sintéticos já existentes (0 chamadas à Meta).
9. **Reversão, se preciso:** como as tabelas são novas e vazias, basta o worker voltar ao código anterior; o caminho oficial de restauração é o backup do passo 2 (procedimento validado nas etapas E1/E2). Não proponho `DROP` manual.

## 9. O que continua fora do escopo desta autorização

Agendador, execução real de qualquer exclusão, limpeza dos dez jobs antigos, apagar backups, E4.
