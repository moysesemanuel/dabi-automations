# Revisão do tratamento do erro 200 da Meta — PROPOSTA

> O classificador central aprovado tem as classes `INVALID_CREDENTIAL`, `PERMISSION`, `USER_ACTION`, `RATE_LIMIT`, `TRANSIENT` e `UNKNOWN_OUTCOME`. **`UNKNOWN_OUTCOME`** (timeout ou erro ambíguo depois de chamar a Meta) deve gerar entrega `UNKNOWN` **sem retry automático**, para evitar DM duplicada. Erro ambíguo é tratado de forma conservadora. Plano completo em `06-plano-tecnico-retencao-e-exclusao.md`, seção 8.

## 1. O que o código faz hoje (verificado)
- `MetaApiError.meta` guarda `http`, `code` e `subcode` (`graph.ts`).
- Só o **código 190, com qualquer subcódigo**, vira "credencial precisa reconectar" (`isInvalidTokenError`, `credential-status.ts`, e o equivalente no worker).
- Qualquer outro código vira falha comum: assinatura `FAILED` ou entrega `FAILED`, com o erro registrado, sem mudar a credencial.
- Ou seja, hoje o 200 **não** dispara reconexão, o que está de acordo com a sua orientação. O que falta é diagnóstico e uma mensagem útil.

## 2. O que a documentação oficial diz (página de tratamento de erros da Graph API, lida hoje)
- **190**: token expirado ou inválido. Subcódigos: **458** app não instalado/autorizado; **459** usuário em checkpoint (resolver em facebook.com); **460** senha alterada; **463** expirado, revogado ou inválido; **467** inválido. Também **464** (usuário não confirmado) e **492** (sessão inválida: o usuário do token de Página não tem função adequada).
- **200–299**: "permissão da API (valores múltiplos, conforme a permissão)": a permissão não foi concedida ou foi removida. **A página não lista subcódigos para 200.**
- **10**: permissão da API negada. **102**: sessão inválida (verificar o subcódigo).
- **4 e 17**: excesso de chamadas, esperar e tentar de novo. **368**: bloqueio temporário por violação de políticas.
- Códigos 32, 613, 80002, 80006 e 100 **não estão nessa página**; o detalhe de limite de taxa está em outro guia (não lido).

## 3. O caso observado na `@elaniacosta.cake`
- HTTP 400, tipo `OAuthException`, **código 200, sem subcódigo**, mensagem "Cannot call API for app 1074649935631457 on behalf of user …" (duas ocorrências, com `fbtrace_id` `AynlwwxJxfTlw1sTB4jVBBw` e `AYCNHHiQEYPmk6CrCYEJiky`).
- **Não encontrei fonte oficial** que explique essa mensagem exata. O que se sabe: ocorreu com o app em modo de desenvolvimento; a conta aparecia como Testadora do Instagram **Pendente** na primeira captura do painel e **aceita** na segunda, e o erro **continuou** na leitura feita depois do aceite; a reconexão por login também falhou na tela da Meta ("Could not connect"), antes de voltar ao DaBiChat. Uma Testadora de aplicativo que existia antes não aparecia mais na lista, mas isso vem do meu registro da sessão, não de uma verificação.
- **Leitura de 09/11/2026 (`GET /debug_token`, só leitura):** o token dela é do tipo `SYSTEM_USER`, `is_valid = true`, e o `user_id` é exatamente o número citado na mensagem de erro, mas a lista de **escopos está vazia** (nas outras duas contas há 3 permissões + `public_profile`). Isso combina com "permissão não concedida ou removida" (faixa 200–299), e não com token inválido (190).
- Portanto a **causa continua não comprovada** (sabemos que os escopos sumiram, não por quê). Não dá para afirmar que 200 signifique "reconectar".

## 4. Classificação proposta (sem presumir)

| Resposta da Meta | Tratamento proposto |
|---|---|
| 190 + 463/467/458/460 | Credencial inválida: `NEEDS_RECONNECT` (como hoje) |
| 190 + 459/464 | **Não** marcar como inválida: o usuário precisa resolver o checkpoint no Facebook; mostrar essa instrução |
| 190 sem subcódigo | Manter `NEEDS_RECONNECT` (documentado como token expirado) |
| 200–299 / 10 | **Não** mudar a credencial automaticamente. Guardar `code`, `subcode`, `fbtrace_id` e uma mensagem segura; exibir "A Meta recusou o acesso desta conta (código X). Isso pode envolver permissão, função no app ou autorização." e oferecer reconectar **como opção**, não como obrigação |
| 4/17/368 e demais limites | Transitório: tentar de novo com espera; não mexer na credencial |
| 5xx / rede | Transitório (já tratado como `TransientError` no worker) |

## 5. Mudanças técnicas propostas (para implementar depois de você aprovar)
1. Estender `MetaApiError` com `fbtraceId` e a mensagem original **já redigida** (sem token).
2. Função única de classificação `classifyMetaError({http, code, subcode})` com resultado: `INVALID_CREDENTIAL`, `USER_ACTION`, `PERMISSION`, `RATE_LIMIT`, `TRANSIENT`, `OTHER`; usada pela API e pelo worker.
3. Novo estado visível (por exemplo `ATTENTION`) ou campo de último erro, sem derrubar a credencial, para o caso `PERMISSION`.
4. Entregas em `PERMISSION`: `HELD`/`FAILED` com motivo claro, **sem retry automático**; reprocessamento só por ação explícita.
5. Alerta se houver repetição **[N vezes — decisão]**.
6. Testes por combinação código/subcódigo, incluindo o caso observado (200 sem subcódigo não muda a credencial).
7. Ação "verificar assinatura" (GET `subscribed_apps`) na página Contas, para diagnosticar sem alterar nada.

## 6. Estado do dado atual
A credencial da `@elaniacosta.cake` está `NEEDS_RECONNECT` por decisão sua (alteração manual feita antes desta revisão). Pela proposta acima, um erro 200 isolado não a marcaria assim; o estado atual permanece até você decidir.
