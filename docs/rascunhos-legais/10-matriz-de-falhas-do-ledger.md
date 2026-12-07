# E3 — Matriz de falhas e recuperação do ledger (registro durável)

> Rascunho de revisão. Nada aqui foi aplicado ao banco `dabi`; tudo foi testado em bancos descartáveis (PostgreSQL por arquivo de teste) e Redis lógico 15 vazio. Código em `apps/worker/src/retention/{ledger,ledger-gate,restore,executor}.ts`; testes em `ledger-failures.integration.spec.ts` e `restore.integration.spec.ts`.

## 1. O que mudou no desenho

| Antes | Agora |
|---|---|
| Duas fases: `intent` e `done`. Uma `intent` sem `done` era tratada como `done` na restauração (**reexcluía** dados). | Três fases: `intent` (plano), `done` (confirmado, com `ref` → seq da intent e só os itens realmente excluídos), `abort` (transação revertida). |
| Falha ao gravar o `done` era engolida. | Conta em `skipped.ledgerDoneFailed`, interrompe as demais exclusões e a execução termina **PARTIAL** com erro explícito. |
| Escrita truncada no fim (queda no fsync) fazia a leitura inteira falhar como "adulterado". | O resto sem `\n` é ignorado e removido antes da próxima gravação; linha completa que não confere continua sendo adulteração. |
| Gate só comparava "ledger à frente do banco". | Gate também recusa ledger atrás, bifurcado (hash divergente), apagado, ilegível ou com bloqueio pós-restauração ligado. |
| Reconciliação concluída não deixava rastro do head. | Grava um `RetentionRun` marcador (`counts.kind="reconcile"`, `ledgerHead`) **antes** de liberar o bloqueio. |

**Regra central:** só `done` autoriza excluir ou reaplicar estado. Uma `intent` sem `done`/`abort` é *planejada*: nunca exclui, nunca reaplica transição; no máximo cria um **tombstone protetor** (impede reprocessamento; não apaga nada).

## 2. Matriz

