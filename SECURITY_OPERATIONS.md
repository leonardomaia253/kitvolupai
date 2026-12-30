# Controles administrativos e financeiros

## Segundo fator administrativo

Entre novamente na conta administrativa e abra /admin/. No primeiro acesso, use a chave operacional existente para cadastrar o autenticador. Copie a chave exibida uma única vez para um aplicativo TOTP com período de 30 segundos e seis dígitos. Valide o código para abrir os controles por dez minutos. Guarde a chave em um gerenciador seguro.

O cadastro exige a chave operacional e uma sessão criada nos últimos 15 minutos. Para recuperar um autenticador perdido, um operador autorizado da infraestrutura deve validar a identidade por canal independente e remover o registro correspondente de admin_mfa e admin_stepup_attempt no D1. Depois, faça novo cadastro. Não compartilhe a chave TOTP ou a chave operacional em chamados.

## Repasses e propostas

O orçamento mensal global de repasses inclui a taxa prevista. Configure PARTNER_MONTHLY_PAYOUT_BUDGET_CENTS em centavos. O padrão é R$ 10.000. O limite diário e o teto por repasse continuam ativos. Divergências e padrões de múltiplas organizações do mesmo responsável geram revisão em /admin/financeiro/. Um operador deve conferir os dados no provedor antes de liberar a automação.

Propostas vinculadas à organização aplicam a política salva e consomem cada aprovação uma vez. A margem usa o custo informado pelo responsável pela proposta. A plataforma não consegue verificar custos declarados sem uma fonte contábil integrada. Documentos criados fora da plataforma permanecem fora desse controle.

## Custos e documentos

As reservas de IA mantêm estimativas conservadoras. Configure AI_INPUT_MICRO_BRL_PER_1K e AI_OUTPUT_MICRO_BRL_PER_1K com os preços efetivos convertidos para microreais por mil tokens. Quando o provedor retorna contagens, elas são registradas sem conteúdo e a reserva aumenta se necessário. Concilie os valores com as faturas do provedor em /admin/. Sem tarifas configuradas, o custo permanece estimado.

A biblioteca compartilhada indexa o conteúdo de TXT, Markdown e CSV. Para PDF e DOCX, o índice usa o nome do arquivo. A extração enviada pelo navegador deixa de ser tratada como conteúdo verificado. Os arquivos originais permanecem disponíveis para download.

Ferramentas locais podem ser executadas fora do Kit. As cotas protegem operações do servidor e recursos pagos, sem impedir a execução de código aberto no dispositivo.
