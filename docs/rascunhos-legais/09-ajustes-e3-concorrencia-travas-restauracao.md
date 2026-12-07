# Ajustes da E3: concorrência, travas, restauração (para revisão antes de qualquer agendador)

Rascunho para revisão. **Nenhum agendador existe. Nenhuma exclusão foi executada em desenvolvimento ou produção. A migração `retention_run_and_lease` NÃO foi aplicada ao banco `dabi`.**
Tudo abaixo foi implementado e testado só em bancos PostgreSQL e Redis descartáveis. Legenda: **[TESTADO]** tem teste determinístico; **[ENSAIADO]** foi exercitado numa cópia dos dados reais; **[DECISÃO]** depende de você; **[LIMITE]** é uma limitação conhecida.

## 1. Concorrência entre webhook, worker e retenção

### 1.1 O que estava insuficiente
Criar o tombstone na mesma transação do `DELETE` é necessário, mas **a verificação do tombstone antes da reserva é uma verificação-depois-ação (TOCTOU)**: o worker lê "sem tombstone", a retenção confirma a exclusão e o tombstone logo em seguida, e o worker reserva e envia. Isso foi **reproduzido** e agora é impedido.

### 1.2 A barreira (o claim atômico) [TESTADO]
O claim é a última instrução antes de qualquer chamada à Meta, para a DM e para a resposta pública. Passou a ser **um único `UPDATE`** que só grava `attempts = 1` se a reserva ainda é `PENDING` com `attempts = 0` **e não existe tombstone válido para o comentário** (e não há bloqueio pós-restauração).
Por que é suficiente: uma reserva nova só consegue nascer **depois** que a exclusão da antiga foi confirmada (a unicidade de `commentId` espera a transação que apaga a linha antiga), e o tombstone vai **na mesma transação** dessa exclusão. Quando o claim roda (sempre depois da criação da reserva), o tombstone já é visível.
Claim recusado por tombstone: a reserva vira `CANCELED` (a Meta comprovadamente não foi chamada), por *compare-and-set*; recusado pelo bloqueio pós-restauração: vira `HELD`, retomável depois.

### 1.3 Camadas (defesa em profundidade)
| Camada | Papel |
|---|---|
| Ingestão: tombstone antes de criar o evento | Não cria evento à toa |
| **Ingestão: re-checagem depois de criar o evento** | Evento recém-criado vira `IGNORED dropped.tombstone`, sem job |
| Worker: verificação no início do job | Descarta (`dropped`) sem ler da Meta |
| **Claim atômico** | **Barreira real**: sem ela, as camadas acima não bastam |

### 1.4 O cenário dos 5 passos [TESTADO, determinístico, com barreiras]
1) tombstone ausente na verificação → 2–3) retenção exclui e cria o tombstone → 4) ingestão conclui → 5) worker processa. Resultado: **nenhuma reserva nova, nenhuma chamada de envio**, evento `IGNORED dropped.tombstone`. Variantes testadas: worker que já passou da verificação e a retenção confirma antes do claim (DM **e** resposta pública); ingestão com e sem re-checagem; as **duas modalidades** juntas; só o evento purgado; `UNKNOWN` antigo; tombstone expirado (limite); `GREATEST` (nunca encurta); atomicidade com falha injetada.
**Verificado por mutação:** sem a barreira do claim os dois cenários de corrida falham (um envio acontece); sem a re-checagem da ingestão, a ingestão falha.

## 2. Elegibilidade conjunta (evento, DM, resposta pública, tombstone)

- A unidade é o **comentário**. `planUnit` avalia tudo junto [TESTADO: matriz e invariantes sobre todas as combinações].
- **Uma fase por rodada:** primeiro resolve estados (`PENDING`/`HELD` → `CANCELED`/`UNKNOWN`) e encerra `needs_review`; só **numa rodada posterior** exclui.
- **Exclusão dos registros leva as DUAS modalidades**, só quando **ambas** são terminais e **ambas** têm mais de 90 dias. Uma modalidade nunca sai sozinha (um tombstone por comentário cobre as duas).
- **Evento antigo com entrega `PENDING`/`HELD` é adiado.** Evento ainda `RECEIVED` adia a exclusão das entregas.
- **Processos ainda ativos:** dentro de cada lote o executor trava as linhas do comentário (`FOR UPDATE SKIP LOCKED`), **reavalia o estado sobre as linhas travadas** e só age se o plano continua o mesmo. Linha ocupada por outra execução é adiada (não espera). Estado que mudou entre a seleção e a execução (execução em voo, evento novo) ⇒ não apaga [TESTADO].
- **`UNKNOWN` nunca vira `CANCELED` nem "não enviada"** [TESTADO: invariante sobre todas as combinações]. Só tem o registro operacional encerrado depois de 90 dias, com tombstone.

## 3. Travas de execução

