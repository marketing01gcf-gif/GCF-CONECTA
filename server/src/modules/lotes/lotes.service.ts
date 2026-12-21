import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import JSZip from 'jszip';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { env } from '../../config/env';
import { cnpjValido, normalizarCnpj, ocultarCnpj } from '../../../../shared/cnpj';
import { TIPOS_ENTREGA, rotuloCompetencia, type MotivoConferencia, type TipoEntrega } from '../../../../shared/dominio';
import { nomeTipoEntrega } from '../../../../shared/tiposEntrega';
import { tipoDoPadrao, tipoOferecidoNaRotina, type TipoDaEntrega } from '../entregas/tiposEntrega.service';
import { auditar } from '../auditoria/auditoria.service';
import { emitir } from '../../lib/eventos';
import { storage } from '../arquivos/storage.service';
import { gravarArquivo } from '../arquivos/arquivos.service';
import { TIPOS_PERMITIDOS } from '../arquivos/upload';
import { recalcularEvidencia, registrarVerificadorEvidencia } from '../evidencia/evidencia.service';
import { reavaliarRotinas, registrarFonteDivergencias } from '../divergencias/divergencias.service';
import { registrarItemConferencia, registrarTratadorConferencia, type ItemConferenciaDb } from '../conferencia/conferencia.service';
import { exigirOperacao } from '../rotinas/execucao.service';
import { guiaValidaUnica } from '../pagamentos/pagamentos.service';
import { conferirConteudo, lerDocumento, type Conferencia, type LeituraDocumento } from './leituraDocumento';
import { exigirCnpjDaEmpresa } from '../isolamento/cnpjDocumento';

/**
 * Importação de documentos em lote (Bloco 4) — pasta, vários arquivos ou ZIP.
 *
 * Para cada arquivo:
 *  1. arquivos de sistema (Thumbs.db, .DS_Store, __MACOSX...) e a pasta `_relatorios` da automação → ignorados (contados);
 *  2. tipo/assinatura inválidos → conferência (INVALIDO);
 *  3. mesmo SHA-256 já importado (8.8): para a mesma empresa/competência → "Já importado" (não duplica);
 *     o nome aponta outra empresa ou competência → conferência (DUPLICADO);
 *  4. nome → padrão (prefixo), CNPJ e competência → rotina da empresa. A pasta só conta quando segue
 *     /AAAA/MM/CNPJ/ (a pasta da automação, "<RAZÃO SOCIAL> - MM.AAAA", é ignorada);
 *  5. CNPJ sem empresa no portal → "Empresa não cadastrada" no relatório (nada é cadastrado);
 *  6. conteúdo do PDF → confere CNPJ e período; contradição → conferência (INCOMPATIVEL);
 *  7. correspondência suficiente → Entrega "aguardando conferência" + evidência IDENTIFICADA.
 *     8.8: nada importado fica visível ao cliente (nem notifica) antes do "Conferir e publicar".
 * Nada é ignorado em silêncio: tudo o que não vira entrega vai para a área de conferência.
 */

export type ResultadoArquivoLote = 'IDENTIFICADO' | 'CONFERENCIA' | 'INCOMPATIVEL' | 'DUPLICADO' | 'INVALIDO' | 'IGNORADO' | 'JA_IMPORTADO' | 'SEM_EMPRESA';

export interface ResultadoArquivo {
  caminho: string;
  nome: string;
  resultado: ResultadoArquivoLote;
  mensagem: string;
  entregaId?: string;
  itemId?: string;
  empresa?: string | null;
  rotina?: string | null;
  conferencia?: string | null;
  disponibilizada?: boolean;
}

/** Arquivo recebido no lote: caminho relativo (pasta/ZIP) + conteúdo. */
export interface ArquivoDoLote {
  caminho: string;
  conteudo: Buffer;
  /** Motivo pelo qual a entrada já chega inválida (ex.: grande demais dentro do ZIP) */
  invalido?: string;
}

/**
 * PONTO DE EXTENSÃO — fonte de documentos.
 * Hoje: envio pela tela (pasta/arquivos) e ZIP. Futuro: agente local de sincronização das
 * pastas do escritório ou integração com o Domínio. Uma nova fonte só precisa listar
 * { caminho, conteudo }; identificação, conferência, divergências e auditoria são reaproveitadas
 * (ver importarDeFonteDocumentos). O agente precisará de autenticação de máquina (token de API),
 * que não existe nesta versão.
 */
export interface FonteDocumentos {
  nome: string;
  origem: 'WEB' | 'API';
  listar(): AsyncIterable<ArquivoDoLote>;
}

// ─────────── Utilidades ───────────

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Caminho relativo "limpo" (barras normais, sem "..", sem caracteres de controle) — só para exibição/análise. */
export function normalizarCaminho(c: string): string {
  return c
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.replace(/[\u0000-\u001f\u007f]/g, '').trim())
    .filter((s) => s && s !== '.' && s !== '..')
    .join('/')
    .slice(-400);
}

export function ehArquivoDeSistema(caminho: string): boolean {
  const partes = caminho.split('/');
  const nome = (partes.at(-1) ?? '').toLowerCase();
  return partes.some((p) => p === '__MACOSX') || ['thumbs.db', 'desktop.ini', '.ds_store'].includes(nome) || nome.startsWith('._') || nome.startsWith('~$');
}

/** 8.8 — relatórios que a automação de coleta grava junto das guias (pasta `_relatorios`): não são documentos. */
export function ehRelatorioDaAutomacao(caminho: string): boolean {
  return caminho
    .split('/')
    .slice(0, -1)
    .some((p) => p.toLowerCase() === '_relatorios');
}

function cnpjDoTexto(t: string): string | null {
  const c = normalizarCnpj(t);
  return c.length === 14 && cnpjValido(c) ? c : null;
}

function competenciaDoTexto(t: string): { ano: number; mes: number } | null {
  let m = /^(20\d{2})[-.]?(0[1-9]|1[0-2])$/.exec(t);
  if (m) return { ano: Number(m[1]), mes: Number(m[2]) };
  m = /^(0[1-9]|1[0-2])[-.](20\d{2})$/.exec(t);
  if (m) return { ano: Number(m[2]), mes: Number(m[1]) };
  return null;
}

const mesmaCompetencia = (a: { ano: number; mes: number } | null, b: { ano: number; mes: number } | null) => !!a && !!b && a.ano === b.ano && a.mes === b.mes;

interface PadraoCtx {
  id: string;
  prefixo: string;
  tipoRotinaId: string;
  tipoEntrega: string;
  /** D509 — tipo do cadastro "Tipos de entrega" */
  tipoCadastrado?: { id: string; nome: string; natureza: string; ativo: boolean } | null;
  titulo: string | null;
  tipoRotina: { nome: string; codigo: string };
}

