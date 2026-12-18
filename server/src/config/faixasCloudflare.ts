/**
 * Faixas de IP OFICIAIS do Cloudflare (proxy reverso na frente do portal em produção).
 *
 * Usadas quando ATRAS_DO_CLOUDFLARE=true: o IP do visitante só é lido do cabeçalho CF-Connecting-IP
 * se o pedido chegou de um destes endereços (ver server/src/lib/ipCliente.ts).
 *
 * Fonte: https://www.cloudflare.com/ips-v4 e https://www.cloudflare.com/ips-v6
 * Como atualizar (a lista muda raramente; confira a cada poucos meses):
 *   npm run cloudflare:ips            → baixa as listas oficiais e reescreve este arquivo
 *   npm run cloudflare:ips -- --conferir → só compara, sem gravar (sai com erro se estiver desatualizado)
 * Depois de atualizar: rode os testes, gere um pacote novo e publique.
 */
export const FAIXAS_CLOUDFLARE = {
  conferidoEm: '2026-12-04',
  ipv4: [
    '173.245.48.0/20',
    '103.21.244.0/22',
    '103.22.200.0/22',
    '103.31.4.0/22',
    '141.101.64.0/18',
    '108.162.192.0/18',
    '190.93.240.0/20',
    '188.114.96.0/20',
    '197.234.240.0/22',
    '198.41.128.0/17',
    '162.158.0.0/15',
    '104.16.0.0/13',
    '104.24.0.0/14',
    '172.64.0.0/13',
    '131.0.72.0/22',
  ],
  ipv6: [
    '2400:cb00::/32',
    '2606:4700::/32',
    '2803:f800::/32',
    '2405:b500::/32',
    '2405:8100::/32',
    '2a06:98c0::/29',
    '2c0f:f248::/32',
  ],
} as const;
