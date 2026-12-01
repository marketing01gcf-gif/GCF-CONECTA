import type { Request } from 'express';
import ExcelJS from 'exceljs';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { lerMatriz } from '../../lib/planilha';
import { normalizarBusca } from '../../lib/texto';
import { dataDia, formatarData, formatarDataHora, parseDataDia } from '../../lib/datas';
import { cnpjValido, formatarCnpj, normalizarCnpj } from '../../../../shared/cnpj';
import { chaveCompetencia, parseCompetencia, rotuloCompetencia, ROTULO_SITUACAO_GESTOR, type SituacaoGestor } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { emitir } from '../../lib/eventos';
import { registrarItemConferencia, registrarTratadorConferencia, type ItemConferenciaDb } from '../conferencia/conferencia.service';
import { sincronizarDivergencias } from '../divergencias/divergencias.service';
import { exigirOperacao } from '../rotinas/execucao.service';

/**
 * Importação das demandas do GESTOR ATUAL (sistema de tarefas do escritório) — Bloco 3.
 *
 * Fluxo sem estado (como a importação de empresas, D32): modelo → prévia (nada é gravado)
 * → confirmação (reenvio do mesmo arquivo). Cada linha localiza a RotinaCompetencia e
 * atualiza `situacaoGestor`. Linhas bem formadas SEM correspondência (empresa inexistente,
 * rotina não configurada, competência não aberta) vão para a ÁREA DE CONFERÊNCIA — nunca
 * são ignoradas em silêncio. Reimportar é idempotente (atualiza, não duplica).
 */

export const COLUNAS_DEMANDA = [
  { chave: 'cnpj', titulo: 'cnpj', obrigatoria: true, exemplo: '12.345.678/0001-95' },
  { chave: 'competencia', titulo: 'competencia', obrigatoria: true, exemplo: '2026-11' },
  { chave: 'rotina', titulo: 'rotina', obrigatoria: true, exemplo: 'SIMPLES_DAS' },
  { chave: 'responsavelEmail', titulo: 'responsavel_email', obrigatoria: false, exemplo: 'fiscal@gcf.com.br' },
  { chave: 'statusGestor', titulo: 'status_gestor', obrigatoria: true, exemplo: 'concluído' },
  { chave: 'dataConclusao', titulo: 'data_conclusao', obrigatoria: false, exemplo: '10/12/2026' },
  { chave: 'idExterno', titulo: 'id_externo', obrigatoria: false, exemplo: 'TAREFA-1234' },
] as const;

type ChaveDemanda = (typeof COLUNAS_DEMANDA)[number]['chave'];
/** Linha "crua" de demanda, independente da origem (planilha hoje; API do gestor atual no futuro). */
export type LinhaDemandaBruta = Partial<Record<ChaveDemanda, string>>;

/**
 * PONTO DE EXTENSÃO — fonte de demandas.
 * Hoje: planilha CSV/XLSX. Futuro: API do gestor atual. Uma nova fonte só precisa produzir
 * LinhaDemandaBruta[]; validação, correspondência, conferência, divergências e auditoria são reaproveitadas.
 */
export interface FonteDemandas {
  /** Identificação da origem (gravada em situacaoGestorOrigem e na auditoria) */
  nome: string;
  ler(): Promise<LinhaDemandaBruta[]>;
}

export function fontePlanilhaDemandas(conteudo: Buffer, nomeArquivo: string): FonteDemandas {
  return { nome: `planilha:${nomeArquivo}`, ler: () => lerPlanilhaDemandas(conteudo, nomeArquivo) };
}

const SINONIMOS: Record<string, ChaveDemanda> = {
  status: 'statusGestor',
  situacao: 'statusGestor',
  status_gestor_atual: 'statusGestor',
  data: 'dataConclusao',
  conclusao: 'dataConclusao',
  data_de_conclusao: 'dataConclusao',
  responsavel: 'responsavelEmail',
  email_responsavel: 'responsavelEmail',
  id: 'idExterno',
  tarefa: 'idExterno',
  codigo_tarefa: 'idExterno',
  tipo_rotina: 'rotina',
  servico: 'rotina',
  obrigacao: 'rotina',
  periodo: 'competencia',
  mes: 'competencia',
};