### 3.1 Desenho adotado
**Arrendamento (lease) numa linha do PostgreSQL, com fencing**, no lugar de "Redis + trava de sessão do Postgres":
- **Relógio único:** tudo usa `NOW()` do banco.
- **Aquisição** só se a trava está livre ou expirada; cada aquisição **incrementa o epoch** (token de fencing).
- **Renovação** só pelo dono atual, com o mesmo epoch, **e ainda válida**; expirada não renova (quem perdeu aborta). *Heartbeat* a cada ⅓ do TTL.
- **Liberação** verifica posse e epoch: nunca solta a trava de quem a tomou depois.
- **Cada lote confere posse e validade DENTRO da própria transação** (`SELECT … FOR SHARE`, primeira instrução). Enquanto o lote roda, ninguém consegue tomar a trava (a tomada **espera** o lote terminar); um lote que começa sem trava válida aborta sem alterar nada.
- **Validade padrão** 60 s; renovação a cada ~20 s; configurável.

### 3.2 Respostas às suas perguntas
| Pergunta | Resposta |
|---|---|
| Validade e renovação da trava Redis | **Não há trava Redis para a correção.** Uma trava Redis com TTL não garante nada se o worker pausa e o TTL expira no meio de um lote. O Redis só serve, se quiser, para a **pausa instantânea** (chave `retention:pause`), que é um interruptor, não uma trava |
| Verificação de posse antes de liberar | Sim: `UPDATE … WHERE owner = ? AND epoch = ?` [TESTADO] |
| Trava expira durante um lote | O lote **confirma com segurança**, porque a tomada espera o `FOR SHARE`; o próximo lote já não passa no fencing e a execução aborta (`PARTIAL`/`ABORTED`) [TESTADO] |
| Conexão dedicada para advisory lock | **Não usa trava de sessão** (`pg_advisory_lock`): não precisa de conexão dedicada nem sofre com o pool |
| Queda do worker / perda de conexão | A trava **só expira**; outra instância assume depois; o lote em andamento é desfeito pela transação [TESTADO] |

### 3.3 Testes [TESTADO]
8 instâncias disputando ao mesmo tempo (exatamente 1 vence); duas execuções simultâneas do executor (uma conclui, a outra é `ABORTED` sem alterar nada e nada é apagado duas vezes); trava tomada por outra instância; expiração (dono antigo não renova, não passa no fencing e não libera a trava alheia); validade que expira **no meio do lote** (a tomada fica bloqueada até o fim do lote); trava perdida **entre** lotes (o já confirmado permanece, o próximo aborta); queda no meio do lote (transação desfeita); heartbeat; pausa instantânea.
**Verificado por mutação:** lote sem fencing, execução sem reavaliar o estado, linhas sem trava e dry-run que escreve são detectados.

## 4. Restauração e idempotência

### 4.1 Por que o dry-run não basta
O dry-run **nunca cria tombstone**. Depois de restaurar um backup antigo, faltam os tombstones criados depois dele e os registros apagados **reaparecem**. [TESTADO e ENSAIADO: em 17 comentários de uma cópia dos dados reais, 17 tombstones faltando e 17 registros ressuscitados, com o dry-run concluindo "ok".]

### 4.2 Fonte durável independente: registro de tombstones (ledger)
- Arquivo JSON por linha, **append-only com `fsync`**, com **número de sequência e cadeia de hashes**. Cada exclusão grava a **intenção antes** da transação e a **confirmação depois**. **Transições de estado** também são registradas.
- Conteúdo: só IDs de comentário (pseudonimizados), flags do que foi excluído, TTL, data e ID da execução; **sem texto, autor, token nem payload** [TESTADO].
- O **head** (seq + hash) vai para `RetentionRun`; o executor **recusa executar** se o ledger está à frente do banco (restauração não reconciliada) [TESTADO].
- Falha do ledger **bloqueia só as exclusões** (não as transições) [TESTADO].
- **[DECISÃO]** O armazenamento definitivo é externo, só-anexar, imutável (WORM), criptografado e com retenção própria (a janela mínima é o TTL do tombstone, 180 dias, mais margem). Este arquivo é a implementação de desenvolvimento e teste.
- **[DECISÃO]** O ledger guarda o ID do comentário em claro (identificador pseudonimizado). Alternativa que recomendo avaliar: armazenar um **HMAC** do ID (chave própria) tanto no ledger quanto no tombstone, o que tira até esse identificador do registro externo; exige alterar a tabela de tombstones (hoje vazia).

