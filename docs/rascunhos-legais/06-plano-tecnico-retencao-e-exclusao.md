# Plano técnico de retenção e exclusão — v2 (PROPOSTA; nada implementado)

Rascunho para aprovação. **Nenhuma exclusão foi executada, nenhuma migração foi criada, nenhum dado existente foi limpo, nenhuma configuração da Meta foi alterada e os envios seguem desligados.**
Legenda: **[VERIFICADO]** confirmado no código, no banco, em leitura da Meta ou em documentação oficial lida; **[NÃO CONFIRMADO]** depende de teste ou documentação não lida; **[DECISÃO]** precisa de você.

## 0. Decisões aprovadas (mensagem de 09/11/2026)

| # | Decisão |
|---|---|
| D1 | Exclusão de organização com **carência de 30 dias**; estado imediato de exclusão pendente; cancelável por proprietário autenticado. A carência **não** vale para desconexão de credenciais nem para exclusão de dados de terceiros |
| D2 | Sem retry automático de envio com resultado desconhecido; critérios explícitos de expiração para entregas presas, com transição para `CANCELED` (sem confundi-lo com "não enviado confirmado"); `UNKNOWN` > 90 dias pode ter o registro operacional encerrado, preservando proteção mínima contra reprocessamento por **tombstones de idempotência** (retenção inicial de 180 dias), sem prometer idempotência indefinida |
| D3 | Sem e-mail em texto puro na auditoria; se precisar do identificador, **HMAC-SHA256 com chave própria**, distinta das de autenticação e criptografia; nunca SHA-256 simples |
| D4 | Minimizar dados nos jobs do BullMQ: só IDs internos e metadados operacionais; o worker consulta o banco |
| D5 | Callback da Meta: janela de `issued_at` **configurável, inicial de 15 minutos**, não tratada como requisito oficial; sem associação segura a uma conta, **sem exclusão automática** |
| D6 | Registro mínimo de comprovação **fora do banco operacional** |
| D7 | Testes controlados e não destrutivos do `metaUserId`; leitura do painel da Meta autorizada; **não** autorizado disparar pedido real de exclusão, alterar permissões, nem preencher `metaUserId` antes de provar a correspondência |
| D8 | Primeira implementação: **minimização de dados e proteção contra duplicidade, antes da limpeza automática** |

Prazos preliminares (decisão de produto, não exigência universal da LGPD): `AutomationEvent` 30 d; `MessageDelivery`/`PublicReply` 90 d; `AuditLog` 180 d; jobs concluídos até 24 h; jobs com falha até 7 d; convites encerrados até 7 d; credencial enquanto conectada; dados da organização enquanto a conta existir, ressalvadas obrigações legais; **tombstones de idempotência 180 d**.

## 1. Resultado dos testes de leitura do identificador (09/11/2026) [VERIFICADO]

Só `GET /me` e `GET /debug_token`, sem gravar nada, sem pedido de exclusão.

| Conta | Tipo do token | `user_id` (debug_token) | `/me` | `is_valid` | Escopos |
|---|---|---|---|---|---|
| `@dabitech.br` | `SYSTEM_USER` | `122102157195538625` | `id` igual ao `user_id` | sim | 3 permissões + `public_profile` |
| `@achocasa.br` | `SYSTEM_USER` | `122103265911538242` | **200, mas sem `id`** | sim | 3 permissões + `public_profile` |
| `@elaniacosta.cake` | `SYSTEM_USER` | `122101520883541296` | **400, código 200** ("Cannot call API ... on behalf of user 122101520883541296") | **sim** | **vazios** |

O que isso mostra:
1. Os tokens do Unified Login são de **usuário de sistema** (BISU), com um ID **diferente por conta**. O número que a Meta citou na mensagem de erro da `elaniacosta.cake` é exatamente o `user_id` do token dela.
2. `/me` **não é uma fonte confiável** do identificador: devolveu `id` só para uma conta. `debug_token` devolveu `user_id` nas três.
3. **Achado novo sobre o erro 200:** o token da `elaniacosta.cake` é válido, mas **sem nenhum escopo**. Combina com "permissão não concedida ou removida" (faixa 200–299 da documentação). Isto reforça que o erro 200 dela não é "token inválido (190)"; a causa por trás da perda dos escopos continua **não comprovada**.
4. **Ainda não provado:** se o `user_id` que a Meta enviará no callback de exclusão é este ID de usuário de sistema, o ID do usuário humano ou outro. Só um pedido real de exclusão responde, e ele **não foi autorizado**. Até lá, `metaUserId` **não deve ser preenchido** nas contas existentes, e a exclusão automática pelo callback fica desligada.
5. O painel da Meta não foi relido nesta etapa; a leitura em modo somente leitura fica para a etapa de verificação (seção 8, E5).