function chaveDoCabecalho(h: string): ChaveDemanda | null {
  const n = normalizarBusca(h).replace(/[\s-]+/g, '_');
  const achada = COLUNAS_DEMANDA.find((c) => c.titulo === n || normalizarBusca(c.chave) === n.replace(/_/g, ''));
  return achada?.chave ?? SINONIMOS[n] ?? null;
}

export async function lerPlanilhaDemandas(conteudo: Buffer, nomeArquivo: string): Promise<LinhaDemandaBruta[]> {
  const matriz = await lerMatriz(conteudo, nomeArquivo);
  if (matriz.length < 2) throw erro.requisicao('A planilha não tem linhas de dados.');
  const cab = matriz[0].map(chaveDoCabecalho);
  const faltando = COLUNAS_DEMANDA.filter((c) => c.obrigatoria && !cab.includes(c.chave)).map((c) => c.titulo);
  if (faltando.length) throw erro.requisicao(`Colunas obrigatórias ausentes: ${faltando.join(', ')}. Use o modelo de importação de demandas.`);
  if (matriz.length > 20001) throw erro.requisicao('Limite de 20.000 linhas por importação.');
  return matriz.slice(1).map((linha) => {
    const obj: LinhaDemandaBruta = {};
    cab.forEach((k, i) => {
      if (k) obj[k] = linha[i] ?? '';
    });
    return obj;
  });
}

// ─────────── Interpretação dos campos ───────────

const STATUS_PENDENTE = ['pendente', 'aberta', 'aberto', 'em andamento', 'a fazer', 'nao iniciado', 'nao iniciada', 'em aberto', 'pend'];
const STATUS_CONCLUIDO = ['concluido', 'concluida', 'finalizado', 'finalizada', 'feito', 'feita', 'entregue', 'ok', 'conc', 'encerrado', 'encerrada'];

export function interpretarStatus(v: string | undefined): SituacaoGestor | null {
  const n = normalizarBusca(v);
  if (STATUS_PENDENTE.includes(n) || n === 'pendente') return 'PENDENTE';
  if (STATUS_CONCLUIDO.includes(n)) return 'CONCLUIDO_INFORMADO';
  return null;
}

function interpretarData(v: string | undefined): Date | null | 'INVALIDA' {
  const t = (v ?? '').trim();
  if (!t) return null;
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (br) {
    const d = dataDia(Number(br[3]), Number(br[2]), Number(br[1]));
    return d.getUTCDate() === Number(br[1]) ? d : 'INVALIDA';
  }
  return parseDataDia(t.slice(0, 10)) ?? 'INVALIDA';
}

function interpretarCompetencia(v: string | undefined) {
  const t = (v ?? '').trim();
  // Excel pode converter "2026-11" em data (2026-11-01)
  return parseCompetencia(/^\d{4}-\d{2}-\d{2}$/.test(t) ? t.slice(0, 7) : t);
}

/** "SIMPLES_DAS", "Simples Nacional / DAS", "DAS", "Parcelamento — PGFN"... */
const ALIASES_ROTINA: Record<string, string> = { das: 'SIMPLES_DAS', simples: 'SIMPLES_DAS', 'simples nacional': 'SIMPLES_DAS', pgdas: 'SIMPLES_DAS', 'pgdas-d': 'SIMPLES_DAS', 'pgdas d': 'SIMPLES_DAS' };

interface TipoRef {
  id: string;
  codigo: string;
  nome: string;
}

function casarRotina(texto: string, tipos: TipoRef[]): { tipo: TipoRef; descricao: string | null } | null {
  const n = normalizarBusca(texto);
  const porCodigoOuNome = (x: string) => {
    const alias = ALIASES_ROTINA[x];
    return tipos.find((t) => normalizarBusca(t.codigo) === x.replace(/\s+/g, '_') || normalizarBusca(t.nome) === x || (alias && t.codigo === alias)) ?? null;
  };
  const direto = porCodigoOuNome(n);
  if (direto) return { tipo: direto, descricao: null };
  const partes = n.split(/\s+[—–-]\s+/);
  if (partes.length >= 2) {
    const tipo = porCodigoOuNome(partes[0]);
    if (tipo) return { tipo, descricao: partes.slice(1).join(' - ') };
  }
  return null;
}

