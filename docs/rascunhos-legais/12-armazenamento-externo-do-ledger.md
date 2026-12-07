# E3 — Armazenamento externo do ledger: Cloudflare R2 × alternativas com retenção imutável verificável

> Comparativo para decisão. **Nenhum serviço foi contratado, configurado ou acessado com credenciais.** As fontes são as páginas oficiais lidas em 2026-11-09 (docs do Cloudflare R2, docs do Backblaze B2, guia do S3 Object Lock da AWS). Onde não consegui confirmar um número em fonte oficial, está marcado **(confirmar)**.

## 1. Requisitos (derivados do que você pediu)

1. Nem a aplicação, nem um operador, nem uma credencial vazada podem **alterar ou apagar** entradas durante a retenção.
2. Retenção mínima **maior que a janela do tombstone (180 dias) + margem para restauração.**
3. **Âncora externa do head** (fecha o limite "truncamento do final do ledger").
4. Controle de acesso por função (escrever ≠ ler ≠ administrar).
5. Recuperação de desastre.
6. Custo mensal estimado.

**Retenção recomendada:** `lock ≥ TTL do tombstone (180 d) + idade máxima de backup restaurável (hoje não definida; suponho 90 d) + 30 d` = 300 d → **365 dias** a contar da gravação de cada objeto. Se a política de backups for maior que 90 dias, a conta acima deve ser refeita.

## 2. Fatos verificados

| Item | Cloudflare R2 | Backblaze B2 | AWS S3 |
|---|---|---|---|
| Mecanismo | "Bucket locks": regras por prefixo (idade, data ou indefinido) | Object Lock (modo *governance* ou *compliance*, + legal hold), 1–3.000 dias | Object Lock (modo *governance* ou *compliance*, + legal hold) |
| Retenção pode ser **removida** por quem administra? | **Sim**: a doc descreve remover regra pelo painel, Wrangler e API (`lock remove`; "exclua a regra e use o PUT"). Basta permissão de editar a configuração do bucket. A página lida **não descreve** modo de conformidade irrevogável. | **Não em *compliance***: "não pode ser removida por nenhum usuário"; o prazo só pode ser **estendido**. (Em *governance*, quem tem a capacidade pode alterar.) | **Não em *compliance***: nem o usuário root consegue apagar/sobrescrever; o modo e o prazo não podem ser encurtados; "a única forma é excluir a conta AWS". |
| Versionamento obrigatório | não documentado na página lida | sim (versões de arquivo) | sim |
| API | S3-compatível (parcial) | S3-compatível + nativa | S3 nativa |
| Custo de armazenamento (lista oficial) | US$ 0,015/GB-mês (Standard); operações classe A US$ 4,50/milhão; **egress grátis** | US$ 6,95/TB/30 dias (≈ US$ 0,007/GB-mês); egress grátis até 3× o armazenado | ≈ US$ 0,023/GB-mês em us-east-1 (**confirmar**, e sa-east-1 é mais caro); requisições e egress cobrados |
| Cobrança extra pelo lock | não encontrei | não encontrei | não há taxa específica; a retenção só prolonga o armazenamento |

## 3. Comparação objetiva

| Critério | R2 (bucket lock) | B2 (Object Lock *compliance*) | S3 (Object Lock *compliance*) |
|---|---|---|---|
| Proteção contra **exclusão** durante a retenção | Boa contra erro e contra credencial de objeto (se o token não editar configuração do bucket). **Fraca** contra conta/admin comprometido: remove a regra e depois apaga | **Forte** (irrevogável) | **Forte** (irrevogável, inclusive root) |
| Proteção contra **alteração** | Igual à de exclusão (a regra cobre sobrescrita) | Forte | Forte |
| Retenção ≥ 365 d | sim (regra por idade) | sim (até 3.000 d) | sim |
| Âncora externa do head | possível como **segundo local** | possível | possível |
| Controle de acesso | tokens de API por bucket/prefixo | chaves de aplicação por bucket e capacidades | IAM com política mínima, CloudTrail para auditoria |
| Recuperação de desastre | cópia em outro provedor necessária | cópia em outro provedor necessária | replicação entre regiões (CRR) com Object Lock |
| Custo p/ este volume | ~centavos | ~centavos | ~centavos |

**Conclusão objetiva sobre o R2:** é barato e simples, mas, pelo que a documentação descreve, a retenção é uma regra **revogável** por quem tem permissão de configuração do bucket. Isso não satisfaz "retenção imutável verificável" contra o cenário que mais importa aqui (conta comprometida). Serve como **réplica/cache**, não como fonte de verdade.

## 4. Recomendação

