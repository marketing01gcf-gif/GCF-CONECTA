/* eslint-disable no-console */
/**
 * Diagnóstico da leitura de DAS (uso local) — npm run das:diagnostico [-- <pasta>] [-- --texto]
 *
 * Lê os PDFs da pasta (padrão: amostras-das/, fora do git) e mostra quais campos a leitura
 * conseguiu extrair: CNPJ, período de apuração, vencimento, valor e número do documento.
 * Os valores aparecem MASCARADOS; nada é gravado em disco nem no banco.
 * --texto mostra também o texto extraído (só no terminal, para ajustar a leitura).
 */
import fs from 'node:fs';
import path from 'node:path';
import { lerDocumento } from '../server/src/modules/lotes/leituraDocumento';

const args = process.argv.slice(2);
const mostrarTexto = args.includes('--texto');
const pasta = path.resolve(args.find((a) => !a.startsWith('--')) ?? 'amostras-das');

const mascararCnpj = (c: string) => `${c.slice(0, 2)}.***.***/****-${c.slice(-2)}`;
const mascararNumero = (n: string) => n.replace(/\d(?=[\d.]*-?\d{0,1}$)/g, '*').replace(/^\*\*/, n.slice(0, 2));
const nomeSeguro = (n: string) => n.replace(/\d{6,}/g, (m) => `${m.slice(0, 2)}${'*'.repeat(m.length - 4)}${m.slice(-2)}`);

async function main() {
  if (!fs.existsSync(pasta)) {
    console.error(`Pasta não encontrada: ${pasta}`);
    process.exit(1);
  }
  const pdfs = fs.readdirSync(pasta).filter((f) => f.toLowerCase().endsWith('.pdf'));
  if (pdfs.length === 0) {
    console.error(`Nenhum PDF em ${pasta}`);
    process.exit(1);
  }
  for (const f of pdfs) {
    const l = await lerDocumento(fs.readFileSync(path.join(pasta, f)), 'pdf');
    const ok = (v: unknown) => (v === null || v === undefined || (Array.isArray(v) && v.length === 0) ? 'NÃO encontrado' : 'encontrado');
    console.log(`\n=== ${nomeSeguro(f)} ===`);
    console.log(`Texto extraível: ${l.textoDisponivel ? `sim (${l.paginas} página(s))` : `não${l.erro ? ` — ${l.erro}` : ''}`}`);
    console.table([
      { campo: 'CNPJ', resultado: ok(l.cnpjs.length ? l.cnpjs : l.cnpjsBasicos), valor: l.cnpjs.map(mascararCnpj).join(', ') || (l.cnpjsBasicos.length ? `raiz ${l.cnpjsBasicos.map((b) => `${b.slice(0, 2)}.***.***`).join(', ')}` : '') },
      { campo: 'Período de apuração', resultado: ok(l.periodo), valor: l.periodo ? `${String(l.periodo.mes).padStart(2, '0')}/${l.periodo.ano}` : '' },
      { campo: 'Vencimento', resultado: ok(l.vencimento), valor: l.vencimento ? `**/${l.vencimento.slice(5, 7)}/${l.vencimento.slice(0, 4)}` : '' },
      { campo: 'Valor', resultado: ok(l.valorCentavos), valor: l.valorCentavos !== null ? `R$ ${'*'.repeat(String(Math.floor(l.valorCentavos / 100)).length)},**` : '' },
      { campo: 'Número do documento', resultado: ok(l.numeroDocumento), valor: l.numeroDocumento ? mascararNumero(l.numeroDocumento) : '' },
    ]);
    if (mostrarTexto && l.textoDisponivel) {
      const { extrairTextoPdf } = await import('../server/src/modules/lotes/leituraDocumento');
      const r = await extrairTextoPdf(fs.readFileSync(path.join(pasta, f)));
      if ('texto' in r) console.log('--- texto extraído (somente terminal) ---\n' + r.texto);
    }
  }
}

main();
