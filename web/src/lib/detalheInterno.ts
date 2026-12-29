import type { ModalidadeParcelamento } from '@shared/documentosApuracao';
import type { AlertaVencimento, CompetenciaRef, ROTULO_ORIGEM_DATA_RECOMENDADA, StatusRotina } from '@shared/dominio';
import type { ArquivoInfo } from '../components/arquivos';
import type { EntregaPronta, RastreioEntrega } from '../components/entregas';
import type { LeituraCliente } from '../components/leituraCliente';
import type { MovimentoCompetenciaInfo } from '../components/movimento';
import type { PagamentoInterno } from '../components/pagamentos';
import type { DocumentoDaApuracao } from './tiposRotinas';

export interface Transicao {
  para: StatusRotina;
  rotulo: string;
  exigeJustificativa: boolean;
  retrocesso: boolean;
}

/** Uma rotina no mês, como a equipe a recebe: o que a janela da empresa mostra (D549). */
export interface DetalheInterno {
  id: string;
  status: StatusRotina;
  empresa: { id: string; razaoSocial: string; cnpj: string; regime: string; responsavelFiscal: { nome: string } | null; preferenciaEntregaObservacao: string | null };
  tipoRotina: { nome: string; codigo: string };
  rotinaEmpresa: { descricao: string | null; modalidade: ModalidadeParcelamento | null };
  competencia: CompetenciaRef;
  competenciaRotulo: string;
  responsavel: { id: string; nome: string } | null;
  inicioPrevisto: string | null;
  prazoInterno: string | null;
  prazoInternoManual: boolean;
  vencimentoFiscal: string | null;
  alertaVencimento: AlertaVencimento | null;
  dataRecomendada: string | null;
  dataRecomendadaOrigem: keyof typeof ROTULO_ORIGEM_DATA_RECOMENDADA | null;
  recomendadaNaoAtendidaEm: string | null;
  preferenciaEntrega: string | null;
  alertaPreferencia: string | null;
  disponibilizadoEm: string | null;
  confirmadoEm: string | null;
  observacoesInternas: string | null;
  observacoesCliente: string | null;
  /** Quem só consulta recebe `false`: nenhum botão de ação aparece */
  podeOperar: boolean;
  transicoes: Transicao[];
  /** 8.11 — sem movimento nesta competência (só interno) */
  movimento?: MovimentoCompetenciaInfo;
  /** D408 — o que o cliente deve receber nesta rotina e a situação de cada documento */
  documentosDaApuracao: DocumentoDaApuracao[];
  /** Avisos aos usuários do cliente ligados a esta rotina, com a confirmação de leitura ("Li e estou ciente") */
  leiturasCliente?: LeituraCliente[];
  historico: { id: string; de: string | null; para: string; ator: string; justificativa: string | null; criadoEm: string; usuario: { nome: string } | null }[];
  entregas: (RastreioEntrega &
    EntregaPronta &
    Omit<PagamentoInterno, keyof RastreioEntrega | keyof EntregaPronta> & {
      motivoCancelamento: string | null;
      prontaParaEnvio: boolean;
      /** 8.8 — guia importada que só fica visível ao cliente depois do "Conferir e publicar" */
      aguardandoConferencia: boolean;
      conferidaEm: string | null;
      conferidaPor: { nome: string } | null;
      arquivos: ArquivoInfo[];
    })[];
}
