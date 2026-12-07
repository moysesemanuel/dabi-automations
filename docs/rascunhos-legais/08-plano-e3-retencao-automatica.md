# Plano da E3 — retenção automática de dados (PROPOSTA; nada implementado)

Rascunho para revisão. **A E3 não foi iniciada. Nenhuma limpeza foi executada, nenhum job de retenção existe e a primeira execução real dependerá de autorização específica.**
Legenda: **[VERIFICADO]** lido no código, no pacote instalado ou em documentação oficial nesta sessão; **[NÃO CONFIRMADO]** depende de teste ou fonte não lida; **[DECISÃO]** precisa de você.

## 0. Ponto de partida

Prazos preliminares já decididos (produto, não exigência universal da LGPD): `AutomationEvent` 30 d; `MessageDelivery`/`PublicReply` 90 d; `AuditLog` 180 d; jobs concluídos 24 h; com falha 7 d; convites encerrados 7 d; tombstones 180 d. `HELD` expira em 30 d; `PENDING` presa avalia em 15 min; `UNKNOWN` > 90 d tem o registro operacional encerrado com tombstone.
Já existe (E1/E2): `CANCELED`, `IdempotencyTombstone` (vazia), `DeletionRequest`, índices de varredura, funções puras `classifyDeliveryExpiry`/`canPurgeEvent` (sem nenhum chamador), leitura de tombstone no webhook e no worker, estado derivado do envio, `COMMENT_JOB_FORMAT`, retenção de registros de job **desabilitada por padrão**.
Fora da E3: exclusão de conta/organização/usuário, callback da Meta e registro externo de exclusões (E4/E5).

## 1. Reentrega de webhooks da Meta (pesquisa oficial, lida em 09/11/2026)

| Pergunta | O que a documentação diz |
|---|---|
| Reentrega | Falha ⇒ a Meta tenta de novo **imediatamente** e depois várias vezes, com **frequência decrescente, por até 36 horas**. "Respostas não confirmadas são descartadas após 36 horas." Intervalos e número de tentativas: **não informados** |
| Escopo | Seção geral de webhooks; a página do Instagram repete o texto. **Nada específico para o campo `comments`** |
| Garantia | "Pelo menos uma vez" **não é nomeado**, mas a reentrega implica repetição. **Duplicatas são possíveis**; o servidor deve tratar a deduplicação |
| Ordem | **Não informada** |
| ID de deduplicação / chave de idempotência | **Não informado** |
| Resposta exigida | `200` para toda notificação; "prontamente". **Tempo-limite não informado.** Desativação do webhook por falhas repetidas: **não informada** |
| Atraso / lote | O campo `time` é quando a Meta **enviou**, não quando o evento ocorreu. Notificações podem ser agregadas em lotes de **até 1000**, sem garantia de lote |
| Replay / histórico | **Não existe**: "não será possível consultar dados históricos de notificações". Recuperar via a aresta de comentários da Graph API: **não afirmado** nessas páginas |
| Modo de desenvolvimento | Só chegam notificações iniciadas no painel ou por quem tem papel no app; o app precisa estar **Live** para usuários do app |

**Implicações, sem tratar a janela de 36 h como definição do prazo de idempotência:**
1. 36 h é o **piso** da proteção para a Meta, e o evento (30 d) já o excede com folga.
2. A Meta **não é a única fonte de duplicata**. Há também: nossas retentativas e a recuperação de job travado (BullMQ), a retomada de `HELD` (quando ligada), reprocessamento manual futuro, o botão "Testar" da Meta (ID fixo), restauração de backup e falhas do túnel (a mesma notificação chega duas vezes).
3. O limite de 36 h vale para a **Meta**. Para o **nosso** processamento, a proteção precisa cobrir a janela em que um registro nosso pode reaparecer, que é independente da Meta.
4. **Não está provado** que 180 dias de tombstone sejam o prazo certo; é uma escolha operacional, revisável. **Não se promete idempotência indefinida.** Revisar depois da primeira medição real (seção 12).

## 2. Ciclo de vida por categoria