## 2. Análise de dependências (o que o código e o schema impõem hoje)

1. **Idempotência do envio não depende do evento.** `MessageDelivery` e `PublicReply` têm `@@unique([commentId])` [VERIFICADO]. Depois que a entrega é apagada (90 d), a proteção some; por isso entram os tombstones (seção 4).
2. **A retomada de `HELD` usa o payload do evento.** `resumePending` ignora entregas cujo evento não existe ou não está `RECEIVED` [VERIFICADO]. Evento apagado ⇒ entrega `HELD` irrecuperável; ela precisa ser encerrada **antes** (D2).
3. **Relações opcionais sem cascata** em `AutomationEvent` e `AuditLog`: sobrevivem à exclusão da organização [VERIFICADO].
4. **Eventos sem organização** (contas desconhecidas) existem; a retenção varre por data.
5. **Fila:** `jobId = comment-<id>`, sem `removeOnComplete/removeOnFail`, com `text` e `fromId` nos dados [VERIFICADO].
6. **O claim do envio é atômico:** `updateMany({ status: PENDING, attempts: 0 } → attempts: 1)`; `HELD` grava `attempts: 0`; depois de chamar a Meta, erro ambíguo vira `UNKNOWN` [VERIFICADO em `process-comment.ts`]. Esta é a base para "sem retry que duplique".
7. **Nenhum campo guarda o ID de quem autorizou** (`metaUserId`) [VERIFICADO no schema].
8. **`auth.login_failed` grava o e-mail digitado** em `AuditLog.metadata` [VERIFICADO].

## 3. Conceitos (operações distintas)

| Operação | O que faz | Carência | Reversível |
|---|---|---|---|
| **Desconexão** de conta do Instagram | Para o recebimento, apaga a credencial, pausa automações, cancela entregas não terminais; mantém o histórico até a retenção | **Não** (imediata) | Sim: reconectar |
| **Exclusão da conta do Instagram** | Desconexão + remoção da conta e de tudo que depende dela | Não | Não |
| **Exclusão da organização** | Remove a organização e tudo que depende dela | **30 dias** | Cancelável durante a carência |
| **Exclusão de usuário** | Remove o usuário e vínculos, com bloqueios | Não | Não |
| **Exclusão de dados de terceiro** (quem comentou) | Anonimiza os campos dele | **Não** (imediata) | Não |

## 4. Estados de entrega, tombstones e idempotência (D2)

### 4.1 Semântica
- `CANCELED` = **decisão operacional de não enviar**. Não prova que a Meta não recebeu algo.
- Só se usa `CANCELED` quando **sabemos** que a Meta não foi chamada: `HELD` (sempre `attempts = 0`) e `PENDING` com `attempts = 0` (nunca reivindicada).
- `PENDING` com `attempts ≥ 1` presa **pode** ter chamado a Meta: vai para `UNKNOWN`, **nunca** `CANCELED`.
- `UNKNOWN` nunca é reenviada nem retentada automaticamente.

### 4.2 Critérios de expiração (limites configuráveis; valores propostos **[DECISÃO]**)

| Situação | Critério | Transição |
|---|---|---|
| `PENDING`, `attempts = 0` | sem progresso por mais de 15 min | `CANCELED` ("nunca enviada") |
| `PENDING`, `attempts ≥ 1` | sem progresso por mais de 15 min | `UNKNOWN` |
| `HELD` | mais de 30 dias, **ou** evento de origem sendo apagado | `CANCELED` ("retida; nunca enviada") |
| `UNKNOWN` | mais de 90 dias | registro operacional encerrado (apagado) **depois** de gravar o tombstone, na mesma transação |
| `SENT`/`FAILED`/`CANCELED` | mais de 90 dias | apagado, após tombstone |

