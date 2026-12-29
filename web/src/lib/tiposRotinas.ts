import type { AndamentoDoMes } from '@shared/checklistEmpresa';
import type { StatusPagamento, StatusRotina, TipoEntrega } from '@shared/dominio';
import type { EtapaDoCliente, EtapaDoClienteInfo } from '@shared/etapaCliente';
import type { SituacaoDoPrevisto } from '@shared/documentosApuracao';
import type { GrupoComNumero } from '@shared/grupo';
import type { SituacaoCompetencia } from '@shared/competencia';
import type { ArquivoInfo } from '../components/arquivos';

export type MotivoAtraso = 'CLIENTE' | 'INTERNO' | null;

export interface EntregaCliente {
  id: string;
  tipo: TipoEntrega;
  /** D508 — nome do tipo, do jeito que o cliente lê ("Guia DAS") */
  tipoNome: string;
  titulo: string;
  valorCentavos: number | null;
  vencimento: string | null;
  observacao: string | null;
  publicadoEm: string;
  confirmadaEm: string | null;
  /** Quem da empresa confirmou o recebimento (primeira confirmação) */
  confirmadaPor?: string | null;
  /** O documento já foi aberto (pré-visualizado ou baixado) — abrir não confirma */
  aberta?: boolean;
  /** "Confirmar recebimento" desta guia (depois de aberta, sem confirmação ainda) */
  podeConfirmar?: boolean;
  /** Bloco 8.6 — selo "Novo": disponibilizado e ainda não visualizado nem baixado pelo cliente */
  novo?: boolean;
  arquivos: ArquivoInfo[];
  /** Bloco 5 — guia substituída por uma atualizada (fica no histórico) */
  substituida?: boolean;
  vencida?: boolean;
  /** Download bloqueado para o cliente (o servidor também bloqueia, HTTP 422) */
  bloqueio?: { codigo: 'GUIA_VENCIDA' | 'GUIA_SUBSTITUIDA'; mensagem: string } | null;
  pagamento?: PagamentoCliente | null;
}

export interface PagamentoCliente {
  status: StatusPagamento;
  controle: boolean;
  data: string | null;
  informadoEm: string | null;
  recusaMotivo: string | null;
  podeInformar: boolean;
  podeAnexar: boolean;
  comprovantes: ArquivoInfo[];
  /** D356 — até quando enviar o comprovante (vencimento + 5 dias); nulo quando não falta comprovante */
  prazoComprovante: string | null;
  comprovanteAtrasado: boolean;
}

/** D520 — guia que venceu sem pagamento: saiu da página do cliente e espera a nova, com juros */
export interface GuiaVencidaCliente {
  id: string;
  titulo: string;
  vencimento: string | null;
  recusaMotivo: string | null;
  podeInformar: boolean;
  rotina: { id: string; nome: string; competencia: string };
}

/** Guia pendente de pagamento (dashboard do cliente, todas as competências) */
export type GuiaPendente = EntregaCliente & { rotina: { id: string; nome: string; competencia: string } };

export interface SolicitacaoCliente {
  id: string;
  titulo: string;
  instrucoes: string | null;
  obrigatorio: boolean;
  /** D351 — até quando enviar: o prazo do pedido ou, sem ele, a data da rotina; null se não falta enviar */
  prazoEnvio: string | null;
  status: string;
  motivoRecusa: string | null;
  arquivos: ArquivoInfo[];
}

/** D408 — documento que a tributação da empresa pede nesta rotina */
export interface DocumentoDaApuracao {
  tipo: TipoEntrega;
  nome: string;
  situacao: SituacaoDoPrevisto;
  /** Rotina onde o documento está (o termo pode ter sido publicado em outro mês) */
  rotinaId: string | null;
}

export interface RotinaCliente {
  id: string;
  nome: string;
  descricaoRotina: string | null;
  competencia: string;
  /** Código do status (só para lógica): o rótulo interno nunca aparece ao cliente */
  status: StatusRotina;
  /** Situação em uma frase, na linguagem do cliente */
  etapa: string;
  /** Os 4 passos do cliente (shared/etapaCliente.ts): passo atual, situação e próximo passo */
  etapaCliente: EtapaDoClienteInfo;
  /** Etapa real na visão do cliente (EM_PREPARACAO, ENVIADO, VISUALIZADO...) */
  etapaReal?: string;
  /** D351 — até quando enviar os documentos (regra única no servidor: o prazo do pedido ou, sem ele, a data da rotina) */
  prazoEnvio: string | null;
  vencimentoFiscal: string | null;
  disponibilizadoEm: string | null;
  confirmadoEm: string | null;
  observacoesCliente: string | null;
  atraso: MotivoAtraso;
  documentosEmAtraso: boolean;
  dependeDoCliente: boolean;
  podeConfirmar: boolean;
  documentosPendentes?: number;
  /** Bloco 8.6 — documentos da rotina ainda não abertos pelo cliente */
  documentosNovos?: number;
  entregas: EntregaCliente[];
  guiasVencidas?: GuiaVencidaCliente[];
  /** D408 — o que o escritório envia nesta rotina, com a situação de cada documento (só no detalhe) */
  documentosPrevistos?: DocumentoDaApuracao[];
  solicitacoes?: SolicitacaoCliente[];
}

