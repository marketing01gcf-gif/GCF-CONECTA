import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { lerMatriz } from '../../lib/planilha';
import { normalizarBusca } from '../../lib/texto';
import { cnpjValido, formatarCnpj, normalizarCnpj, ocultarCnpj } from '../../../../shared/cnpj';
import { chaveCompetencia } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { obterConfig } from '../config/config.service';
import { notificar, usuariosInternosComCapacidade } from '../notificacoes/notificacoes.service';

/**
 * 8.11 — Alerta de empresa sem movimento (SÓ INTERNO: nada disto chega ao cliente).
 *
 * Fontes: o arquivo sem_movimento.csv da automação (origem IMPORTACAO) e a marcação manual na
 * rotina da competência (origem MANUAL, com motivo e auditoria; prevalece sobre o arquivo).
 *
 * Regra: N competências SEGUIDAS sem movimento (N = "alertas.semMovimento.meses", padrão 3), contadas
 * para trás a partir da competência de referência da empresa = a mais recente entre (a) a última
 * competência coberta por um arquivo importado e (b) a última competência marcada para a empresa.
 * Quem não está no arquivo de uma competência coberta teve movimento nela (a sequência zera);
 * competência sem informação também interrompe (só conta o que está marcado).
 */

export const ORIGENS_MOVIMENTO = ['IMPORTACAO', 'MANUAL'] as const;
const FORMATO_COMPETENCIA = /^(\d{4})-(0[1-9]|1[0-2])$/;
export const CABECALHO_SEM_MOVIMENTO = ['cnpj', 'razao_social', 'competencia', 'situacao'] as const;

export function competenciaAnterior(c: string): string {
  const [a, m] = c.split('-').map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}

/** "2026-11" → "11/2026" */
export function rotuloAAAAMM(c: string): string {
  const [a, m] = c.split('-');
  return `${m}/${a}`;
}

export async function mesesParaAlerta(): Promise<number> {
  const n = Math.round(Number(await obterConfig('alertas.semMovimento.meses')));
  return Number.isFinite(n) ? Math.min(24, Math.max(2, n)) : 3;
}

export interface Sequencia {
  /** Competências seguidas sem movimento até a referência */
  meses: number;
  desde: string;
  ate: string;
  competencias: string[];
}

/** Sequência atual (terminando na competência de referência) de cada empresa — só as com 1+ mês. */
export async function calcularSequencias(empresaIds?: string[]): Promise<Map<string, Sequencia>> {
  const [linhas, ultimaCoberta] = await Promise.all([
    prisma.movimentoCompetencia.findMany({
      where: empresaIds ? { empresaId: { in: empresaIds } } : {},
      select: { empresaId: true, competencia: true, semMovimento: true },
    }),
    prisma.competenciaMovimentoImportada.findFirst({ orderBy: { competencia: 'desc' }, select: { competencia: true } }),
  ]);
  const porEmpresa = new Map<string, Map<string, boolean>>();
  for (const l of linhas) {
    if (!porEmpresa.has(l.empresaId)) porEmpresa.set(l.empresaId, new Map());
    porEmpresa.get(l.empresaId)!.set(l.competencia, l.semMovimento);
  }
  const resultado = new Map<string, Sequencia>();
  for (const [empresaId, marcas] of porEmpresa) {
    const ultimaMarcada = [...marcas.keys()].sort().pop()!;
    const referencia = ultimaCoberta && ultimaCoberta.competencia > ultimaMarcada ? ultimaCoberta.competencia : ultimaMarcada;
    const competencias: string[] = [];
    for (let c = referencia; marcas.get(c) === true; c = competenciaAnterior(c)) competencias.unshift(c);
    if (competencias.length) resultado.set(empresaId, { meses: competencias.length, desde: competencias[0], ate: competencias[competencias.length - 1], competencias });
  }
  return resultado;
}

