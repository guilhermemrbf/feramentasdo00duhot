# Arquitetura da Mousefy Connect para Stories com link

## Primeira entrega

TanStack Start e React permanecem no Automatic Post. Supabase mantém os lembretes e a agenda existentes. O Chrome Manifest V3 mantém um rascunho operacional local por perfil e devolve declarações ao Automatic Post. O Meta Business Suite recebe o agendamento com figurinha pelo compositor oficial. A interface usa componentes da Mousefy.

### Transporte e dados

| Operação | Acesso | Entrada | Retorno | Telas |
| --- | --- | --- | --- | --- |
| Enviar lote ao Chrome | Administrador com permissão de editar a operação | ID da operação e conta, @, vídeo por nome, horário, link, título e posição | Lote aceito e painel aberto | S02 → S03 |
| Buscar confirmações | Mesmo perfil Mousefy, operação e conta | Conta selecionada e ID do usuário da Mousefy | Comprovante local validado contra a agenda | S03 → S04 |
| Registrar agendamento ou publicação | Operador na extensão após conferir a Meta | ID do Story, @ e conferência explícita | Estado informado pelo operador | S05 → S04 |

Nenhuma nova tabela ou rota HTTP nesta entrega. A integração usa mensagens diretas do domínio oficial ao ID da extensão. O worker valida origem, rota e formato. A extensão guarda apenas metadados, sob um perfil local Mousefy por vez. Mudar o usuário da instalação exige limpar os lotes locais. Os comprovantes no Automatic Post continuam na sessão da aba. O caminho de mídia continua pela biblioteca da conta, com acesso autorizado já existente.

A reentrega preserva o registro de itens idênticos e recusa alterar itens já confirmados. As operações do worker são serializadas. Datas têm fuso explícito no transporte e são exibidas no fuso do navegador. O agendador do Business Suite fica responsável pelo horário após a confirmação humana, inclusive com o Chrome fechado.

### Segunda etapa condicionada ao piloto

A fila compartilhada entre dispositivos pede persistência no servidor, instalação revogável e reserva por tarefa com prazo. Nessa etapa, ligar cada tarefa a workspace, conta e lembrete existente, usar identificador único e guardar eventos de envio. Falhas ambíguas ficam em revisão. A API pública da Meta não oferece criação da figurinha nativa. O envio desassistido só entra após confirmação de um método autorizado.

### Homologação

Validar a troca de conta, isolamento, retomada, mensagens de origem externa e repetições com Chromium e dados de teste. No piloto real, abrir o Automatic Post no Chrome com a extensão instalada, programar dois vídeos em dois perfis autorizados, anotar horários e clicar nos links após a publicação. Medir intervenções desde o envio do lote até a atualização do painel.
