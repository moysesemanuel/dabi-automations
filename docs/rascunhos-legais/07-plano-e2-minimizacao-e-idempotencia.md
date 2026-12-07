# Plano detalhado da E2 — minimização de dados e proteção contra duplicidade (PROPOSTA)

Para revisão. **Nada da E2 foi implementado.** E1 concluída e validada (ver o relatório da E1).
Legenda: **[VERIFICADO]** lido no código, no Redis ou no pacote instalado nesta sessão; **[DECISÃO]** precisa de você; **[NÃO CONFIRMADO]** depende de teste.

## 0. Escopo da E2

1. Jobs do BullMQ só com IDs internos; o worker lê o resto do banco.
2. Transição segura entre o formato atual de job e o novo.
3. Preservar (e provar) a idempotência: nenhuma DM nem resposta duplicada.
4. Leitura de tombstones (sem gravá-los; a gravação é da E3).
5. Auditoria de login falho e chaves do limitador sem e-mail em texto nem SHA-256 simples.
6. Classificador central de erros da Meta.
7. Funções puras de expiração de `PENDING`/`HELD` (testadas; **não executadas**).
8. Testes com Redis real.

Fora da E2: apagar qualquer dado, rotina de retenção, desconexão/exclusão, callback, mudança de comportamento dos envios, mudança na Meta. Flags de envio e retomada ficam desligadas.

## 1. Achados que moldam o plano (todos [VERIFICADO])

| # | Achado | Consequência |
|---|---|---|
| F1 | O job atual leva `eventId, igAccountId, commentId, mediaId, text, fromId` | É o que a E2 minimiza |
| F2 | **O `returnvalue` do job concluído é a linha inteira do `AutomationEvent`** (`processCommentEvent` retorna o resultado de `setEvent`), com `payload.value.from.username` e `text`. Confirmado em um job real no Redis | **Minimizar só o `data` não basta.** O worker deve devolver um resultado mínimo (por exemplo, `{ outcome }`) |
| F3 | O BullMQ 6.7.1 faz a remoção por `age` **de forma preguiçosa**: "só remove quando outro job termina depois da expiração"; sem novos jobs, os antigos ficam | `removeOnComplete: { age }` **não garante** apagar em 24 h numa fila de pouco tráfego. A garantia vem de (a) jobs sem dado pessoal e (b) uma limpeza agendada (`queue.clean`), que entra na E3 |
| F4 | `removeOnComplete`/`removeOnFail` existem também nas opções do **Worker** (`KeepJobs { age, count }`) | Dá para configurar a retenção no worker, sem depender de todo produtor |
| F5 | A identificação da conta vem de `entry.id` do webhook, que **não está** no `payload` salvo (`payload = change`). O worker a recebe pelo job (`igAccountId`) | Sem `igAccountId` no job, o worker não sabe de que conta é o evento. É preciso persistir esse ID no evento (seção 3) |
| F6 | `resumePending` já reconstrói o job a partir do banco (evento + conta) | Há precedente para o carregador do worker |
| F7 | A reserva da entrega é `create` com `@@unique(commentId)` + claim atômico `PENDING, attempts 0 → 1`; erro após a chamada à Meta vira `UNKNOWN`; `HELD` sempre grava `attempts: 0` | A idempotência do **envio** já não depende do job. O que muda é só o formato |
| F8 | `attempts: 3` e `backoff` exponencial no `queue.add` | Mantidos. Só reexecuta quando o handler **lança**; antes do claim isso é seguro; depois do claim a reexecução vê `attempts ≥ 1` e vai a `UNKNOWN` sem chamar a Meta |
| F9 | O limitador de login usa **SHA-256 simples do e-mail** como parte da chave no Redis (`login-throttle.ts:86`) | Exatamente o que a decisão D3 proíbe. Entra na E2 |
| F10 | `auth.login_failed` grava `metadata.email` em texto (`auth.service.ts:39`) | Troca por HMAC (D3) |
| F11 | O CI não tem serviços Postgres nem Redis (`ci.yml`) | Testes de integração e de fila são pulados lá; rodam localmente |
| F12 | Jobs concluídos que já existem no Redis (8) guardam `text`, `fromId` e o `payload` completo | **Não serão tocados na E2.** Limpeza única só com sua autorização |

