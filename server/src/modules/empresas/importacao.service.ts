import type { Request } from 'express';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { normalizarBusca } from '../../lib/texto';
import { cnpjValido, formatarCnpj, normalizarCnpj } from '../../../../shared/cnpj';
import { REGIMES, UFS, type Regime } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { montarBusca } from './empresas.service';
import { vincularSolicitacoesOrfas } from '../vinculos/vinculos.service';
import { emitir } from '../../lib/eventos';

/**
 * Importação em massa de empresas (CSV ou XLSX).
 * Fluxo sem estado: o arquivo é enviado para PRÉVIA (validação, nada é gravado)
 * e depois reenviado para CONFIRMAR (grava as linhas válidas; atualiza por CNPJ).
 */

export const COLUNAS = [
  { chave: 'cnpj', titulo: 'cnpj', obrigatoria: true, exemplo: '12.345.678/0001-95' },
  { chave: 'razaoSocial', titulo: 'razao_social', obrigatoria: true, exemplo: 'Empresa Exemplo Ltda' },
  { chave: 'nomeFantasia', titulo: 'nome_fantasia', obrigatoria: false, exemplo: 'Exemplo' },
  { chave: 'regime', titulo: 'regime', obrigatoria: true, exemplo: 'Simples Nacional' },
  { chave: 'uf', titulo: 'uf', obrigatoria: true, exemplo: 'MA' },
  { chave: 'municipio', titulo: 'municipio', obrigatoria: true, exemplo: 'São Luís' },
  { chave: 'inscricaoEstadual', titulo: 'inscricao_estadual', obrigatoria: false, exemplo: '' },
  { chave: 'inscricaoMunicipal', titulo: 'inscricao_municipal', obrigatoria: false, exemplo: '' },
  { chave: 'responsavelEmail', titulo: 'responsavel_email', obrigatoria: false, exemplo: 'fiscal@gcf.com.br' },
  { chave: 'grupo', titulo: 'grupo', obrigatoria: false, exemplo: 'Grupo Exemplo' },
  { chave: 'ativa', titulo: 'ativa', obrigatoria: false, exemplo: 'sim' },
] as const;

type Chave = (typeof COLUNAS)[number]['chave'];
/** Linha "crua" de empresa, independente da origem (planilha, API externa...). */
export type LinhaBruta = Partial<Record<Chave, string>>;

/**
 * PONTO DE EXTENSÃO — fonte de empresas.
 * Hoje: planilha CSV/XLSX. Futuro: API do sistema contábil/ERP. Uma nova fonte
 * só precisa produzir LinhaBruta[]; validação, criação/atualização por CNPJ,
 * vínculo de solicitações pendentes e auditoria são reaproveitados.
 */
export interface FonteEmpresas {
  /** Identificação da origem (registrada na auditoria) */
  nome: string;
  ler(): Promise<LinhaBruta[]>;
}

export function fontePlanilha(conteudo: Buffer, nomeArquivo: string): FonteEmpresas {
  return { nome: `planilha:${nomeArquivo}`, ler: () => lerPlanilha(conteudo, nomeArquivo) };
}

export interface LinhaValidada {
  linha: number;
  cnpj: string;
  razaoSocial: string;
  acao: 'CRIAR' | 'ATUALIZAR' | 'ERRO';
  erros: string[];
  avisos: string[];
  dados?: {
    cnpj: string;
    razaoSocial: string;
    nomeFantasia: string | null;
    regime: Regime;
    uf: string;
    municipio: string;
    inscricaoEstadual: string | null;
    inscricaoMunicipal: string | null;
    responsavelFiscalId: string | null;
    grupoNome: string | null;
    ativa: boolean;
  };
}

const MAPA_REGIME: Record<string, Regime> = {
  simples: 'SIMPLES_NACIONAL',
  'simples nacional': 'SIMPLES_NACIONAL',
  simples_nacional: 'SIMPLES_NACIONAL',
  sn: 'SIMPLES_NACIONAL',
  presumido: 'LUCRO_PRESUMIDO',
  'lucro presumido': 'LUCRO_PRESUMIDO',
  lucro_presumido: 'LUCRO_PRESUMIDO',
  lp: 'LUCRO_PRESUMIDO',
  real: 'LUCRO_REAL',
  'lucro real': 'LUCRO_REAL',
  lucro_real: 'LUCRO_REAL',
  lr: 'LUCRO_REAL',
  mei: 'MEI',
  microempreendedor: 'MEI',
  'microempreendedor individual': 'MEI',
};

function chaveDoCabecalho(h: string): Chave | null {
  const n = normalizarBusca(h).replace(/[\s-]+/g, '_');
  const achada = COLUNAS.find((c) => c.titulo === n || normalizarBusca(c.chave) === n.replace(/_/g, ''));
  if (achada) return achada.chave;
  const sinonimos: Record<string, Chave> = { razao: 'razaoSocial', fantasia: 'nomeFantasia', cidade: 'municipio', ie: 'inscricaoEstadual', im: 'inscricaoMunicipal', responsavel: 'responsavelEmail', regime_tributario: 'regime' };
  return sinonimos[n] ?? null;
}

