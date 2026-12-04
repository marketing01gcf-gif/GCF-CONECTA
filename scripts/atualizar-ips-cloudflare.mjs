// Atualiza a lista de faixas de IP do Cloudflare usada por ATRAS_DO_CLOUDFLARE (D214).
//
//   npm run cloudflare:ips               → baixa as listas oficiais e reescreve server/src/config/faixasCloudflare.ts
//   npm run cloudflare:ips -- --conferir → só compara (código 1 se o arquivo estiver desatualizado), não grava
//
// Fontes oficiais: https://www.cloudflare.com/ips-v4 e https://www.cloudflare.com/ips-v6
// Depois de atualizar: npm test, npm run pacote e publique a versão nova.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const ARQUIVO = path.resolve('server/src/config/faixasCloudflare.ts');
const FONTES = { ipv4: 'https://www.cloudflare.com/ips-v4', ipv6: 'https://www.cloudflare.com/ips-v6' };
const conferir = process.argv.includes('--conferir');

async function baixar(url, tipo) {
  const r = await fetch(url, { headers: { 'User-Agent': 'atualizar-ips-cloudflare' } });
  if (!r.ok) throw new Error(`${url} respondeu ${r.status}`);
  const faixas = (await r.text()).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const f of faixas) {
    const [rede, prefixo] = f.split('/');
    const max = tipo === 'ipv4' ? 32 : 128;
    if (net.isIP(rede) !== (tipo === 'ipv4' ? 4 : 6) || !(Number(prefixo) >= 0 && Number(prefixo) <= max)) throw new Error(`Faixa inválida em ${url}: ${f}`);
  }
  if (!faixas.length) throw new Error(`${url} veio vazia`);
  return faixas;
}

const atual = fs.readFileSync(ARQUIVO, 'utf8');
const doArquivo = (tipo) => {
  const m = new RegExp(`${tipo}: \\[([^\\]]*)\\]`).exec(atual);
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
};

const novo = { ipv4: await baixar(FONTES.ipv4, 'ipv4'), ipv6: await baixar(FONTES.ipv6, 'ipv6') };
const igual = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
const iguais = igual(novo.ipv4, doArquivo('ipv4')) && igual(novo.ipv6, doArquivo('ipv6'));

if (conferir) {
  console.log(iguais ? 'A lista do projeto está igual à oficial do Cloudflare.' : 'A lista do projeto está DESATUALIZADA: rode "npm run cloudflare:ips".');
  process.exit(iguais ? 0 : 1);
}

const hoje = new Date().toISOString().slice(0, 10);
const lista = (xs) => xs.map((x) => `    '${x}',`).join('\n');
const conteudo = atual
  .replace(/conferidoEm: '[^']*'/, `conferidoEm: '${hoje}'`)
  .replace(/ipv4: \[[^\]]*\]/, `ipv4: [\n${lista(novo.ipv4)}\n  ]`)
  .replace(/ipv6: \[[^\]]*\]/, `ipv6: [\n${lista(novo.ipv6)}\n  ]`);
fs.writeFileSync(ARQUIVO, conteudo);
console.log(`${iguais ? 'Sem mudanças nas faixas' : 'Faixas ATUALIZADAS'} (${novo.ipv4.length} IPv4, ${novo.ipv6.length} IPv6); conferido em ${hoje}. Arquivo: ${path.relative(process.cwd(), ARQUIVO)}`);
