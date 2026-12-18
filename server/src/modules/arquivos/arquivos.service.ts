import type { Request, Response } from 'express';
import type { Arquivo } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { storage } from './storage.service';
import { TIPOS_PERMITIDOS, type ArquivoValidado } from './upload';
import { auditar } from '../auditoria/auditoria.service';

export interface DadosNovoArquivo {
  empresaId: string;
  competenciaId: string;
  rotinaCompetenciaId?: string | null;
  entregaId?: string | null;
  solicitacaoId?: string | null;
  /** Comprovante de pagamento de uma guia */
  comprovanteEntregaId?: string | null;
  tipoDocumentoId?: string | null;
  origem: 'CLIENTE' | 'ESCRITORIO';
  /** Nulo quando o arquivo vem de um processo automático (ex.: fonte de documentos futura) */
  enviadoPorId: string | null;
  substituiId?: string | null;
}

/** Grava o conteúdo no StorageService e registra o Arquivo (dentro da transação, se houver). */
export async function gravarArquivo(arquivo: ArquivoValidado, dados: DadosNovoArquivo, tx: Tx = prisma): Promise<Arquivo> {
  const chave = await storage.salvar(arquivo.conteudo);
  try {
    return await tx.arquivo.create({
      data: {
        ...dados,
        nomeOriginal: arquivo.nomeOriginal,
        chaveArmazenamento: chave,
        mime: arquivo.mime,
        tamanho: arquivo.tamanho,
        sha256: arquivo.sha256,
      },
    });
  } catch (e) {
    await storage.remover(chave).catch(() => undefined);
    throw e;
  }
}

function nomeContentDisposition(nome: string, inline: boolean) {
  const ascii = nome.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}`;
}

/**
 * Envia o arquivo ao navegador. Só deve ser chamado DEPOIS da verificação de
 * permissão. Todo acesso é auditado. Pré-visualização (inline) apenas para PDF/imagem.
 */
export async function enviarArquivo(req: Request, res: Response, arquivo: Arquivo, inlineSolicitado: boolean) {
  if (arquivo.removidoEm) throw erro.regra('Este arquivo foi removido pela política de retenção.');
  const extensao = arquivo.nomeOriginal.split('.').pop()?.toLowerCase() ?? '';
  const inline = inlineSolicitado && !!TIPOS_PERMITIDOS[extensao]?.previa;
  let fluxo;
  try {
    fluxo = await storage.abrir(arquivo.chaveArmazenamento);
  } catch {
    throw erro.naoEncontrado('Arquivo indisponível no armazenamento.');
  }
  await auditar({
    req,
    acao: inline ? 'arquivo.visualizacao' : 'arquivo.download',
    entidade: 'Arquivo',
    entidadeId: arquivo.id,
    empresaId: arquivo.empresaId,
    depois: { nome: arquivo.nomeOriginal, origem: arquivo.origem },
  });
  res.setHeader('Content-Type', arquivo.mime);
  res.setHeader('Content-Length', String(arquivo.tamanho));
  res.setHeader('Content-Disposition', nomeContentDisposition(arquivo.nomeOriginal, inline));
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (inline) {
    // PDF/imagem (tipos sem conteúdo ativo HTML): o visualizador de PDF do navegador
    // não funciona com CSP restritiva, então ela é removida só nesta resposta.
    res.removeHeader('Content-Security-Policy');
  } else {
    // Download: impede qualquer execução caso o navegador tente renderizar.
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  }
  fluxo.pipe(res);
}

export function arquivoPublico(a: Pick<Arquivo, 'id' | 'nomeOriginal' | 'mime' | 'tamanho' | 'criadoEm' | 'origem' | 'removidoEm'> & { enviadoPor?: { nome: string } | null }) {
  return {
    id: a.id,
    nome: a.nomeOriginal,
    mime: a.mime,
    tamanho: a.tamanho,
    criadoEm: a.criadoEm,
    origem: a.origem,
    removido: !!a.removidoEm,
    enviadoPor: a.enviadoPor?.nome ?? null,
  };
}