/** Empresas ATIVAS com alerta (N+ competências seguidas sem movimento). */
export async function empresasComAlerta(): Promise<Map<string, Sequencia>> {
  const n = await mesesParaAlerta();
  const seq = await calcularSequencias();
  const ativas = new Set((await prisma.empresa.findMany({ where: { ativa: true, id: { in: [...seq.keys()] } }, select: { id: true } })).map((e) => e.id));
  return new Map([...seq].filter(([id, s]) => s.meses >= n && ativas.has(id)));
}

/** Situação para a ficha da empresa: alerta, sequência e as últimas marcações (com quem/quando). */
export async function situacaoEmpresa(empresaId: string) {
  const n = await mesesParaAlerta();
  const [seq, linhas] = await Promise.all([
    calcularSequencias([empresaId]),
    prisma.movimentoCompetencia.findMany({ where: { empresaId }, orderBy: { competencia: 'desc' }, take: 24 }),
  ]);
  const nomes = await nomesUsuarios(linhas.map((l) => l.alteradoPorId));
  const s = seq.get(empresaId) ?? null;
  return {
    mesesParaAlerta: n,
    sequencia: s,
    alerta: !!s && s.meses >= n,
    marcacoes: linhas.map((l) => ({
      competencia: l.competencia,
      rotulo: rotuloAAAAMM(l.competencia),
      semMovimento: l.semMovimento,
      origem: l.origem,
      motivo: l.motivo,
      alteradoPor: l.alteradoPorId ? (nomes.get(l.alteradoPorId) ?? '—') : null,
      atualizadoEm: l.atualizadoEm,
    })),
  };
}

/** Situação de movimento de uma competência (tela da rotina). */
export async function movimentoDaCompetencia(empresaId: string, competencia: string) {
  const [linha, situacao] = await Promise.all([
    prisma.movimentoCompetencia.findUnique({ where: { empresaId_competencia: { empresaId, competencia } } }),
    situacaoEmpresa(empresaId),
  ]);
  const nomes = await nomesUsuarios([linha?.alteradoPorId ?? null]);
  return {
    competencia,
    semMovimento: linha ? linha.semMovimento : null,
    origem: linha?.origem ?? null,
    motivo: linha?.motivo ?? null,
    alteradoPor: linha?.alteradoPorId ? (nomes.get(linha.alteradoPorId) ?? '—') : null,
    atualizadoEm: linha?.atualizadoEm ?? null,
    alerta: situacao.alerta ? situacao.sequencia : null,
    mesesParaAlerta: situacao.mesesParaAlerta,
  };
}

async function nomesUsuarios(ids: (string | null)[]) {
  const unicos = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unicos.length) return new Map<string, string>();
  return new Map((await prisma.usuario.findMany({ where: { id: { in: unicos } }, select: { id: true, nome: true } })).map((u) => [u.id, u.nome]));
}

// ───────────── Marcação manual na rotina da competência ─────────────

/** A rota confere antes a carteira (exigirOperacao) e a capability rotina.alterarStatus. */
export async function marcarManual(req: Request, rc: { empresaId: string; competenciaId: string }, semMovimento: boolean, motivo: string) {
  const comp = await prisma.competencia.findUniqueOrThrow({ where: { id: rc.competenciaId } });
  const competencia = chaveCompetencia(comp);
  const atual = await prisma.movimentoCompetencia.findUnique({ where: { empresaId_competencia: { empresaId: rc.empresaId, competencia } } });
  // Duplo clique / duas pessoas: o mesmo pedido de novo não grava nem audita outra vez
  if (atual && atual.origem === 'MANUAL' && atual.semMovimento === semMovimento) return movimentoDaCompetencia(rc.empresaId, competencia);
  const usuarioId = req.auth!.usuario.id;
  await prisma.movimentoCompetencia.upsert({
    where: { empresaId_competencia: { empresaId: rc.empresaId, competencia } },
    create: { empresaId: rc.empresaId, competencia, semMovimento, origem: 'MANUAL', motivo, alteradoPorId: usuarioId },
    update: { semMovimento, origem: 'MANUAL', motivo, alteradoPorId: usuarioId },
  });
  await auditar({
    req,
    acao: semMovimento ? 'movimento.marcado_sem_movimento' : 'movimento.desmarcado',
    entidade: 'Empresa',
    entidadeId: rc.empresaId,
    empresaId: rc.empresaId,
    antes: atual ? { competencia, semMovimento: atual.semMovimento, origem: atual.origem } : { competencia, semMovimento: null },
    depois: { competencia, semMovimento, origem: 'MANUAL', motivo },
  });
  await avaliarAlertasSemMovimento();
  return movimentoDaCompetencia(rc.empresaId, competencia);
}