**Regra de ouro:** nenhum `AutomationEvent` é apagado enquanto existir entrega `PENDING` ou `HELD` para o mesmo comentário. A rotina primeiro resolve o estado, depois apaga.

### 4.3 Tombstone de idempotência
- Tabela `IdempotencyTombstone`: `commentId` (único), `createdAt`, `expiresAt` (= criação + **180 dias**). **Sem texto, sem username, sem ID de autor.**
- Gravado **na mesma transação** que apaga o último registro que garantia a unicidade daquele comentário (evento, entrega ou resposta).
- Consultado em dois pontos: no recebimento do webhook (não cria evento) e antes do claim no worker (não envia).
- `commentId` é um identificador indireto; o tombstone é dado pessoal pseudonimizado e entra no inventário e na política.
- **Limites, para a documentação:** protege só durante a retenção do tombstone. Depois de 180 dias, um webhook repetido do mesmo comentário seria tratado como novo. **Não se promete idempotência indefinida.** A janela de reenvio de webhooks da Meta **[NÃO CONFIRMADO: não li]**; confirmar antes de fixar o prazo.
- Os tombstones expiram pela mesma rotina de retenção.

## 5. Minimização dos jobs BullMQ (D4)

### 5.1 Novo contrato
- Dados do job: `{ eventId }` apenas (ID interno). `jobId` passa a `evt-<eventId>` (sem ID de comentário).
- O worker lê do banco o evento, a conta e o payload, no momento do processamento; `text`, `fromId`, `mediaId`, `commentId` deixam o Redis.
- Opções: `removeOnComplete: { age: 86400 }`, `removeOnFail: { age: 604800 }` **[confirmar a sintaxe na versão instalada do BullMQ]**; `attempts` e `backoff` atuais **mantidos**, porque o claim atômico já impede duplicar o envio. **Nenhum retry novo é introduzido.**

### 5.2 Casos que o worker precisa tratar
| Caso | Tratamento |
|---|---|
| Evento não existe (apagado por retenção ou exclusão) | Descartar o job com sucesso, sem enviar e sem retry |
| Banco indisponível antes do claim | Erro transitório: o job é repetido (seguro, nada foi reservado) |
| Banco indisponível depois do claim e depois de chamar a Meta | Não repetir o envio; reconciliar depois como `UNKNOWN` |
| Organização em exclusão pendente | Descartar sem enviar (ver 7.2) |
| Conta desconectada ou credencial ausente | Entrega `HELD`/`CANCELED` conforme a regra; sem retry |
| Tombstone existente | Descartar sem enviar |
| Dois workers no mesmo evento | O claim atômico garante um só vencedor |
| Estado da organização muda entre a checagem e a chamada à Meta | **Limite conhecido:** no máximo uma mensagem em voo pode sair; documentar |

### 5.3 Compatibilidade na troca
Jobs antigos (com payload completo) podem estar no Redis. O worker aceita **os dois formatos** na transição: publicar o worker primeiro, depois a API. Jobs antigos concluídos não são tocados nesta etapa (limpeza única só com sua autorização).

## 6. Logs de auditoria de login falho (D3)
- Parar de gravar o e-mail; gravar `emailHmac = HMAC-SHA256(chave_de_auditoria, e-mail normalizado)` com prefixo de versão da chave (`v1:`), em `metadata`.
- Nova variável de ambiente `AUDIT_HMAC_KEY` (obrigatória em produção, distinta de `JWT_SECRET` e `TOKEN_ENCRYPTION_KEY`); rotação por versão de chave.
- Registros antigos com e-mail em texto: **não são alterados nesta etapa**; entram na retenção de 180 dias ou numa limpeza única com sua autorização.
- Verificar se as chaves do limitador de login no Redis (e-mail e IP) usam hash simples; se sim, migrar para HMAC com chave própria **[CONFIRMAR no código do limitador]**.

## 7. Exclusão de organização com carência de 30 dias (D1)

### 7.1 Estados
`Organization.deletionRequestedAt`, `deletionScheduledFor` (= pedido + 30 dias), `deletionCanceledAt`, `deletionRequestedById`. Estado derivado: `ACTIVE`, `PENDING_DELETION`, `DELETING`.

