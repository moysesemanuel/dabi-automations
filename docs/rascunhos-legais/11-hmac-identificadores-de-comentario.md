# E3 — HMAC-SHA256 para identificadores de comentário (tombstones e ledger): proposta

> **Nada foi aplicado.** Sem migração de schema, sem alteração de ingestão, worker ou retenção, sem variável de ambiente nova em uso. O que existe é um módulo puro e testado, ainda não referenciado por nenhum fluxo: `packages/config/src/comment-key.ts` (exportado por `@dabi/config`), com 11 testes em `apps/worker/src/comment-key.spec.ts`.

## 1. Chave e formato do token

- Chave **própria**: `COMMENT_ID_HMAC_KEYS`, no formato `v1:<chave>[,v2:<chave>…]`, cada chave com ≥ 32 caracteres. `COMMENT_ID_HMAC_ACTIVE=v2` escolhe qual versão **escreve**.
- Independência: o carregador **recusa** chave igual (ou contida) a `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `AUDIT_HMAC_KEY`, `RATE_LIMIT_HMAC_KEY`, `META_APP_SECRET`, e chaves repetidas dentro do chaveiro.
- Token: `v<N>.` + base64url( HMAC-SHA256(chave, `"dabi/comment-id/1\0"` + commentId) ) — 43 caracteres de HMAC. Prefixo de domínio impede reutilizar o mesmo HMAC para outra finalidade. Determinístico (mesmo comentário + mesma chave ⇒ mesmo token) e não contém o ID em claro. Vetor de teste fixo, calculado de forma independente em Python, trava o formato.

## 2. Schema proposto (NÃO aplicado)

Estado atual no `dabi`: `IdempotencyTombstone` com **0 linhas**. Mesmo assim, proponho **expandir e depois contrair**, para nunca destruir dado:

```sql
-- Migração M-a (aditiva)
ALTER TABLE "IdempotencyTombstone" ADD COLUMN "commentKey" TEXT;
ALTER TABLE "IdempotencyTombstone" ADD COLUMN "keyVersion" TEXT;
ALTER TABLE "IdempotencyTombstone" ALTER COLUMN "commentId" DROP NOT NULL;
CREATE UNIQUE INDEX "IdempotencyTombstone_commentKey_key" ON "IdempotencyTombstone"("commentKey");
ALTER TABLE "IdempotencyTombstone" ADD CONSTRAINT "IdempotencyTombstone_identifier_chk"
  CHECK (("commentId" IS NOT NULL) <> ("commentKey" IS NOT NULL)); -- exatamente um identificador