- **Fonte de verdade:** S3 com Object Lock em **modo compliance**, versionamento ligado, retenção de 365 dias por objeto, criptografia no lado do servidor, bloqueio de acesso público, região a decidir (sa-east-1 reduz latência; us-east-1 é mais barato; os dados são IDs pseudonimizados).
- **Âncora do head em outro provedor e outra conta:** B2 com Object Lock *compliance* (mesma retenção). Falhas de um provedor/conta não derrubam a verificação.
- **Opcional:** R2 como réplica de leitura rápida para a reconciliação (sem papel de segurança).
- Alternativa mais simples (se preferir **um** provedor): B2 *compliance* como fonte de verdade e âncora em um segundo bucket de **outra conta B2**. Perde-se independência de provedor.

## 5. Desenho de gravação (objetos são imutáveis; não existe "append")

- **Um objeto por linha do ledger**: `ledger/<seq com 12 dígitos>.json` (mesmo conteúdo e hash de hoje: `seq`, `prev`, `hash`, fase, `ref`, itens). Gravação com *condicional* (`If-None-Match: *` no S3) para impedir dois escritores no mesmo `seq`; o escritor é só o executor sob a trava de lease.
- **Durabilidade antes da transação**: a `intent` só retorna depois do PUT confirmado (hoje, o fsync). Latência esperada por lote: dezenas a poucas centenas de ms, aceitável com lote ≤ 10.
- **Âncora**: ao final de cada execução, grava-se `anchor/<seq>.json` = `{seq, hash, at}` no segundo provedor. O gate compara: ledger principal × âncora × head do `RetentionRun`. Truncar o final do ledger passa a ser detectado (a âncora tem seq maior).
- **Leitura para restauração**: listar por prefixo, ordenar por `seq`, verificar cadeia e comparar o último `hash` com a âncora.
- **Cache local**: o arquivo atual continua como espelho de escrita; a verdade é o armazenamento externo.

## 6. Controle de acesso proposto

| Função | Permissões | Observações |
|---|---|---|
| `ledger-writer` (executor) | `PutObject` em `ledger/*` e `anchor/*`; **sem** `DeleteObject*`, `PutObjectRetention`, `PutBucketPolicy`, `PutObjectLockConfiguration` | credencial só no worker de retenção |
| `ledger-reader` (reconciliação/auditoria) | `GetObject`, `ListBucket` | usada em restauração e em verificação periódica |
| `ledger-admin` (humano) | administração do bucket com MFA; em *compliance*, nem ele reduz a retenção | uso excepcional e auditado (CloudTrail) |

Credenciais separadas do restante da aplicação; nenhuma delas no repositório.

## 7. Recuperação de desastre

1. Perda do provedor primário: a âncora e a réplica permitem validar o ledger recuperado; a cadeia de hashes prova a integridade.
2. Perda da conta/credencial de escrita: o ledger continua legível; criar nova credencial de escrita; o próximo `seq` continua a cadeia.
3. Perda do banco (restauração): reconciliação a partir do ledger conforme `09` e `10`.
4. Teste periódico de restauração (trimestral) incluído no runbook.

## 8. Custo mensal estimado

Volume medido a partir do formato real: ≈ 90 bytes por item por linha (ID em claro); com HMAC (≈ 120 bytes). Cada comentário excluído gera 2 linhas (`intent` + `done`) ⇒ **≈ 0,25 GB por milhão de comentários/ano** (HMAC). Número de objetos ≈ 2 por lote de 10 ⇒ ≈ 200 mil objetos por milhão de comentários.

| Cenário | R2 | B2 | S3 (us-east-1, confirmar) |
|---|---|---|---|
| 100 mil comentários/ano (0,025 GB, ~20 mil objetos) | < US$ 0,10 | < US$ 0,05 | < US$ 0,10 |
| 1 milhão/ano (0,25 GB, ~200 mil objetos) | ~ US$ 1 (principalmente operações) | ~ US$ 0,10 | ~ US$ 1–2 |
| 10 milhões/ano (2,5 GB, ~2 milhões de objetos) | ~ US$ 10 | ~ US$ 1 | ~ US$ 12–20 |

Mais a âncora (um objeto pequeno por execução): desprezível. **Nenhuma opção custa relevante no volume atual; a decisão é por garantia, não por preço.** Se o número de objetos incomodar, a gravação pode agrupar várias linhas por objeto (segmentos) sem mudar a cadeia.

## 9. O que ainda preciso confirmar antes de contratar

1. Preços vigentes da região escolhida na calculadora oficial da AWS (não consegui ler a página dinâmica).
2. Se o B2 aceita escrita condicional equivalente a `If-None-Match` (senão, a unicidade de `seq` fica só pela trava de lease + pelo lock).
3. A política de backups do banco (idade máxima restaurável), que define a retenção mínima.
4. Se o R2 passou a oferecer modo de conformidade irrevogável depois da documentação que li (atualizada em 28/10/2026).

## 10. Decisão pedida a você

Escolher: (A) S3 *compliance* + âncora B2 *compliance* (recomendado), (B) B2 + segunda conta B2, ou (C) manter R2 apenas como réplica e escolher outra fonte de verdade. Região e retenção (365 d proposto).