// ─────────── Validação e correspondência ───────────

export type AcaoDemanda = 'ATUALIZAR' | 'SEM_MUDANCA' | 'CONFERENCIA' | 'DESCARTADA' | 'ERRO';

export interface LinhaDemandaValidada {
  linha: number;
  cnpj: string;
  competencia: string;
  rotina: string;
  statusGestor: string;
  acao: AcaoDemanda;
  erros: string[];
  avisos: string[];
  /** Motivo do envio à área de conferência */
  conferencia: string | null;
  empresa: { id: string; razaoSocial: string } | null;
  rotinaCompetencia: { id: string; nome: string } | null;
  situacao: { situacaoGestor: SituacaoGestor; data: Date | null; idExterno: string | null } | null;
  /** Chave de idempotência da linha (item de conferência) */
  chave: string;
  bruto: LinhaDemandaBruta;
}

export async function validarDemandas(linhas: LinhaDemandaBruta[]): Promise<LinhaDemandaValidada[]> {
  const cnpjs = [...new Set(linhas.map((l) => normalizarCnpj(l.cnpj ?? '')).filter(Boolean))];
  const empresas = await prisma.empresa.findMany({ where: { cnpj: { in: cnpjs } }, select: { id: true, cnpj: true, razaoSocial: true, ativa: true, responsavelFiscalId: true } });
  const porCnpj = new Map(empresas.map((e) => [e.cnpj, e]));
  const competencias = await prisma.competencia.findMany();
  const porCompetencia = new Map(competencias.map((c) => [chaveCompetencia(c), c]));
  const tipos = await prisma.tipoRotina.findMany({ select: { id: true, codigo: true, nome: true } });
  const empresaIds = empresas.map((e) => e.id);
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { empresaId: { in: empresaIds } },
    select: {
      id: true,
      empresaId: true,
      competenciaId: true,
      tipoRotinaId: true,
      situacaoGestor: true,
      situacaoGestorData: true,
      idExternoGestor: true,
      responsavelId: true,
      competencia: { select: { ano: true, mes: true } },
      tipoRotina: { select: { nome: true } },
      rotinaEmpresa: { select: { descricao: true } },
    },
  });
  const rotinasPorId = new Map(rotinas.map((r) => [r.id, r]));
  const configuradas = await prisma.rotinaEmpresa.findMany({ where: { empresaId: { in: empresaIds }, ativa: true }, select: { empresaId: true, tipoRotinaId: true } });
  const equipe = await prisma.usuario.findMany({ where: { tipo: 'INTERNO' }, select: { id: true, email: true, nome: true } });
  const equipePorEmail = new Map(equipe.map((u) => [u.email, u]));
  const nomesEquipe = new Map(equipe.map((u) => [u.id, u.nome]));

  const vistasRotina = new Map<string, number>();
  const vistosIds = new Map<string, number>();
  const parciais = linhas.map((l, i) => {
    const linha = i + 2;
    const erros: string[] = [];
    const avisos: string[] = [];
    const cnpj = normalizarCnpj(l.cnpj ?? '');
    if (!cnpj) erros.push('CNPJ não informado');
    else if (!cnpjValido(cnpj)) erros.push('CNPJ inválido (dígito verificador)');
    const comp = interpretarCompetencia(l.competencia);
    if (!comp) erros.push(`Competência inválida: "${l.competencia ?? ''}" (use AAAA-MM)`);
    const rotinaTexto = (l.rotina ?? '').trim();
    if (!rotinaTexto) erros.push('Rotina não informada');
    const situacao = interpretarStatus(l.statusGestor);
    if (!situacao) erros.push(`Status inválido: "${l.statusGestor ?? ''}" (use pendente ou concluído)`);
    const data = interpretarData(l.dataConclusao);
    if (data === 'INVALIDA') erros.push(`Data de conclusão inválida: "${l.dataConclusao ?? ''}" (use dd/mm/aaaa)`);
    const idExterno = (l.idExterno ?? '').trim().slice(0, 100) || null;

    const chaveRotina = `${cnpj}:${comp ? chaveCompetencia(comp) : ''}:${normalizarBusca(rotinaTexto)}`;
    if (!erros.length) {
      if (vistasRotina.has(chaveRotina)) erros.push(`Linha repetida (mesma empresa, competência e rotina da linha ${vistasRotina.get(chaveRotina)})`);
      else vistasRotina.set(chaveRotina, linha);
      if (idExterno) {
        if (vistosIds.has(idExterno)) erros.push(`id_externo repetido na planilha (linha ${vistosIds.get(idExterno)})`);
        else vistosIds.set(idExterno, linha);
      }
    }
    const chave = idExterno ? `demanda:id:${idExterno}` : `demanda:${chaveRotina}`;
    const base: LinhaDemandaValidada = {
      linha,
      cnpj: cnpj ? formatarCnpj(cnpj) : '',
      competencia: comp ? rotuloCompetencia(comp) : (l.competencia ?? ''),
      rotina: rotinaTexto,
      statusGestor: situacao ? ROTULO_SITUACAO_GESTOR[situacao] : (l.statusGestor ?? ''),
      acao: 'ERRO',
      erros,
      avisos,
      conferencia: null,
      empresa: null,
      rotinaCompetencia: null,
      situacao: situacao && data !== 'INVALIDA' ? { situacaoGestor: situacao, data, idExterno } : null,
      chave,
      bruto: l,
    };
    if (erros.length) return base;

    // ── Correspondência ──
    const empresa = porCnpj.get(cnpj);
    const semCorrespondencia = (motivo: string) => ({ ...base, acao: 'CONFERENCIA' as const, conferencia: motivo, empresa: empresa ? { id: empresa.id, razaoSocial: empresa.razaoSocial } : null });
    if (!empresa) return semCorrespondencia(`Empresa não cadastrada no portal (CNPJ ${formatarCnpj(cnpj)}).`);
    if (!empresa.ativa) return semCorrespondencia(`A empresa ${empresa.razaoSocial} está inativa no portal.`);
    const competencia = porCompetencia.get(chaveCompetencia(comp!));
    if (!competencia) return semCorrespondencia(`Competência ${rotuloCompetencia(comp!)} não aberta no portal.`);
    const casado = casarRotina(rotinaTexto, tipos);
    if (!casado) return semCorrespondencia(`Rotina "${rotinaTexto}" não encontrada no catálogo de rotinas.`);
    const candidatas = rotinas.filter(
      (r) =>
        r.empresaId === empresa.id &&
        r.competenciaId === competencia.id &&
        r.tipoRotinaId === casado.tipo.id &&
        (casado.descricao === null || normalizarBusca(r.rotinaEmpresa.descricao) === casado.descricao),
    );
    if (candidatas.length === 0) {
      const configurada = configuradas.some((c) => c.empresaId === empresa.id && c.tipoRotinaId === casado.tipo.id);
      return semCorrespondencia(
        configurada
          ? `A rotina ${casado.tipo.nome} não foi gerada na competência ${rotuloCompetencia(comp!)} para ${empresa.razaoSocial} (abra a competência novamente para a empresa).`
          : `A rotina ${casado.tipo.nome} não está configurada para ${empresa.razaoSocial}.`,
      );
    }
    if (candidatas.length > 1) {
      return semCorrespondencia(`${empresa.razaoSocial} tem mais de uma rotina ${casado.tipo.nome} na competência: informe a descrição (ex.: "${casado.tipo.nome} — ${candidatas[0].rotinaEmpresa.descricao ?? 'descrição'}").`);
    }
    return { ...base, ...correspondencia(base, candidatas[0], empresa), empresa: { id: empresa.id, razaoSocial: empresa.razaoSocial } };
  });

  function correspondencia(base: LinhaDemandaValidada, r: (typeof rotinas)[number], empresa: { responsavelFiscalId: string | null }) {
    const s = base.situacao!;
    const igual = r.situacaoGestor === s.situacaoGestor && (r.situacaoGestorData?.getTime() ?? null) === (s.data?.getTime() ?? null) && (!s.idExterno || s.idExterno === r.idExternoGestor);
    const avisos = [...base.avisos];
    const email = (base.bruto.responsavelEmail ?? '').trim().toLowerCase();
    if (email) {
      const u = equipePorEmail.get(email);
      const noPortal = r.responsavelId ?? empresa.responsavelFiscalId;
      if (!u) avisos.push(`Responsável "${email}" não encontrado na equipe.`);
      else if (u.id !== noPortal) avisos.push(`No gestor atual o responsável é ${u.nome}; no portal é ${noPortal ? nomesEquipe.get(noPortal) : 'ninguém'} (a importação não altera responsabilidade).`);
    }
    return {
      acao: (igual ? 'SEM_MUDANCA' : 'ATUALIZAR') as AcaoDemanda,
      avisos,
      rotinaCompetencia: { id: r.id, nome: `${r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome} ${rotuloCompetencia(r.competencia)}` },
    };
  }

  // Linhas sem correspondência que já foram tratadas na conferência (idempotência)
  const chaves = parciais.filter((p) => p.acao === 'CONFERENCIA').map((p) => p.chave);
  const itens = chaves.length ? await prisma.itemConferencia.findMany({ where: { chave: { in: chaves } } }) : [];
  const itemPorChave = new Map(itens.map((i) => [i.chave!, i]));
  const finais = parciais.map((p) => {
    if (p.acao !== 'CONFERENCIA') return p;
    const item = itemPorChave.get(p.chave);
    if (item?.status === 'DESCARTADO') {
      return { ...p, acao: 'DESCARTADA' as const, avisos: [...p.avisos, `Descartada na conferência em ${formatarDataHora(item.resolvidoEm)}: ${item.resolucao ?? ''}`] };
    }
    if ((item?.status === 'VINCULADO' || item?.status === 'REPROCESSADO') && item.rotinaCompetenciaId) {
      const r = rotinasPorId.get(item.rotinaCompetenciaId);
      if (r) {
        const c = correspondencia(p, r, { responsavelFiscalId: porCnpj.get(normalizarCnpj(p.bruto.cnpj ?? ''))?.responsavelFiscalId ?? null });
        return { ...p, ...c, conferencia: null, avisos: [...c.avisos, `Linha vinculada manualmente na conferência em ${formatarData(item.resolvidoEm)}.`] };
      }
    }
    return p;
  });

  // Duas linhas (com textos diferentes) apontando para a MESMA rotina: a segunda é erro
  const rotinaVista = new Map<string, number>();
  return finais.map((p) => {
    if ((p.acao !== 'ATUALIZAR' && p.acao !== 'SEM_MUDANCA') || !p.rotinaCompetencia) return p;
    const anterior = rotinaVista.get(p.rotinaCompetencia.id);
    if (anterior === undefined) {
      rotinaVista.set(p.rotinaCompetencia.id, p.linha);
      return p;
    }
    return { ...p, acao: 'ERRO' as const, erros: [...p.erros, `Linha repetida: aponta para a mesma rotina da linha ${anterior} (${p.rotinaCompetencia.nome})`] };
  });
}

