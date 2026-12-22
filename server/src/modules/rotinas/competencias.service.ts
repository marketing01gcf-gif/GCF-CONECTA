import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { dataDia, formatarData, somarDias } from '../../lib/datas';
import { rotuloCompetencia, STATUS_CONCLUIDOS, type CompetenciaRef, type Regime } from '../../../../shared/dominio';
import { situacaoCompetencia } from '../../../../shared/competencia';
import { rotinaVigente } from '../../../../shared/documentosApuracao';
import { filtroAtrasadas } from './atraso';
import { auditar } from '../auditoria/auditoria.service';
import { completarCbsIbs } from './tributacao.service';
import { gerarSolicitacoes, reavaliarRotina } from '../documentos/documentos.service';
import { linkPedidosDoCliente } from '../documentos/linkDocumentos';
import { emitir } from '../../lib/eventos';
import { notificar, usuariosClienteComCapacidade } from '../notificacoes/notificacoes.service';

// Cálculo das datas em módulo próprio (usado também pelo calendário preventivo, sem ciclo de importação)
export { aplicaNoMes, calcularDatas } from './datasRotina';
import { aplicaNoMes, calcularDatas } from './datasRotina';
import { carregarFeriados, fabricaCalendarios, recalcularDatasRecomendadas } from '../preventivo/preventivo.service';

export interface FiltroAbertura {
  ano: number;
  mes: number;
  empresaIds?: string[] | null;
  regime?: Regime | null;
}

/**
 * Abre a competência: gera RotinaCompetencia (e, a partir da Etapa 3, as
 * solicitações de documento) para as rotinas ativas das empresas ativas.
 * IDEMPOTENTE: executar de novo só cria o que ainda não existe.
 */
export async function abrirCompetencia(req: Request | null, f: FiltroAbertura, usuarioId: string | null) {
  const competencia = await prisma.competencia.upsert({
    where: { ano_mes: { ano: f.ano, mes: f.mes } },
    create: { ano: f.ano, mes: f.mes, abertaPorId: usuarioId },
    update: {},
  });

  const daAbertura = { ativa: true, ...(f.regime ? { regime: f.regime } : {}), ...(f.empresaIds?.length ? { id: { in: f.empresaIds } } : {}) };
  if (rotinaVigente('CBS', f)) await completarCbsIbs(req, daAbertura, usuarioId);

  const where: Prisma.RotinaEmpresaWhereInput = {
    ativa: true,
    tipoRotina: { ativo: true },
    empresa: daAbertura,
  };
  const rotinas = await prisma.rotinaEmpresa.findMany({
    where,
    include: {
      tipoRotina: true,
      empresa: { select: { responsavelFiscalId: true, pedirDocumentosPortal: true, uf: true, municipio: true } },
      documentosExigidos: { where: { ativo: true, obrigatorio: true, tipoDocumento: { ativo: true } }, select: { id: true } },
    },
  });
  const existentes = new Set(
    (
      await prisma.rotinaCompetencia.findMany({
        where: { competenciaId: competencia.id, rotinaEmpresaId: { in: rotinas.map((r) => r.id) } },
        select: { rotinaEmpresaId: true },
      })
    ).map((r) => r.rotinaEmpresaId),
  );

  // Os prazos ficam até 12 meses depois da competência (limite do catálogo)
  const primeiroDia = dataDia(f.ano, f.mes, 1);
  const calendario = fabricaCalendarios(await carregarFeriados(primeiroDia, somarDias(primeiroDia, 430)));

  let criadas = 0;
  let foraDaPeriodicidade = 0;
  const criadasIds: string[] = [];
  for (const re of rotinas) {
    if (existentes.has(re.id)) continue;
    // D410 — PIS/Cofins acaba em 12/2026; CBS e IBS começam em 01/2027
    if (!aplicaNoMes(re.tipoRotina.periodicidade, f.mes) || !rotinaVigente(re.tipoRotina.codigo, f)) {
      foraDaPeriodicidade++;
      continue;
    }
    const datas = calcularDatas(re.tipoRotina, re, f.ano, f.mes, calendario(re.empresa));
    // Com documento obrigatório exigido → começa AGUARDANDO_CLIENTE; sem → PROGRAMADO.
    // D263: empresa que não recebe pedidos pelo portal → PROGRAMADO, com os documentos "recebido fora do portal"
    const foraDoPortal = !re.empresa.pedirDocumentosPortal;
    const statusInicial = re.documentosExigidos.length > 0 && !foraDoPortal ? 'AGUARDANDO_CLIENTE' : 'PROGRAMADO';
    try {
      const rc = await prisma.$transaction(async (tx) => {
        const criada = await tx.rotinaCompetencia.create({
          data: {
            rotinaEmpresaId: re.id,
            empresaId: re.empresaId,
            tipoRotinaId: re.tipoRotinaId,
            competenciaId: competencia.id,
            status: statusInicial,
            responsavelId: re.responsavelId ?? re.empresa.responsavelFiscalId,
            ...datas,
            historico: { create: { de: null, para: statusInicial, ator: 'SISTEMA', usuarioId } },
          },
        });
        await gerarSolicitacoes(tx, criada, usuarioId, { foraDoPortal });
        // Documentos todos "recebidos" (fora do portal): marca a rotina como com documentos aceitos
        if (foraDoPortal) await reavaliarRotina(tx, criada.id, usuarioId);
        return criada;
      });
      criadas++;
      criadasIds.push(rc.id);
    } catch (e) {
      // Execução concorrente: a rotina acabou de ser criada por outra requisição.
      if ((e as { code?: string }).code === 'P2002') continue;
      throw e;
    }
  }

  // Bloco 6: data recomendada (regra geral × preferência da empresa) e prazo interno = o menor dos dois
  await recalcularDatasRecomendadas({ rotinaIds: criadasIds });

  const resultado = {
    competencia: { id: competencia.id, ano: f.ano, mes: f.mes, rotulo: rotuloCompetencia(f) },
    criadas,
    jaExistentes: existentes.size,
    foraDaPeriodicidade,
  };
  await auditar({
    req: req ?? undefined,
    usuarioId,
    acao: 'competencia.aberta',
    entidade: 'Competencia',
    entidadeId: competencia.id,
    depois: { ...resultado, filtro: { regime: f.regime ?? null, empresas: f.empresaIds?.length ?? null } },
  });
  await notificarNovasSolicitacoes(criadasIds, f);
  emitir('competencia.aberta', { competenciaId: competencia.id, ano: f.ano, mes: f.mes, criadas });
  return { ...resultado, criadasIds };
}

