import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { dataDia, formatarData, hoje, somarDias } from '../../lib/datas';
import { rotuloCompetencia, textoAlertaPreferencia, type AbrangenciaFeriado } from '../../../../shared/dominio';
import { TODAS_COMPETENCIAS } from '../../../../shared/competencia';
import { obterConfig } from '../config/config.service';
import { auditar } from '../auditoria/auditoria.service';
import { notificar } from '../notificacoes/notificacoes.service';
import { reavaliarRotinas } from '../divergencias/divergencias.service';
import { calcularDatas } from '../rotinas/datasRotina';
import { CalendarioUtil, calcularDataRecomendada, chaveFeriado, feriadosNacionais, type FeriadoRegra, type LocalEmpresa } from './regras';

/**
 * Calendário preventivo (Bloco 6): data recomendada de entrega (meta interna, nunca exibida ao cliente),
 * preferências da empresa, feriados e alertas.
 */

/** Status em que a entrega ainda não foi disponibilizada (a data recomendada pode ser recalculada). */
const NAO_DISPONIBILIZADA = ['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'];

// ─────────── Feriados ───────────

export async function carregarFeriados(de: Date, ate: Date): Promise<FeriadoRegra[]> {
  return prisma.feriado.findMany({ where: { data: { gte: de, lte: ate } }, select: { data: true, nome: true, abrangencia: true, uf: true, municipio: true } });
}

/** Calendários de dias úteis por localidade (cache por UF + município). */
export function fabricaCalendarios(feriados: FeriadoRegra[]) {
  const cache = new Map<string, CalendarioUtil>();
  return (local: LocalEmpresa | null) => {
    const chave = local ? `${local.uf}|${local.municipio}` : '-';
    if (!cache.has(chave)) cache.set(chave, new CalendarioUtil(feriados, local));
    return cache.get(chave)!;
  };
}

/** Calendários de dias úteis para as datas informadas (carrega os feriados do intervalo numa única consulta). */
export async function calendariosPara(datas: (Date | null | undefined)[]) {
  const ms = datas.filter((d): d is Date => !!d).map((d) => d.getTime());
  if (ms.length === 0) return fabricaCalendarios([]);
  return fabricaCalendarios(await carregarFeriados(new Date(Math.min(...ms)), new Date(Math.max(...ms))));
}

/** Rotinas ainda não disponibilizadas cuja data recomendada chega em até `dias` dias (ou já passou). */
export function filtroProximasDaRecomendada(dataHoje: Date, dias: number) {
  return { disponibilizadoEm: null, status: { in: NAO_DISPONIBILIZADA }, dataRecomendada: { not: null, lte: somarDias(dataHoje, dias) } };
}

/**
 * Cria os feriados nacionais dos anos indicados (uma única vez por ano: marcador em AlertaEnviado).
 * Assim, um feriado nacional excluído pelo Administrador não volta sozinho a cada reinício do servidor.
 * Com `forcar`, recria os que faltarem mesmo com o marcador.
 */
export async function garantirFeriadosNacionais(anos: number[], opcoes: { forcar?: boolean } = {}) {
  let criados = 0;
  for (const ano of anos) {
    const marcador = `feriados-nacionais:${ano}`;
    if (!opcoes.forcar && (await prisma.alertaEnviado.findUnique({ where: { chave: marcador } }))) continue;
    for (const f of feriadosNacionais(ano)) {
      const dados = { ...f, abrangencia: 'NACIONAL', uf: null, municipio: null };
      try {
        await prisma.feriado.create({ data: { ...dados, chave: chaveFeriado(dados) } });
        criados++;
      } catch (e) {
        if ((e as { code?: string }).code !== 'P2002') throw e;
      }
    }
    await prisma.alertaEnviado.upsert({ where: { chave: marcador }, create: { chave: marcador }, update: {} });
  }
  return criados;
}

export async function listarFeriados(ano: number) {
  return prisma.feriado.findMany({ where: { data: { gte: dataDia(ano, 1, 1), lte: dataDia(ano, 12, 31) } }, orderBy: [{ data: 'asc' }, { abrangencia: 'asc' }] });
}

export interface DadosFeriado {
  data: Date;
  nome: string;
  abrangencia: AbrangenciaFeriado;
  uf?: string | null;
  municipio?: string | null;
}