-- Migração M-b (só depois de o código usar commentKey e de uma verificação; separada e com autorização própria)
-- ALTER TABLE "IdempotencyTombstone" DROP COLUMN "commentId";  -- protegida por DO $$ … RAISE EXCEPTION se houver linha com commentId
```

- `keyVersion` é redundante com o prefixo do token, mas permite índice/auditoria por versão sem varrer texto.
- Um mesmo comentário pode ter tombstone em duas versões durante uma rotação; é inofensivo (as duas expiram). A unicidade é por token.
- **Ledger:** `commentId` passa a ser o token; as linhas antigas (sem versão) continuam legíveis; hash da cadeia não muda de lógica.
- Operacionais (`MessageDelivery.commentId`, `PublicReply.commentId`, `AutomationEvent.providerEventKey`) continuam com o ID em claro: são necessários para operar e vivem ≤ 90 dias. Só os registros **longos** (tombstone 180 d e ledger 365 d) passam a pseudônimo.

## 3. Rotação

1. **Adicionar** `v2` ao chaveiro, **sem** ativá-la, e implantar em API, worker e retenção (todos passam a *aceitar* v1 e v2).
2. **Ativar** `v2` (`COMMENT_ID_HMAC_ACTIVE=v2`). Implantações parciais são seguras: todo leitor já aceita as duas.
3. **Manter v1** no chaveiro por **TTL do tombstone (180 d) + margem (30 d)** contados da última gravação com v1; só então remover.
4. **Reverter** é trocar o `ACTIVE` de volta.
5. Não existe *re-chaveamento* de tombstones antigos: o tombstone **não guarda o ID em claro** (essa é a propriedade desejada), logo não se pode recalcular o token com a chave nova. A proteção antiga vale pelo prazo dela, com a chave antiga mantida.
6. Chave comprometida: rotacionar como acima; o impacto é permitir a quem tiver **também o banco** testar se um ID conhecido consta, nada além.

## 4. Compatibilidade entre ingestão, worker e retenção

| Componente | Escrita | Consulta |
|---|---|---|
| Ingestão (API) | — (não cria tombstone) | `commentKey IN (tokens de todas as versões aceitas)`, depois de criar o evento (mesma reconferência de hoje) |
| Worker (claim atômico) | — | o `NOT EXISTS (… commentKey = ANY($tokens) …)` recebe o array de tokens; mesmo SQL atômico |
| Retenção | tombstone com token da versão ativa (`GREATEST` na expiração, como hoje) e ledger com o token | idem |
| Reconciliação | recria tombstone por token | localiza linhas ressuscitadas varrendo as tabelas operacionais restauradas **calculando o token de cada `commentId`** (≈ 1 milhão de HMACs em ~1 s, medido). Custo O(tabela), sem coluna extra |

Durante a transição (M-a aplicada, M-b não), os leitores consultam **os dois** campos (`commentId` legado **ou** `commentKey`), então nenhuma proteção existente se perde.

## 5. Chave indisponível: nunca falha em silêncio

`loadCommentKeyRing` lança `CommentKeyUnavailableError` se o chaveiro faltar, estiver vazio, mal formatado, com chave curta/repetida/não independente, ou se a versão ativa não existir. Não há alternativa "sem HMAC". Comportamento por componente (a implementar após aprovação):

| Componente | Sem chave válida |
|---|---|
| Inicialização (API e worker, em produção) | recusa subir, como já é com `AUDIT_HMAC_KEY` |
| Ingestão | responde **5xx** ao webhook (a Meta reenvia); não grava evento sem poder checar duplicidade |
| Worker | o job falha de forma recuperável (`held:comment-key-unavailable`), sem claim e **sem envio**; tenta de novo quando a chave voltar |
| Retenção | `EXECUTE` aborta; o dry-run informa `comment_key: unavailable` |

## 6. Procedimento quando a chave estiver indisponível

1. **Conter:** as três flags de envio/retomada permanecem desligadas (já é o estado); retenção desabilitada.
2. **Restaurar a chave** do cofre/cópia de custódia (duas cópias independentes, uma offline) e reiniciar. É o caminho normal.
3. **Se a chave foi perdida de forma definitiva:** os tokens existentes não podem mais ser comparados. Criar `v(N+1)` como única chave e registrar a data `D` (*piso de proteção*). A proteção contra duplicidade dos comentários anteriores a `D` deixa de existir; para cobrir a janela, comentários cujo horário na Meta seja anterior a `D` devem ser **descartados** (não processados), e o reenvio de webhooks pela Meta é limitado no tempo (**confirmar o período na documentação da Meta**). O ledger permanece íntegro, mas as entradas antigas só servem para auditoria de cadeia.
4. Registrar o incidente no log de auditoria e rever a custódia da chave.

## 7. Decisões e riscos

- A custódia da chave passa a ser requisito de segurança operacional (perda = janela sem proteção); por isso o item 2 acima.
- Uma chave dedicada só protege se não vazar junto com o banco: manter fora do repositório e fora do backup do banco.
- Alternativa descartada: HMAC apenas no ledger e ID em claro no tombstone — mantém o dado identificável por 180 dias.
- Pedido: aprovar o schema M-a e o chaveiro versionado antes de qualquer migração; M-b só depois.