export function resumirDemandas(linhas: LinhaDemandaValidada[]) {
  const conta = (a: AcaoDemanda) => linhas.filter((l) => l.acao === a).length;
  return { total: linhas.length, atualizar: conta('ATUALIZAR'), semMudanca: conta('SEM_MUDANCA'), conferencia: conta('CONFERENCIA'), descartadas: conta('DESCARTADA'), erros: conta('ERRO') };
}

export async function previaDemandas(conteudo: Buffer, nome: string) {
  const linhas = await validarDemandas(await lerPlanilhaDemandas(conteudo, nome));
  return { resumo: resumirDemandas(linhas), linhas: linhas.map(({ bruto: _b, situacao: _s, ...l }) => l) };
}

/** Grava a situação informada pelo gestor atual numa rotina (com auditoria). */
async function aplicarSituacao(req: Request | undefined, rotinaId: string, s: NonNullable<LinhaDemandaValidada['situacao']>, origem: string) {
  const atual = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, select: { empresaId: true, situacaoGestor: true, situacaoGestorData: true, idExternoGestor: true } });
  await prisma.rotinaCompetencia.update({
    where: { id: rotinaId },
    data: {
      situacaoGestor: s.situacaoGestor,
      situacaoGestorData: s.data,
      situacaoGestorOrigem: origem,
      situacaoGestorAtualizadaEm: new Date(),
      ...(s.idExterno ? { idExternoGestor: s.idExterno } : {}),
    },
  });
  await auditar({
    req,
    acao: 'rotina.situacao_gestor',
    entidade: 'RotinaCompetencia',
    entidadeId: rotinaId,
    empresaId: atual.empresaId,
    antes: { situacaoGestor: atual.situacaoGestor, data: atual.situacaoGestorData, idExterno: atual.idExternoGestor },
    depois: { situacaoGestor: s.situacaoGestor, data: s.data, idExterno: s.idExterno, origem },
  });
}