## 2. Contrato do job

### 2.1 Novo formato
`{ eventId: string }` e **mais nada**. `jobId = evt-<eventId>` (ID interno; sem ID de comentário). Opções mantidas: `attempts: 3`, `backoff` exponencial 2 s.
Em `@dabi/contracts`: `commentEventJobMinimalSchema`, o schema legado preservado, e `parseCommentEventJob(raw)` → `{ kind: "legacy" | "minimal", … }`, distinguindo pela ausência de `commentId`.

### 2.2 O que o worker devolve
`processCommentEvent` continua devolvendo o que devolve hoje **para os testes e para o chamador da retomada**, mas o **handler do Worker** descarta o valor e devolve só `{ outcome: "processed" | "ignored" | "dropped" | "held" | "failed" | "unknown" }`. Nenhum campo do evento sai do banco para o `returnvalue`. Vale também para os jobs de formato antigo, que passam a concluir sem `returnvalue` pesado (os antigos já concluídos não são alterados).

### 2.3 Erros sem dado pessoal
O worker normaliza o erro que sobe ao BullMQ (`failedReason`, `stacktrace`) para `classe + código`, sem mensagem livre, para que nada do evento acabe no Redis por exceção.

## 3. Identificar a conta sem pôr dado no job

**[DECISÃO]** onde guardar o `entry.id` do webhook:
- **(A, recomendada)** coluna nova e aditiva `AutomationEvent.igAccountId String?` (com índice se necessário), gravada pela API ao receber o webhook. Migração aditiva, igual às da E1; no banco de desenvolvimento exige a sua autorização, como na E1.
- (B) guardar dentro do `payload` (`payload._entryId`). Sem migração, mas mistura dado nosso com o payload bruto da Meta.

Compatibilidade: eventos antigos não têm a coluna. O formato novo só é gerado para eventos novos; para eventos antigos, o job legado ou `resumePending` (que usa `socialAccount` do evento) continuam valendo.

## 4. Transição entre formatos (sem janela insegura)

### 4.1 Ordem
1. Publicar o **worker** que aceita **os dois** formatos.
2. Publicar a **API** com `COMMENT_JOB_FORMAT=legacy` (padrão): nada muda para os jobs.
3. Virar `COMMENT_JOB_FORMAT=minimal` e reiniciar a API. Só a partir daí entram jobs novos.
O rollback mais seguro é **virar a flag de volta para `legacy`** (a API volta a enfileirar o formato antigo), sem reverter código. Só se a flag não for suficiente: esperar a fila zerar (`wait = active = delayed = 0`) e então reverter o worker. **Nunca reverter o worker com jobs `minimal` na fila**: eles não passariam no schema antigo e falhariam (o evento ficaria `RECEIVED`, ainda recuperável, mas é um incidente evitável).

### 4.2 Dois jobs para o mesmo comentário
Se um webhook for reentregue durante a troca, podem existir um job legado (`comment-<id>`) e um novo (`evt-<eventId>`) para o mesmo evento. É **seguro** porque a segunda execução bate na unicidade da entrega e no claim atômico e só devolve sem enviar. Isto será **provado por teste** (seção 7).

### 4.3 Carregador do worker (formato `minimal`)
| Situação | Resultado |
|---|---|
| Evento inexistente (apagado) | job conclui, `outcome: dropped`, **sem enviar e sem retry** |
| Evento com status diferente de `RECEIVED` | `dropped` (já tratado) |
| Tombstone do `commentId` existe | `dropped`, sem enviar |
| Banco indisponível **antes do claim** | o carregador lança erro **transitório**; o BullMQ repete (seguro, nada foi reservado) |
| Banco indisponível **depois** de chamar a Meta | não repete o envio (claim já feito): a reexecução vê `attempts ≥ 1` e grava `UNKNOWN` |
| `igAccountId` ausente no evento | `IGNORED`, "evento sem conta associada" |
| Conta desconhecida | `IGNORED`, como hoje |

O `commentId`, `text`, `mediaId` e `fromId` são reconstruídos do `payload` com a **mesma regra** de hoje (`value.comment_id ?? value.id`, `value.text`, `value.media.id`, `value.from.id`), para que o resultado seja idêntico ao do job completo (será testado por comparação).