### 2.1 Ordem obrigatória de uma execução
1. Transições de estado preso (`PENDING`/`HELD`) → `CANCELED`/`UNKNOWN`.
2. **Eventos** (30 d), gravando o tombstone na mesma transação.
3. Entregas e respostas públicas terminais (90 d), com tombstone.
4. Tombstones expirados.
5. Convites encerrados (7 d) e `AuditLog` (180 d).
6. Limpeza de jobs no Redis.
7. Registro da execução.
Eventos **antes** das entregas, sempre: a unicidade de `commentId` na entrega é a barreira contra DM duplicada quando o evento some.

### 2.2 Eventos (`AutomationEvent`)
- Seleção: `receivedAt < now() − 30 d`, **sem** exigir organização (eventos sem organização entram; o `commentId` vem de `providerEventKey = comment:<id>`, que sobrevive mesmo sem payload utilizável).
- **Só apaga** se `canPurgeEvent`: nenhuma entrega `PENDING` ou `HELD` do mesmo comentário. A rotina primeiro resolve o estado (2.4), depois apaga; na dúvida, **não apaga** e conta como "adiado".
- Eventos `RECEIVED` com razão `needs_review.*`: **[DECISÃO]** apagar aos 30 d como os demais (com contagem agregada no relatório) ou reter até alguém analisar.
- Tombstone `upsert` na **mesma transação** do `DELETE`; falha em qualquer parte ⇒ nada é apagado.

### 2.3 Entregas e respostas públicas (`MessageDelivery`, `PublicReply`)
| Estado | Regra | Observação |
|---|---|---|
| `SENT`, `FAILED`, `CANCELED` | purge após 90 d de `updatedAt`, com tombstone | `CANCELED` conta 90 d a partir do cancelamento |
| `UNKNOWN` | purge após 90 d, com tombstone, **nunca** `CANCELED` | "sem confirmação" ≠ "não enviada"; o texto do painel não muda |
| `HELD` | após 30 d de `createdAt` → `CANCELED` (a Meta comprovadamente não foi chamada, `attempts = 0`); depois segue a regra de `CANCELED` | `HELD` com `attempts ≥ 1` é anômala → `UNKNOWN` |
| `PENDING`, `attempts = 0` | > 15 min sem progresso → `CANCELED` | nunca reivindicada |
| `PENDING`, `attempts ≥ 1` | > 15 min sem progresso → `UNKNOWN` | pode ter chamado a Meta |
Transições por **compare-and-set** no `UPDATE` (`WHERE status = … AND attempts = …`), como o worker já faz: se uma execução em voo mudar o estado, a retenção não sobrescreve.

### 2.4 Tombstones (`IdempotencyTombstone`)
- `commentId` único, `expiresAt`. A cada purge de evento **ou** entrega: `INSERT … ON CONFLICT (commentId) DO UPDATE SET expiresAt = GREATEST(existente, now() + 180 d)`. Proteção = **180 d depois do último registro desaparecer**.
- Consultados no recebimento do webhook (não recria o evento) e antes do claim no worker (não envia). **Já existe** (E2).
- Expirados são apagados no passo 4. **Depois de expirar, o mesmo comentário seria tratado como novo.**
- Contêm só o ID do comentário (dado pseudonimizado) e entram no inventário e na política de privacidade.

### 2.5 Eventos sem organização
Entram nas mesmas regras de data. Nunca aparecem no painel de cliente; o relatório da execução os conta à parte, e `ops:events --kind no_org` permite conferir **antes** (dry-run) e **depois**.

### 2.6 Convites e auditoria
- `Invitation`: `expiresAt`/`acceptedAt`/`revokedAt` + 7 d.
- `AuditLog`: 180 d. Linhas antigas com e-mail em texto (anteriores ao HMAC) saem nesta limpeza por data; **nenhuma varredura de reescrita**.
- A própria retenção é auditada: ação `retention.run` (sem usuário) com **contagens**, nunca IDs de comentário.

