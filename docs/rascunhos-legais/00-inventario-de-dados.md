# DaBiChat — Inventário de dados (rascunho)

Fonte: `packages/database/prisma/schema.prisma`, `apps/api`, `apps/worker`, contagens do banco de desenvolvimento em 09/11/2026.
Legenda: **[VERIFICADO]** = confirmado no código/banco. **[A DEFINIR]** = decisão sua; não existe hoje. **[CONFIRMAR]** = depende de produção ou de checagem.

## 1. Dados guardados no Postgres

| Dado (tabela.campo) | Titular | Finalidade | Retenção hoje | Exclusão hoje |
|---|---|---|---|---|
| `User.email`, `User.name` (opcional), `User.createdAt` | Usuário do painel | Identificar e autenticar | Sem prazo, sem rotina | **Não existe** exclusão de usuário |
| `User.passwordHash` (bcrypt, custo 12) | Usuário do painel | Autenticar | Idem | Idem |
| `Organization.name` | Cliente | Agrupar contas e equipe | Sem prazo | **Não existe** exclusão de organização |
| `Membership` (usuário, organização, papel) | Usuário | Controle de acesso | Sem prazo | Remover membro apaga só o vínculo (`team.service.ts`); o `User` permanece |
| `Invitation.email`, papel, `tokenHash`, datas | Convidado | Convidar para a equipe | Sem prazo; aceito/revogado/expirado continua no banco | Revogar marca `revokedAt`; **não apaga** |
| `ConnectionOnboarding` (respostas do assistente, último resultado) | Cliente | Guiar a conexão | Sem prazo | Apagado em cascata se a organização for apagada |
| `SocialAccount` (ID do Instagram, `username`, status do webhook) | Cliente (conta profissional) | Operar a automação | Sem prazo | Cascata da organização; **sem ação de desconectar** |
| `SocialCredential` (token **criptografado** AES-256-GCM + IV + tag, `scopes`, `expiresAt`, status) | Cliente | Chamar a API da Meta em nome da conta | Sem prazo | Cascata da conta; **sem revogação ativa na Meta** |
| `Media` (ID, `permalink`, `caption`, tipo) | Cliente | Escolher a publicação da automação | Sem prazo | Cascata |
| `Automation` (palavra-chave, mensagens, link, título do botão, flags) | Cliente | Configurar respostas | Sem prazo | Cascata |
| `AutomationEvent.payload` (JSON: `value.id`, `value.from.id`, `value.from.username`, `value.text`, `value.media.id`) | **Terceiro** (quem comentou) | Idempotência e auditoria do webhook | Sem prazo | **Sobrevive à exclusão da organização** (relação opcional, sem cascata) |
| `MessageDelivery` (`commentId`, status, `providerResponse`: `message_id` e `recipient_id` do comentarista, erro) | **Terceiro** | Registrar o envio da DM | Sem prazo | Cascata |
| `PublicReply` (`commentId`, status, `providerResponse.id`) | Terceiro | Registrar a resposta pública | Sem prazo | Cascata |
| `AuditLog` (ação, usuário, organização, entidade, `metadata`) | Usuário / tentativa de login | Trilha de auditoria | Sem prazo | **Sobrevive** (relações opcionais; usuário e organização viram nulos) |

Observações [VERIFICADO]:
- O webhook guarda o objeto `change` inteiro como `payload` (`webhooks.service.ts:39`). O log de aplicação registra só o ID do comentário e o estado, nunca o texto.
- `AuditLog.metadata` de `auth.login_failed` contém o **e-mail digitado**, mesmo que não seja de um usuário cadastrado.
- Credenciais guardadas hoje: `loginMode=FACEBOOK`, escopos `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`, `public_profile`.
- Contagens no desenvolvimento: 2 usuários, 18 eventos, 7 entregas, 2 respostas públicas, 126 mídias, 68 registros de auditoria.

## 2. Redis

| Dado | Conteúdo | Retenção | Observação |
|---|---|---|---|
| Estado do OAuth | Hash do `state`, vinculado a usuário e organização | 600 s, uso único (`GETDEL`) [VERIFICADO] | — |
| Filas BullMQ (`comment-events`) | Dados do job: `eventId`, `igAccountId`, `commentId`, `mediaId`, **`text`** e **`fromId`** do comentário | **Sem `removeOnComplete`/`removeOnFail` no código**: jobs concluídos permanecem [VERIFICADO] | Retenção real depende da persistência do Redis em produção [CONFIRMAR] |
| Limitador de login | Contadores por e-mail e por IP | Janela do limitador | Chaves derivadas com hash no código; confirmar o formato exato [CONFIRMAR] |

## 3. Cookies e sessão

- `dabi_session`: JWT (expira em 12 h), `httpOnly`, `SameSite=Lax`, `Secure` em produção ou quando o acesso chega por HTTPS [VERIFICADO: `session.ts`, `cookie-flags.ts`].
- Nenhum cookie de análise ou publicidade foi encontrado no código da web [CONFIRMAR ao ligar qualquer ferramenta de métricas].

## 4. O que **não** guardamos [VERIFICADO]

- Mensagens recebidas pelo Instagram: a assinatura é só de `comments`; não há campo de mensagens recebidas.
- Cópia do texto de cada DM enviada: guardamos o texto configurado na automação, e a Meta devolve `message_id`.
- Senha do Instagram/Facebook: o login ocorre na Meta; recebemos um código e trocamos por token.

## 5. Terceiros com acesso a dados

- **Meta Platforms** (Graph API/Instagram): recebe token, IDs e mensagens para executar o serviço.
- **Hospedagem, banco, Redis, e-mail** em produção: **[A DEFINIR]**, dependem das escolhas de infraestrutura.

## 5.1 Prazos preliminares de retenção (decisão de produto; NÃO implementados)

Eventos de comentários 30 dias; entregas e respostas públicas 90 dias; auditoria 180 dias; jobs concluídos no Redis até 24 h; jobs com falha até 7 dias; convites encerrados até 7 dias; credencial enquanto a conta estiver conectada; dados da organização enquanto a conta existir, ressalvadas obrigações legais. Hoje **nenhum** desses prazos é aplicado pelo sistema. Detalhes, dependências e riscos em `06-plano-tecnico-retencao-e-exclusao.md`.

## 6. Lacunas encontradas (precisam de decisão antes do App Review)

1. Não existe exclusão de usuário, de organização nem desconexão de conta.
2. `AutomationEvent` (com dados de terceiros) sobrevive à exclusão da organização.
3. Nenhuma rotina de retenção: eventos, entregas, convites e auditoria crescem indefinidamente.
4. Jobs concluídos do BullMQ guardam texto e ID do comentarista.
5. Sem revogação ativa do token na Meta ao desconectar.
6. `AuditLog` guarda e-mail de tentativas de login.
7. `SocialCredential` não guarda o ID do usuário da Meta, necessário para ligar um pedido de exclusão da Meta às contas.
8. Entregas `HELD` dependem do payload do evento para serem retomadas; apagar o evento sem tratar a entrega a torna irrecuperável.