export async function confirmarDemandas(req: Request, conteudo: Buffer, nome: string) {
  return importarDemandasDeFonte(req, fontePlanilhaDemandas(conteudo, nome));
}

/** Importa de qualquer fonte (planilha hoje; API do gestor atual no futuro). */
export async function importarDemandasDeFonte(req: Request | undefined, fonte: FonteDemandas) {
  const linhas = await validarDemandas(await fonte.ler());
  const afetadas: string[] = [];
  let novasNaConferencia = 0;
  for (const l of linhas) {
    if (l.acao === 'ATUALIZAR') {
      await aplicarSituacao(req, l.rotinaCompetencia!.id, l.situacao!, fonte.nome);
      afetadas.push(l.rotinaCompetencia!.id);
    } else if (l.acao === 'CONFERENCIA') {
      const { novo } = await registrarItemConferencia({
        origem: 'DEMANDA',
        motivo: 'SEM_CORRESPONDENCIA',
        chave: l.chave,
        empresaId: l.empresa?.id ?? null,
        competencia: interpretarCompetencia(l.bruto.competencia) ? chaveCompetencia(interpretarCompetencia(l.bruto.competencia)!) : null,
        titulo: `${l.cnpj} · ${l.competencia} · ${l.rotina} (${l.situacao?.situacaoGestor === 'CONCLUIDO_INFORMADO' ? 'concluído' : 'pendente'})`,
        mensagem: l.conferencia!,
        dados: { ...l.bruto, linha: l.linha, origem: fonte.nome },
      });
      if (novo) novasNaConferencia++;
    }
  }
  const divergencias = await sincronizarDivergencias({ rotinaIds: afetadas });
  const resultado = { ...resumirDemandas(linhas), atualizadas: afetadas.length, novasNaConferencia };
  await auditar({ req, acao: 'demanda.importacao', entidade: 'RotinaCompetencia', depois: { origem: fonte.nome, ...resultado, divergencias } });
  emitir('demandas.importadas', { atualizadas: afetadas.length, conferencia: resultado.conferencia, origem: fonte.nome });
  return { resultado, divergencias, erros: linhas.filter((l) => l.acao === 'ERRO').map(({ bruto: _b, situacao: _s, ...l }) => l) };
}

