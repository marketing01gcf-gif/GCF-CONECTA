import crypto from 'node:crypto';
import { NOME_SISTEMA } from '../../../../shared/dominio';

// TOTP (RFC 6238) — compatível com Google Authenticator, Microsoft Authenticator, Authy etc.

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PASSO_SEGUNDOS = 30;
const DIGITOS = 6;

export function base32Codificar(buf: Buffer): string {
  let bits = 0;
  let valor = 0;
  let saida = '';
  for (const byte of buf) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      saida += BASE32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += BASE32[(valor << (5 - bits)) & 31];
  return saida;
}

export function base32Decodificar(s: string): Buffer {
  const limpo = s.toUpperCase().replace(/=+$/, '').replace(/\s/g, '');
  let bits = 0;
  let valor = 0;
  const bytes: number[] = [];
  for (const c of limpo) {
    const idx = BASE32.indexOf(c);
    if (idx < 0) throw new Error('Base32 inválido');
    valor = (valor << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function gerarSegredoTotp(): string {
  return base32Codificar(crypto.randomBytes(20));
}

export function passoAtual(agora = Date.now()): number {
  return Math.floor(agora / 1000 / PASSO_SEGUNDOS);
}

export function codigoTotp(segredo: string, passo: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(passo));
  const hmac = crypto.createHmac('sha1', base32Decodificar(segredo)).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const bin =
    ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(bin % 10 ** DIGITOS).padStart(DIGITOS, '0');
}

/**
 * Verifica o código aceitando ±1 passo (tolerância de relógio).
 * Retorna o passo aceito (para impedir reutilização) ou null.
 */
export function verificarTotp(segredo: string, codigo: string, ultimoPassoUsado?: number | null): number | null {
  const limpo = codigo.replace(/\s/g, '');
  if (!/^\d{6}$/.test(limpo)) return null;
  const atual = passoAtual();
  for (const p of [atual - 1, atual, atual + 1]) {
    if (ultimoPassoUsado != null && p <= ultimoPassoUsado) continue;
    const esperado = codigoTotp(segredo, p);
    if (crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(limpo))) return p;
  }
  return null;
}

export function urlOtpAuth(segredo: string, conta: string, emissor = NOME_SISTEMA): string {
  const rotulo = encodeURIComponent(`${emissor}:${conta}`);
  return `otpauth://totp/${rotulo}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=${DIGITOS}&period=${PASSO_SEGUNDOS}`;
}