### 7.2 O que acontece **imediatamente** ao solicitar
- Somente `OWNER`; reautenticação por senha; digitar o nome da organização; resumo do impacto (contas, automações, membros e contagens).
- Bloqueios imediatos para a organização: **novas automações e edições, novos envios, novas conexões/reconexões, processamento de webhooks das suas contas.**
  - Webhooks: o endpoint continua respondendo `200` à Meta (para não gerar reenvios nem alertas), mas **não grava evento nem enfileira** para contas dessa organização.
  - Entregas `PENDING`/`HELD` existentes ficam **intocadas**, porém bloqueadas pela guarda de estado; voltam ao normal se a exclusão for cancelada.
  - Leitura do painel pelos membros continua; gravações são recusadas na API.
- **[DECISÃO]** credenciais durante a carência: (a) mantidas criptografadas e inutilizáveis, para permitir o cancelamento sem reconectar (proposta); ou (b) apagadas já, exigindo reconectar se cancelar (mais privado).
- Notificar os demais membros: **[A DEFINIR]**, depende de haver canal de e-mail.

### 7.3 Cancelamento
Proprietário autenticado, com reautenticação, até `deletionScheduledFor`. Limpa os campos de exclusão e libera os bloqueios. Auditado.

### 7.4 Execução após a carência
- Tarefa agendada confere `deletionScheduledFor ≤ now()` (relógio do banco), `deletionCanceledAt` nulo e o estado `PENDING_DELETION`; muda para `DELETING` por atualização condicional (só um executor vence).
- Desconectar cada conta (seção 8), fora de transação.
- Lotes transacionais por tabela, **sempre `WHERE organizationId = :id`**: eventos, respostas, entregas, automações, mídias, contas, convites, onboarding, membros e, por fim, a organização. Cada passo é idempotente; falha vira `PARTIAL`/`FAILED` e a retomada continua do ponto.
- Tombstones são gravados para os comentários apagados **na mesma transação** (seção 4.3).
- Registro externo de comprovação (seção 10) antes e depois.

## 8. Desconexão e demais exclusões

### 8.1 Desconexão de conta (imediata, sem carência)
1. Autorização `OWNER`/`ADMIN`; filtro por `organizationId` **e** `accountId`.
2. `DeletionRequest` e o registro externo de intenção.
3. Fora da transação: cancelar a assinatura de webhook (`DELETE` em `subscribed_apps`) **[NÃO CONFIRMADO na documentação]**.
4. Uma transação: apagar `SocialCredential`; `SocialAccount.disconnectedAt = now()`; `webhookStatus = UNKNOWN`; automações → `PAUSED`; entregas `HELD`/`PENDING (attempts 0)` → `CANCELED`; `PENDING (attempts ≥ 1)` → `UNKNOWN`.
5. Reconexão: o fluxo de OAuth precisa de um caso para conta desconectada.
6. **Revogação na Meta:** não há procedimento confirmado para tokens do Unified Login. **Não implementar nenhuma chamada inventada.** Apagar o token localmente e orientar o cliente a remover o app nas configurações de integrações da Meta.

### 8.2 Exclusão da conta do Instagram
Desconexão + uma transação que apaga `SocialAccount` (cascata, incluindo eventos, após a troca de relação P4).

### 8.3 Exclusão de usuário
Bloquear se for o único proprietário de organização com outros membros ou o único membro; senão apagar vínculos e `User`. `AuditLog.userId` já vira nulo.

### 8.4 Dados de terceiros (imediata, sem carência)
Anonimizar `payload` (`from`, `text`), `providerResponse.recipient_id` e campos equivalentes; manter `commentId`/`providerEventKey` (necessários à unicidade). O pedido é registrado com `subjectHmac` (chave própria), não com o identificador.

## 9. Callback de exclusão da Meta (D5)