Ponto de extensão para a E4: o carregador é o lugar onde a guarda de "organização em exclusão pendente" será adicionada em uma linha, sem mexer no resto.

## 5. Preservação da idempotência

### 5.1 Camadas (da mais externa à mais interna)
| Camada | Garante | Depois da E2 |
|---|---|---|
| 1. `AutomationEvent.providerEventKey` único | um evento por comentário | igual |
| 2. `jobId` no BullMQ | um job por evento enquanto o job existir | `evt-<eventId>` (antes `comment-<id>`) |
| 3. Tombstone (leitura) | comentário já apagado não reentra | **novo, só leitura**; ninguém grava ainda |
| 4. `MessageDelivery`/`PublicReply` `@@unique(commentId)` | uma reserva por comentário | igual |
| 5. Claim atômico `attempts 0 → 1` | uma só execução chama a Meta | igual |
| 6. Erro ambíguo → `UNKNOWN` | nunca reenviar às cegas | igual |

A E2 **não enfraquece** nenhuma camada. A única que muda de forma é a 2, e ela nunca foi a barreira final.

### 5.2 Limites (a documentar)
- O `jobId` só deduplica enquanto o job existe no Redis; depois da remoção, quem protege são as camadas 1, 4 e 5.
- Depois que a E3 apagar evento e entrega, só o tombstone (180 dias) protege. Isso é E3 e já está planejado.

## 6. Itens menores da E2

### 6.1 Auditoria e limitador de login (D3)
- `auth.login_failed`: gravar `metadata.emailHmac = "v1:" + HMAC-SHA256(AUDIT_HMAC_KEY, e-mail normalizado)`, sem o e-mail.
- Chaves do limitador no Redis: trocar o SHA-256 simples por HMAC com chave própria **[DECISÃO]**: reutilizar `AUDIT_HMAC_KEY` ou ter uma `THROTTLE_HMAC_KEY` separada (recomendo separada). Os contadores têm janela curta, então a troca só reinicia o limite uma vez.
- `AUDIT_HMAC_KEY`: opcional em desenvolvimento, **obrigatória em produção** (validada em `loadEnv`), distinta de `JWT_SECRET` e `TOKEN_ENCRYPTION_KEY`. **[DECISÃO]** sem a chave em desenvolvimento: gravar `emailHmac: null` e **nenhum** identificador (recomendado), com um aviso único no log. Linhas antigas com e-mail em texto não são alteradas.

### 6.2 Classificador central de erros da Meta
- Função pura em `@dabi/contracts` (sem dependências): `classifyMetaError({ http, code, subcode })` → `INVALID_CREDENTIAL | USER_ACTION | PERMISSION | RATE_LIMIT | TRANSIENT | UNKNOWN_OUTCOME | OTHER`, seguindo a tabela oficial já lida (190: 458, 460, 463, 467 → inválida; 459 e 464 → ação do usuário; 200–299 e 10 → permissão; 4 e 17 → limite; rede e 5xx → transitório).
- **Dois commits separados:** (1) só a função e os testes, **sem trocar nenhum ponto de uso**; (2) a troca dos pontos de uso (`isInvalidToken` no worker, `isInvalidTokenError` na API) com testes de paridade. **A troca muda o comportamento em um caso:** 190 com subcódigo 459 ou 464 deixaria de marcar `NEEDS_RECONNECT` e passaria a mostrar "ação necessária do usuário". **[DECISÃO]** aprovar essa troca na E2 ou deixá-la para depois.
- O erro ambíguo continua indo a `UNKNOWN` (sem retry).

### 6.3 Funções puras de expiração
`classifyStuckDelivery(row, now, limites)` devolve a ação (`none | cancel | markUnknown`) segundo a seção 4.2 do plano 06 (`PENDING` com `attempts = 0` e mais de 15 min → `cancel`; `PENDING` com `attempts ≥ 1` → `markUnknown`; `HELD` com mais de 30 dias → `cancel`). **Só funções e testes; nenhuma é chamada por rotina.**

## 7. Testes