export interface Dashboard {
  competencia: { chave: string; rotulo: string } | null;
  /** D526 — a barra de andamento do Início */
  andamento?: AndamentoDoMes | null;
  competencias: { chave: string; rotulo: string }[];
  resumo: {
    concluidas: number;
    emAndamento: number;
    aguardandoCliente: number;
    atrasadas: number;
    paraConfirmar?: number;
    total: number;
    /** Quantas rotinas em cada passo do cliente */
    porEtapa?: Record<EtapaDoCliente, number>;
    pagamentosPendentes?: number;
    guiasVencidas?: number;
    documentosNovos?: number;
  };
  rotinas: RotinaCliente[];
  pagamentos?: GuiaPendente[];
  guiasVencidas?: GuiaVencidaCliente[];
  painel?: PainelCliente;
}

/** Bloco 7 — painel do cliente (todas as competências; cada parte respeita o perfil do usuário). */
export interface PainelCliente {
  documentosRecentes: {
    id: string;
    titulo: string;
    tipo: TipoEntrega;
    tipoNome: string;
    disponibilizadaEm: string | null;
    vencimento: string | null;
    valorCentavos: number | null;
    visualizada: boolean;
    novo?: boolean;
    substituida: boolean;
    rotina: { id: string; nome: string; competencia: string };
  }[];
  /** Só o que a equipe adicionou/publicou: pedidos de documento (com o prazo dela) e guias publicadas (vencimento) */
  prazos: { data: string; tipo: 'PRAZO_DOCUMENTOS' | 'GUIA_VENCE'; titulo: string; rotinaId: string; concluido: boolean; atrasado?: boolean; valorCentavos: number | null }[];
  /** `competencia`: a mais recente com pedido pendente ("2026-11"), para onde o "Enviar" leva; null sem pendência */
  pendencias: { documentosPendentes: number; complementosSolicitados: number; competencia: string | null } | null;
  solicitacoes: {
    pedidos: { id: string; tipo: string; status: 'ABERTO' | 'ATENDIDO' | 'ENCERRADO'; criadoEm: string; atendidoEm: string | null; resposta: string | null; guia: string | null; rotina: { id: string; nome: string; competencia: string } | null }[];
    enviosAvulsos: { id: string; titulo: string; status: string; criadoEm: string; rotina: { id: string; nome: string; competencia: string } }[];
  };
}

export interface LinhaPainel {
  id: string;
  status: StatusRotina;
  /** `numero`: D260 — número interno da empresa no escritório */
  empresa: { id: string; numero?: string | null; razaoSocial: string; nomeFantasia: string | null; cnpj: string; regime: string; /** D314 */ grupo?: GrupoComNumero | null; /** D328 */ responsavelFiscal?: { id: string; nome: string } | null };
  rotina: { id: string; nome: string; codigo: string };
  competencia: string;
  responsavel: { id: string; nome: string } | null;
  inicioPrevisto: string | null;
  prazoInterno: string | null;
  vencimentoFiscal: string | null;
  /** Calendário preventivo (meta interna) */
  dataRecomendada: string | null;
  dataRecomendadaOrigem: 'REGRA_GERAL' | 'PREFERENCIA' | null;
  recomendadaNaoAtendida: boolean;
  alertaVencimento: { tipo: 'FIM_DE_SEMANA' | 'FERIADO'; mensagem: string } | null;
  disponibilizadoEm: string | null;
  confirmadoEm: string | null;
  atraso: MotivoAtraso;
  entregas: number;
  prontasParaEnvio: number;
  /** 8.8 — guias importadas aguardando o "Conferir e publicar" */
  aguardandoConferencia?: number;
  /** D356 — guias sem comprovante depois do prazo */
  comprovantesAtrasados?: number;
  /** 8.11 — empresa em alerta de "sem movimento" (só interno) */
  semMovimento?: { meses: number; desde: string; ate: string } | null;
  etapa: string;
  /** D504 — etapas da apuração já marcadas pela equipe (0 a 5) */
  etapasApuracao: number;
  evidencia: string;
  situacaoGestor: string;
  documentosPendentes?: number;
  /** D554 — dos pendentes, quantos são opcionais */
  documentosOpcionaisPendentes?: number;
  documentosEmAnalise?: number;
}

export interface TipoRotina {
  id: string;
  codigo: string;
  nome: string;
  descricao: string | null;
  periodicidade: string;
  mesesDefasagem: number;
  diaInicio: number;
  diaPrazoInterno: number;
  diaVencimento: number;
  ajusteDiaUtil: string;
  ativo: boolean;
  sistema: boolean;
  ordem: number;
  _count?: { rotinasEmpresa: number };
}

export interface CompetenciaResumo {
  id: string;
  ano: number;
  mes: number;
  rotulo: string;
  abertaEm: string;
  porStatus: Record<string, number>;
  total: number;
  concluidas: number;
  atrasadas: number;
  /** D315 — aberta, em andamento, atrasada ou fechada */
  situacao: SituacaoCompetencia;
}
