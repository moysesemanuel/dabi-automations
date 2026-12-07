# Fluxo de solicitação e exclusão de dados — PROPOSTA

> **Este documento é o resumo conceitual. O plano técnico detalhado (Prisma, migrações, transações, filas, backups, testes e ordem) está em `06-plano-tecnico-retencao-e-exclusao.md`, que prevalece em caso de divergência.** Canal de contato para pedidos: **contato@dabitech.com.br**. Página pública prevista: `https://dabichat.dabitech.com.br/exclusao-de-dados` (informativa; sem formulário que apague dados). Nada disto está implementado.

Nada abaixo foi implementado. **[DECISÃO]** marca o que depende de você ou de advogado. **[VERIFICAR NA DOC DA META]** marca chamadas que não confirmei em fonte oficial nesta sessão.

## 1. Tipos de pedido

| Pedido | Quem pede | Canal proposto |
|---|---|---|
| A. Desconectar uma conta do Instagram | Proprietário/administrador | Botão no painel (hoje **não existe**) |
| B. Excluir a organização e todos os dados | Proprietário | Painel + confirmação por senha; alternativa por e-mail |
| C. Excluir o usuário | O próprio usuário | Painel (hoje **não existe**) |
| D. Pedido de titular que só comentou (terceiro) | Pessoa que comentou | E-mail de privacidade; busca por `username`/ID nos eventos |
| E. Callback de exclusão da Meta | Meta (usuário removeu o app) | Endpoint público assinado (exigido pelo painel do app) |

## 2. Etapas de uma desconexão/exclusão (A e B)

1. **Autenticar e autorizar**: papel OWNER (B) ou OWNER/ADMIN (A). Exigir confirmação explícita do que será apagado.
2. **Parar o recebimento**: cancelar a assinatura de webhook da conta na Meta (`DELETE /{ig-id}/subscribed_apps`) **[VERIFICAR NA DOC DA META]**. Se falhar, registrar e continuar.
3. **Pausar automações** da conta e impedir novos envios.
4. **Revogar a credencial**:
   - Revogação na Meta (por exemplo, `DELETE /{user-id}/permissions`) **[VERIFICAR NA DOC DA META se vale para o token de usuário de sistema usado no Unified Login]**.
   - Apagar o token criptografado (`SocialCredential`) do banco, mesmo que a revogação na Meta falhe, e registrar o resultado.
5. **Apagar dados da conta**: `SocialAccount`, `Media`, `Automation`, `MessageDelivery`, `PublicReply` (já caem em cascata).
6. **Apagar explicitamente o que hoje não cai em cascata**: `AutomationEvent` da conta/organização (contém dados de terceiros) — **hoje a relação é opcional e os eventos sobrevivem**.
7. **Limpar a fila**: remover jobs do BullMQ ligados à conta (o job guarda texto e ID do comentarista).
8. **Auditoria**: registrar quem pediu, o quê, quando e o resultado de cada etapa, sem dados pessoais desnecessários.
9. **Confirmar ao solicitante** com um código de protocolo.

Para B: depois das etapas acima, apagar `Membership`, `Invitation`, `ConnectionOnboarding`, a `Organization` e, se o usuário não pertencer a outra organização, o `User`.

## 3. Pedido de terceiro (D)
- Procurar em `AutomationEvent.payload` e em `MessageDelivery`/`PublicReply` por ID/`username` informado.
- Apagar ou anonimizar os campos do comentarista (`from.id`, `from.username`, `text`, `recipient_id`).
- **[DECISÃO]** Como o cliente é o controlador desses dados, o pedido pode ser encaminhado a ele; definir com advogado.

## 4. Callback de exclusão da Meta (E)
- Endpoint HTTPS público que recebe `signed_request`, valida a assinatura com o segredo do app e responde com uma URL de acompanhamento e um código de confirmação. **[VERIFICAR NA DOC DA META: formato exato da resposta]**
- Ao receber: identificar as contas ligadas àquele usuário da Meta e executar as etapas 2–8 (A) para elas.
- Alternativa aceita pelo painel: página de instruções de exclusão em URL pública. **[DECISÃO: callback ou página; recomendo as duas]**

## 5. Retenção — decisões necessárias (nada disso existe hoje)

| Categoria | Pergunta a decidir | Observação |
|---|---|---|
| Conta e organização ativas | Enquanto a conta existir, ressalvadas obrigações legais | Decisão preliminar |
| Após cancelamento | Prazo até apagar tudo | **[A DEFINIR]** |
| `AutomationEvent` | **30 dias** | Decisão preliminar; **não implementada** |
| `MessageDelivery` / `PublicReply` | **90 dias** | Decisão preliminar; **não implementada** |
| Jobs no Redis | Concluídos até **24 h**; com falha até **7 dias** | Decisão preliminar; hoje sem limite |
| `AuditLog` | **180 dias** | Decisão preliminar; `login_failed` guarda e-mail digitado |
| `Invitation` encerrado | Até **7 dias** após o encerramento | Decisão preliminar |
| Credencial do Instagram | Enquanto a conta estiver conectada | Decisão preliminar |
| Backups | Prazo até o dado sumir dos backups | **[A DEFINIR]**; depende da infraestrutura; a exclusão não é imediata nos backups |

Esses prazos são decisões de produto, não exigências universais da LGPD.

## 6. Trilha de auditoria proposta
Eventos novos: `data.deletion_requested`, `social_account.disconnected`, `social_account.token_revoked` (com resultado Meta: ok/falha), `organization.deleted`, `user.deleted`, `data.subject_request`.
Princípio: guardar IDs internos, ator, momento e resultado; **não** guardar o conteúdo apagado.

## 7. Prazos de resposta
**[A DEFINIR com advogado.]** A LGPD prevê prazos para atendimento ao titular; não coloquei números aqui.

## 8. Mudanças técnicas implicadas (para o ciclo de implementação)
1. Ações de desconectar conta e excluir organização/usuário na API e no painel.
2. Cascata ou limpeza explícita de `AutomationEvent`.
3. Rotina de retenção (job agendado) para os prazos decididos.
4. `removeOnComplete`/`removeOnFail` nas filas.
5. Endpoint de callback de exclusão da Meta e página de instruções.
6. Novos tipos de auditoria.
7. Testes de isolamento: nenhum pedido pode apagar dados de outra organização.