function texto(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && v && 'text' in v) return String((v as { text: unknown }).text ?? '').trim();
  if (typeof v === 'object' && v && 'result' in v) return String((v as { result: unknown }).result ?? '').trim();
  return String(v).trim();
}

export async function lerPlanilha(conteudo: Buffer, nomeArquivo: string): Promise<LinhaBruta[]> {
  const ext = nomeArquivo.split('.').pop()?.toLowerCase();
  let matriz: string[][] = [];
  if (ext === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(conteudo as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) throw erro.requisicao('A planilha está vazia.');
    ws.eachRow({ includeEmpty: false }, (row) => {
      const valores: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        valores[col - 1] = texto(cell.value);
      });
      matriz.push(Array.from(valores, (v) => v ?? ''));
    });
  } else if (ext === 'csv' || ext === 'txt') {
    let t = conteudo.toString('utf8');
    if (t.includes('�')) t = conteudo.toString('latin1'); // planilhas antigas do Excel em ANSI
    const r = Papa.parse<string[]>(t.replace(/^﻿/, ''), { skipEmptyLines: 'greedy', delimiter: '' });
    matriz = r.data.map((l) => l.map((c) => String(c ?? '').trim()));
  } else {
    throw erro.requisicao('Envie um arquivo .xlsx ou .csv.');
  }
  if (matriz.length < 2) throw erro.requisicao('A planilha não tem linhas de dados.');
  const cab = matriz[0].map(chaveDoCabecalho);
  const faltando = COLUNAS.filter((c) => c.obrigatoria && !cab.includes(c.chave)).map((c) => c.titulo);
  if (faltando.length) throw erro.requisicao(`Colunas obrigatórias ausentes: ${faltando.join(', ')}. Use o modelo de importação.`);
  if (matriz.length > 5001) throw erro.requisicao('Limite de 5.000 empresas por importação.');
  return matriz.slice(1).map((linha) => {
    const obj: LinhaBruta = {};
    cab.forEach((k, i) => {
      if (k) obj[k] = linha[i] ?? '';
    });
    return obj;
  });
}

export async function validarLinhas(linhas: LinhaBruta[]): Promise<LinhaValidada[]> {
  const equipe = await prisma.usuario.findMany({ where: { tipo: 'INTERNO', status: 'ATIVO' }, select: { id: true, email: true } });
  const porEmail = new Map(equipe.map((u) => [u.email, u.id]));
  const cnpjs = linhas.map((l) => normalizarCnpj(l.cnpj ?? '')).filter(Boolean);
  const existentes = new Set((await prisma.empresa.findMany({ where: { cnpj: { in: cnpjs } }, select: { cnpj: true } })).map((e) => e.cnpj));
  const vistos = new Map<string, number>();

  return linhas.map((l, i) => {
    const linha = i + 2; // +1 cabeçalho, +1 base 1
    const erros: string[] = [];
    const avisos: string[] = [];
    const cnpj = normalizarCnpj(l.cnpj ?? '');
    if (!cnpj) erros.push('CNPJ não informado');
    else if (!cnpjValido(cnpj)) erros.push('CNPJ inválido (dígito verificador)');
    else if (vistos.has(cnpj)) erros.push(`CNPJ repetido na planilha (linha ${vistos.get(cnpj)})`);
    else vistos.set(cnpj, linha);

    const razaoSocial = (l.razaoSocial ?? '').trim();
    if (razaoSocial.length < 2) erros.push('Razão social não informada');
    const regime = MAPA_REGIME[normalizarBusca(l.regime ?? '')] ?? ((REGIMES as readonly string[]).includes((l.regime ?? '').toUpperCase()) ? ((l.regime ?? '').toUpperCase() as Regime) : null);
    if (!regime) erros.push(`Regime inválido: "${l.regime ?? ''}" (use Simples Nacional, Lucro Presumido, Lucro Real ou MEI)`);
    const uf = (l.uf ?? '').trim().toUpperCase();
    if (!(UFS as readonly string[]).includes(uf)) erros.push(`UF inválida: "${l.uf ?? ''}"`);
    const municipio = (l.municipio ?? '').trim();
    if (!municipio) erros.push('Município não informado');

    let responsavelFiscalId: string | null = null;
    const email = (l.responsavelEmail ?? '').trim().toLowerCase();
    if (email) {
      responsavelFiscalId = porEmail.get(email) ?? null;
      if (!responsavelFiscalId) avisos.push(`Responsável "${email}" não encontrado na equipe — ficará sem responsável`);
    }
    const ativaTexto = normalizarBusca(l.ativa ?? '');
    const ativa = !['nao', 'n', 'false', '0', 'inativa', 'inativo'].includes(ativaTexto);

    const acao: LinhaValidada['acao'] = erros.length ? 'ERRO' : existentes.has(cnpj) ? 'ATUALIZAR' : 'CRIAR';
    return {
      linha,
      cnpj: cnpj ? formatarCnpj(cnpj) : '',
      razaoSocial,
      acao,
      erros,
      avisos,
      dados:
        acao === 'ERRO'
          ? undefined
          : {
              cnpj,
              razaoSocial,
              nomeFantasia: (l.nomeFantasia ?? '').trim() || null,
              regime: regime!,
              uf,
              municipio,
              inscricaoEstadual: (l.inscricaoEstadual ?? '').trim() || null,
              inscricaoMunicipal: (l.inscricaoMunicipal ?? '').trim() || null,
              responsavelFiscalId,
              grupoNome: (l.grupo ?? '').trim() || null,
              ativa,
            },
    };
  });
}