export async function criarFeriado(req: Request, d: DadosFeriado) {
  const uf = d.abrangencia === 'NACIONAL' ? null : (d.uf ?? null);
  const municipio = d.abrangencia === 'MUNICIPAL' ? (d.municipio?.trim() ?? null) : null;
  if (d.abrangencia !== 'NACIONAL' && !uf) throw erro.requisicao('Informe a UF do feriado estadual ou municipal.');
  if (d.abrangencia === 'MUNICIPAL' && !municipio) throw erro.requisicao('Informe o município do feriado municipal.');
  const dados = { data: d.data, nome: d.nome.trim(), abrangencia: d.abrangencia, uf, municipio };
  let feriado;
  try {
    feriado = await prisma.feriado.create({ data: { ...dados, chave: chaveFeriado(dados), criadoPorId: req.auth!.usuario.id } });
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') throw erro.conflito('Este feriado já está cadastrado para esta abrangência.');
    throw e;
  }
  await auditar({ req, acao: 'feriado.criado', entidade: 'Feriado', entidadeId: feriado.id, depois: dados });
  await recalcularDatasRecomendadas({});
  return feriado;
}

export async function removerFeriado(req: Request, id: string) {
  const f = await prisma.feriado.findUnique({ where: { id } });
  if (!f) throw erro.naoEncontrado('Feriado não encontrado.');
  await prisma.feriado.delete({ where: { id } });
  await auditar({ req, acao: 'feriado.removido', entidade: 'Feriado', entidadeId: id, antes: { data: f.data, nome: f.nome, abrangencia: f.abrangencia, uf: f.uf, municipio: f.municipio } });
  await recalcularDatasRecomendadas({});
}

// ─────────── Data recomendada ───────────

/**
 * Recalcula a data recomendada (e o prazo interno = o menor entre o prazo do catálogo e a data recomendada)
 * das rotinas AINDA NÃO DISPONIBILIZADAS. Chamado na abertura da competência e quando mudam a preferência
 * da empresa, a regra geral, os feriados ou as datas da competência.
 * - prazo interno editado manualmente na competência (`prazoInternoManual`) não é alterado;
 * - `somenteSemData` (preenchimento inicial das rotinas criadas antes do Bloco 6): o prazo interno nunca é adiado.
 */
export async function recalcularDatasRecomendadas(f: { empresaId?: string; rotinaIds?: string[]; somenteSemData?: boolean }) {
  if (f.rotinaIds && f.rotinaIds.length === 0) return 0;
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: {
      disponibilizadoEm: null,
      status: { in: NAO_DISPONIBILIZADA },
      ...(f.empresaId ? { empresaId: f.empresaId } : {}),
      ...(f.rotinaIds ? { id: { in: f.rotinaIds } } : {}),
      ...(f.somenteSemData ? { dataRecomendada: null, vencimentoFiscal: { not: null } } : {}),
    },
    include: {
      competencia: { select: { ano: true, mes: true } },
      tipoRotina: true,
      rotinaEmpresa: { select: { diaInicio: true, diaPrazoInterno: true, diaVencimento: true } },
      empresa: { select: { uf: true, municipio: true, preferenciaEntregaTipo: true, preferenciaEntregaValor: true } },
    },
  });
  if (rotinas.length === 0) return 0;
  const diasRegra = await obterConfig('entrega.diasAntesVencimento');
  const datas = rotinas.flatMap((r) => [r.vencimentoFiscal, r.inicioPrevisto]).filter((d): d is Date => !!d);
  const menor = new Date(Math.min(...datas.map((d) => d.getTime()), Date.now()));
  const maior = new Date(Math.max(...datas.map((d) => d.getTime()), Date.now()));
  const calendario = fabricaCalendarios(await carregarFeriados(somarDias(menor, -70), somarDias(maior, 40)));

  const alteradas: string[] = [];
  for (const r of rotinas) {
    const rec = calcularDataRecomendada(
      { vencimento: r.vencimentoFiscal, inicioPrevisto: r.inicioPrevisto, competencia: r.competencia },
      diasRegra,
      { tipo: r.empresa.preferenciaEntregaTipo, valor: r.empresa.preferenciaEntregaValor },
      calendario(r.empresa),
    );
    const referencia = f.somenteSemData ? r.prazoInterno : calcularDatas(r.tipoRotina, r.rotinaEmpresa, r.competencia.ano, r.competencia.mes).prazoInterno;
    const prazoInterno = r.prazoInternoManual ? r.prazoInterno : rec && (!referencia || rec.data.getTime() < referencia.getTime()) ? rec.data : referencia;
    const mudou =
      (rec?.data.getTime() ?? null) !== (r.dataRecomendada?.getTime() ?? null) ||
      (rec?.origem ?? null) !== r.dataRecomendadaOrigem ||
      (prazoInterno?.getTime() ?? null) !== (r.prazoInterno?.getTime() ?? null);
    if (!mudou) continue;
    await prisma.rotinaCompetencia.update({ where: { id: r.id }, data: { dataRecomendada: rec?.data ?? null, dataRecomendadaOrigem: rec?.origem ?? null, prazoInterno } });
    alteradas.push(r.id);
  }
  // A meta das divergências usa a data recomendada
  if (alteradas.length) await reavaliarRotinas(alteradas);
  return alteradas.length;
}

