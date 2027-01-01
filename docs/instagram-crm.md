# Integração do Instagram com o CRM

## Experiência no Hub

O Kanban Comercial existente recebe um cartão em Novo lead, com título “Barbearia · @perfil”, origem Redes sociais, serviço Presença Digital e estimativa de R$ 197. Sem nome de usuário, o título usa uma referência curta. O campo de responsável fica livre. Os parâmetros da campanha ficam no lead, sem atribuição automática de campanha, criação de venda ou reserva de vaga.

Um comentário de uma conta externa contendo BARBA197 como palavra isolada, em publicação vinculada à regra ativa escolhida, gera uma nota. Um novo comentário do mesmo perfil acrescenta outra nota ao cartão aberto. Comentários repetidos são idempotentes. Cartões fechados, arquivados ou anonimizados são preservados. O pedido de prévia independe da entrega de DM. Sem ID de autor o evento é ignorado. O canal não importa histórico.

## Configuração futura

Manter HUB_INSTAGRAM_ENABLED ausente ou false nos dois serviços. Ativação, publicação e envios precisam de autorização separada. Nunca colocar valores secretos no Git. Para homologação, usar apenas dados sintéticos e chaves exclusivas por ambiente.

- Hub e worker compartilham HUB_INSTAGRAM_SECRET, segredo aleatório de pelo menos 32 caracteres. Ambos exigem HUB_INSTAGRAM_ENABLED=true para operar. O Hub ainda respeita HUB_CRM_ENABLED.
- Apenas no worker, HUB_INSTAGRAM_ORIGIN é a origem HTTPS do Hub sem barra final. HUB_INSTAGRAM_ORG é o ID interno da organização, HUB_INSTAGRAM_ACCOUNT é o ID externo da conta profissional do Instagram e HUB_INSTAGRAM_AUTOMATION é o ID interno da regra BARBA197. Usar uma regra exclusiva da campanha. HUB_INSTAGRAM_ID_KEY é uma chave aleatória estável e diferente do segredo de transporte, com pelo menos 32 caracteres. Alterá-la muda os identificadores e pode criar duplicatas.
- Manter INSTAGRAM_SEND_ENABLED, INSTAGRAM_RESUME_PENDING_ENABLED e INSTAGRAM_PUBLIC_REPLY_ENABLED em false. O CRM independe dessas opções. Outras regras ativas com envio desligado podem criar entregas retidas. Não retomar pendências antigas em lote.
- O worker usa a fila BullMQ existente em Redis com uma fila lógica separada. Enfileira só o ID interno do evento. Revalida a origem, a regra, a retenção e a publicação antes do POST assinado. O Hub recebe referências pseudônimas, horário, campanha e, se disponível, o nome de usuário público. Não recebe texto livre ou tokens da Meta. O nome de usuário é dado pessoal. Rever finalidade e retenção antes de conectar a conta real.
- A assinatura é válida por cinco minutos. Eventos com mais de 24 horas são ignorados. Até seis tentativas de entrega após enfileiramento. Na regra reservada, uma falha de inclusão é propagada ao job de origem. A integração não repete mensagens privadas. Monitorar logs [crm] durante a homologação.
- Para interromper, desligar os dois interruptores e reiniciar os serviços. Conferir trabalhos pendentes antes de religar.

## Revisão padrão da campanha

HUB_INSTAGRAM_AUTOMATION reserva a regra BARBA197 para o CRM. Na publicação vinculada, ela tem precedência sobre outras palavras correspondentes. Por padrão o worker encerra o processamento antes de reservar mensagens privadas ou respostas públicas. A falta de fila gera falha sem envio. PROCESSED indica encaminhamento à fila do CRM, sem confirmar recebimento pelo Hub. Conferir também falhas do BullMQ.

No Hub, aplicar as migrações 0009 e 0010 e configurar HUB_INSTAGRAM_DRAFTS=true para criar sugestões pendentes. A aprovação autoriza apenas cópia manual. Para pausar, manter o identificador da regra e desligar os interruptores de integração e de envio. Remover o identificador devolve a regra ao fluxo normal de mensagens. Nunca reativar entregas retidas sem revisão separada.

## Demonstração semiautomática opcional

Desligada por padrão. Requer HUB_INSTAGRAM_AUTO_DEMO=true no worker e no Hub, integração habilitada, conta, organização e regra BARBA197 correspondentes, DM ativa e INSTAGRAM_SEND_ENABLED=true. Este último interruptor é global. Conferir as demais regras ou isolar o worker antes de qualquer ativação. Não habilitar resposta pública ou retomada para esta campanha.

Aceita BARBA197 ou Quero BARBA197, sem distinção de caixa, com espaços, ponto ou exclamação ao final. Outras frases com a palavra seguem para revisão. O worker confere o evento original e envia ao Hub um pedido assinado com requestDemo. Exige 204 e x-dabi-demo igual ao ID daquela interação. Se o Hub negar, falhar ou estiver desatualizado, não envia. O worker usa o modelo oficial e a reserva por comentário, sem resposta pública. Somente MessageDelivery confirma o resultado. Nunca reprocessar automaticamente resultados incertos.

Não há leitura de mensagens do Direct nem atendimento de IA nesta etapa. A desativação conserva HUB_INSTAGRAM_AUTOMATION e desliga HUB_INSTAGRAM_AUTO_DEMO nos dois serviços.