export function resumir(linhas: LinhaValidada[]) {
  return {
    total: linhas.length,
    criar: linhas.filter((l) => l.acao === 'CRIAR').length,
    atualizar: linhas.filter((l) => l.acao === 'ATUALIZAR').length,
    erros: linhas.filter((l) => l.acao === 'ERRO').length,
  };
}

export async function previa(conteudo: Buffer, nome: string) {
  const linhas = await validarLinhas(await lerPlanilha(conteudo, nome));
  return { resumo: resumir(linhas), linhas };
}

/** Grava as linhas válidas da planilha (cria ou atualiza por CNPJ). Linhas com erro são ignoradas. */
export async function confirmar(req: Request, conteudo: Buffer, nome: string) {
  return importarDeFonte(req, fontePlanilha(conteudo, nome));
}

/** Importa de qualquer fonte (planilha hoje; integrações no futuro). */
export async function importarDeFonte(req: Request | undefined, fonte: FonteEmpresas) {
  const linhas = await validarLinhas(await fonte.ler());
  const nome = fonte.nome;
  const validas = linhas.filter((l) => l.dados);
  const grupos = new Map<string, string>();
  for (const g of await prisma.grupoEmpresarial.findMany()) grupos.set(normalizarBusca(g.nome), g.id);

  let criadas = 0;
  let atualizadas = 0;
  for (const l of validas) {
    const { grupoNome, ...d } = l.dados!;
    let grupoId: string | null | undefined = undefined;
    if (grupoNome) {
      const chave = normalizarBusca(grupoNome);
      if (!grupos.has(chave)) grupos.set(chave, (await prisma.grupoEmpresarial.create({ data: { nome: grupoNome } })).id);
      grupoId = grupos.get(chave);
    }
    const dados = { ...d, busca: montarBusca(d), ...(grupoId !== undefined ? { grupoId } : {}) };
    const existente = await prisma.empresa.findUnique({ where: { cnpj: d.cnpj }, select: { id: true } });
    if (existente) {
      // Atualização não apaga responsável existente quando a planilha não informa
      const { responsavelFiscalId, ...resto } = dados;
      await prisma.empresa.update({ where: { id: existente.id }, data: { ...resto, ...(responsavelFiscalId ? { responsavelFiscalId } : {}) } });
      atualizadas++;
    } else {
      const e = await prisma.empresa.create({ data: dados });
      await vincularSolicitacoesOrfas(e.id, e.cnpj);
      criadas++;
    }
  }
  const resultado = { ...resumir(linhas), criadas, atualizadas, ignoradas: linhas.length - validas.length };
  await auditar({ req, acao: 'empresa.importacao', entidade: 'Empresa', depois: { origem: nome, ...resultado } });
  emitir('empresa.importada', { criadas, atualizadas, origem: nome });
  return { resultado, erros: linhas.filter((l) => l.acao === 'ERRO') };
}

export async function gerarModelo(formato: 'xlsx' | 'csv'): Promise<Buffer> {
  if (formato === 'csv') {
    const cab = COLUNAS.map((c) => c.titulo).join(';');
    const ex = COLUNAS.map((c) => c.exemplo).join(';');
    return Buffer.from('﻿' + cab + '\r\n' + ex + '\r\n', 'utf8');
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Empresas');
  ws.columns = COLUNAS.map((c) => ({ header: c.titulo, key: c.chave, width: Math.max(14, c.titulo.length + 4) }));
  ws.addRow(Object.fromEntries(COLUNAS.map((c) => [c.chave, c.exemplo])));
  ws.getRow(1).font = { bold: true };
  ws.getColumn('cnpj').numFmt = '@';
  const instr = wb.addWorksheet('Instruções');
  instr.addRows([
    ['Instruções de preenchimento'],
    [''],
    ['• Colunas obrigatórias: cnpj, razao_social, regime, uf, municipio.'],
    ['• regime: Simples Nacional, Lucro Presumido, Lucro Real ou MEI.'],
    ['• responsavel_email: e-mail de um usuário da equipe GCF (opcional).'],
    ['• grupo: nome do grupo empresarial (criado automaticamente se não existir).'],
    ['• ativa: sim/não (padrão: sim).'],
    ['• Empresas com CNPJ já cadastrado são ATUALIZADAS.'],
  ]);
  instr.getColumn(1).width = 90;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