### 2.7 Redis / BullMQ
- **A remoção por idade do BullMQ é preguiçosa** [VERIFICADO no pacote instalado e em teste]: só ocorre quando outro job termina. Por isso a garantia de prazo vem de uma limpeza **explícita** da E3: `queue.clean(grace, limit, "completed" | "failed")` [VERIFICADO: assinatura `clean(grace, limit, type) → ids`], que **nunca** toca `wait`, `active`, `delayed` nem `prioritized`.
- Dry-run: lista (`getJobs`) os elegíveis por `finishedOn`, sem remover.
- `limit` por execução; `grace` = 24 h (concluídos) e 7 d (falhos). A opção `removeOnComplete`/`removeOnFail` do worker continua **desabilitada**; a limpeza explícita é o único mecanismo.
- **Os 10 jobs hoje no Redis de desenvolvimento** (8 antigos + 2 sintéticos) serão elegíveis a partir de 24 h após `finishedOn`. A primeira execução real, mesmo só de filas, **depende de autorização específica** e lista antes os IDs.
- Chaves de OAuth e do limitador têm TTL próprio; não entram.

## 3. Mecanismo

- Tarefa recorrente no worker, em fila própria (`maintenance`) via `upsertJobScheduler`, para não misturar com `comment-events`.
- **Uma execução por vez:** trava no Redis (`SET NX PX`) **e** `pg_try_advisory_lock` no banco; se não obtiver, termina sem fazer nada.
- **Pausa instantânea:** chave `retention:pause` no Redis checada a cada lote (sem reiniciar); além de `RETENTION_JOB_ENABLED`.
- Nova tabela aditiva `RetentionRun` (`id`, `mode`, `startedAt`, `finishedAt`, `status`, `counts Json`, `error`), **sem dado pessoal**; retenção **[DECISÃO]** 12 meses.
- Nenhuma execução enquanto a retomada de `HELD` estiver ligada **[DECISÃO]**: evitar corrida entre retomar e cancelar.

## 4. DRY_RUN, lotes, transações

### 4.1 Flags (todas desligadas/seguras por padrão)
`RETENTION_JOB_ENABLED=false`; `RETENTION_MODE=dry-run` (padrão) | `execute`; `RETENTION_BATCH_SIZE` (ex.: 200); `RETENTION_MAX_ROWS_PER_RUN` e limites por categoria, **sem valor padrão**: `execute` sem eles é erro; `RETENTION_EXECUTE_CONFIRM=<data>`: **[DECISÃO]** exigir a data de hoje para executar, de modo que nenhuma execução real aconteça sem uma confirmação recente e explícita enquanto as primeiras execuções forem acompanhadas.

### 4.2 DRY_RUN
- **Mesmo caminho de código** da execução real: o seletor devolve os IDs; o executor só os apaga em `execute`. Assim o relatório do dry-run é o que a execução faria.
- Relatório sem dado pessoal: contagem por categoria e por estado, datas do mais antigo e do mais novo, amostra de **IDs internos**, quantos itens seriam **adiados** e por quê (entrega processável, travado por trava), e quantos eventos sem organização.
- Conferência: o relatório deve bater com uma consulta SQL manual independente.

### 4.3 Lote
Para cada categoria, em laço até o teto: (1) selecionar IDs do lote por data indexada (`ORDER BY id LIMIT n`); (2) **uma transação por lote**: `SET LOCAL lock_timeout`/`statement_timeout`; (3) travar com `FOR UPDATE SKIP LOCKED`; (4) **reavaliar o predicado dentro do `DELETE`** (`WHERE id IN (…) AND <condição de idade e de estado>`), de modo que uma linha que mudou de estado entre a seleção e a exclusão **não** é apagada; (5) gravar tombstones (mesma transação); (6) comparar `rowCount` com o esperado; (7) *commit*; (8) pausa curta e checagem da trava de pausa.
**Interrupção:** erro inesperado, estado imprevisto ou taxa de adiamento acima de um limite ⇒ **para a execução**, registra `PARTIAL`/`FAILED`, **sem laço de repetição**.