| # | Cenário | Ledger | PostgreSQL | Detecção | Comportamento | Teste |
|---|---|---|---|---|---|---|
| 1a | Intenção gravada, transação **revertida** | `intent`, `abort(ref)` | nada mudou | executor captura a falha | grava `abort`; run `FAILED`; restauração ignora o lote | `1. … abort referenciando a intenção` |
| 1b | Idem, e o **`abort` também se perde** | `intent` órfã | nada mudou | `unresolvedIntents` | restauração: só tombstone protetor, **0 exclusões**; verify lista `plannedOnly` | `1. … NÃO RESOLVIDA` |
| 1c | Intenção isolada com transição de estado | `intent` + `transitions` | HELD intacta | — | transição **não** é reaplicada | `1. … NUNCA reaplica transição` |
| 2a | Commit **confirmado**, `done` não gravado (disco/serviço) | `intent` órfã | tombstone + linhas apagadas | `ledgerDoneFailed` | run `PARTIAL`; demais lotes **não** executam | `2. … NÃO silencia` |
| 2b | Mesmo caso, **próxima execução** | `intent` órfã | idem | `resolvePendingIntents` (sob a trava) | tombstone válido + partes ausentes ⇒ grava `done(ref)` só com os itens realmente excluídos; execução prossegue | `2. … RESOLVIDA pelo estado do banco` |
| 2c | Mesmo caso, mas **restauração antes da recuperação** | `intent` órfã | backup antigo: linhas voltam | verify | tratada como plano: tombstone protetor, **linhas ressuscitadas ficam** (seguro: o tombstone bloqueia envio) e a próxima retenção as reexclui. **Limite conhecido.** | `2. … SEM recuperação prévia` |
| 2d | Estado ambíguo (tombstone **e** linhas presentes) | `intent` órfã | inconsistente | `resolvePendingIntents` | não grava nada; executor `ABORTED` ("ambíguo") | `2. … ambígua` |
| 2e | Lote misto (parte excluída, parte ocupada) | `intent` órfã | parcial | por item | `done` só com os excluídos | `2. … parte excluídos` |
| 3 | Processo morre **durante o fsync** | linha final truncada (sem `\n`) | — | `inspect()` | ignora o resto; head = linha anterior; próxima gravação remove o resto. Testado em **todos** os offsets da última linha | `3. truncar … QUALQUER byte` |
| 3b | Linha íntegra a que faltou só `\n` | ok | — | `inspect()` | aceita; completa o `\n` | `3. … só faltou o \n` |
| 3c | Linha **completa** alterada / lixo no **meio** | cadeia quebrada | — | `read()` | lança "adulterado"; reconciliação recusa e **mantém o bloqueio** | `3. … adulteração` |
| 4a | Ledger **indisponível antes do lote** | `intent` falha | intacto | `ledgerBlocked` | nenhuma exclusão; outras fases seguem | `4. … ANTES do lote` |
| 4b | Ledger **ilegível no início** | `head()` falha | intacto | gate `ledger_unreadable` | `ABORTED` antes de qualquer lote | `4. … ilegível NO INÍCIO` |
| 4c | Ledger indisponível **depois do commit** | — | commit feito | ver 2a/2b | idem | — |
| 5a | Ledger **à frente** do banco | seq > head do RetentionRun | restaurado | gate `ledger_ahead` | `ABORTED`; exige reconciliação | `5. … À FRENTE` |
| 5b | Ledger **atrás** (truncado abaixo do último head conhecido) | seq < head | — | gate `ledger_behind` | `ABORTED` | `5. … ATRÁS` |
| 5c | Ledger **substituído** (mesmo seq, hash diferente) | outro | — | gate `ledger_fork` | `ABORTED` | `5. … SUBSTITUÍDO` |
| 5d | Ledger **apagado** | ausente | conhece head | gate `ledger_lost` | `ABORTED` | `5. … APAGADO` |
| 5e | Bloqueio pós-restauração ligado | — | `restore-hold` | gate `restore_hold` | `ABORTED` | `5. … bloqueio ligado` |
| 5f | **Dry-run** diante de divergência | — | — | — | só informa `counts.ledger` (`gate`, `unresolvedIntents`); **não grava** no ledger | `5. … DRY-RUN apenas INFORMA` |
| 5g | Depois de reconciliar | marcador de head | — | gate `ok` | executor volta a funcionar | `5. … volta a funcionar` |
| 6a | Reconciliação **interrompida** no meio | — | metade refeita | verify `ok:false` | bloqueio **continua ligado**; repetir termina OK e o resultado é o mesmo; 3ª execução não muda nada | `6. … interrompida no meio` |
| 6b | Duas reconciliações **concorrentes** | — | — | — | ambas terminam consistentes | `6. … CONCORRENTES` |
| 6c | **Falha na verificação** | — | tombstones ausentes | verify | bloqueio ligado; **sem** marcador de head | `6. … fail-closed` |

## 3. Provas de que os testes detectam defeitos (mutação)

Cada defeito foi reintroduzido no código e a suíte (42 testes) precisou falhar; depois o código foi restaurado:

| Defeito reintroduzido | Testes que falharam |
|---|---|
| Intenção isolada volta a ser tratada como confirmada | 6 (inclui "NUNCA exclui") |
| Sem tolerância a escrita truncada | 3 (inclui o do fsync em todos os offsets) |
| Gate sem checar seq/hash | 3 (`ledger_behind`, `ledger_fork`) |
| Falha do `done` silenciada | 3 |
| Sem `abort` em transação revertida | 2 |

## 4. Limites que continuam

1. **Truncamento só depois do último head conhecido** continua indetectável sem âncora externa (agora detectamos truncar *abaixo* dele). A âncora está em `12-armazenamento-externo-do-ledger.md`.
2. O caso 2c (restauração antes da recuperação) deixa linhas ressuscitadas por um período curto; elas ficam protegidas por tombstone e são reexcluídas na próxima execução. Não há envio possível.
3. Transições de estado (HELD→CANCELED etc.) não têm `intent`: se o `done` delas se perder e houver restauração, a HELD volta como HELD até a próxima execução re-cancelar (regra por idade). A retomada de HELD está desligada e a limpeza é bloqueada se ela for ligada.
4. O arquivo local do ledger é só para desenvolvimento/testes; produção usa o armazenamento externo.