### 7.1 Unitários (sem infraestrutura)
- Schemas e `parseCommentEventJob`: legado, mínimo, formatos inválidos, campos extras.
- Reconstrução do job a partir do evento: **igualdade** com o job completo para os formatos de payload conhecidos (`value.id` e `value.comment_id`; com e sem `from`).
- Carregador: cada linha da tabela 4.3.
- Handler do Worker: `returnvalue` nunca contém `payload`, `text`, `username`.
- Erro normalizado: sem mensagem livre.
- Classificador: tabela código/subcódigo, incluindo **200 sem subcódigo** (não é credencial inválida).
- Funções de expiração: limites exatos (um segundo antes e depois), com relógio simulado; **`PENDING` com `attempts ≥ 1` nunca vira `CANCELED`**.
- HMAC de auditoria: determinístico, prefixo de versão, e-mail normalizado (maiúsculas, espaços), chave diferente gera valor diferente; sem chave → sem identificador.

### 7.2 Integração com Postgres real (`dabi_test`)
- Evento sem entrega, com entrega `HELD`, `SENT`, `UNKNOWN`: o job `minimal` produz o mesmo resultado que o legado.
- Evento apagado entre o enfileiramento e a execução: `dropped`, **nenhuma chamada** ao `fetch` falso.
- Tombstone presente: nada é criado e nada é enviado.
- Falha do banco simulada **antes** do claim: erro transitório, sem chamada à Meta.

### 7.3 Redis real (porta 6390 do ambiente de desenvolvimento, filas e prefixos **exclusivos do teste**)
Regras de segurança do teste: nome de fila único por execução (`test-<run>`), `prefix` próprio, limpeza **só** dessas chaves (`obliterate` da fila de teste); **nunca** `FLUSHALL`, **nunca** o Redis nativo da 6379. O `fetch` é sempre falso: **nenhum teste fala com a Meta**.
1. **Produtor:** o job novo tem `data = { eventId }`; `jobId = evt-…`; `attempts = 3`.
2. **Deduplicação por `jobId`:** adicionar o mesmo evento duas vezes gera um só job.
3. **`returnvalue`:** após concluir, `returnvalue` não contém `payload`, `text` nem `username`.
4. **Formatos misturados:** um job legado e um novo para o **mesmo comentário** (em workers diferentes e no mesmo): **uma** chamada ao `fetch` falso no total.
5. **Concorrência:** dois workers consumindo o mesmo evento: **uma** chamada.
6. **Retry seguro antes do claim:** o carregador falha na 1ª tentativa e a 2ª conclui; a 1ª não chamou o `fetch`.
7. **Retry depois da chamada:** `fetch` falso responde 200 e a gravação final falha; o BullMQ repete; a repetição **não** chama o `fetch` de novo e grava `UNKNOWN`.
8. **Evento ausente:** o job conclui como `dropped`, sem retry, sem `fetch`.
9. **Retenção do BullMQ:** com `removeOnComplete`/`removeOnFail` configurados, verificar o **comportamento real** (que a remoção é preguiçosa) e documentá-lo; o teste **não** assume remoção pontual.
10. **Jobs com falha:** `failedReason` e `stacktrace` não contêm texto do comentário nem username.
11. **Compatibilidade:** um job legado já presente na fila é processado sem erro após a troca do worker.

### 7.4 Ponta a ponta local (sem Meta, flags desligadas)
Webhook sintético assinado (`SYNTHETIC-TEST-…`, como antes) com `COMMENT_JOB_FORMAT=minimal`: o evento fica `RECEIVED`, a entrega `HELD`, **nenhum envio**; inspeção do Redis mostra o job só com `eventId` e sem `payload` no `returnvalue`.

### 7.5 CI
Adicionar os serviços Postgres e Redis ao `ci.yml` para que a E2 rode lá **[DECISÃO]**: agora (alteração pequena e isolada em um commit próprio) ou na E6. Recomendo agora, porque a E2 depende de Redis e Postgres reais para ser comprovada.

## 8. Divisão em commits e critérios

