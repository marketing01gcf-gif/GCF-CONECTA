import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import { env } from '../../config/env';
import { erro } from '../../lib/erros';

/**
 * Upload: lista branca de extensões, verificação da assinatura (magic bytes)
 * — o MIME informado pelo navegador NÃO é confiável —, limite de tamanho e SHA-256.
 */
type Verificador = (b: Buffer) => boolean;

const comeca = (...bytes: number[]): Verificador => (b) => bytes.every((x, i) => b[i] === x);
const ehTexto: Verificador = (b) => {
  const amostra = b.subarray(0, Math.min(b.length, 8192));
  return !amostra.includes(0);
};
const ehXml: Verificador = (b) => {
  if (!ehTexto(b)) return false;
  const inicio = b.subarray(0, 512).toString('utf8').replace(/^﻿/, '').trimStart();
  return inicio.startsWith('<');
};
const ehZip: Verificador = (b) => comeca(0x50, 0x4b, 0x03, 0x04)(b) || comeca(0x50, 0x4b, 0x05, 0x06)(b);
const ehWebp: Verificador = (b) => comeca(0x52, 0x49, 0x46, 0x46)(b) && b.subarray(8, 12).toString('ascii') === 'WEBP';

export const TIPOS_PERMITIDOS: Record<string, { mime: string; verificar: Verificador; previa: boolean }> = {
  pdf: { mime: 'application/pdf', verificar: comeca(0x25, 0x50, 0x44, 0x46), previa: true },
  png: { mime: 'image/png', verificar: comeca(0x89, 0x50, 0x4e, 0x47), previa: true },
  jpg: { mime: 'image/jpeg', verificar: comeca(0xff, 0xd8, 0xff), previa: true },
  jpeg: { mime: 'image/jpeg', verificar: comeca(0xff, 0xd8, 0xff), previa: true },
  gif: { mime: 'image/gif', verificar: comeca(0x47, 0x49, 0x46, 0x38), previa: true },
  webp: { mime: 'image/webp', verificar: ehWebp, previa: true },
  xml: { mime: 'application/xml', verificar: ehXml, previa: false },
  xls: { mime: 'application/vnd.ms-excel', verificar: comeca(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), previa: false },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', verificar: ehZip, previa: false },
  csv: { mime: 'text/csv', verificar: ehTexto, previa: false },
  ofx: { mime: 'application/x-ofx', verificar: ehTexto, previa: false },
  txt: { mime: 'text/plain', verificar: ehTexto, previa: false },
  zip: { mime: 'application/zip', verificar: ehZip, previa: false },
};

export const EXTENSOES_ACEITAS = Object.keys(TIPOS_PERMITIDOS).map((e) => `.${e}`).join(',');

export interface ArquivoValidado {
  nomeOriginal: string;
  extensao: string;
  mime: string;
  tamanho: number;
  sha256: string;
  conteudo: Buffer;
}

/** Remove caminho, caracteres de controle e limita o tamanho do nome original. */
export function sanitizarNome(nome: string): string {
  // multer entrega o nome em latin1; converte para UTF-8
  const utf8 = Buffer.from(nome, 'latin1').toString('utf8');
  const base = path.basename(utf8.replace(/\\/g, '/'));
  // eslint-disable-next-line no-control-regex
  const limpo = base.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').trim();
  return (limpo || 'arquivo').slice(-180);
}

export function validarArquivo(f: Express.Multer.File | undefined): ArquivoValidado {
  if (!f) throw erro.requisicao('Selecione um arquivo para enviar.');
  if (f.size === 0) throw erro.requisicao('O arquivo está vazio.');
  const nomeOriginal = sanitizarNome(f.originalname);
  const extensao = path.extname(nomeOriginal).slice(1).toLowerCase();
  const tipo = TIPOS_PERMITIDOS[extensao];
  if (!tipo) {
    throw erro.requisicao(`Tipo de arquivo não permitido. Envie: PDF, imagens (PNG/JPG), XML, XLS/XLSX, CSV, OFX, TXT ou ZIP.`);
  }
  if (!tipo.verificar(f.buffer)) {
    throw erro.requisicao(`O conteúdo do arquivo não corresponde a um ${extensao.toUpperCase()} válido.`);
  }
  return {
    nomeOriginal,
    extensao,
    mime: tipo.mime,
    tamanho: f.size,
    sha256: crypto.createHash('sha256').update(f.buffer).digest('hex'),
    conteudo: f.buffer,
  };
}

/** Middleware multer em memória (o conteúdo é validado antes de ir para o disco). */
export const receberArquivo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.UPLOAD_TAMANHO_MAXIMO_MB * 1024 * 1024, files: 1, fields: 20 },
}).single('arquivo');

export const receberVariosArquivos = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.UPLOAD_TAMANHO_MAXIMO_MB * 1024 * 1024, files: 10, fields: 20 },
}).array('arquivo', 10);