// ─────────── Conferência: linhas de demanda sem correspondência ───────────

function linhaDoItem(item: ItemConferenciaDb): LinhaDemandaBruta {
  if (!item.dados) throw erro.regra('O item não guarda os dados da linha original.');
  return JSON.parse(item.dados) as LinhaDemandaBruta;
}

registrarTratadorConferencia('DEMANDA', {
  async vincular(req, item, rotinaCompetenciaId, _extras) {
    await exigirOperacao(req, rotinaCompetenciaId);
    const bruto = linhaDoItem(item);
    const situacao = interpretarStatus(bruto.statusGestor);
    const data = interpretarData(bruto.dataConclusao);
    if (!situacao || data === 'INVALIDA') throw erro.regra('A linha original tem status ou data inválidos; corrija no gestor atual e importe de novo.');
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({
      where: { id: rotinaCompetenciaId },
      select: { id: true, competencia: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } }, empresa: { select: { razaoSocial: true, cnpj: true } } },
    });
    const origem = `${(bruto as { origem?: string }).origem ?? 'importação'} (vínculo manual)`;
    await aplicarSituacao(req, rc.id, { situacaoGestor: situacao, data, idExterno: (bruto.idExterno ?? '').trim() || null }, origem);
    await sincronizarDivergencias({ rotinaIds: [rc.id] });
    const cnpjLinha = normalizarCnpj(bruto.cnpj ?? '');
    const aviso = cnpjLinha && cnpjLinha !== rc.empresa.cnpj ? ` (CNPJ na planilha: ${formatarCnpj(cnpjLinha)})` : '';
    return `Vinculada a ${rc.empresa.razaoSocial} — ${rc.rotinaEmpresa.descricao ? `${rc.tipoRotina.nome} — ${rc.rotinaEmpresa.descricao}` : rc.tipoRotina.nome} ${rotuloCompetencia(rc.competencia)}${aviso}; situação "${ROTULO_SITUACAO_GESTOR[situacao]}" aplicada.`;
  },
  async reprocessar(req, item) {
    const [l] = await validarDemandas([linhaDoItem(item)]);
    if (l.acao === 'ATUALIZAR' || l.acao === 'SEM_MUDANCA') {
      if (l.acao === 'ATUALIZAR') {
        await aplicarSituacao(req ?? undefined, l.rotinaCompetencia!.id, l.situacao!, `${(linhaDoItem(item) as { origem?: string }).origem ?? 'importação'} (reprocessada)`);
        await sincronizarDivergencias({ rotinaIds: [l.rotinaCompetencia!.id] });
      }
      return { resolvido: true, mensagem: `Correspondência encontrada: ${l.empresa?.razaoSocial} — ${l.rotinaCompetencia!.nome}.`, rotinaCompetenciaId: l.rotinaCompetencia!.id };
    }
    return { resolvido: false, mensagem: l.conferencia ?? (l.erros.join('; ') || 'Sem correspondência.') };
  },
});