| # | Commit | Aceite | Rollback |
|---|---|---|---|
| 2.1 | Contratos: schema mínimo, parser dos dois formatos, resultado mínimo do handler | testes unitários verdes; nada de comportamento muda | `git revert` |
| 2.2 | (se opção A) migração aditiva `AutomationEvent.igAccountId` | `migrate deploy` em banco vazio e em cópia: contagens e hash idênticos; **dev `dabi` só com sua autorização** | revert do código; coluna sem uso fica |
| 2.3 | Worker: carregador, aceita os dois formatos, leitura de tombstone, `returnvalue` mínimo, erro normalizado | testes 7.1 e 7.2; testes do formato legado **continuam verdes sem alteração** | `git revert` (worker aceitava os dois) |
| 2.4 | API: grava `igAccountId`, consulta tombstone, flag `COMMENT_JOB_FORMAT` (padrão `legacy`), `removeOnComplete/removeOnFail` | com `legacy`: comportamento **idêntico** ao atual (teste de regressão); com `minimal`: item 7.3 | flag volta a `legacy`; ou `git revert` |
| 2.5 | Testes de Redis real (7.3) e fim a fim (7.4) | todos verdes localmente; pulados sem `TEST_REDIS_URL` | `git revert` |
| 2.6 | HMAC na auditoria e no limitador | testes 7.1; login falho sem e-mail em texto; limitador funcionando | `git revert` |
| 2.7a | Classificador (só função e testes) | tabela completa testada | `git revert` |
| 2.7b | Troca dos pontos de uso do classificador | **só se você aprovar**; testes de paridade; mudança explícita para 459 e 464 | `git revert` |
| 2.8 | Funções puras de expiração | testes de limites; **nenhuma rotina as chama** | `git revert` |
| 2.9 | Serviços no CI (se aprovado agora) | CI verde com integração ativa | `git revert` |

Em todos: typecheck, testes e builds; um commit por funcionalidade; **push só com sua autorização**; flags de envio e retomada desligadas.

## 9. Riscos e como estão tratados

| Risco | Tratamento |
|---|---|
| Troca de formato com jobs em voo | worker aceita os dois; API só muda por flag; ordem fixa (4.1) |
| `returnvalue` e `failedReason` vazando dado | resultado mínimo e erro normalizado, com teste de Redis real |
| Remoção preguiçosa do BullMQ | payload mínimo agora; `queue.clean` agendado na E3 |
| Evento antigo sem `igAccountId` | só eventos novos usam o formato mínimo; antigos seguem pelo legado/retomada |
| Jobs concluídos antigos com dado pessoal (8) | fora da E2; limpeza única com autorização |
| Chave `AUDIT_HMAC_KEY` ausente em produção | `loadEnv` falha na inicialização |
| Teste de Redis tocar em dados de outro uso | fila/prefixo exclusivos, limpeza restrita, nunca a 6379 nativa |
| Janela de reentrega de webhooks da Meta para comentários do Instagram | **continua [NÃO CONFIRMADO]**; precisa ser confirmada **antes de ligar a retenção (E3)**, não bloqueia a E2 |

## 10. Decisões que preciso de você para começar
1. `igAccountId`: coluna nova (recomendado) ou dentro do `payload`.
2. Rollout por flag `COMMENT_JOB_FORMAT` (padrão `legacy`): confirmar.
3. `AUDIT_HMAC_KEY` ausente em desenvolvimento: gravar sem identificador (recomendado) ou outro comportamento; chave separada para o limitador (recomendado).
4. Trocar os pontos de uso do classificador na E2 (muda 190+459/464) ou só definir a função agora.
5. Serviços Postgres e Redis no CI agora (recomendado) ou na E6.
6. Confirmar que a limpeza única dos 8 jobs concluídos antigos fica fora da E2.

---

# Pendências registradas após a E2 (09/11/2026)

## P1. Nota do evento pode divergir do estado real da entrega (avaliar ANTES da E3)
Na corrida entre duas execuções do mesmo comentário, a execução que chega depois pode, por instantes, gravar `UNKNOWN` na entrega
(compare-and-set) e uma nota no evento ("entrega UNKNOWN: processo interrompido…"). Se a execução em voo terminar `SENT` depois, a
**entrega** fica correta, mas a **nota do evento** (`AutomationEvent.error`) pode ficar desatualizada. Não foi testado. Opções a avaliar:
(a) atualizar a nota de forma condicional (só se o evento ainda estiver `RECEIVED` e o estado da entrega ainda for o observado);
(b) **derivar a nota do estado real da entrega** na hora de exibir, em vez de gravá-la (recomendado: elimina a possibilidade de divergir).

