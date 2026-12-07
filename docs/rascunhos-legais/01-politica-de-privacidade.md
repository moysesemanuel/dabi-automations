# Política de Privacidade do DaBiChat — RASCUNHO

> **Rascunho técnico para revisão jurídica.** Não é aconselhamento jurídico. Itens em **[COLCHETES]** são decisões ou dados que não existem no código e que não foram inventados aqui. Bases legais e papéis (controlador/operador) são **propostas** a validar com advogado.

**Última atualização:** [DATA]

## 1. Quem somos
O DaBiChat é um produto da marca **DaBi Tech**, operada por **57.936.721 MOYSES EMANUEL COSTA SILVA - ME** (razão social identificada; **confirmar a grafia exata no comprovante oficial da Receita Federal antes de publicar**), CNPJ **57.936.721/0001-25**, responsável **Moyses Emanuel Costa Silva**, Curitiba/PR. Endereço completo: **[A DEFINIR]** (não publicar endereço residencial sem autorização). Site institucional: dabitech.com.br.
Contato institucional, suporte, privacidade (LGPD) e pedidos de exclusão de dados: **contato@dabitech.com.br**. Encarregado (DPO): **[A DEFINIR]**.

O DaBiChat permite que o cliente automatize respostas a comentários do Instagram: quando alguém comenta uma palavra-chave em uma publicação, o serviço envia uma mensagem direta e, opcionalmente, uma resposta pública, usando a API oficial da Meta.

## 2. Dois papéis diferentes
- **Dados da conta do cliente** (e-mail, nome, equipe, configurações): somos **controladores** *(proposta; validar)*.
- **Dados de quem comenta nas publicações do cliente**: tratamos em nome do cliente, que decide o uso. Somos **operadores** *(proposta; validar)*. O cliente é responsável por ter base legal para contatar essas pessoas.

## 3. Quais dados tratamos
**Do usuário do painel:** e-mail, nome (opcional), senha (guardada apenas como hash), papel na organização, registros de acesso e de ações relevantes (auditoria).
**Do convidado:** e-mail e papel do convite.
**Da conta do Instagram conectada:** ID e nome de usuário da conta profissional; token de acesso (guardado criptografado); permissões concedidas; publicações (ID, link, legenda, tipo).
**Das automações:** palavras-chave, textos das mensagens, links e títulos de botões configurados pelo cliente.
**De quem comenta:** conteúdo do webhook enviado pela Meta, que inclui o ID e o nome de usuário do autor e o texto do comentário; o identificador do destinatário da mensagem enviada e o resultado do envio.
**Técnicos:** endereço IP e e-mail usados no controle de tentativas de login; cookie de sessão.

Não recebemos a sua senha do Instagram ou do Facebook: a autorização acontece no site da Meta. Não lemos mensagens recebidas no Instagram.

## 4. Para que usamos (e base legal proposta)
| Finalidade | Base legal (LGPD) — a validar |
|---|---|
| Criar e manter a conta, autenticar | Execução de contrato (art. 7º, V) |
| Executar as automações configuradas | Execução de contrato; para dados de terceiros, atuamos por instrução do cliente |
| Segurança, prevenção a fraude, limitação de tentativas de login, auditoria | Legítimo interesse (art. 7º, IX) |
| Cumprir obrigações legais | Obrigação legal (art. 7º, II) |
| Suporte | Execução de contrato / legítimo interesse |

## 5. Com quem compartilhamos
- **Meta Platforms**, para executar o serviço (autorização, leitura de publicações, assinatura de webhooks e envio de mensagens e respostas).
- **Provedores de infraestrutura** (hospedagem, banco de dados, e-mail): **[LISTAR QUANDO DEFINIDOS]**.
- **Autoridades**, quando exigido por lei.
Não vendemos dados.

## 6. Transferência internacional
**[A DEFINIR conforme a localização da infraestrutura e a da Meta.]**

## 7. Por quanto tempo guardamos
> **Atenção para a revisão:** os prazos abaixo são **decisões preliminares de produto**, ainda **não implementadas**: hoje o sistema não apaga dados automaticamente. Esta seção só pode ser publicada **depois** que a rotina de retenção existir e for verificada. Não são exigências universais da LGPD.

| Categoria | Prazo proposto |
|---|---|
| Eventos de comentários recebidos (incluem ID, nome de usuário e texto de quem comentou) | 30 dias |
| Registros de envio de mensagens e respostas públicas | 90 dias |
| Registros de auditoria | 180 dias |
| Convites expirados, aceitos ou revogados | até 7 dias após o encerramento |
| Credencial do Instagram | enquanto a conta estiver conectada |
| Dados da organização (conta, equipe, automações, publicações) | enquanto a conta existir, ressalvadas obrigações legais |
| Filas temporárias de processamento | até 24 horas (concluídas) e 7 dias (com falha) |

Dados apagados podem permanecer em cópias de segurança até elas serem substituídas; o prazo de rotação dos backups é **[A DEFINIR]**.

## 8. Seus direitos
Você pode pedir confirmação de tratamento, acesso, correção, anonimização ou exclusão, portabilidade, informação sobre compartilhamento e revogação de consentimento (LGPD, art. 18). Veja o procedimento na seção de exclusão de dados abaixo e em https://dabichat.dabitech.com.br/exclusao-de-dados (página prevista; ainda não publicada). Se você apenas comentou em uma publicação, o primeiro contato pode ser com a conta que a publicou, que decide o uso do seu comentário; você também pode nos escrever em **contato@dabitech.com.br**, informando o seu nome de usuário e a publicação.

## 9. Exclusão de dados e desconexão
Há operações diferentes: **desconectar** uma conta do Instagram (para de receber comentários e apaga o token, mantendo o histórico até o prazo de retenção), **excluir** a conta do Instagram ou a organização no DaBiChat, e **excluir dados de uma pessoa** que comentou. **[DESCREVER O FLUXO SOMENTE QUANDO IMPLEMENTADO — ver 03 e 06; hoje essas funções ainda não existem.]** Enquanto não existirem, pedidos são tratados manualmente por **contato@dabitech.com.br**. O cliente também pode remover o acesso do DaBiChat nas configurações de integrações do Instagram/Facebook.

## 10. Segurança
Medidas que existem no sistema hoje: tokens de acesso guardados com criptografia AES-256-GCM, com a chave fora do banco; senhas guardadas com hash bcrypt; validação da assinatura dos webhooks da Meta; estado de autorização de uso único e com expiração de 10 minutos; separação de dados por organização; cookie de sessão `httpOnly`.
Não prometemos ausência de incidentes. Comunicaremos incidentes conforme a lei. **[Acrescentar medidas de infraestrutura somente depois de implantadas e verificadas.]**

## 11. Cookies
Usamos um cookie de sessão necessário ao login (`dabi_session`). **[Atualizar se forem adicionadas ferramentas de análise.]**

## 12. Crianças
O serviço não é destinado a menores de **[IDADE MÍNIMA — decisão jurídica]**.

## 13. Alterações
Avisaremos sobre mudanças relevantes por **[CANAL]**.

## 14. Contato
**contato@dabitech.com.br** — Curitiba/PR — endereço completo **[A DEFINIR]**