// ─────────── Modelo ───────────

export async function gerarModeloDemandas(formato: 'xlsx' | 'csv'): Promise<Buffer> {
  if (formato === 'csv') {
    const cab = COLUNAS_DEMANDA.map((c) => c.titulo).join(';');
    const ex = COLUNAS_DEMANDA.map((c) => c.exemplo).join(';');
    return Buffer.from('﻿' + cab + '\r\n' + ex + '\r\n', 'utf8');
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Demandas');
  ws.columns = COLUNAS_DEMANDA.map((c) => ({ header: c.titulo, key: c.chave, width: Math.max(16, c.titulo.length + 4) }));
  ws.addRow(Object.fromEntries(COLUNAS_DEMANDA.map((c) => [c.chave, c.exemplo])));
  ws.getRow(1).font = { bold: true };
  for (const k of ['cnpj', 'competencia', 'dataConclusao']) ws.getColumn(k).numFmt = '@';
  const instr = wb.addWorksheet('Instruções');
  instr.addRows([
    ['Importação de demandas do gestor atual'],
    [''],
    ['• Colunas obrigatórias: cnpj, competencia (AAAA-MM), rotina, status_gestor.'],
    ['• rotina: código ou nome do catálogo (ex.: SIMPLES_DAS, "Simples Nacional / DAS", DAS, ICMS). Para empresas com mais de uma rotina do mesmo tipo, use "Nome — Descrição" (ex.: "Parcelamento — PGFN").'],
    ['• status_gestor: pendente ou concluído.'],
    ['• data_conclusao (opcional): dd/mm/aaaa.'],
    ['• responsavel_email (opcional): apenas conferência — a importação não altera responsabilidade.'],
    ['• id_externo (opcional): identificador da tarefa no gestor atual.'],
    ['• Linhas sem correspondência (empresa, rotina ou competência) vão para a área de Conferência.'],
    ['• Importar de novo o mesmo arquivo atualiza, não duplica.'],
  ]);
  instr.getColumn(1).width = 120;
  const rotinas = wb.addWorksheet('Rotinas');
  rotinas.addRow(['codigo', 'nome']);
  rotinas.getRow(1).font = { bold: true };
  for (const t of await prisma.tipoRotina.findMany({ where: { ativo: true }, orderBy: { ordem: 'asc' } })) rotinas.addRow([t.codigo, t.nome]);
  rotinas.getColumn(1).width = 24;
  rotinas.getColumn(2).width = 40;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