export interface AnaliseNome {
  padrao: PadraoCtx | null;
  cnpj: string | null;
  competencia: { ano: number; mes: number } | null;
  problemas: string[];
}

/** Extrai padrão (prefixo), CNPJ e competência do NOME e do CAMINHO do arquivo (função pura). */
export function analisarNomeECaminho(caminho: string, padroes: PadraoCtx[]): AnaliseNome {
  const partes = caminho.split('/');
  const nome = partes.at(-1) ?? '';
  const base = semAcento(nome.replace(/\.[^.]+$/, '')).toUpperCase().trim();
  const padrao = [...padroes].sort((a, b) => b.prefixo.length - a.prefixo.length).find((p) => base === p.prefixo || [`${p.prefixo}_`, `${p.prefixo}-`, `${p.prefixo} `].some((x) => base.startsWith(x))) ?? null;
  const tokens = (padrao ? base.slice(padrao.prefixo.length) : base).split(/[_\s]+/).filter(Boolean);
  const nomeCnpj = tokens.map(cnpjDoTexto).find(Boolean) ?? null;
  const nomeComp = tokens.map(competenciaDoTexto).find(Boolean) ?? null;

  const pastas = partes.slice(0, -1);
  // 8.8: só conta a pasta que É um CNPJ (estrutura /AAAA/MM/CNPJ/); nomes como "<RAZÃO SOCIAL> - MM.AAAA" são ignorados
  const pastaCnpj = pastas.filter((p) => /^[\d.\-\s]+$/.test(p)).map(cnpjDoTexto).find(Boolean) ?? null;
  let pastaComp: { ano: number; mes: number } | null = null;
  for (let i = 0; i < pastas.length - 1; i++) {
    if (/^20\d{2}$/.test(pastas[i]) && /^(0[1-9]|1[0-2])$/.test(pastas[i + 1])) pastaComp = { ano: Number(pastas[i]), mes: Number(pastas[i + 1]) };
  }

  const problemas: string[] = [];
  if (nomeCnpj && pastaCnpj && nomeCnpj !== pastaCnpj) problemas.push(`O nome indica o CNPJ ${ocultarCnpj(nomeCnpj)} e a pasta indica ${ocultarCnpj(pastaCnpj)}.`);
  if (nomeComp && pastaComp && !mesmaCompetencia(nomeComp, pastaComp)) problemas.push(`O nome indica a competência ${rotuloCompetencia(nomeComp)} e a pasta indica ${rotuloCompetencia(pastaComp)}.`);
  return { padrao, cnpj: nomeCnpj ?? pastaCnpj, competencia: nomeComp ?? pastaComp, problemas };
}

function validarConteudo(nome: string, conteudo: Buffer): { extensao: string; mime: string } | { erro: string } {
  const extensao = path.extname(nome).slice(1).toLowerCase();
  if (extensao === 'zip') return { erro: 'ZIP dentro do lote não é processado: extraia o conteúdo ou envie-o como lote próprio.' };
  const tipo = TIPOS_PERMITIDOS[extensao];
  if (!tipo) return { erro: `Tipo de arquivo não aceito (.${extensao || 'sem extensão'}).` };
  if (!tipo.verificar(conteudo)) return { erro: `O conteúdo não corresponde a um ${extensao.toUpperCase()} válido.` };
  return { extensao, mime: tipo.mime };
}

const sha256 = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

function tituloDaEntrega(padrao: PadraoCtx | null, tipo: TipoDaEntrega, rotinaNome: string, comp: { ano: number; mes: number }) {
  const modelo = padrao?.titulo || `${nomeTipoEntrega(tipo)} {rotina} {competencia}`;
  return modelo.replace('{rotina}', rotinaNome).replace('{competencia}', rotuloCompetencia(comp)).replace(/\s+/g, ' ').trim().slice(0, 150);
}

// ─────────── Identificação ───────────

interface RotinaAlvo {
  id: string;
  empresaId: string;
  competenciaId: string;
  competencia: { ano: number; mes: number };
  nome: string;
  empresa: string;
}

type Decisao =
  | { tipo: 'ENTREGA'; rotina: RotinaAlvo; padrao: PadraoCtx; conferencia: Conferencia }
  | {
      tipo: 'CONFERENCIA';
      motivo: 'NAO_IDENTIFICADO' | 'INCOMPATIVEL';
      mensagem: string;
      empresaId: string | null;
      rotina: RotinaAlvo | null;
      competencia: string | null;
      padrao: PadraoCtx | null;
      conferencia?: Conferencia;
      /** 8.8 — CNPJ do nome sem empresa no portal (vai para o relatório da importação; nada é cadastrado) */
      semEmpresa?: string;
    };

export async function carregarPadroes(): Promise<PadraoCtx[]> {
  return prisma.padraoNomeDocumento.findMany({ where: { ativo: true }, select: { id: true, prefixo: true, tipoRotinaId: true, tipoEntrega: true, tipoCadastrado: { select: { id: true, nome: true, natureza: true, ativo: true } }, titulo: true, tipoRotina: { select: { nome: true, codigo: true } } } });
}