// ───────────── Importação do sem_movimento.csv ─────────────

export type AcaoLinhaMovimento = 'MARCAR' | 'JA_IMPORTADO' | 'MANUAL_MANTIDA' | 'SEM_EMPRESA' | 'ERRO';

export interface LinhaMovimento {
  linha: number;
  /** CNPJ sempre mascarado na tela/relatório */
  cnpj: string;
  razaoSocial: string;
  competencia: string;
  acao: AcaoLinhaMovimento;
  erros: string[];
  observacao: string | null;
  empresa: { id: string; razaoSocial: string } | null;
}

interface LinhaInterna extends LinhaMovimento {
  cnpjCompleto: string | null;
}

async function lerArquivo(conteudo: Buffer, nome: string) {
  if (!/\.(csv|txt)$/i.test(nome)) throw erro.requisicao('Envie o arquivo sem_movimento.csv gerado pela automação (.csv).');
  const matriz = await lerMatriz(conteudo, nome);
  if (matriz.length === 0) throw erro.requisicao('O arquivo está vazio.');
  const cab = matriz[0].map((h) => normalizarBusca(h).replace(/[\s-]+/g, '_'));
  const faltando = CABECALHO_SEM_MOVIMENTO.filter((c) => !cab.includes(c));
  if (faltando.length) throw erro.requisicao(`Cabeçalho inválido. Esperado: ${CABECALHO_SEM_MOVIMENTO.join(';')} (faltando: ${faltando.join(', ')}).`);
  if (matriz.length < 2) throw erro.requisicao('O arquivo não tem linhas de dados.');
  if (matriz.length > 20001) throw erro.requisicao('Limite de 20.000 linhas por arquivo.');
  const idx = Object.fromEntries(CABECALHO_SEM_MOVIMENTO.map((c) => [c, cab.indexOf(c)])) as Record<(typeof CABECALHO_SEM_MOVIMENTO)[number], number>;
  return matriz.slice(1).map((l) => ({ cnpj: l[idx.cnpj] ?? '', razaoSocial: l[idx.razao_social] ?? '', competencia: l[idx.competencia] ?? '', situacao: l[idx.situacao] ?? '' }));
}