### 9.1 O que a documentação oficial diz [VERIFICADO, lida em 09/11/2026]
`POST` HTTPS com `signed_request` (`assinatura.payload`, base64url); HMAC-SHA256 sobre o payload **ainda codificado**, com o segredo do app; payload com `algorithm`, `issued_at`, `user_id` (ID por app) e, no exemplo, `expires`; resposta JSON com `url` e `confirmation_code`; a página de status deve explicar o andamento e justificar qualquer recusa; a Meta também aceita uma URL de instruções; publica a cada 21 dias a lista de IDs a excluir. A página **não menciona** Instagram, Login do Facebook para Empresas nem tokens de usuário de sistema, e **não informa o `Content-Type`** da requisição.

### 9.2 Validação
1. Corpo limitado; aceitar `application/x-www-form-urlencoded` e JSON.
2. Formato: duas partes separadas por ponto; base64url válido; JSON com os campos esperados; `user_id` string não vazia.
3. `algorithm` igual a `HMAC-SHA256` (maiúsculas/minúsculas conforme a doc).
4. Assinatura recalculada sobre o payload codificado, **comparação em tempo constante**.
5. Tempo: `issued_at` não pode estar no futuro além de uma tolerância curta; idade máxima `META_DELETION_MAX_AGE_SECONDS` (**padrão 900 s**, configurável, **não é requisito oficial**). Se houver `expires`, respeitar.
6. **Identidade do solicitante:** só vale se `user_id` corresponder a um `metaUserId` guardado.
7. Idempotência: chave (`user_id`, `issued_at`); repetição devolve o mesmo `confirmation_code`.

### 9.3 Sem associação segura ⇒ sem exclusão automática (D5)
- `user_id` sem correspondência, ou correspondência ambígua: o pedido é registrado como `NEEDS_REVIEW`, a resposta à Meta é emitida com código e a página de status diz "recebido; em análise manual". **Nada é apagado automaticamente.**
- A exclusão automática fica atrás de `META_DELETION_AUTO=false` e só será ligada depois de provada a correspondência (seção 1, item 4).
- Proteção de reconexão: só são afetadas credenciais com `metaUserId` igual **e** gravadas **antes** de `issued_at`.

### 9.4 Antes da implementação definitiva
- Confirmar se 15 min é compatível com atrasos e reenvios reais da Meta. Isso só se prova com um pedido real (**não autorizado**). Até lá o valor é configurável e conservador, e a documentação deve dizer que é uma escolha nossa.
- Fallback: a lista de 21 dias da Meta, com tratamento manual.

### 9.5 Página de acompanhamento
`/exclusao-de-dados?codigo=…` mostra só o estado e uma explicação legível, sem dados pessoais; `confirmation_code` aleatório (128 bits). A página principal `/exclusao-de-dados` é **informativa**, sem formulário que apague dados.

## 10. Registro externo de comprovação (D6)

**Objetivo:** provar que um pedido foi recebido, executado e com que resultado, sem guardar os dados apagados.

**Conteúdo (e só ele):** `requestId` (UUID), `kind`, `scope` (`organization` | `account` | `subject` | `meta_callback`), identificador interno do escopo (ID interno ou HMAC, **nunca** username/e-mail), `requestedAt`, `scheduledFor`, `completedAt`, `result` (`COMPLETED`/`PARTIAL`/`FAILED`/`CANCELED`/`NEEDS_REVIEW`), contagens por tabela, resultado das chamadas externas (ok/falha, sem corpo), versão do esquema do registro. **Fora:** tokens, mensagens, usernames, e-mails, textos, payloads.

**Armazenamento [DECISÃO com a infraestrutura]:** um bucket de objetos fora do Postgres, com:
- escrita **somente-anexar** (um objeto por registro, sem sobrescrever), versionamento e, se disponível, bloqueio de objeto (WORM) pelo prazo de retenção;
- criptografia em repouso e TLS em trânsito;
- credencial da aplicação **só com permissão de escrita**; leitura apenas por uma função administrativa separada, com autenticação forte e log de acesso;
- **retenção limitada:** proposta inicial de 12 meses, com expiração automática (`lifecycle`) **[DECISÃO: prazo]**; exceção por obrigação legal documentada;
- integridade: cada registro inclui o hash do anterior (cadeia) e um manifesto diário.
Em desenvolvimento, um arquivo local append-only em pasta fora do repositório.

**Falha do registro:** a intenção é gravada **antes** de qualquer passo destrutivo e o resultado **depois**. Se o armazenamento externo estiver indisponível, **exclusões por carência/organização falham fechado** (não executam); desconexão e anonimização de terceiros **[DECISÃO]** seguem com registro local pendente de reenvio.

