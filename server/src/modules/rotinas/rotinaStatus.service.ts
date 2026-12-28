import type { Request } from 'express';
import type { RotinaCompetencia } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { STATUS_ROTINA, ROTULO_STATUS_ROTINA, type StatusRotina } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { registrarDisponibilizacaoPreventiva } from '../preventivo/registro';

/**
 * Máquina de estados das rotinas — ÚNICO ponto do sistema que altera
 * RotinaCompetencia.status. Toda transição gera HistoricoStatus + AuditLog.
 *
 *  PROGRAMADO → AGUARDANDO_CLIENTE → DOCUMENTOS_EM_ANALISE → EM_ANDAMENTO → DISPONIVEL → RECEBIMENTO_CONFIRMADO
 *
 * Atores:
 *  - SISTEMA: efeitos automáticos (documentos recebidos, complemento solicitado, publicação de entrega).
 *  - INTERNO: equipe fiscal (avanços manuais permitidos e retrocessos com justificativa).
 *  - CLIENTE: somente a confirmação de recebimento.
 */
export type Ator = 'SISTEMA' | 'INTERNO' | 'CLIENTE';

interface Regra {
  de: StatusRotina[];
  para: StatusRotina;
  atores: Ator[];
  /** Exige justificativa quando disparada por INTERNO */
  justificativa?: boolean;
  descricao: string;
}

export const TRANSICOES: Regra[] = [
  { de: ['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'], para: 'AGUARDANDO_CLIENTE', atores: ['SISTEMA'], descricao: 'Há documentos pendentes do cliente (nova solicitação ou complemento).' },
  { de: ['PROGRAMADO'], para: 'AGUARDANDO_CLIENTE', atores: ['INTERNO'], descricao: 'Aguardar informações do cliente.' },
  { de: ['AGUARDANDO_CLIENTE'], para: 'DOCUMENTOS_EM_ANALISE', atores: ['SISTEMA'], descricao: 'Todos os documentos obrigatórios foram recebidos.' },
  { de: ['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE'], para: 'EM_ANDAMENTO', atores: ['INTERNO', 'SISTEMA'], descricao: 'Iniciar a apuração.' },
  { de: ['AGUARDANDO_CLIENTE'], para: 'EM_ANDAMENTO', atores: ['INTERNO'], justificativa: true, descricao: 'Iniciar a apuração mesmo com documentos pendentes.' },
  { de: ['EM_ANDAMENTO', 'RECEBIMENTO_CONFIRMADO'], para: 'DISPONIVEL', atores: ['SISTEMA'], descricao: 'Entrega publicada para o cliente.' },
  { de: ['DISPONIVEL'], para: 'RECEBIMENTO_CONFIRMADO', atores: ['CLIENTE'], descricao: 'Cliente confirmou o recebimento.' },
  { de: ['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'], para: 'EM_ANDAMENTO', atores: ['SISTEMA'], descricao: 'Entregas canceladas: rotina volta para execução.' },
];

const ORDEM = (s: StatusRotina) => STATUS_ROTINA.indexOf(s);

/** Retrocesso/reabertura pela equipe: qualquer status anterior, sempre com justificativa. "Programado" ficou de fora (D545): é o de antes de começar. */
export function ehRetrocesso(de: StatusRotina, para: StatusRotina) {
  return ORDEM(para) < ORDEM(de) && para !== 'DISPONIVEL' && para !== 'PROGRAMADO';
}

export function regraDaTransicao(de: StatusRotina, para: StatusRotina, ator: Ator): { permitida: boolean; exigeJustificativa: boolean } {
  if (de === para) return { permitida: false, exigeJustificativa: false };
  const regra = TRANSICOES.find((r) => r.para === para && r.de.includes(de) && r.atores.includes(ator));
  if (regra) return { permitida: true, exigeJustificativa: ator === 'INTERNO' && !!regra.justificativa };
  if (ator === 'INTERNO' && ehRetrocesso(de, para)) return { permitida: true, exigeJustificativa: true };
  return { permitida: false, exigeJustificativa: false };
}

/** Transições que a EQUIPE pode disparar manualmente a partir de um status (para a interface). */
export function transicoesManuais(de: StatusRotina) {
  return STATUS_ROTINA.filter((para) => regraDaTransicao(de, para, 'INTERNO').permitida).map((para) => ({
    para,
    rotulo: ROTULO_STATUS_ROTINA[para],
    exigeJustificativa: regraDaTransicao(de, para, 'INTERNO').exigeJustificativa,
    retrocesso: ORDEM(para) < ORDEM(de),
  }));
}

