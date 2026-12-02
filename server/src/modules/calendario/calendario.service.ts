import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { diasEntre, hoje, somarDias } from '../../lib/datas';
import { rotuloCompetencia, STATUS_CONCLUIDOS } from '../../../../shared/dominio';
import type { CapacidadeExterna } from '../acesso/capacidades';
import { motivoAtraso } from '../rotinas/atraso';
import { filtroCarteiraRotina } from '../rotinas/painel.service';

export type TipoEvento = 'VENCIMENTO' | 'PRAZO_DOCUMENTOS' | 'PRAZO_INTERNO' | 'ENTREGA_DISPONIVEL' | 'GUIA_VENCE';

export interface Evento {
  data: Date;
  tipo: TipoEvento;
  titulo: string;
  rotinaId: string;
  empresa?: { id: string; razaoSocial: string };
  status: string;
  concluido: boolean;
  atraso: 'CLIENTE' | 'INTERNO' | null;
  valorCentavos?: number | null;
}

const MAX_DIAS = 120;

function validarPeriodo(de: Date, ate: Date) {
  if (ate < de) throw erro.requisicao('O período é inválido.');
  if (diasEntre(de, ate) > MAX_DIAS) throw erro.requisicao(`Consulte no máximo ${MAX_DIAS} dias por vez.`);
}

const incluir = {
  tipoRotina: { select: { nome: true } },
  rotinaEmpresa: { select: { descricao: true } },
  competencia: true,
  empresa: { select: { id: true, razaoSocial: true } },
} satisfies Prisma.RotinaCompetenciaInclude;

function nome(r: { tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null }; competencia: { ano: number; mes: number } }) {
  return `${r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome} ${rotuloCompetencia(r.competencia)}`;
}

/**
 * Calendário do CLIENTE: vencimentos fiscais, prazos para envio de documentos e
 * entregas disponíveis (data de publicação e vencimento da guia).
 * Prazos internos NUNCA aparecem para o cliente.
 */
export async function calendarioCliente(empresaId: string, caps: Set<CapacidadeExterna>, de: Date, ate: Date) {
  validarPeriodo(de, ate);
  const dataHoje = hoje();
  const fimExclusivo = somarDias(ate, 1);
  const eventos: Evento[] = [];

  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: {
      empresaId,
      OR: [{ vencimentoFiscal: { gte: de, lt: fimExclusivo } }, { inicioPrevisto: { gte: de, lt: fimExclusivo } }],
    },
    include: { ...incluir, _count: { select: { solicitacoes: true } } },
  });
  for (const r of rotinas) {
    const concluido = (STATUS_CONCLUIDOS as readonly string[]).includes(r.status);
    const base = { rotinaId: r.id, status: r.status, concluido, atraso: motivoAtraso(r, dataHoje) };
    if (r.vencimentoFiscal && r.vencimentoFiscal >= de && r.vencimentoFiscal < fimExclusivo) {
      eventos.push({ ...base, data: r.vencimentoFiscal, tipo: 'VENCIMENTO', titulo: `Vencimento — ${nome(r)}` });
    }
    if (caps.has('documento.visualizar') && r._count.solicitacoes > 0 && r.inicioPrevisto && r.inicioPrevisto >= de && r.inicioPrevisto < fimExclusivo) {
      eventos.push({ ...base, data: r.inicioPrevisto, tipo: 'PRAZO_DOCUMENTOS', titulo: `Enviar documentos — ${nome(r)}`, concluido: r.status !== 'AGUARDANDO_CLIENTE' });
    }
  }

  if (caps.has('entrega.visualizar')) {
    const entregas = await prisma.entrega.findMany({
      where: {
        empresaId,
        canceladaEm: null,
        substituidaEm: null,
        disponibilizadaEm: { not: null },
        OR: [{ vencimento: { gte: de, lt: fimExclusivo } }, { disponibilizadaEm: { gte: de, lt: fimExclusivo } }],
      },
      include: { rotinaCompetencia: { include: incluir } },
    });
    for (const e of entregas) {
      const r = e.rotinaCompetencia;
      const base = { rotinaId: r.id, status: r.status, concluido: r.status === 'RECEBIMENTO_CONFIRMADO', atraso: null, valorCentavos: e.valorCentavos };
      const disp = e.disponibilizadaEm!;
      if (disp >= de && disp < fimExclusivo) eventos.push({ ...base, data: disp, tipo: 'ENTREGA_DISPONIVEL', titulo: `Disponível — ${e.titulo}` });
      if (e.vencimento && e.vencimento >= de && e.vencimento < fimExclusivo) eventos.push({ ...base, data: e.vencimento, tipo: 'GUIA_VENCE', titulo: `Guia vence — ${e.titulo}` });
    }
  }
  return eventos.sort((a, b) => a.data.getTime() - b.data.getTime());
}

/** Calendário INTERNO: prazos internos e vencimentos da carteira. */
export async function calendarioInterno(usuarioId: string, visualizaTudo: boolean, f: { de: Date; ate: Date; responsavelId?: string; minhaCarteira?: boolean; somentePendentes?: boolean }) {
  validarPeriodo(f.de, f.ate);
  const dataHoje = hoje();
  const fimExclusivo = somarDias(f.ate, 1);
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: {
      AND: [
        !visualizaTudo || f.minhaCarteira ? filtroCarteiraRotina(usuarioId) : {},
        f.responsavelId ? { responsavelId: f.responsavelId } : {},
        f.somentePendentes ? { status: { notIn: [...STATUS_CONCLUIDOS] } } : {},
        { OR: [{ vencimentoFiscal: { gte: f.de, lt: fimExclusivo } }, { prazoInterno: { gte: f.de, lt: fimExclusivo } }] },
      ],
    },
    include: incluir,
    take: 5000,
  });
  const eventos: Evento[] = [];
  for (const r of rotinas) {
    const concluido = (STATUS_CONCLUIDOS as readonly string[]).includes(r.status);
    const base = { rotinaId: r.id, status: r.status, concluido, atraso: motivoAtraso(r, dataHoje), empresa: r.empresa };
    if (r.prazoInterno && r.prazoInterno >= f.de && r.prazoInterno < fimExclusivo) eventos.push({ ...base, data: r.prazoInterno, tipo: 'PRAZO_INTERNO', titulo: nome(r) });
    if (r.vencimentoFiscal && r.vencimentoFiscal >= f.de && r.vencimentoFiscal < fimExclusivo) eventos.push({ ...base, data: r.vencimentoFiscal, tipo: 'VENCIMENTO', titulo: nome(r) });
  }
  return eventos.sort((a, b) => a.data.getTime() - b.data.getTime() || (a.empresa?.razaoSocial ?? '').localeCompare(b.empresa?.razaoSocial ?? ''));
}