### 4.4 Rollback
A exclusão é **irreversível**; o rollback é **prevenção**:
1. Backup consistente e **restauração validada** antes da primeira execução real.
2. Dry-run revisado e conferido por SQL.
3. Primeira execução com teto baixo (ex.: 100 linhas por categoria), depois aumento gradual.
4. Pausa instantânea (`retention:pause`).
5. Cada lote é atômico: falha ⇒ *rollback* do lote.
6. Recuperação: restaurar do backup e **repetir** a retenção (idempotente). Ver 6.

## 5. Idempotência durante e depois da retenção

| Situação | Resultado esperado |
|---|---|
| Webhook repetido com o evento ainda existente | Deduplicado por `providerEventKey` |
| Evento apagado, entrega ainda existe | Evento recriado; a reserva de entrega falha na unicidade; nada enviado |
| Evento e entrega apagados, tombstone válido | O webhook não recria o evento (ingest) e, se um job chegar, o worker descarta (`dropped`) |
| Tombstone expirado | Tratado como novo: **sem proteção; limite documentado** |
| Purge no meio de uma execução em voo (A enviando) | O `DELETE` reavalia o estado: entrega `PENDING` com `attempts ≥ 1` **não** é terminal ⇒ não é apagada |
| Restauração de backup | Ver seção 6 |
Teste obrigatório: "purge concorrente com execução em voo" (seção 9).

## 6. Backups e auditoria

- A aplicação **não** apaga backups. Dado apagado permanece nos backups até a rotação; a rotação **[A DEFINIR com a infraestrutura]**. A política de privacidade já diz isso e **não** promete exclusão imediata.
- **Restauração:** o banco restaurado pode (a) trazer de volta eventos/entregas já purgados; (b) **não** ter os tombstones gravados depois do backup. Procedimento: após restaurar, **nada processa sozinho** (envios desligados por padrão no runbook), rodar `dry-run` da retenção e conferir; só então reativar. Para exclusões (E4), reaplicar a partir do registro externo.
- Auditoria: `RetentionRun` + `AuditLog retention.run` (contagens). Registro externo de **exclusões** (D6) é da E4; para retenção, uma cópia **opcional** das contagens agregadas **[DECISÃO]**.
- Logs: formato estruturado (`retention run=<id> categoria=<c> contados=<n> apagados=<n> adiados=<n>`), sem IDs de comentário nem dados pessoais.

## 7. Critérios para habilitar em produção
1. E1 e E2 em produção e estáveis; CI verde com boot-check, integração obrigatória e build.
2. Flags padrão seguras confirmadas (`RETENTION_JOB_ENABLED=false`, `dry-run`).
3. Dry-run rodando por **N dias** **[DECISÃO]** em ambiente com dados reais, com relatórios revisados e iguais à consulta manual.
4. Backup consistente e restauração validada, com o procedimento da seção 6 ensaiado.
5. Tetos e pausa instantânea testados; alerta para falha, `PARTIAL` e picos anormais de linhas apagadas.
6. Política de privacidade com a tabela de retenção **publicada só depois** que a rotina existir e estiver verificada.
7. Prazo do tombstone revisado com a medição da seção 12.
8. Autorização específica para a primeira execução real e para cada aumento de teto.

## 8. Divisão em etapas (commits pequenos, aceite e rollback)