/** Campos de marco atualizados conforme o status de destino. */
function marcos(atual: RotinaCompetencia, para: StatusRotina, agora: Date): Partial<RotinaCompetencia> {
  const d: Partial<RotinaCompetencia> = {};
  if (para === 'DOCUMENTOS_EM_ANALISE' && !atual.docsRecebidosEm) d.docsRecebidosEm = agora;
  if (para === 'EM_ANDAMENTO' && !atual.emAndamentoEm) d.emAndamentoEm = agora;
  if (para === 'DISPONIVEL') d.disponibilizadoEm = agora;
  if (para === 'RECEBIMENTO_CONFIRMADO') d.confirmadoEm = agora;
  // Ao retroceder, limpa marcos que deixaram de valer
  if (ORDEM(para) < ORDEM('DISPONIVEL')) {
    d.disponibilizadoEm = null;
    d.confirmadoEm = null;
  } else if (para === 'DISPONIVEL') {
    d.confirmadoEm = null;
  }
  if (ORDEM(para) <= ORDEM('AGUARDANDO_CLIENTE')) {
    d.docsRecebidosEm = null;
    d.docsAceitosEm = null;
  }
  return d;
}

export interface ParametrosTransicao {
  rotinaId: string;
  para: StatusRotina;
  ator: Ator;
  usuarioId?: string | null;
  justificativa?: string | null;
  req?: Request;
  /** Se verdadeiro, não lança erro quando a transição não se aplica (efeitos automáticos) */
  silenciosa?: boolean;
}

/** Executa a transição dentro da transação informada. */
export async function transicionar(tx: Tx, p: ParametrosTransicao): Promise<RotinaCompetencia | null> {
  const atual = await tx.rotinaCompetencia.findUnique({ where: { id: p.rotinaId } });
  if (!atual) throw erro.naoEncontrado('Rotina não encontrada.');
  const de = atual.status as StatusRotina;
  if (de === p.para) return p.silenciosa ? null : atual;

  const { permitida, exigeJustificativa } = regraDaTransicao(de, p.para, p.ator);
  if (!permitida) {
    if (p.silenciosa) return null;
    throw erro.regra(`Não é possível mudar de "${ROTULO_STATUS_ROTINA[de]}" para "${ROTULO_STATUS_ROTINA[p.para]}".`, 'TRANSICAO_INVALIDA');
  }
  const justificativa = p.justificativa?.trim() || null;
  if (exigeJustificativa && (!justificativa || justificativa.length < 5)) {
    throw erro.requisicao('Informe uma justificativa (mínimo de 5 caracteres) para esta mudança de status.');
  }

  const agora = new Date();
  // Atualização condicional (otimista): evita que duas ações simultâneas partam do mesmo status
  const r = await tx.rotinaCompetencia.updateMany({
    where: { id: atual.id, status: de },
    data: { status: p.para, ...marcos(atual, p.para, agora) },
  });
  if (r.count === 0) throw erro.conflito('A rotina foi alterada por outra pessoa. Atualize a página e tente novamente.');

  await tx.historicoStatus.create({
    data: { rotinaCompetenciaId: atual.id, de, para: p.para, ator: p.ator, usuarioId: p.usuarioId ?? null, justificativa },
  });
  if (p.para === 'DISPONIVEL') await registrarDisponibilizacaoPreventiva(tx, atual, agora, p.req);
  await auditar(
    {
      req: p.req,
      usuarioId: p.usuarioId ?? (p.req?.auth?.usuario.id ?? null),
      acao: ORDEM(p.para) < ORDEM(de) && p.ator === 'INTERNO' ? 'rotina.status_retrocedido' : 'rotina.status_alterado',
      entidade: 'RotinaCompetencia',
      entidadeId: atual.id,
      empresaId: atual.empresaId,
      antes: { status: de },
      depois: { status: p.para, ator: p.ator, justificativa },
    },
    tx,
  );
  return tx.rotinaCompetencia.findUnique({ where: { id: atual.id } });
}

/** Atalho: transição em transação própria. */
export function transicionarAgora(p: ParametrosTransicao) {
  return prisma.$transaction((tx) => transicionar(tx, p));
}
