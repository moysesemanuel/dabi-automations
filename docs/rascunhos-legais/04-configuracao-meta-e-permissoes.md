# Configurações pendentes na Meta e permissões — CHECKLIST

**Nada foi alterado na Meta.** Esta lista vem do que o código usa e do que o painel já mostrou ao longo do trabalho; **não reli o painel hoje**. Cada item precisa ser conferido por você (ou por mim, só em leitura, se autorizar). App ID: 1074649935631457. Configuração de login: 1819418769102692.

## 1. Identidade do app

| Campo | Estado conhecido | Ação |
|---|---|---|
| Nome público | Aparece como "DaBi Automations" (nas telas de login) | Mudar para **DaBiChat** [CONFIRMAR regras de nome da Meta] |
| Ícone/logo (1024×1024) | Não verificado | Usar `dabichat-color` (arquivo `.ai` original do usuário); exportar PNG quadrado |
| Categoria | Não verificado | Escolher a categoria adequada |
| E-mail de contato | Não verificado | Usar **contato@dabitech.com.br** (definido por você; precisa receber mensagens) |
| Descrição | Não verificado | Texto curto do serviço |

## 2. URLs obrigatórias

| URL | Proposta | Depende de |
|---|---|---|
| Política de Privacidade | `https://dabichat.dabitech.com.br/privacidade` | Documento 01 aprovado e revisão jurídica; página pública sem login |
| Termos de Uso | `https://dabichat.dabitech.com.br/termos` | Documento 02 aprovado e revisão jurídica |
| Exclusão de dados | Página de instruções `https://dabichat.dabitech.com.br/exclusao-de-dados` **e** callback (`/api/data-deletion`) | Documentos 03 e 06; a Meta aceita instruções ou callback; planejamos os dois |
| Domínio do app | `dabitech.com.br` (já verificado; **confirmar** se a verificação cobre o subdomínio `dabichat`) | — |
| URIs de redirecionamento OAuth | Valor atual: domínio do ngrok de desenvolvimento. Produção só quando houver domínio definitivo | Infraestrutura |
| Callback do webhook | Valor atual: túnel de desenvolvimento. Produção só no cutover | Infraestrutura |

## 3. Permissões

**Selecionadas no App Review (segundo você):** `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`.

**O que o banco mostra** (escopos devolvidos pela Meta quando as 3 contas foram conectadas): `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`, `public_profile`. **Nenhum `ads_management` ou `ads_read`** aparece nas credenciais salvas.

| Permissão | Uso no código | Veredito |
|---|---|---|
| `instagram_basic` | Listar publicações (sincronização de mídia) e identificar a conta | Necessária |
| `instagram_manage_comments` | Receber comentários, responder publicamente | Necessária |
| `instagram_manage_messages` | Enviar a DM privada em resposta ao comentário | Necessária |
| `public_profile` | Entrega-padrão do login do Facebook; não usamos | Normalmente não exige revisão **[CONFIRMAR]** |

**Leitura feita em 09/11/2026 (somente `GET /me/permissions`, sem alterar nada):** os tokens de `@dabitech.br` e `@achocasa.br` mostram exatamente `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages` e `public_profile`, todos `granted`. **Nenhuma permissão de anúncios** (`ads_management`, `ads_read`). A `@elaniacosta.cake` não foi lida (token recusado pela Meta).

Limites desta checagem (continuam valendo):
- Os escopos vieram do que foi concedido **nessas conexões**; a configuração de login (1819418769102692) pode listar outras permissões. **Conferir o painel**.
- O código só **verifica** a presença das 3 permissões (`REQUIRED_PERMISSIONS` em `oauth.ts`); quem define o que é pedido é a configuração de login na Meta, não o código.
- Antes de enviar o App Review, confirmar que o pedido contém só essas 3 e que cada uma tem justificativa e vídeo.

## 4. Itens de revisão
- Questionário de tratamento de dados: depende do inventário (documento 00).
- Vídeo de demonstração por permissão: ciclo seguinte.
- Verificação empresarial: em análise (DaBi Tech).
- Modo Live: só no fim, depois das aprovações. **Não publicar agora.**
- Caso de uso e "Provedor de Tecnologia": avaliar depois da verificação.