**Eliminação:** expiração automática do objeto no fim da retenção; ao expirar, restam apenas as contagens agregadas, se houver necessidade documentada.

**Recuperação (restore de backup):** o registro externo é a fonte para **reaplicar exclusões** posteriores ao backup restaurado: um roteiro lê os registros mais novos que o backup e reexecuta, de forma idempotente, as exclusões por escopo (organização, conta) e as anonimizações por `subjectHmac` (recalculando o HMAC sobre os dados restaurados). Isso só funciona porque o registro guarda IDs internos e HMACs, não dados pessoais.
**Limite:** dados apagados continuam em backups até a rotação; o prazo de rotação é **[A DEFINIR]**.

## 11. Alterações no Prisma e migrações previstas

| # | Mudança | Etapa |
|---|---|---|
| P1 | `SocialCredential.metaUserId String?` (+ índice); **não preencher nas contas existentes** até a prova da seção 1 | E1 |
| P2 | `SocialAccount.disconnectedAt DateTime?` | E1 |
| P3 | `DeliveryStatus` ganha `CANCELED` (migração própria) | E1 |
| P4 | Novo `IdempotencyTombstone` (`commentId` único, `createdAt`, `expiresAt`) | E1 |
| P5 | Novo `DeletionRequest` (`kind`, `status`, `confirmationCode` único, `organizationId?` sem FK, `subjectHmac?`, datas, `summary Json`, `error`) | E1 |
| P6 | `Organization`: `deletionRequestedAt`, `deletionScheduledFor`, `deletionCanceledAt`, `deletionRequestedById` | E1 |
| P7 | Índices: `AutomationEvent(receivedAt)`, `MessageDelivery(status, updatedAt)`, `PublicReply(status, updatedAt)`, `AuditLog(createdAt)`, `Invitation(expiresAt)`, `IdempotencyTombstone(expiresAt)` | E1 |
| P8 | `AutomationEvent`: `organizationId` e `socialAccountId` com `onDelete: Cascade` (troca de chave estrangeira; comportamento muda) | E4, antes da exclusão de organização |

Regras das migrações: **nenhuma apaga dados**; P3 em migração própria (restrição do Postgres para valor de enum novo); P8 conferida antes em cópia com dados; cada migração testada em banco vazio e em cópia.

## 12. Implementação em etapas pequenas

Ordem recomendada (D8): **E1 → E2 → E3 → E4 → E5 → E6.** A retenção só é ligada depois da E2.
Em todas: flags de envio desligadas; nenhuma limpeza de dado existente sem autorização; um commit por funcionalidade; typecheck, testes e build antes do push; CI acompanhado.

### E1 — Migrações e estados
**Escopo:** P1–P7; enum `CANCELED`; tipos e contratos; sem mudar comportamento.
**Aceite:** `prisma validate` e `migrate deploy` passam em banco vazio e em cópia dos dados; contagem de linhas **idêntica** antes e depois; typecheck, testes e build verdes; nenhuma rota nem job muda.
**Rollback:** reverter o commit; os objetos novos ficam sem uso (script SQL de remoção preparado e **não executado**); o valor de enum `CANCELED` não é removido (inofensivo).

### E2 — Minimização de dados e idempotência
**Escopo:** job com só `eventId` e `jobId` interno; worker lê do banco e aceita os dois formatos; `removeOnComplete/removeOnFail`; consulta a tombstones (sem ainda criar, pois a retenção não está ativa); expiração de `PENDING`/`HELD` como funções puras, **sem** executar; HMAC no login falho com `AUDIT_HMAC_KEY`; classificador central de erros da Meta.
**Aceite:** testes de cada caso da seção 5.2; teste com webhook sintético assinado (envios desligados) gera `HELD` e **nenhum** envio; evento ausente descarta o job; nada de texto ou ID de comentarista nos dados do job; nenhum retry novo; login falho sem e-mail em texto.
**Rollback:** reverter o commit; o worker antigo continua lendo jobs com payload completo; jobs novos só têm `eventId`, então reverter o **worker antes** da API não é seguro: reverter na ordem inversa (API, depois worker) ou drenar a fila.