## P2. Enquanto `COMMENT_JOB_FORMAT=legacy`, jobs novos ainda carregam dado pessoal no `data`
Texto do comentário e ID do autor continuam no `data` dos jobs novos no formato legado. A E2 já tirou o dado pessoal do `returnvalue`,
do `failedReason` e do `stacktrace`; a exposição do `data` só se resolve ativando o formato `minimal`. Os 8 jobs concluídos antigos
(com texto, autor e payload no Redis) permanecem intactos até autorização específica.

## P3. O que falta para avaliar a ativação do formato `minimal` (nada abaixo foi feito)
1. Autorização explícita e janela combinada.
2. Worker e API já no mesmo código (feito) e fila vazia no momento da virada (`wait = active = delayed = 0`).
3. Confirmar, com comentário real ou webhook sintético assinado e envios desligados, que o evento novo recebe `igAccountId`, que o job tem só
   `{ eventId }`, e que a entrega termina `HELD` sem chamada à Meta.
4. Decidir a P1.
5. Definir como `needs_review` e `dropped` ficam visíveis (hoje só aparecem no log do worker e na nota do evento) e quem trata um `needs_review`.
6. Critérios de rollback: virar a flag para `legacy` e reiniciar a API; jobs `minimal` remanescentes continuam processáveis pelo worker atual.
7. Comparar por um período curto: eventos `RECEIVED` parados, `needs_review`, `dropped` inesperados, falhas do worker.

## P3.1 Incidente da migração (registro)
Ao reiniciar a API após a migração, ela não subiu: `UnknownDependenciesException` no `WebhooksService` (erro da E2, parâmetro `opts` sem
provedor). Ficou fora do ar por cerca de 1 minuto no ambiente de desenvolvimento. Corrigido (`@Optional()`) e protegido por um `boot-check` no CI.

## P4. Itens herdados para a E3
- Remoção por `age` do BullMQ é preguiçosa: a garantia de prazo exige `queue.clean` agendado.
- Confirmar a janela de reentrega de webhooks da Meta para comentários do Instagram antes de ligar a retenção.
- Só a E3 grava tombstones e executa as funções de expiração.

---

# Registro: incidente da API, P1, observabilidade e teste controlado do `minimal` (09/11/2026)

## Incidente da API (pós-migração da E2)
- **O quê:** ao reiniciar após a migração, a API não subiu: `UnknownDependenciesException` no `WebhooksService` (parâmetro `opts` do construtor sem provedor; erro da E2, commit `c62413f`).
- **Janela:** processos parados ~12:33; tentativa falha 12:34:41; API saudável 12:35:14 (hora local). Cerca de 1 minuto fora do ar, só no ambiente de desenvolvimento.
- **Webhooks na janela:** o log da API não tem nenhuma tentativa registrada (com a API fora, ela não registra), o banco não recebeu eventos novos (18 antes e depois) e a última linha de evento real é de 08/11. **Não se pode concluir** que a Meta tentou ou reenviou algo.
- **Achado paralelo:** em 09/11 ~12:46 **não havia processo `cloudflared`** (o PID 26756 conhecido não existia mais); o túnel que leva os webhooks da Meta à API estava fora do ar, por motivo e desde um momento desconhecidos. O ngrok (dashboard) estava ativo. Qualquer ausência de webhook hoje pode ter essa causa, independente do minuto da API.
- **Correção e guarda:** `@Optional()` (`de05b5c`) e `boot-check` obrigatório no CI (`c7a24d9`).

