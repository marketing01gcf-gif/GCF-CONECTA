import net from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { FAIXAS_CLOUDFLARE } from '../config/faixasCloudflare';

/**
 * IP real do visitante atrás do Cloudflare (D214).
 *
 * O Express calcula `req.ip` respeitando TRUST_PROXY (os proxies da PRÓPRIA hospedagem: Nginx na VPS ou o proxy da
 * Hostinger). Com o Cloudflare na frente, esse IP é o do servidor do Cloudflare — todo mundo pareceria vir de poucos
 * IPs (rate limit de login e auditoria errados).
 *
 * Com ATRAS_DO_CLOUDFLARE=true, o IP passa a vir do cabeçalho `CF-Connecting-IP`, mas SÓ quando quem entregou o pedido
 * é um IP do Cloudflare (lista oficial em config/faixasCloudflare.ts). Pedido vindo de qualquer outro IP tem o
 * cabeçalho IGNORADO: ninguém consegue forjar o próprio IP mandando o cabeçalho direto ao servidor.
 */

const lista = new net.BlockList();
for (const faixa of FAIXAS_CLOUDFLARE.ipv4) {
  const [rede, prefixo] = faixa.split('/');
  lista.addSubnet(rede, Number(prefixo), 'ipv4');
}
for (const faixa of FAIXAS_CLOUDFLARE.ipv6) {
  const [rede, prefixo] = faixa.split('/');
  lista.addSubnet(rede, Number(prefixo), 'ipv6');
}

/** "::ffff:1.2.3.4" (IPv4 dentro de IPv6, como o Node às vezes entrega) → "1.2.3.4". */
export function normalizarIp(ip: string): string {
  const t = ip.trim();
  const m = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(t);
  return m ? m[1] : t;
}

export function ehIpDoCloudflare(ip: string | undefined | null): boolean {
  if (!ip) return false;
  const n = normalizarIp(ip);
  const tipo = net.isIP(n);
  if (tipo === 4) return lista.check(n, 'ipv4');
  if (tipo === 6) return lista.check(n, 'ipv6');
  return false;
}

/**
 * Decide o IP do visitante.
 * @param ipPar IP de quem entregou o pedido (req.ip calculado pelo Express com TRUST_PROXY)
 * @param cabecalhoCf valor de CF-Connecting-IP (pode não existir ou ser forjado)
 * @param atrasDoCloudflare chave ATRAS_DO_CLOUDFLARE
 */
export function resolverIpCliente(ipPar: string | undefined, cabecalhoCf: string | string[] | undefined, atrasDoCloudflare: boolean): string | undefined {
  // Chave desligada ou pedido que não veio do Cloudflare: o IP fica exatamente como o Express calculou
  if (!atrasDoCloudflare || !ehIpDoCloudflare(ipPar)) return ipPar;
  const bruto = Array.isArray(cabecalhoCf) ? cabecalhoCf[0] : cabecalhoCf;
  const candidato = bruto ? normalizarIp(bruto) : '';
  return net.isIP(candidato) ? candidato : ipPar;
}

/** Middleware: troca `req.ip` pelo IP real (rate limit, sessões e auditoria passam a usar o IP do visitante). */
export function criarMiddlewareIpReal(atrasDoCloudflare: () => boolean) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const original = req.ip;
    const real = resolverIpCliente(original, req.headers['cf-connecting-ip'], atrasDoCloudflare());
    if (real !== original) Object.defineProperty(req, 'ip', { value: real, configurable: true, enumerable: true });
    next();
  };
}