async function validar(conteudo: Buffer, nome: string): Promise<LinhaInterna[]> {
  const brutas = await lerArquivo(conteudo, nome);
  const agora = new Date();
  const competenciaAtual = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`;
  const cnpjs = [...new Set(brutas.map((b) => normalizarCnpj(b.cnpj)).filter((c) => c.length === 14))];
  const empresas = new Map((await prisma.empresa.findMany({ where: { cnpj: { in: cnpjs } }, select: { id: true, cnpj: true, razaoSocial: true } })).map((e) => [e.cnpj, e]));
  const existentes = new Map(
    (await prisma.movimentoCompetencia.findMany({ where: { empresaId: { in: [...empresas.values()].map((e) => e.id) } }, select: { empresaId: true, competencia: true, semMovimento: true, origem: true } })).map((m) => [`${m.empresaId}|${m.competencia}`, m]),
  );
  const vistos = new Map<string, number>();
  return brutas.map((b, i): LinhaInterna => {
    const linha = i + 2;
    const erros: string[] = [];
    const bruto = b.cnpj.trim();
    const cnpj = normalizarCnpj(bruto);
    if (!/^\d{14}$/.test(bruto)) erros.push('CNPJ deve ter 14 dígitos, sem máscara');
    else if (!cnpjValido(cnpj)) erros.push('CNPJ inválido (dígito verificador)');
    const competencia = b.competencia.trim();
    if (!FORMATO_COMPETENCIA.test(competencia)) erros.push(`Competência inválida: "${competencia}" (use AAAA-MM)`);
    else if (competencia > competenciaAtual) erros.push(`Competência ${competencia} está no futuro`);
    const situacao = b.situacao.trim().toUpperCase();
    if (situacao !== 'SEM_MOVIMENTO') erros.push(`Situação inválida: "${b.situacao.trim()}" (use SEM_MOVIMENTO)`);
    const chave = `${cnpj}|${competencia}`;
    if (!erros.length && vistos.has(chave)) erros.push(`Linha repetida (mesmo CNPJ e competência da linha ${vistos.get(chave)})`);
    else if (!erros.length) vistos.set(chave, linha);
    const empresa = cnpjValido(cnpj) ? (empresas.get(cnpj) ?? null) : null;
    const base = {
      linha,
      cnpj: cnpjValido(cnpj) ? ocultarCnpj(cnpj) : '—',
      cnpjCompleto: cnpjValido(cnpj) ? cnpj : null,
      razaoSocial: empresa?.razaoSocial ?? b.razaoSocial.trim().slice(0, 200),
      competencia,
      erros,
      empresa: empresa ? { id: empresa.id, razaoSocial: empresa.razaoSocial } : null,
    };
    if (erros.length) return { ...base, acao: 'ERRO', observacao: null };
    if (!empresa) return { ...base, acao: 'SEM_EMPRESA', observacao: 'Empresa não cadastrada no portal: vai para o relatório (nada é cadastrado).' };
    const atual = existentes.get(`${empresa.id}|${competencia}`);
    if (atual?.semMovimento) return { ...base, acao: 'JA_IMPORTADO', observacao: atual.origem === 'MANUAL' ? 'Já marcada pela equipe como sem movimento.' : 'Já importada antes.' };
    if (atual && atual.origem === 'MANUAL') return { ...base, acao: 'MANUAL_MANTIDA', observacao: 'A equipe marcou esta competência COM movimento: a marcação manual é mantida.' };
    return { ...base, acao: 'MARCAR', observacao: null };
  });
}

function resumir(linhas: LinhaMovimento[]) {
  const conta = (a: AcaoLinhaMovimento) => linhas.filter((l) => l.acao === a).length;
  return { total: linhas.length, marcar: conta('MARCAR'), jaImportadas: conta('JA_IMPORTADO'), manuaisMantidas: conta('MANUAL_MANTIDA'), semEmpresa: conta('SEM_EMPRESA'), erros: conta('ERRO') };
}

const publica = ({ cnpjCompleto: _c, ...l }: LinhaInterna): LinhaMovimento => l;

export async function previaSemMovimento(conteudo: Buffer, nome: string) {
  const linhas = await validar(conteudo, nome);
  const competencias = [...new Set(linhas.filter((l) => FORMATO_COMPETENCIA.test(l.competencia)).map((l) => l.competencia))].sort();
  return { resumo: resumir(linhas), competencias, linhas: linhas.map(publica) };
}

export async function confirmarSemMovimento(req: Request, conteudo: Buffer, nome: string) {
  const linhas = await validar(conteudo, nome);
  const usuarioId = req.auth?.usuario.id ?? null;
  let marcadas = 0;
  for (const l of linhas) {
    if (l.acao !== 'MARCAR' || !l.empresa) continue;
    // Corrida com outra importação/marcação: só cria se ainda não existe (idempotente)
    const r = await prisma.movimentoCompetencia.createMany({ data: [{ empresaId: l.empresa.id, competencia: l.competencia, semMovimento: true, origem: 'IMPORTACAO', alteradoPorId: usuarioId }] }).catch(() => ({ count: 0 }));
    marcadas += r.count;
  }
  // Competências cobertas pelo arquivo (pelas linhas válidas): quem não está nele teve movimento nelas
  const competencias = [...new Set(linhas.filter((l) => l.acao !== 'ERRO').map((l) => l.competencia))].sort();
  for (const c of competencias) {
    await prisma.competenciaMovimentoImportada.upsert({ where: { competencia: c }, create: { competencia: c, importadaPorId: usuarioId, arquivo: nome }, update: { importadaEm: new Date(), importadaPorId: usuarioId, arquivo: nome } });
  }
  const resumo = { ...resumir(linhas), marcadas };
  const alertas = await avaliarAlertasSemMovimento();
  await auditar({ req, acao: 'movimento.importacao', entidade: 'MovimentoCompetencia', depois: { arquivo: nome, competencias, ...resumo, alertasNovos: alertas.notificadas } });
  return { resultado: resumo, competencias, alertas, linhas: linhas.filter((l) => l.acao === 'SEM_EMPRESA' || l.acao === 'ERRO').map(publica) };
}

/** Modelo do arquivo (UTF-8 com BOM, ";"): o mesmo formato que a automação gera. Dado fictício. */
export function gerarModeloSemMovimento(): Buffer {
  return Buffer.from('﻿' + CABECALHO_SEM_MOVIMENTO.join(';') + '\r\n' + '12345678000195;EMPRESA EXEMPLO LTDA;2026-11;SEM_MOVIMENTO\r\n', 'utf8');
}

// ───────────── Alerta (uma vez por sequência) ─────────────

/**
 * Avisa o responsável fiscal de cada empresa que entrou em alerta — UMA vez por sequência
 * (AlertaEnviado `sem-movimento:<empresa>:<competência inicial>`; se a sequência cresce ou é
 * completada para trás, não repete). Sem responsável, ou com "alertas.semMovimento.notificarGestor",
 * avisa também os gestores. Nunca avisa cliente.
 */
export async function avaliarAlertasSemMovimento() {
  const n = await mesesParaAlerta();
  const alertas = await empresasComAlerta();
  if (!alertas.size) return { emAlerta: 0, notificadas: 0 };
  const notificarGestor = await obterConfig('alertas.semMovimento.notificarGestor');
  const empresas = new Map((await prisma.empresa.findMany({ where: { id: { in: [...alertas.keys()] } }, select: { id: true, razaoSocial: true, cnpj: true, responsavelFiscalId: true } })).map((e) => [e.id, e]));
  let gestores: string[] | null = null;
  let notificadas = 0;
  for (const [empresaId, s] of alertas) {
    const chaves = s.competencias.map((c) => `sem-movimento:${empresaId}:${c}`);
    if (await prisma.alertaEnviado.count({ where: { chave: { in: chaves } } })) continue;
    try {
      await prisma.alertaEnviado.create({ data: { chave: `sem-movimento:${empresaId}:${s.desde}` } });
    } catch {
      continue; // outra execução acabou de avisar
    }
    const e = empresas.get(empresaId)!;
    const destino = new Set<string>();
    if (e.responsavelFiscalId) destino.add(e.responsavelFiscalId);
    if (notificarGestor || !e.responsavelFiscalId) for (const g of (gestores ??= await usuariosInternosComCapacidade('carteira.redistribuir'))) destino.add(g);
    // Só equipe interna (nunca cliente)
    const internos = (await prisma.usuario.findMany({ where: { id: { in: [...destino] }, tipo: 'INTERNO' }, select: { id: true } })).map((u) => u.id);
    await notificar(internos, {
      tipo: 'SISTEMA',
      titulo: `Empresa sem movimento há ${s.meses} meses`,
      mensagem: `${e.razaoSocial} (CNPJ ${formatarCnpj(e.cnpj)}) está sem movimento há ${s.meses} competências seguidas (${rotuloAAAAMM(s.desde)} a ${rotuloAAAAMM(s.ate)}). Regra: ${n} ou mais. Confira com o cliente.`,
      link: `/interno/empresas/${empresaId}`,
      empresaId,
    });
    await auditar({ acao: 'movimento.alerta_sem_movimento', entidade: 'Empresa', entidadeId: empresaId, empresaId, usuarioId: null, usuarioEmail: null, depois: { meses: s.meses, desde: s.desde, ate: s.ate, avisados: internos.length } });
    notificadas++;
  }
  return { emAlerta: alertas.size, notificadas };
}
