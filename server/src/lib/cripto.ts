import crypto from 'node:crypto';
import { env } from '../config/env';

/** Token aleatório seguro (base64url). */
export function tokenAleatorio(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256(valor: string | Buffer): string {
  return crypto.createHash('sha256').update(valor).digest('hex');
}

export function comparacaoSegura(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem 0/O, 1/I/L

/** Código legível para convites: XXXX-XXXX */
export function codigoLegivel(tamanho = 8): string {
  const bytes = crypto.randomBytes(tamanho);
  let s = '';
  for (let i = 0; i < tamanho; i++) s += ALFABETO_CODIGO[bytes[i] % ALFABETO_CODIGO.length];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

export function normalizarCodigo(codigo: string): string {
  return codigo.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function chave(): Buffer {
  if (env.CHAVE_CRIPTOGRAFIA) {
    const k = Buffer.from(env.CHAVE_CRIPTOGRAFIA, 'base64');
    if (k.length === 32) return k;
    // Aceita qualquer texto, derivando 32 bytes
    return crypto.createHash('sha256').update(env.CHAVE_CRIPTOGRAFIA).digest();
  }
  // Somente desenvolvimento: chave fixa (env.ts impede isso em produção)
  return crypto.createHash('sha256').update('chave-de-desenvolvimento-gcf').digest();
}

/** AES-256-GCM → "iv.tag.cifrado" (base64url) */
export function cifrar(texto: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chave(), iv);
  const cifrado = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), cifrado].map((b) => b.toString('base64url')).join('.');
}

export function decifrar(valor: string): string {
  const [iv, tag, dados] = valor.split('.').map((p) => Buffer.from(p, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', chave(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(dados), d.final()]).toString('utf8');
}