/** Ocorrências de "preferência não atendida" da empresa (histórico na ficha). */
export async function preferenciasNaoAtendidas(empresaId: string) {
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { empresaId, recomendadaNaoAtendidaEm: { not: null } },
    select: { id: true, dataRecomendada: true, dataRecomendadaOrigem: true, disponibilizadoEm: true, recomendadaNaoAtendidaEm: true, competencia: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } } },
    orderBy: { recomendadaNaoAtendidaEm: 'desc' },
    take: 24,
  });
  return rotinas.map((r) => ({
    rotinaId: r.id,
    rotina: `${r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome} ${rotuloCompetencia(r.competencia)}`,
    dataRecomendada: r.dataRecomendada,
    origem: r.dataRecomendadaOrigem,
    disponibilizadaEm: r.recomendadaNaoAtendidaEm,
  }));
}

// ─────────── Alerta diário: perto da data recomendada ───────────

/**
 * Rotina perto da data recomendada (até "alertas.diasAntecedencia" dias) sem documento identificado
 * ou ainda não disponibilizada → aviso ao fiscal responsável. Uma vez por rotina e data recomendada.
 */
export async function alertarDatasRecomendadas(dataHoje: Date = hoje()) {
  const dias = await obterConfig('alertas.diasAntecedencia');
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: filtroProximasDaRecomendada(dataHoje, dias),
    select: {
      id: true,
      dataRecomendada: true,
      evidencia: true,
      responsavelId: true,
      competencia: true,
      tipoRotina: { select: { nome: true } },
      dataRecomendadaOrigem: true,
      rotinaEmpresa: { select: { descricao: true } },
      empresa: { select: { razaoSocial: true, nomeFantasia: true, responsavelFiscalId: true, preferenciaEntregaTipo: true, preferenciaEntregaValor: true } },
    },
    orderBy: { dataRecomendada: 'asc' },
  });
  const porFiscal = new Map<string, string[]>();
  let avisadas = 0;
  for (const r of rotinas) {
    const destino = r.responsavelId ?? r.empresa.responsavelFiscalId;
    if (!destino) continue;
    try {
      await prisma.alertaEnviado.create({ data: { chave: `recomendada:${r.id}:${r.dataRecomendada!.toISOString().slice(0, 10)}` } });
    } catch {
      continue;
    }
    avisadas++;
    const nome = `${r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome} ${rotuloCompetencia(r.competencia)}`;
    const situacao = r.evidencia === 'IDENTIFICADA' ? 'documento pronto, ainda não disponibilizado' : 'sem documento identificado';
    // Preferência da empresa: o texto do documento do projeto (8.7)
    const preferencia =
      r.dataRecomendadaOrigem === 'PREFERENCIA'
        ? textoAlertaPreferencia(r.empresa, r.empresa.preferenciaEntregaTipo, r.empresa.preferenciaEntregaValor, rotuloCompetencia(r.competencia))
        : null;
    const linha = preferencia
      ? `• ${preferencia} (${nome} — recomendada ${formatarData(r.dataRecomendada)}; ${situacao})`
      : `• ${r.empresa.razaoSocial} — ${nome} — recomendada ${formatarData(r.dataRecomendada)} (${situacao})`;
    porFiscal.set(destino, [...(porFiscal.get(destino) ?? []), linha]);
  }
  for (const [usuarioId, linhas] of porFiscal) {
    await notificar([usuarioId], {
      tipo: 'DATA_RECOMENDADA',
      titulo: linhas.length === 1 ? 'Entrega perto da data recomendada' : `${linhas.length} entregas perto da data recomendada`,
      mensagem: linhas.slice(0, 25).join('\n') + (linhas.length > 25 ? `\n… e mais ${linhas.length - 25}.` : ''),
      link: `/interno/painel?competencia=${TODAS_COMPETENCIAS}&proximasDaRecomendada=true&minhaCarteira=true`,
    });
  }
  return avisadas;
}