## P1: nota do evento
- **Reproduzida** (`race-e2.integration.spec.ts`, teste P1): A termina `SENT`; B, que chegou depois, grava no evento "entrega UNKNOWN: processo interrompido". Entrega `SENT`, evento contradizendo.
- **Causa raiz:** o worker copiava o estado da entrega para `AutomationEvent.error` (7 pontos), e duas execuções disputando o mesmo comentário escreviam em ordem arbitrária.
- **Achado:** nada na API nem na web lê `AutomationEvent`; o dashboard já exibia o estado a partir de `MessageDelivery`/`PublicReply`.
- **Solução:** o worker só grava no evento razões de nível de evento, como códigos estáveis (`needs_review.*`, `dropped.tombstone`; `ignored.*`/`failed.*` continuam reconhecidos em texto antigo). O estado exibido é derivado por `deriveEventView` (`@dabi/contracts`). Nenhuma coluna removida; registros antigos não alterados (as notas antigas são ignoradas pela derivação).
- **Regressão:** teste P1 (falhava, passa) + 7 casos de que nenhum caminho do worker grava estado de envio no evento + 8 casos de `deriveEventView` (inclui nota antiga contraditória ignorada).

## Observabilidade (definição)
| Situação | Dashboard | Log do worker |
|---|---|---|
| `needs_review` | Visão geral → "Requer análise": rótulo fixo + "Nada foi enviado" + ID interno; só eventos com organização | `job formato=… evento=<id> resultado=needs_review motivo=needs_review.<código>` |
| `dropped` | Não listado (informativo). `dropped.tombstone` fica no evento (`IGNORED`) com rótulo fixo | `resultado=dropped motivo=event_missing\|already_handled\|dropped.tombstone` |
| `HELD` | Badge "Retida": retido pelas configurações de segurança; nada foi enviado | (estado da entrega) |
| `UNKNOWN` | Badge "Não confirmada": a mensagem **pode ter sido enviada**; confira no Instagram; não é reenviada automaticamente. **Nunca** "não enviada" | `resultado=processed` (o estado fica na entrega) |
| `CANCELED` | Badge "Cancelada": decisão nossa, **não** confirmação da Meta | — |
Identificação só por IDs internos (ID do evento); sem texto, autor, payload nem IDs da Meta. Limite: evento **sem organização** (ex.: `needs_review.ig_account_missing`) não aparece no painel de nenhum cliente; só no log.

## Teste controlado do `minimal` (26 verificações, todas passaram)
Ambiente isolado: `dabi_test`, Redis banco 15, API na porta 3101, `.env` de desenvolvimento não carregado, envios desligados, `fetch` do worker bloqueado e registrado. Resultado: igAccountId correto (conta A, não B); job só `{ eventId }`; `returnvalue` só `{ outcome }`; hash do job no Redis sem texto/autor/ids/payload; entrega `HELD` attempts 0; job legado compatível; 3 reentregas + 2ª execução = 1 evento, 1 entrega, 1 job; rollback para `legacy` com job `minimal` ainda na fila processado e nenhum evento perdido; **0 tentativas de chamar a Meta**; nenhum job falhou; limpeza total (banco 15 vazio). Script: `scratchpad/controlled-minimal-test.cjs` (fora do repositório).

---

# Registro: ativação do `minimal` no desenvolvimento e ajustes de observabilidade (09/11/2026)
- **Push e CI:** `447f753`, `b279763`, `a93cb55` (observabilidade; reescrito para retirar scripts temporários) enviados; CI verde (migrações do zero, typecheck, boot-check, testes com Postgres/Redis reais, build da web, audit).
- **Ativação:** `COMMENT_JOB_FORMAT=minimal` no `.env` local (anterior: ausente = `legacy`). API e worker reiniciados com o código atual. Rollback: `legacy` + reiniciar só a API; não reverter o worker com jobs minimal pendentes (registro em `scratchpad/rollback-minimal.txt`).
- **Validação:** 25/25 com webhooks sintéticos assinados no desenvolvimento real, 0 chamadas à Meta (fetch bloqueado e registrado), registros existentes intactos por hash. Eventos sintéticos: `cmw9gblo800002jluro1d3i0g` e `cmw9gbmf500002jguyy32zuu3`.
- **Ajustes (commits locais `847cdef`, `7897d4b`, NÃO enviados):** (1) "nada foi enviado" só com garantia (ausência de MessageDelivery e PublicReply do comentário); (2) consulta administrativa `ops:events` (sem rota HTTP) e logs estruturados para `dropped` e eventos sem organização.
- **Túnel Cloudflare:** registrado como indisponível; URL de webhooks na Meta não alterada; solução definitiva: HTTPS estável em `dabichat.dabitech.com.br`.
