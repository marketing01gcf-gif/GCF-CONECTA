import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import type { TipoEntrega } from '../../../../shared/dominio';
import { documentosPrevistos, ehDoTipo, situacaoDoPrevisto, type DocumentoPrevisto, type EntregaDoPrevisto, type SituacaoDoPrevisto } from '../../../../shared/documentosApuracao';
import { guiaRecolhida } from '../pagamentos/pagamentos.regras';
import { auditar } from '../auditoria/auditoria.service';

type EntregaConferida = EntregaDoPrevisto & { id: string; rotinaCompetenciaId: string; vencimento: Date | null; controlePagamento: boolean };

export interface RotinaComPrevistos {
  rotinaEmpresaId: string;
  documentosDispensados: string | null;
  competencia: { ano: number; mes: number };
  tipoRotina: { codigo: string };
  rotinaEmpresa: { modalidade: string | null };
  empresa: { regime: string };
  entregas: EntregaConferida[];
}

export interface DocumentoDaApuracao extends DocumentoPrevisto {
  situacao: SituacaoDoPrevisto;
  /** Onde está o documento publicado ou preparado. O termo pode estar na rotina de outro mês do mesmo parcelamento. */
  rotinaId: string | null;
}

const lerDispensados = (v: string | null) => (v ? v.split(',').filter(Boolean) : []);

/**
 * Termos já guardados de cada parcelamento, de qualquer mês. Filtra sempre pela empresa: o termo nunca cruza empresas.
 * `soPublicados`: a visão do cliente, que não sabe do que está só preparado.
 */
export async function termosGuardados(empresaId: string, rotinaEmpresaIds: string[], { soPublicados = false } = {}): Promise<Map<string, EntregaConferida[]>> {
  const porRotina = new Map<string, EntregaConferida[]>();
  if (rotinaEmpresaIds.length === 0) return porRotina;
  const termos = await prisma.entrega.findMany({
    where: {
      // O termo do cadastro ou, se o tipo foi criado na tela (natureza "Outro"), pelo nome; quem decide é `ehDoTipo`, abaixo
      OR: [{ tipo: 'TERMO' }, { tipoNome: { startsWith: 'Termo' } }],
      empresaId,
      canceladaEm: null,
      substituidaEm: null,
      ...(soPublicados ? { disponibilizadaEm: { not: null } } : {}),
      rotinaCompetencia: { empresaId, rotinaEmpresaId: { in: rotinaEmpresaIds } },
    },
    select: {
      id: true,
      rotinaCompetenciaId: true,
      tipo: true,
      tipoNome: true,
      titulo: true,
      disponibilizadaEm: true,
      canceladaEm: true,
      substituidaEm: true,
      pagamentoStatus: true,
      vencimento: true,
      controlePagamento: true,
      rotinaCompetencia: { select: { rotinaEmpresaId: true } },
    },
    orderBy: { publicadoEm: 'desc' },
  });
  for (const { rotinaCompetencia, ...termo } of termos) {
    porRotina.set(rotinaCompetencia.rotinaEmpresaId, [...(porRotina.get(rotinaCompetencia.rotinaEmpresaId) ?? []), termo]);
  }
  return porRotina;
}

/** D408 — o que o cliente deve receber nesta rotina e a situação de cada documento. */
export function documentosDaRotina(r: RotinaComPrevistos, termos: Map<string, EntregaConferida[]>): DocumentoDaApuracao[] {
  const previstos = documentosPrevistos({ codigo: r.tipoRotina.codigo, regime: r.empresa.regime, modalidade: r.rotinaEmpresa.modalidade, competencia: r.competencia });
  const dispensados = lerDispensados(r.documentosDispensados);
  return previstos.map((d) => {
    const doMes = r.entregas.map((e) => ({ ...e, recolhida: !!e.disponibilizadaEm && guiaRecolhida(e) }));
    const entregas = d.momento === 'UMA_VEZ' ? [...doMes, ...(termos.get(r.rotinaEmpresaId) ?? [])] : doMes;
    const deste = entregas.filter((e) => !e.canceladaEm && !e.substituidaEm && ehDoTipo(d.tipo, e));
    return { ...d, situacao: situacaoDoPrevisto(d, entregas, dispensados), rotinaId: (deste.find((e) => e.disponibilizadaEm) ?? deste[0])?.rotinaCompetenciaId ?? null };
  });
}

/** "Não há neste mês" (e o desfazer): tira o documento da lista do que falta, sem apagar nada. */
export async function dispensarDocumento(req: Request, rotinaId: string, tipo: TipoEntrega, dispensado: boolean) {
  const r = await prisma.rotinaCompetencia.findUniqueOrThrow({
    where: { id: rotinaId },
    select: { empresaId: true, documentosDispensados: true, competencia: true, tipoRotina: { select: { codigo: true } }, rotinaEmpresa: { select: { modalidade: true } }, empresa: { select: { regime: true } } },
  });
  const previstos = documentosPrevistos({ codigo: r.tipoRotina.codigo, regime: r.empresa.regime, modalidade: r.rotinaEmpresa.modalidade, competencia: r.competencia });
  if (!previstos.some((d) => d.tipo === tipo)) throw erro.requisicao('Este documento não está na lista desta rotina.');
  const antes = lerDispensados(r.documentosDispensados);
  const depois = dispensado ? [...new Set([...antes, tipo])] : antes.filter((x) => x !== tipo);
  await prisma.rotinaCompetencia.update({ where: { id: rotinaId }, data: { documentosDispensados: depois.length ? depois.join(',') : null } });
  await auditar({ req, acao: 'rotina.documento_dispensado', entidade: 'RotinaCompetencia', entidadeId: rotinaId, empresaId: r.empresaId, antes: { dispensados: antes }, depois: { dispensados: depois } });
}