### 4.3 Procedimento (runbook) [TESTADO e ENSAIADO]
0. **Antes de subir qualquer serviço**, ligar o **bloqueio pós-restauração** (`restore-hold`). Ele vale no **handler** (nenhum processamento, nem leitura na Meta) e no **claim atômico**.
1. `reconcileFromLedger`: para cada entrada ainda dentro da janela, recria/renova o tombstone com a **data original absoluta** (`GREATEST`, sem depender de relógio), **reexclui** o que reapareceu e **reaplica as transições** (uma `HELD` cancelada não volta a ser processável).
2. `verifyReconciliation`: toda entrada da janela tem tombstone válido; nenhum registro ressuscitado; nenhuma transição não reaplicada.
3. **Só se a verificação passar** o bloqueio é desligado. Qualquer falha (inclusive adulteração do ledger) **mantém o bloqueio** (fail-closed).
4. Idempotente: repetir não altera nada.

### 4.4 Ensaio com dados reais (cópia descartável do `dabi`; `pg_dump`/`pg_restore` reais)
Cópia → dry-run (impressão digital idêntica) → backup T0 → retenção real (4 rodadas) → **restauração do backup T0** → verificação **antes** (17 faltando, 17 ressuscitados) → executor recusa → bloqueio ligado → reconciliação → verificação **ok** → bloqueio liberado → estado **idêntico ao pós-retenção** (mesmos 17 tombstones, 3 entregas `CANCELED`). O `dabi` só foi lido; os bancos descartáveis foram removidos.
O ensaio achou **duas falhas reais** (corrigidas): (1) o ledger só guardava exclusões e a restauração ressuscitava `HELD` canceladas; (2) TTL relativo comparado com data absoluta gerava falso "faltando".

### 4.5 Limites [LIMITE]
- **Truncamento do final** do ledger não quebra a cadeia (só remoção no meio quebra). Detectá-lo exige **âncora externa** do head (por exemplo, o armazenamento WORM ou um registro assinado). Documentado em teste.
- Uma restauração que também perdesse o ledger não pode ser reconciliada: por isso o ledger precisa ser **independente do banco** e do mesmo backup.
- Entradas fora da janela do tombstone (expiradas) não são reaplicadas [TESTADO].

## 5. needs_review (política adotada)
Até **30 dias** de análise (depois, apenas marcado como atrasado no relatório); até **90 dias** de retenção total; **encerramento explícito** (`dropped.review_expired`) antes da exclusão, em rodada separada; nunca indefinido [TESTADO]. Exceções legais e pedidos legítimos de exclusão seguem fluxo próprio (E4).

## 6. DRY_RUN e execução real
- **DRY_RUN é o padrão e não altera dado operacional** [TESTADO: impressão digital de **todas** as tabelas idêntica]: sem exclusão, sem mudança de estado, sem tombstone, sem trava, sem auditoria, sem remoção de job. **Único efeito administrativo:** uma linha em `RetentionRun` (modo, limites, contagens agregadas; sem dado pessoal; retenção de 12 meses).
- O relatório do dry-run é **o que a execução faria** (mesma seleção e mesmo planejamento) [TESTADO].
- **Execução real exige, ao mesmo tempo:** habilitação explícita; confirmação `ambiente|banco|data UTC|teto`; teto de lote **≤ 10** e de execução **≤ 100** (limites no código; aumentar exige autorização específica e mudança revisada); **retomada de `HELD` desligada**; **7 dias consecutivos de dry-run** [TESTADO].
- Lote inicial de no máximo 10 registros; teto por execução; uma transação por lote [TESTADO].

## 7. Redis e BullMQ [TESTADO em Redis descartável]
- `cleanQueue`: só jobs **concluídos ou com falha**, por **`finishedOn`** (critério do `clean` do BullMQ, confirmado por teste), da **fila esperada**; nunca `wait`, `active`, `delayed`, `prioritized` nem `paused` (contadores idênticos antes e depois); prazo mínimo 1 h; limite 1–100; dry-run lista exatamente o que seria removido.
- A fila real só é aceita com `allowRealQueue` explícito (os testes nunca usam). **Sem `FLUSHALL`/`FLUSHDB`/`obliterate`.**
- Os **10 jobs do Redis de desenvolvimento permanecem intactos** (verificado antes e depois de cada teste).

## 8. Implantação (atenção)
O claim e o handler do worker passaram a consultar `RetentionLease`. **Qualquer worker com este código exige a migração da E3 já aplicada no banco dele.** No `dabi` ela **não** foi aplicada; o worker de desenvolvimento roda o código anterior na memória e **não deve ser reiniciado** antes da migração autorizada. A API não depende da nova tabela.

## 9. Decisões que ainda dependem de você
1. Armazenamento definitivo do ledger (e a âncora externa do head).
2. ID do comentário em claro ou HMAC no ledger e no tombstone.
3. Autorização para aplicar a migração da E3 ao `dabi`.
4. Depois da sua revisão: agendador (`upsertJobScheduler`), pausa instantânea no Redis e as variáveis de ambiente da retenção.
5. Primeira execução real somente com autorização específica (backup validado, teto baixo, acompanhamento).