| Etapa | Escopo | Aceite | Rollback |
|---|---|---|---|
| E3.1 | Migração aditiva `RetentionRun`; seletores **puros** (eventos, entregas, convites, auditoria, tombstones) sobre as funções de E2 | Testes de seleção com relógio simulado e matriz de estados; **nenhum acesso a dados** | `git revert`; tabela sem uso |
| E3.2 | Executor de lote: transação, `SKIP LOCKED`, predicado reavaliado, tombstone na mesma transação, teto | Integração em Postgres real: atomicidade, injeção de falha com *rollback*, corrida com mudança de estado, tombstone+delete | `git revert` |
| E3.3 | Modo `dry-run` + relatório + `RetentionRun`; **sem execução** possível | Relatório = SQL manual; nenhuma linha muda | flag desligada |
| E3.4 | Limpeza de jobs no BullMQ (`clean`) com dry-run por `getJobs` | Redis real isolado: só `completed`/`failed`; nunca `wait/active/delayed`; `grace` e `limit` respeitados | flag desligada |
| E3.5 | Agendador (`upsertJobScheduler`), trava dupla, pausa instantânea, flags e confirmação de execução | Duas instâncias ⇒ uma execução; pausa interrompe no próximo lote; `execute` sem teto ⇒ erro | desligar a flag |
| E3.6 | Testes ponta a ponta + ensaio de restauração + revisão de segurança + documentação | Checklist da seção 7 sem itens críticos abertos | n/a |
| (autorização) | **Primeira execução real**: teto baixo, backup validado, acompanhamento | Relatório pós-execução igual ao dry-run; nenhuma duplicidade em teste de repetição | restaurar do backup |
Ordem: **E3.1 → E3.2 → E3.3 → E3.4 → E3.5 → E3.6**. Em todas: flags de envio e retomada desligadas, nenhuma execução real, um commit por funcionalidade, push só com autorização.

## 9. Testes
**Unitários:** seleção por categoria e estado com relógio simulado (limites estritos); `HELD`/`PENDING`/`UNKNOWN`/terminais; evento com entrega processável **não** é selecionado; ordem das categorias; validação das flags.
**Integração (Postgres real):** lote atômico (tombstone e `DELETE` juntos; falha injetada ⇒ nada some); predicado reavaliado (linha muda de estado entre seleção e exclusão ⇒ não apagada); `SKIP LOCKED` com duas execuções; tetos e interrupção; eventos sem organização; `dry-run` = `execute` na seleção; **purge concorrente com execução em voo (A enviando)**; webhook repetido depois do purge (tombstone válido, expirado); idempotência da própria retenção (rodar duas vezes seguidas).
**Redis (real e isolado):** `clean` só em `completed`/`failed`, respeitando `grace` e `limit`; `wait`/`active`/`delayed` intactos; dry-run não remove; **os jobs de desenvolvimento nunca são tocados pelos testes**.
**Ponta a ponta local, sem Meta:** webhook sintético → worker → purge → reentrega do mesmo webhook → sem DM duplicada (fetch bloqueado e registrado).
**Restauração:** ensaio documentado com `pg_dump`/`pg_restore` em banco descartável.
**CI:** Postgres e Redis reais, integração obrigatória.

## 10. Itens que o plano herda como pendência
- Nota do evento: resolvida na E2 (estado derivado).
- Visibilidade de `needs_review` e `dropped`: painel + `ops:events` (E2).
- A garantia "sem registro de entrega" (redação prudente) **perde força depois da retenção** (entregas somem aos 90 d); a descrição já é conservadora e o evento `needs_review` (≤ 30 d) é sempre mais novo que a entrega que o acompanharia. Manter essa ordem.

## 11. Decisões que dependem de você
1. `needs_review` com mais de 30 d: apagar com o resto ou reter até análise?
2. Exigir `RETENTION_EXECUTE_CONFIRM=<data de hoje>` nas primeiras execuções reais?
3. Proibir execução enquanto a retomada de `HELD` estiver ligada?
4. Retenção de `RetentionRun` (proposta: 12 meses) e cópia agregada das contagens para o registro externo.
5. Número de dias de dry-run exigido antes de produção e os tetos iniciais.
6. Manter 180 dias de tombstone ou revisá-los depois da medição (seção 12).
7. Autorização específica, no futuro, para a limpeza dos 10 jobs atuais do Redis de desenvolvimento.

## 12. O que ainda não se sabe (para não afirmar)
- Se a Meta reenvia **comentários do Instagram** de forma diferente da regra geral de 36 h: não está documentado.
- Quantos duplicados reais chegam e com que atraso: **medir** em ambiente com webhooks reais (túnel estável) antes de decidir o prazo do tombstone. Instrumentar a contagem de eventos duplicados (`evento duplicado ignorado por deduplicação`) e o intervalo entre cópias.
- Se a aresta de comentários da Graph API serve de recuperação para eventos perdidos após 36 h: **não afirmado** na documentação lida.
