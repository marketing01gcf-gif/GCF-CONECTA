/**
 * D557 — as justificativas prontas de cada janela que pede motivo. "Outro motivo" não entra na lista: a tela sempre o oferece no
 * fim e abre o texto. O servidor continua recebendo só o texto, com as mesmas regras de tamanho.
 * Onde o cliente lê o motivo (comprovante, complemento e acesso), a frase é escrita para ele e sem ponto no fim.
 */
export const MOTIVOS = {
  /** Marcar o passo com documento obrigatório do cliente em aberto (D540 e D547) */
  FALTA_DO_CLIENTE: ['Recebido por outro canal', 'Não precisa este mês'],
  /** Concluir o envio dos arquivos quando o sistema não consegue ler (D541) */
  ARQUIVO_NAO_LIDO: ['Conferi o CNPJ e o mês em cada arquivo', 'Arquivo escaneado, conferido com o original'],
  DESFAZER_PASSO: ['Marcado por engano', 'Falta documento ou guia', 'A apuração precisa ser refeita'],
  VOLTAR_ETAPA: ['Falta documento do cliente', 'A guia precisa de correção', 'Situação mudada por engano'],
  GUIA_VENCIDA: ['Guia já paga, só para o histórico', 'O cliente já recebeu por outro canal'],
  CANCELAR_ENTREGA: ['Valor ou vencimento errado', 'Arquivo de outro mês', 'Arquivo de outra empresa', 'Documento repetido'],
  MARCAR_SEM_MOVIMENTO: ['O cliente informou que não faturou', 'Nenhuma nota no mês'],
  DESMARCAR_SEM_MOVIMENTO: ['O cliente enviou notas do mês', 'Marcado por engano'],
  TROCAR_FISCAL_DO_GRUPO: ['Equilibrar as empresas entre os fiscais', 'Fiscal ausente (férias ou atestado)', 'Pedido do cliente'],
  DESCARTAR_ITEM: ['A empresa não é cliente do escritório', 'Documento repetido', 'Arquivo de outro mês', 'Não é um documento fiscal'],
  /** O cliente lê os quatro a seguir */
  RECUSAR_COMPROVANTE: ['O comprovante é de outra guia', 'O valor pago é diferente do valor da guia', 'É um agendamento, e não o pagamento', 'O arquivo está ilegível ou incompleto'],
  PEDIR_COMPLEMENTO: ['O arquivo está ilegível ou cortado', 'Faltam páginas no arquivo', 'O documento é de outro mês', 'O documento é de outra empresa', 'Não é o documento pedido'],
  RECUSAR_ACESSO: ['Não foi possível confirmar o seu vínculo com a empresa', 'Pedido repetido'],
  REVOGAR_ACESSO: ['Não trabalha mais na empresa', 'A empresa pediu para retirar o acesso', 'Fim do contrato com o escritório'],
} as const satisfies Record<string, readonly string[]>;

export const OUTRO_MOTIVO = 'Outro motivo';