/** Decide o destino do arquivo (sem efeitos colaterais). */
async function identificar(caminho: string, leitura: LeituraDocumento, padroes: PadraoCtx[]): Promise<Decisao> {
  const a = analisarNomeECaminho(caminho, padroes);
  // Empresa sugerida pelo conteúdo, para ajudar a conferência (filtro de carteira e vínculo)
  const cnpjConteudo = leitura.cnpjs.length === 1 ? leitura.cnpjs[0] : null;
  const empresaPorConteudo = cnpjConteudo ? await prisma.empresa.findUnique({ where: { cnpj: cnpjConteudo }, select: { id: true } }) : null;
  const naoIdentificado = (mensagem: string, extra: Partial<Extract<Decisao, { tipo: 'CONFERENCIA' }>> = {}): Extract<Decisao, { tipo: 'CONFERENCIA' }> => ({
    tipo: 'CONFERENCIA',
    motivo: 'NAO_IDENTIFICADO',
    mensagem,
    empresaId: extra.empresaId ?? empresaPorConteudo?.id ?? null,
    rotina: extra.rotina ?? null,
    competencia: a.competencia ? `${a.competencia.ano}-${String(a.competencia.mes).padStart(2, '0')}` : null,
    padrao: a.padrao,
  });

  if (a.problemas.length) return naoIdentificado(a.problemas.join(' '));
  if (!a.padrao) return naoIdentificado('O nome não começa com nenhum prefixo cadastrado (esperado: PREFIXO_CNPJ_AAAA-MM.pdf, ex.: SN_DAS_12345678000199_2026-10.pdf).');
  if (!a.cnpj) return naoIdentificado('Não foi possível identificar o CNPJ no nome nem na pasta do arquivo.');
  if (!a.competencia) return naoIdentificado('Não foi possível identificar a competência (AAAA-MM) no nome nem na pasta do arquivo.');

  const empresa = await prisma.empresa.findUnique({ where: { cnpj: a.cnpj }, select: { id: true, razaoSocial: true, ativa: true } });
  if (!empresa) return { ...naoIdentificado(`Empresa não cadastrada no portal (CNPJ ${ocultarCnpj(a.cnpj)}). Cadastre a empresa e use "Reprocessar" na conferência.`), semEmpresa: a.cnpj };
  if (!empresa.ativa) return naoIdentificado(`A empresa ${empresa.razaoSocial} está inativa no portal.`, { empresaId: empresa.id });
  const competencia = await prisma.competencia.findUnique({ where: { ano_mes: { ano: a.competencia.ano, mes: a.competencia.mes } } });
  if (!competencia) return naoIdentificado(`Competência ${rotuloCompetencia(a.competencia)} não aberta no portal.`, { empresaId: empresa.id });
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { empresaId: empresa.id, competenciaId: competencia.id, tipoRotinaId: a.padrao.tipoRotinaId },
    select: { id: true, empresaId: true, competenciaId: true, rotinaEmpresa: { select: { descricao: true } } },
  });
  if (rotinas.length === 0) return naoIdentificado(`A rotina ${a.padrao.tipoRotina.nome} não existe para ${empresa.razaoSocial} em ${rotuloCompetencia(a.competencia)} (configure a rotina ou abra a competência).`, { empresaId: empresa.id });
  if (rotinas.length > 1) return naoIdentificado(`${empresa.razaoSocial} tem mais de uma rotina ${a.padrao.tipoRotina.nome} em ${rotuloCompetencia(a.competencia)}: vincule manualmente.`, { empresaId: empresa.id });
  const r = rotinas[0];
  const rotina: RotinaAlvo = {
    id: r.id,
    empresaId: r.empresaId,
    competenciaId: r.competenciaId,
    competencia: a.competencia,
    nome: `${r.rotinaEmpresa.descricao ? `${a.padrao.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : a.padrao.tipoRotina.nome} ${rotuloCompetencia(a.competencia)}`,
    empresa: empresa.razaoSocial,
  };

  const conferencia = conferirConteudo(leitura, { cnpj: a.cnpj, ano: a.competencia.ano, mes: a.competencia.mes });
  if (conferencia.contradicoes.length) {
    return {
      tipo: 'CONFERENCIA',
      motivo: 'INCOMPATIVEL',
      mensagem: `Documento incompatível com o nome do arquivo: ${conferencia.contradicoes.join(' ')}`,
      empresaId: empresa.id,
      rotina,
      competencia: `${a.competencia.ano}-${String(a.competencia.mes).padStart(2, '0')}`,
      padrao: a.padrao,
      conferencia,
    };
  }
  return { tipo: 'ENTREGA', rotina, padrao: a.padrao, conferencia };
}

/** Resumo da leitura gravado na entrega/item (JSON). */
function resumoLeitura(leitura: LeituraDocumento, conferencia?: Conferencia) {
  return {
    textoDisponivel: leitura.textoDisponivel,
    erro: leitura.erro ?? null,
    conferencia: conferencia?.resultado ?? null,
    confirmados: conferencia?.confirmados ?? [],
    naoEncontrados: conferencia?.naoEncontrados ?? [],
    contradicoes: conferencia?.contradicoes ?? [],
    campos: {
      cnpj: leitura.cnpjs[0] ?? null,
      periodo: leitura.periodo,
      vencimento: leitura.vencimento,
      valorCentavos: leitura.valorCentavos,
      numeroDocumento: leitura.numeroDocumento,
    },
  };
}

interface ArquivoPreparado {
  nome: string;
  extensao: string;
  mime: string;
  tamanho: number;
  sha256: string;
  /** Conteúdo novo (grava no storage) ou chave já existente no storage (item da conferência) */
  conteudo?: Buffer;
  chaveArmazenamento?: string;
}

/**
 * Cria a entrega importada como "Aguardando conferência" (8.8): não aparece ao cliente e não notifica
 * até alguém da equipe usar "Conferir e publicar" (guiasImportadas.service). A antiga disponibilização
 * automática (`entrega.disponibilizarAutomaticamente`) não vale mais para documentos importados.
 */
async function criarEntregaPronta(p: {
  rotina: RotinaAlvo;
  tipo: TipoDaEntrega;
  titulo: string;
  leitura: LeituraDocumento | null;
  conferencia: Conferencia | null;
  origem: 'LOTE' | 'CONFERENCIA';
  loteId: string | null;
  usuarioId: string | null;
  req?: Request;
  arquivo: ArquivoPreparado;
}) {
  const valorCentavos = p.leitura?.valorCentavos ?? null;
  const vencimento = p.leitura?.vencimento ? new Date(`${p.leitura.vencimento}T00:00:00.000Z`) : null;
  const sugestao = valorCentavos !== null || vencimento !== null;
  const conferencia = p.origem === 'CONFERENCIA' ? 'MANUAL' : (p.conferencia?.resultado ?? 'APENAS_NOME');
  // Guia nova numa rotina que já tem uma guia válida: sugere a substituição (o fiscal pode desfazer antes de disponibilizar)
  const substituiEntregaId = p.tipo.tipo === 'GUIA' ? await guiaValidaUnica(p.rotina.id) : null;
  const chavesNovas: string[] = [];
  const entrega = await prisma
    .$transaction(
      async (tx) => {
        const e = await tx.entrega.create({
          data: {
            rotinaCompetenciaId: p.rotina.id,
            empresaId: p.rotina.empresaId,
            competenciaId: p.rotina.competenciaId,
            ...p.tipo,
            titulo: p.titulo,
            valorCentavos,
            vencimento,
            sugestaoPendente: sugestao,
            origem: p.origem,
            conferencia,
            loteId: p.loteId,
            leituraDocumento: p.leitura ? JSON.stringify(resumoLeitura(p.leitura, p.conferencia ?? undefined)) : null,
            substituiEntregaId,
            publicadoPorId: p.usuarioId,
            aguardandoConferencia: true,
          },
        });
        const vinculo = { empresaId: p.rotina.empresaId, competenciaId: p.rotina.competenciaId, rotinaCompetenciaId: p.rotina.id, entregaId: e.id, origem: 'ESCRITORIO' as const, enviadoPorId: p.usuarioId };
        if (p.arquivo.conteudo) {
          const salvo = await gravarArquivo(
            { nomeOriginal: p.arquivo.nome, extensao: p.arquivo.extensao, mime: p.arquivo.mime, tamanho: p.arquivo.tamanho, sha256: p.arquivo.sha256, conteudo: p.arquivo.conteudo },
            vinculo,
            tx,
          );
          chavesNovas.push(salvo.chaveArmazenamento);
        } else {
          await tx.arquivo.create({
            data: { ...vinculo, nomeOriginal: p.arquivo.nome, chaveArmazenamento: p.arquivo.chaveArmazenamento!, mime: p.arquivo.mime, tamanho: p.arquivo.tamanho, sha256: p.arquivo.sha256 },
          });
        }
        await recalcularEvidencia(tx, p.rotina.id);
        await auditar(
          {
            req: p.req,
            usuarioId: p.usuarioId,
            acao: 'entrega.preparada',
            entidade: 'Entrega',
            entidadeId: e.id,
            empresaId: p.rotina.empresaId,
            depois: { origem: p.origem, loteId: p.loteId, titulo: p.titulo, tipo: p.tipo.tipo, tipoNome: p.tipo.tipoNome, conferencia, aguardandoConferencia: true, arquivo: { nome: p.arquivo.nome, sha256: p.arquivo.sha256 } },
          },
          tx,
        );
        return e;
      },
      { timeout: 30_000 },
    )
    .catch(async (e) => {
      for (const c of chavesNovas) await storage.remover(c).catch(() => undefined);
      throw e;
    });
  emitir('entrega.preparada', { entregaId: entrega.id, rotinaId: p.rotina.id, empresaId: p.rotina.empresaId, tipo: p.tipo.tipo, origem: p.origem });
  await reavaliarRotinas([p.rotina.id]);
  // 8.8: nunca publica sozinho — a publicação é só pelo "Conferir e publicar" (quem e quando na auditoria)
  return { entrega, disponibilizada: false, conferencia };
}

// ─────────── Processamento do lote ───────────

interface ContextoLote {
  loteId: string;
  usuarioId: string | null;
  req?: Request;
  padroes: PadraoCtx[];
}

async function contar(loteId: string, campo: 'identificados' | 'conferencia' | 'duplicados' | 'invalidos' | 'ignorados' | 'jaImportados' | 'semEmpresa') {
  await prisma.loteDocumentos.update({ where: { id: loteId }, data: { totalArquivos: { increment: 1 }, [campo]: { increment: 1 } } });
}

const comp = (c: { ano: number; mes: number }) => `${c.ano}-${String(c.mes).padStart(2, '0')}`;

export async function processarArquivo(ctx: ContextoLote, arq: ArquivoDoLote): Promise<ResultadoArquivo> {
  const caminho = normalizarCaminho(arq.caminho) || 'arquivo';
  const nome = caminho.split('/').at(-1)!;
  const base = { caminho, nome };

  if (ehArquivoDeSistema(caminho)) {
    await contar(ctx.loteId, 'ignorados');
    return { ...base, resultado: 'IGNORADO', mensagem: 'Arquivo de sistema (não é documento).' };
  }
  if (ehRelatorioDaAutomacao(caminho)) {
    await contar(ctx.loteId, 'ignorados');
    return { ...base, resultado: 'IGNORADO', mensagem: 'Relatório da automação de coleta (não é documento).' };
  }
  const hash = sha256(arq.conteudo);
  const invalido = async (mensagem: string) => {
    const { item } = await registrarItemConferencia({
      origem: 'DOCUMENTO',
      motivo: 'INVALIDO',
      chave: arq.conteudo.length ? `documento:${hash}` : `documento:vazio:${ctx.loteId}:${caminho}`,
      titulo: caminho,
      mensagem,
      loteId: ctx.loteId,
      caminho,
      nomeArquivo: nome,
      tamanho: arq.conteudo.length,
      sha256: hash,
      dados: { caminho, nome },
    });
    await contar(ctx.loteId, 'invalidos');
    return { ...base, resultado: 'INVALIDO' as const, mensagem, itemId: item.id };
  };
  if (arq.invalido) return invalido(arq.invalido);
  if (arq.conteudo.length === 0) return invalido('Arquivo vazio.');
  if (arq.conteudo.length > env.UPLOAD_TAMANHO_MAXIMO_MB * 1024 * 1024) return invalido(`Arquivo maior que o limite de ${env.UPLOAD_TAMANHO_MAXIMO_MB} MB.`);
  const tipo = validarConteudo(nome, arq.conteudo);
  if ('erro' in tipo) return invalido(tipo.erro);

  // 8.8 — mesmo conteúdo (SHA-256) de uma entrega existente: nunca cria outra entrega
  const original = await prisma.arquivo.findFirst({
    where: { sha256: hash, entregaId: { not: null }, entrega: { canceladaEm: null } },
    select: {
      nomeOriginal: true,
      empresaId: true,
      rotinaCompetenciaId: true,
      entregaId: true,
      entrega: { select: { titulo: true, aguardandoConferencia: true, disponibilizadaEm: true } },
      empresa: { select: { razaoSocial: true, cnpj: true } },
      rotinaCompetencia: { select: { competencia: { select: { ano: true, mes: true } } } },
    },
  });
  if (original) {
    const a = analisarNomeECaminho(caminho, ctx.padroes);
    const outraEmpresa = !!a.cnpj && a.cnpj !== original.empresa.cnpj;
    const compOriginal = original.rotinaCompetencia?.competencia ?? null;
    const outraCompetencia = !!a.competencia && !!compOriginal && !mesmaCompetencia(a.competencia, compOriginal);
    if (!outraEmpresa && !outraCompetencia) {
      // Reimportação da mesma guia (mesma empresa/competência, ou o nome não diz outra coisa): "Já importado"
      await contar(ctx.loteId, 'jaImportados');
      const situacao = original.entrega?.disponibilizadaEm ? 'já publicada ao cliente' : original.entrega?.aguardandoConferencia ? 'aguardando conferência' : 'pronta para envio';
      return {
        ...base,
        resultado: 'JA_IMPORTADO',
        mensagem: `Já importado: mesma guia de ${original.empresa.razaoSocial} — ${original.entrega?.titulo ?? 'entrega'} (${situacao}). Nenhuma entrega nova foi criada.`,
        entregaId: original.entregaId ?? undefined,
        empresa: original.empresa.razaoSocial,
      };
    }
    // Conflito: o mesmo conteúdo aparece com outra empresa ou competência no nome → conferência
    const onde = [outraEmpresa ? `o CNPJ ${ocultarCnpj(a.cnpj!)}` : null, outraCompetencia ? `a competência ${rotuloCompetencia(a.competencia!)}` : null].filter(Boolean).join(' e ');
    const mensagem = `Conteúdo idêntico ao de "${original.nomeOriginal}", já identificado em ${original.empresa.razaoSocial} — ${original.entrega?.titulo ?? 'entrega'}, mas o nome deste arquivo indica ${onde}. Nenhuma entrega nova foi criada: confira qual está certo.`;
    const { item } = await registrarItemConferencia({
      origem: 'DOCUMENTO',
      motivo: 'DUPLICADO',
      chave: `documento:${hash}:conflito:${a.cnpj ?? '-'}:${a.competencia ? comp(a.competencia) : '-'}`,
      empresaId: original.empresaId,
      rotinaCompetenciaId: original.rotinaCompetenciaId,
      titulo: caminho,
      mensagem,
      loteId: ctx.loteId,
      caminho,
      nomeArquivo: nome,
      mime: tipo.mime,
      tamanho: arq.conteudo.length,
      sha256: hash,
      dados: { caminho, nome },
    });
    await contar(ctx.loteId, 'duplicados');
    return { ...base, resultado: 'DUPLICADO', mensagem, itemId: item.id, empresa: original.empresa.razaoSocial };
  }

  // Já está (ou esteve) na conferência: só registra a nova ocorrência — não duplica
  const anterior = await prisma.itemConferencia.findUnique({ where: { chave: `documento:${hash}` } });
  if (anterior) {
    await prisma.itemConferencia.update({ where: { id: anterior.id }, data: { ocorrencias: { increment: 1 }, ultimaOcorrenciaEm: new Date() } });
    const semEmpresa = anterior.status === 'PENDENTE' && (dadosDoItem(anterior) as { semEmpresa?: boolean }).semEmpresa;
    if (semEmpresa) {
      const cnpj = analisarNomeECaminho(anterior.caminho ?? caminho, ctx.padroes).cnpj;
      const existe = cnpj ? await prisma.empresa.findUnique({ where: { cnpj }, select: { id: true } }) : null;
      if (!existe) {
        await contar(ctx.loteId, 'semEmpresa');
        return { ...base, resultado: 'SEM_EMPRESA', itemId: anterior.id, mensagem: anterior.mensagem };
      }
    }
    await contar(ctx.loteId, 'jaImportados');
    const mensagem =
      anterior.status === 'PENDENTE'
        ? `Já importado: o arquivo já está na área de conferência${semEmpresa ? ' e a empresa já foi cadastrada — use "Reprocessar" na conferência' : ''}.`
        : `Já importado: o arquivo já foi tratado na conferência (${anterior.status.toLowerCase()}).`;
    return { ...base, resultado: 'JA_IMPORTADO', itemId: anterior.id, mensagem };
  }

  const leitura = await lerDocumento(arq.conteudo, tipo.extensao);
  const decisao = await identificar(caminho, leitura, ctx.padroes);
  const arquivo: ArquivoPreparado = { nome, extensao: tipo.extensao, mime: tipo.mime, tamanho: arq.conteudo.length, sha256: hash, conteudo: arq.conteudo };

  if (decisao.tipo === 'ENTREGA') {
    const tipoDaEntrega = tipoDoPadrao(decisao.padrao);
    const titulo = tituloDaEntrega(decisao.padrao, tipoDaEntrega, decisao.padrao.tipoRotina.nome, decisao.rotina.competencia);
    const r = await criarEntregaPronta({ rotina: decisao.rotina, tipo: tipoDaEntrega, titulo, leitura, conferencia: decisao.conferencia, origem: 'LOTE', loteId: ctx.loteId, usuarioId: ctx.usuarioId, req: ctx.req, arquivo });
    await contar(ctx.loteId, 'identificados');
    const como = { CONTEUDO: 'conferido pelo conteúdo', PARCIAL: 'conferido parcialmente pelo conteúdo', APENAS_NOME: 'conferido apenas pelo nome', MANUAL: 'vínculo manual' }[r.conferencia] ?? '';
    return {
      ...base,
      resultado: 'IDENTIFICADO',
      mensagem: `${titulo} — aguardando conferência; não visível ao cliente até "Conferir e publicar" (${como}).`,
      entregaId: r.entrega.id,
      empresa: decisao.rotina.empresa,
      rotina: decisao.rotina.nome,
      conferencia: r.conferencia,
      disponibilizada: r.disponibilizada,
    };
  }

  // Conferência: guarda o conteúdo para o vínculo manual ou o reprocessamento
  const chave = await storage.salvar(arq.conteudo);
  try {
    const { item } = await registrarItemConferencia({
      origem: 'DOCUMENTO',
      motivo: decisao.motivo,
      chave: `documento:${hash}`,
      empresaId: decisao.empresaId,
      rotinaCompetenciaId: decisao.rotina?.id ?? null,
      competencia: decisao.competencia,
      titulo: caminho,
      mensagem: decisao.mensagem,
      loteId: ctx.loteId,
      caminho,
      nomeArquivo: nome,
      chaveArmazenamento: chave,
      mime: tipo.mime,
      tamanho: arq.conteudo.length,
      sha256: hash,
      dados: { caminho, nome, extensao: tipo.extensao, padrao: decisao.padrao?.prefixo ?? null, tipoEntrega: decisao.padrao?.tipoEntrega ?? null, tipoEntregaId: decisao.padrao ? tipoDoPadrao(decisao.padrao).tipoEntregaId : null, leitura: resumoLeitura(leitura, decisao.conferencia), ...(decisao.semEmpresa ? { semEmpresa: true } : {}) },
    });
    if (decisao.rotina) {
      await prisma.$transaction((tx) => recalcularEvidencia(tx, decisao.rotina!.id));
      await reavaliarRotinas([decisao.rotina.id]);
    }
    if (decisao.semEmpresa) {
      // 8.8 — relatório da importação: a empresa não existe no portal (nada é cadastrado sozinho)
      await contar(ctx.loteId, 'semEmpresa');
      return { ...base, resultado: 'SEM_EMPRESA', mensagem: decisao.mensagem, itemId: item.id };
    }
    await contar(ctx.loteId, 'conferencia');
    return { ...base, resultado: decisao.motivo === 'INCOMPATIVEL' ? 'INCOMPATIVEL' : 'CONFERENCIA', mensagem: decisao.mensagem, itemId: item.id, empresa: decisao.rotina?.empresa ?? null, rotina: decisao.rotina?.nome ?? null };
  } catch (e) {
    await storage.remover(chave).catch(() => undefined);
    throw e;
  }
}

// ─────────── Lotes ───────────

export async function criarLote(req: Request | null, dados: { nome?: string | null; origem?: 'WEB' | 'API' }, usuarioId: string | null = req?.auth?.usuario.id ?? null) {
  const lote = await prisma.loteDocumentos.create({ data: { enviadoPorId: usuarioId, origem: dados.origem ?? 'WEB', nome: dados.nome?.slice(0, 200) ?? null } });
  await auditar({ req: req ?? undefined, usuarioId, acao: 'lote.criado', entidade: 'LoteDocumentos', entidadeId: lote.id, depois: { nome: lote.nome, origem: lote.origem } });
  return lote;
}

async function exigirLoteAberto(req: Request, loteId: string) {
  const lote = await prisma.loteDocumentos.findUnique({ where: { id: loteId } });
  if (!lote) throw erro.naoEncontrado('Lote não encontrado.');
  // Continuar o lote de outra pessoa: quem trabalha em todas as carteiras, o Administrador (D320) e o Supervisor (D602)
  if (lote.enviadoPorId !== req.auth!.usuario.id && !req.auth!.capacidades.has('carteira.visualizarTudo')) throw erro.naoEncontrado('Lote não encontrado.');
  if (lote.status !== 'ABERTO') throw erro.regra('Este lote já foi concluído. Inicie um novo lote.', 'LOTE_CONCLUIDO');
  return lote;
}

export async function adicionarArquivos(req: Request, loteId: string, arquivos: ArquivoDoLote[]) {
  await exigirLoteAberto(req, loteId);
  const ctx: ContextoLote = { loteId, usuarioId: req.auth!.usuario.id, req, padroes: await carregarPadroes() };
  const resultados: ResultadoArquivo[] = [];
  for (const a of arquivos) resultados.push(await processarArquivo(ctx, a));
  return { resultados: await ocultarForaDaCarteira(req, resultados), lote: await prisma.loteDocumentos.findUniqueOrThrow({ where: { id: loteId } }) };
}

const TEXTO_OUTRA_CARTEIRA = 'Documento identificado para uma empresa de outra carteira: segue para a conferência do responsável.';

/** D252: rotinas (dentre as informadas) que estão na carteira do Fiscal. */
async function rotinasDaCarteira(usuarioId: string, rotinaIds: string[]) {
  if (!rotinaIds.length) return new Set<string>();
  const doFiscal = { OR: [{ responsavelId: usuarioId }, { empresa: { responsavelFiscalId: usuarioId } }] };
  const r = await prisma.rotinaCompetencia.findMany({ where: { AND: [{ id: { in: rotinaIds } }, doFiscal] }, select: { id: true } });
  return new Set(r.map((x) => x.id));
}

/**
 * D252: o Fiscal envia um lote e o sistema pode identificar documento de empresa de OUTRA carteira (ele segue para
 * a conferência do responsável). Para quem enviou, o resultado não mostra a empresa nem a rotina de fora da carteira.
 */
async function ocultarForaDaCarteira(req: Request, resultados: ResultadoArquivo[]): Promise<ResultadoArquivo[]> {
  if (req.auth!.capacidades.has('carteira.visualizarTudo')) return resultados;
  const eu = req.auth!.usuario.id;
  const entregas = await prisma.entrega.findMany({ where: { id: { in: resultados.map((r) => r.entregaId).filter((x): x is string => !!x) } }, select: { id: true, rotinaCompetenciaId: true } });
  const itens = await prisma.itemConferencia.findMany({ where: { id: { in: resultados.map((r) => r.itemId).filter((x): x is string => !!x) } }, select: { id: true, empresaId: true, rotinaCompetenciaId: true } });
  const minhas = await rotinasDaCarteira(eu, [...entregas.map((e) => e.rotinaCompetenciaId), ...itens.map((i) => i.rotinaCompetenciaId).filter((x): x is string => !!x)]);
  const empresasMinhas = new Set(
    (await prisma.empresa.findMany({ where: { id: { in: itens.map((i) => i.empresaId).filter((x): x is string => !!x) }, OR: [{ responsavelFiscalId: eu }, { rotinas: { some: { responsavelId: eu, ativa: true } } }] }, select: { id: true } })).map((e) => e.id),
  );
  const rotinaDaEntrega = new Map(entregas.map((e) => [e.id, e.rotinaCompetenciaId]));
  const itemPorId = new Map(itens.map((i) => [i.id, i]));
  return resultados.map((r) => {
    let fora = false;
    if (r.entregaId) fora = !minhas.has(rotinaDaEntrega.get(r.entregaId) ?? '');
    else if (r.itemId) {
      const i = itemPorId.get(r.itemId);
      fora = !!i && (i.rotinaCompetenciaId ? !minhas.has(i.rotinaCompetenciaId) : !!i.empresaId && !empresasMinhas.has(i.empresaId));
    }
    return fora ? { ...r, empresa: 'Outra carteira', rotina: null, mensagem: TEXTO_OUTRA_CARTEIRA } : r;
  });
}

/** Fonte ZIP: lista as entradas (com limites contra arquivos "bomba"). */
export function fonteZip(conteudo: Buffer, nome: string): FonteDocumentos {
  return {
    nome: `zip:${nome}`,
    origem: 'WEB',
    async *listar() {
      let zip: JSZip;
      try {
        zip = await JSZip.loadAsync(conteudo);
      } catch {
        throw erro.requisicao('O arquivo ZIP está corrompido ou não é um ZIP válido.');
      }
      const entradas = Object.values(zip.files).filter((f) => !f.dir);
      if (entradas.length > 3000) throw erro.requisicao('O ZIP tem mais de 3.000 arquivos. Divida em lotes menores.');
      const declarado = (f: JSZip.JSZipObject) => (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
      const total = entradas.reduce((s, f) => s + declarado(f), 0);
      if (total > env.LOTE_ZIP_TAMANHO_MAXIMO_MB * 5 * 1024 * 1024) throw erro.requisicao('O conteúdo descompactado do ZIP é grande demais. Divida em lotes menores.');
      const limite = env.UPLOAD_TAMANHO_MAXIMO_MB * 1024 * 1024;
      for (const f of entradas) {
        // Entrada maior que o limite: nem descompacta — vira "inválido" na conferência
        if (declarado(f) > limite) {
          yield { caminho: f.name, conteudo: Buffer.alloc(0), invalido: `Arquivo maior que o limite de ${env.UPLOAD_TAMANHO_MAXIMO_MB} MB.` };
          continue;
        }
        yield { caminho: f.name, conteudo: await f.async('nodebuffer') };
      }
    },
  };
}

export async function adicionarZip(req: Request, loteId: string, conteudo: Buffer, nome: string) {
  await exigirLoteAberto(req, loteId);
  const ctx: ContextoLote = { loteId, usuarioId: req.auth!.usuario.id, req, padroes: await carregarPadroes() };
  const resultados: ResultadoArquivo[] = [];
  for await (const a of fonteZip(conteudo, nome).listar()) resultados.push(await processarArquivo(ctx, a));
  return { resultados: await ocultarForaDaCarteira(req, resultados), lote: await prisma.loteDocumentos.findUniqueOrThrow({ where: { id: loteId } }) };
}

export async function concluirLote(req: Request | null, loteId: string) {
  const lote = await prisma.loteDocumentos.update({ where: { id: loteId }, data: { status: 'CONCLUIDO', concluidoEm: new Date() } });
  await auditar({
    req: req ?? undefined,
    usuarioId: lote.enviadoPorId,
    acao: 'lote.concluido',
    entidade: 'LoteDocumentos',
    entidadeId: lote.id,
    depois: {
      nome: lote.nome,
      total: lote.totalArquivos,
      identificados: lote.identificados,
      conferencia: lote.conferencia,
      duplicados: lote.duplicados,
      jaImportados: lote.jaImportados,
      semEmpresa: lote.semEmpresa,
      invalidos: lote.invalidos,
      ignorados: lote.ignorados,
    },
  });
  emitir('lote.concluido', { loteId: lote.id, total: lote.totalArquivos, identificados: lote.identificados, conferencia: lote.conferencia, duplicados: lote.duplicados });
  return lote;
}

/** Importa de qualquer fonte (agente local / Domínio no futuro): cria o lote, processa e conclui. */
export async function importarDeFonteDocumentos(usuarioId: string | null, fonte: FonteDocumentos) {
  const lote = await criarLote(null, { nome: fonte.nome, origem: fonte.origem }, usuarioId);
  const ctx: ContextoLote = { loteId: lote.id, usuarioId, padroes: await carregarPadroes() };
  const resultados: ResultadoArquivo[] = [];
  for await (const a of fonte.listar()) resultados.push(await processarArquivo(ctx, a));
  return { lote: await concluirLote(null, lote.id), resultados };
}

export async function listarLotes(req: Request, pagina: number, porPagina: number) {
  const where = req.auth!.capacidades.has('carteira.visualizarTudo') ? {} : { enviadoPorId: req.auth!.usuario.id };
  const [itens, total] = await Promise.all([
    prisma.loteDocumentos.findMany({ where, include: { enviadoPor: { select: { nome: true } } }, orderBy: { criadoEm: 'desc' }, skip: (pagina - 1) * porPagina, take: porPagina }),
    prisma.loteDocumentos.count({ where }),
  ]);
  return { itens, total, pagina, porPagina };
}

export async function obterLote(req: Request, id: string) {
  const lote = await prisma.loteDocumentos.findUnique({
    where: { id },
    include: {
      enviadoPor: { select: { nome: true } },
      entregas: {
        select: {
          id: true,
          titulo: true,
          tipo: true,
          conferencia: true,
          disponibilizadaEm: true,
          canceladaEm: true,
          aguardandoConferencia: true,
          rotinaCompetenciaId: true,
          empresa: { select: { razaoSocial: true } },
          arquivos: { select: { nomeOriginal: true } },
        },
      },
      itens: { select: { id: true, motivo: true, status: true, mensagem: true, caminho: true, nomeArquivo: true } },
    },
  });
  if (!lote) throw erro.naoEncontrado('Lote não encontrado.');
  if (req.auth!.capacidades.has('carteira.visualizarTudo')) return lote;
  if (lote.enviadoPorId !== req.auth!.usuario.id) throw erro.naoEncontrado('Lote não encontrado.');
  // D252: no lote do próprio Fiscal, documento que foi para outra carteira aparece sem empresa e sem título
  const minhas = await rotinasDaCarteira(req.auth!.usuario.id, lote.entregas.map((e) => e.rotinaCompetenciaId));
  return {
    ...lote,
    entregas: lote.entregas.map((e) => (minhas.has(e.rotinaCompetenciaId) ? e : { ...e, titulo: TEXTO_OUTRA_CARTEIRA, empresa: { razaoSocial: 'Outra carteira' } })),
  };
}

// ─────────── Conferência de documentos (vincular / reprocessar / ver arquivo) ───────────

export async function lerConteudoGuardado(chave: string): Promise<Buffer> {
  const fluxo = await storage.abrir(chave);
  const partes: Buffer[] = [];
  for await (const p of fluxo) partes.push(Buffer.isBuffer(p) ? p : Buffer.from(p as Uint8Array));
  return Buffer.concat(partes);
}

function dadosDoItem(item: ItemConferenciaDb) {
  return (item.dados ? JSON.parse(item.dados) : {}) as { extensao?: string; tipoEntrega?: string | null; leitura?: ReturnType<typeof resumoLeitura> };
}

async function rotinaAlvo(rotinaId: string): Promise<RotinaAlvo> {
  const r = await prisma.rotinaCompetencia.findUniqueOrThrow({
    where: { id: rotinaId },
    select: { id: true, empresaId: true, competenciaId: true, competencia: { select: { ano: true, mes: true } }, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } }, empresa: { select: { razaoSocial: true } } },
  });
  return {
    id: r.id,
    empresaId: r.empresaId,
    competenciaId: r.competenciaId,
    competencia: r.competencia,
    nome: `${r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome} ${rotuloCompetencia(r.competencia)}`,
    empresa: r.empresa.razaoSocial,
  };
}

registrarTratadorConferencia('DOCUMENTO', {
  async vincular(req, item, rotinaCompetenciaId, extras) {
    if (!item.chaveArmazenamento) throw erro.regra(item.motivo === 'DUPLICADO' ? 'Arquivo duplicado: o conteúdo já está numa entrega. Descarte o item.' : 'O conteúdo deste item não foi guardado (arquivo inválido). Descarte o item.');
    await exigirOperacao(req, rotinaCompetenciaId);
    const rotina = await rotinaAlvo(rotinaCompetenciaId);
    const d = dadosDoItem(item);
    // Isolamento: o vínculo manual também não aceita PDF com CNPJ de outra empresa (bloqueia e audita)
    const { cnpj } = await prisma.empresa.findUniqueOrThrow({ where: { id: rotina.empresaId }, select: { cnpj: true } });
    await exigirCnpjDaEmpresa(
      req,
      { id: rotina.empresaId, razaoSocial: rotina.empresa, cnpj },
      [{ nome: item.nomeArquivo ?? 'documento', conteudo: await lerConteudoGuardado(item.chaveArmazenamento), extensao: d.extensao ?? 'pdf' }],
      { acao: 'conferencia.vinculo_manual', rotinaId: rotina.id },
    );
    // D507 — o tipo escolhido na tela segue a tributação da rotina; sem ele, só a natureza (formato antigo)
    const natureza = extras.tipo && (TIPOS_ENTREGA as readonly string[]).includes(extras.tipo) ? extras.tipo : (d.tipoEntrega ?? 'OUTRO');
    const tipo: TipoDaEntrega = extras.tipoEntregaId ? await tipoOferecidoNaRotina(extras.tipoEntregaId, rotina.id) : { tipo: natureza as TipoEntrega, tipoEntregaId: null, tipoNome: null };
    const titulo = extras.titulo?.trim() || tituloDaEntrega(null, tipo, rotina.nome.replace(/ \d{2}\/\d{4}$/, ''), rotina.competencia);
    // Valor/vencimento lidos do PDF viram sugestão (o fiscal confirma ao disponibilizar)
    const leitura = d.leitura
      ? ({ textoDisponivel: d.leitura.textoDisponivel, paginas: 0, cnpjs: [], cnpjsBasicos: [], periodo: d.leitura.campos.periodo, vencimento: d.leitura.campos.vencimento, valorCentavos: d.leitura.campos.valorCentavos, numeroDocumento: d.leitura.campos.numeroDocumento } as LeituraDocumento)
      : null;
    const r = await criarEntregaPronta({
      rotina,
      tipo,
      titulo,
      leitura,
      conferencia: null,
      origem: 'CONFERENCIA',
      loteId: item.loteId,
      usuarioId: req.auth!.usuario.id,
      req,
      arquivo: { nome: item.nomeArquivo ?? 'documento', extensao: d.extensao ?? 'pdf', mime: item.mime ?? 'application/pdf', tamanho: item.tamanho ?? 0, sha256: item.sha256 ?? '', chaveArmazenamento: item.chaveArmazenamento },
    });
    // O conteúdo passou a pertencer ao Arquivo da entrega
    await prisma.itemConferencia.update({ where: { id: item.id }, data: { chaveArmazenamento: null } });
    return `Vinculado a ${rotina.empresa} — ${rotina.nome}: "${titulo}" criada como aguardando conferência (use "Conferir e publicar" para liberar ao cliente).`;
  },

  async reprocessar(req, item) {
    if (!item.chaveArmazenamento) return { resolvido: false, mensagem: 'O conteúdo deste item não foi guardado (duplicado ou inválido): não há o que reprocessar.' };
    const conteudo = await lerConteudoGuardado(item.chaveArmazenamento);
    const d = dadosDoItem(item);
    const leitura = await lerDocumento(conteudo, d.extensao ?? 'pdf');
    const decisao = await identificar(item.caminho ?? item.nomeArquivo ?? '', leitura, await carregarPadroes());
    if (decisao.tipo !== 'ENTREGA') {
      if (decisao.rotina) await reavaliarRotinas([decisao.rotina.id]);
      return { resolvido: false, mensagem: decisao.mensagem };
    }
    const tipo = tipoDoPadrao(decisao.padrao);
    const titulo = tituloDaEntrega(decisao.padrao, tipo, decisao.padrao.tipoRotina.nome, decisao.rotina.competencia);
    await criarEntregaPronta({
      rotina: decisao.rotina,
      tipo,
      titulo,
      leitura,
      conferencia: decisao.conferencia,
      origem: 'LOTE',
      loteId: item.loteId,
      usuarioId: req?.auth?.usuario.id ?? null,
      req: req ?? undefined,
      arquivo: { nome: item.nomeArquivo ?? 'documento', extensao: d.extensao ?? 'pdf', mime: item.mime ?? 'application/pdf', tamanho: item.tamanho ?? conteudo.length, sha256: item.sha256 ?? sha256(conteudo), chaveArmazenamento: item.chaveArmazenamento },
    });
    await prisma.itemConferencia.update({ where: { id: item.id }, data: { chaveArmazenamento: null } });
    return { resolvido: true, mensagem: `Identificado: ${decisao.rotina.empresa} — ${titulo} (aguardando conferência).`, rotinaCompetenciaId: decisao.rotina.id };
  },
});

/** Pré-visualização/download do arquivo de um item da conferência (equipe; auditado). */
export async function enviarArquivoDoItem(req: Request, res: Response, item: ItemConferenciaDb, inline: boolean) {
  if (!item.chaveArmazenamento) throw erro.naoEncontrado('O conteúdo deste item não está disponível.');
  const fluxo = await storage.abrir(item.chaveArmazenamento).catch(() => {
    throw erro.naoEncontrado('Arquivo indisponível no armazenamento.');
  });
  const nome = item.nomeArquivo ?? 'documento';
  const ext = nome.split('.').pop()?.toLowerCase() ?? '';
  const previa = inline && !!TIPOS_PERMITIDOS[ext]?.previa;
  await auditar({ req, acao: previa ? 'conferencia.arquivo_visualizado' : 'conferencia.arquivo_baixado', entidade: 'ItemConferencia', entidadeId: item.id, empresaId: item.empresaId, depois: { nome } });
  const ascii = nome.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  res.setHeader('Content-Type', item.mime ?? 'application/octet-stream');
  if (item.tamanho) res.setHeader('Content-Length', String(item.tamanho));
  res.setHeader('Content-Disposition', `${previa ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (previa) res.removeHeader('Content-Security-Policy');
  else res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  fluxo.pipe(res);
}

// ─────────── Evidência e divergências ligadas à conferência de documentos ───────────

/** Item pendente apontando para a rotina: incompatível → DIVERGENTE; outro → EM_CONFERENCIA. */
registrarVerificadorEvidencia(async (tx, rotinaId) => {
  const pendentes = await tx.itemConferencia.findMany({ where: { rotinaCompetenciaId: rotinaId, status: 'PENDENTE', origem: 'DOCUMENTO', motivo: { not: 'DUPLICADO' } }, select: { motivo: true } });
  if (pendentes.some((p) => p.motivo === 'INCOMPATIVEL')) return 'DIVERGENTE';
  if (pendentes.length) return 'EM_CONFERENCIA';
  return null;
});

/** Documento incompatível pendente na conferência → divergência DOCUMENTO_INCOMPATIVEL (Atenção). */
registrarFonteDivergencias(async (rotinaIds) => {
  const mapa = new Map<string, { tipo: 'DOCUMENTO_INCOMPATIVEL'; gravidade: 'ATENCAO'; mensagem: string; referencia: string }[]>();
  if (rotinaIds.length === 0) return mapa;
  const itens = await prisma.itemConferencia.findMany({ where: { rotinaCompetenciaId: { in: rotinaIds }, status: 'PENDENTE', motivo: 'INCOMPATIVEL' }, select: { id: true, rotinaCompetenciaId: true, mensagem: true, nomeArquivo: true } });
  for (const i of itens) {
    const lista = mapa.get(i.rotinaCompetenciaId!) ?? [];
    lista.push({ tipo: 'DOCUMENTO_INCOMPATIVEL', gravidade: 'ATENCAO', mensagem: `${i.nomeArquivo ?? 'Documento'}: ${i.mensagem} Confira na área de conferência.`, referencia: i.id });
    mapa.set(i.rotinaCompetenciaId!, lista);
  }
  return mapa;
});