/** Um aviso por empresa listando os documentos solicitados na abertura da competência. */
async function notificarNovasSolicitacoes(rotinaIds: string[], competencia: CompetenciaRef) {
  if (rotinaIds.length === 0) return;
  const sols = await prisma.solicitacaoDocumento.findMany({
    // D263: só o que o cliente precisa enviar (os "recebido fora do portal" não geram aviso)
    where: { rotinaCompetenciaId: { in: rotinaIds }, status: { in: ['PENDENTE', 'COMPLEMENTO_SOLICITADO'] } },
    select: { id: true, rotinaCompetenciaId: true, empresaId: true, titulo: true, obrigatorio: true, rotinaCompetencia: { select: { inicioPrevisto: true } } },
  });
  const porEmpresa = new Map<string, typeof sols>();
  for (const s of sols) porEmpresa.set(s.empresaId, [...(porEmpresa.get(s.empresaId) ?? []), s]);
  for (const [empresaId, lista] of porEmpresa) {
    const prazo = lista.map((s) => s.rotinaCompetencia.inicioPrevisto).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
    const titulos = [...new Set(lista.map((s) => `• ${s.titulo}${s.obrigatorio ? '' : ' (opcional)'}`))];
    await notificar(await usuariosClienteComCapacidade(empresaId, 'documento.enviar'), {
      tipo: 'DOCUMENTO_SOLICITADO',
      titulo: `Documentos da competência ${rotuloCompetencia(competencia)}`,
      mensagem: `Envie pelo portal os documentos abaixo${prazo ? ` até ${formatarData(prazo)}` : ''}:\n${titulos.join('\n')}`,
      link: linkPedidosDoCliente(empresaId, competencia),
      empresaId,
      capacidade: 'documento.enviar',
      rotinaIds: [...new Set(lista.map((s) => s.rotinaCompetenciaId))],
      itensIds: lista.map((s) => s.id),
    });
  }
}

/** `somenteCarteiraDe`: D252 — contagens (e a situação, D315) só da carteira do Fiscal. */
export async function listarCompetencias(somenteCarteiraDe?: string) {
  const comps = await prisma.competencia.findMany({ orderBy: [{ ano: 'desc' }, { mes: 'desc' }], take: 36 });
  const daCarteira: Prisma.RotinaCompetenciaWhereInput = somenteCarteiraDe ? { OR: [{ responsavelId: somenteCarteiraDe }, { empresa: { responsavelFiscalId: somenteCarteiraDe } }] } : {};
  const [contagens, foraDoPrazo] = await Promise.all([
    prisma.rotinaCompetencia.groupBy({ by: ['competenciaId', 'status'], where: daCarteira, _count: { _all: true } }),
    prisma.rotinaCompetencia.groupBy({ by: ['competenciaId'], where: { AND: [daCarteira, filtroAtrasadas()] }, _count: { _all: true } }),
  ]);
  const atrasadasPor = new Map(foraDoPrazo.map((x) => [x.competenciaId, x._count._all]));
  return comps.map((c) => {
    const porStatus: Record<string, number> = {};
    for (const g of contagens.filter((x) => x.competenciaId === c.id)) porStatus[g.status] = g._count._all;
    const total = Object.values(porStatus).reduce((a, b) => a + b, 0);
    const concluidas = STATUS_CONCLUIDOS.reduce((s, x) => s + (porStatus[x] ?? 0), 0);
    const iniciadas = total - concluidas - (porStatus.PROGRAMADO ?? 0) - (porStatus.AGUARDANDO_CLIENTE ?? 0);
    const atrasadas = atrasadasPor.get(c.id) ?? 0;
    return { ...c, rotulo: rotuloCompetencia(c), porStatus, total, concluidas, atrasadas, situacao: situacaoCompetencia({ total, concluidas, atrasadas, iniciadas }) };
  });
}

/** Competência mais recente com rotinas (padrão dos painéis). */
export async function competenciaMaisRecente(where: Prisma.RotinaCompetenciaWhereInput = {}) {
  const rc = await prisma.rotinaCompetencia.findFirst({
    where,
    orderBy: [{ competencia: { ano: 'desc' } }, { competencia: { mes: 'desc' } }],
    select: { competencia: true },
  });
  return rc?.competencia ?? null;
}