### E3 — Retenção automática
**Escopo:** tarefa agendada no worker em modo `DRY_RUN` por padrão; regras da seção 4; gravação de tombstones; lotes e tetos; relatório sem dados pessoais.
**Aceite:** o relatório de `DRY_RUN` bate com consultas SQL manuais; testes com relógio simulado, estados `PENDING/HELD/UNKNOWN`, evento com entrega processável **não** apagado, eventos sem organização varridos; primeira execução real limitada (por exemplo, 100 linhas) **só com sua autorização**.
**Rollback:** desligar `RETENTION_JOB_ENABLED`. **Linhas apagadas só voltam por backup**; por isso `DRY_RUN` primeiro e execução gradual.

### E4 — Desconexão e exclusão
**Escopo:** desconexão de conta; exclusão de conta do Instagram; exclusão de organização com carência de 30 dias (estados, bloqueios, cancelamento, execução); exclusão de usuário; anonimização de terceiros; registro externo; P8.
**Aceite:** testes de isolamento com **duas** organizações; estado pendente bloqueia automações, envios, conexões e processamento de webhooks; cancelamento restaura; execução idempotente e retomável; reversão de transação; registro externo gravado antes e depois; falha do registro bloqueia exclusão por carência.
**Rollback:** `DATA_DELETION_ENABLED=false`; uma organização pendente pode ser cancelada; **exclusões executadas são irreversíveis** (backup apenas).

### E5 — Callback e página de acompanhamento
**Escopo:** páginas públicas `/privacidade`, `/termos`, `/exclusao-de-dados` (sem login; incluir no `proxy.ts`); `POST /api/data-deletion`; página de status; `META_DELETION_AUTO=false`; leitura somente-leitura do painel da Meta para conferir a URL de exclusão e as permissões.
**Aceite:** testes do validador (assinatura válida, adulterada, algoritmo errado, formato inválido, `issued_at` antigo, no futuro, repetição, `user_id` desconhecido); `NEEDS_REVIEW` sem correspondência; páginas abertas sem sessão; resposta `{url, confirmation_code}`; nada é apagado com a flag desligada. O teste com a Meta real **só com sua autorização**.
**Rollback:** remover/ignorar a rota; nenhuma URL da Meta é alterada por nós.

### E6 — Testes e segurança
**Escopo:** Postgres e Redis no CI; testes de integração e de fila; revisão de segurança (OAuth, isolamento, criptografia, logs, HMAC); roteiro de restauração com reaplicação de exclusões; revisão jurídica dos textos.
**Aceite:** CI verde com integração ativa; checklist de segurança sem itens críticos abertos; ensaio de restauração documentado.
**Rollback:** n/a (sem mudança de comportamento em produção).

## 13. Testes necessários (resumo)
**Unitários:** seleção da retenção com relógio simulado; transições de estado (4.2); tombstones; validador de `signed_request`; classificador de erros; HMAC de auditoria; bloqueios de usuário.
**Integração (Postgres real):** exclusão de organização com duas organizações; eventos sem organização; retomada após falha; reversão; migrações em cópia; entrega reservada após evento apagado sem duplicar; desconexão e reconexão.
**Fila (Redis real, banco isolado):** job só com `eventId`; evento ausente; expiração de jobs; compatibilidade com o formato antigo.
**End-to-end:** páginas públicas sem sessão; fluxo de exclusão com carência e cancelamento; callback com assinatura de teste.
**CI:** serviços Postgres e Redis.

## 14. Decisões que ainda dependem de você
1. Credenciais durante a carência: manter inutilizáveis (proposta) ou apagar já.
2. Limites propostos: `PENDING` presa 15 min; `HELD` 30 dias.
3. Prazo de retenção do registro externo (proposta: 12 meses) e o provedor de armazenamento.
4. Falha do registro externo: bloquear também desconexão e anonimização, ou só a exclusão por carência.
5. Notificação aos membros ao entrar em exclusão pendente (depende de canal de e-mail).
6. Confirmar a janela de reenvio de webhooks da Meta (que fixa o prazo do tombstone) e a compatibilidade dos 15 min do callback.
7. Autorização futura para o teste real do callback pelo painel da Meta.
