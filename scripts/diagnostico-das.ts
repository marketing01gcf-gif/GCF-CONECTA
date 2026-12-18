/* eslint-disable no-console */
/**
 * Diagnóstico da leitura de DAS (uso local) — npm run das:diagnostico [-- <pasta>] [-- --texto]
 *
 * Lê os PDFs da pasta (padrão: amostras-das/, fora do git) E DAS SUBPASTAS (8.8: a automação grava
 * "<RAZÃO SOCIAL> - MM.AAAA/SN_DAS_<CNPJ>_<AAAA-MM>.pdf"), ignorando a pasta `_relatorios` e o que
 * não for PDF. Mostra quais campos a leitura extraiu (CNPJ, período, vencimento, valor e número do
 * documento) e se o conteúdo confere com o NOME do arquivo.
 *
 * Privacidade: os valores aparecem MASCARADOS, o nome da subpasta (razão social) NUNCA é impresso e
 * nada é gravado em disco nem no banco. --texto mostra o texto extraído (só no terminal, para ajustar
 * a leitura — não use em gravação de tela nem cole o resultado em documentação).
 */
import fs from 'node:fs';
import path from 'node:path';
import { conferirConteudo, lerDocumento } from '../server/src/modules/lotes/leituraDocumento';
import { ocultarCnpj } from '../shared/cnpj';

const args = process.argv.slice(2);
const mostrarTexto = args.includes('--texto');
const pasta = path.resolve(args.find((a) => !a.startsWith('--')) ?? 'amostras-das');

const mascararCnpj = ocultarCnpj;
const mascararNumero = (n: string) => n.replace(/\d(?=[\d.]*-?\d{0,1}$)/g, '*').replace(/^\*\*/, n.slice(0, 2));
const nomeSeguro = (n: string) => n.replace(/\d{6,}/g, (m) => `${m.slice(0, 2)}${'*'.repeat(m.length - 4)}${m.slice(-2)}`);

/** Lista os PDFs recursivamente (ignora `_relatorios`, arquivos ocultos e o que não for PDF). */
function listarPdfs(raiz: string): string[] {
  const saida: string[] = [];
  const visitar = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const completo = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name.toLowerCase() === '_relatorios' || e.name === '__MACOSX') continue;
        visitar(completo);
      } else if (e.isFile() && e.name.toLowerCase().endsWith('.pdf')) saida.push(completo);
    }
  };
  visitar(raiz);
  return saida.sort();
}

/** CNPJ e competência pelo NOME do arquivo (padrão da automação). */
function pelaNomenclatura(nome: string): { cnpj: string; ano: number; mes: number } | null {
  const m = /^SN_DAS_(\d{14})_(20\d{2})-(0[1-9]|1[0-2])\.pdf$/i.exec(nome);
  return m ? { cnpj: m[1], ano: Number(m[2]), mes: Number(m[3]) } : null;
}

async function main() {
  if (!fs.existsSync(pasta)) {
    console.error(`Pasta não encontrada: ${pasta}`);
    process.exit(1);
  }
  const pdfs = listarPdfs(pasta);
  if (pdfs.length === 0) {
    console.error('Nenhum PDF encontrado na pasta nem nas subpastas.');
    process.exit(1);
  }
  const subpastas = new Set(pdfs.map((p) => path.dirname(p)));
  const resumo = { pdfs: pdfs.length, subpastas: subpastas.size, comTexto: 0, cnpj: 0, periodo: 0, vencimento: 0, valor: 0, numero: 0, nomePadrao: 0, conteudoConfere: 0, parcial: 0, apenasNome: 0, contradicao: 0 };
  let i = 0;
  for (const arquivo of pdfs) {
    i++;
    const f = path.basename(arquivo);
    const conteudo = fs.readFileSync(arquivo);
    const l = await lerDocumento(conteudo, 'pdf');
    const ok = (v: unknown) => (v === null || v === undefined || (Array.isArray(v) && v.length === 0) ? 'NÃO encontrado' : 'encontrado');
    // Só o nome do ARQUIVO (mascarado) e um número de subpasta — nunca o nome da subpasta (razão social)
    console.log(`\n=== [${i}/${pdfs.length}] subpasta #${[...subpastas].indexOf(path.dirname(arquivo)) + 1} · ${nomeSeguro(f)} ===`);
    console.log(`Texto extraível: ${l.textoDisponivel ? `sim (${l.paginas} página(s))` : `não${l.erro ? ` — ${l.erro}` : ''}`}`);
    const esperado = pelaNomenclatura(f);
    const conf = esperado ? conferirConteudo(l, esperado) : null;
    console.table([
      { campo: 'CNPJ', resultado: ok(l.cnpjs.length ? l.cnpjs : l.cnpjsBasicos), valor: l.cnpjs.map(mascararCnpj).join(', ') || (l.cnpjsBasicos.length ? `raiz ${l.cnpjsBasicos.map((b) => `${b.slice(0, 2)}.***.***`).join(', ')}` : '') },
      { campo: 'Período de apuração', resultado: ok(l.periodo), valor: l.periodo ? `${String(l.periodo.mes).padStart(2, '0')}/${l.periodo.ano}` : '' },
      { campo: 'Vencimento', resultado: ok(l.vencimento), valor: l.vencimento ? `**/${l.vencimento.slice(5, 7)}/${l.vencimento.slice(0, 4)}` : '' },
      { campo: 'Valor', resultado: ok(l.valorCentavos), valor: l.valorCentavos !== null ? `R$ ${'*'.repeat(String(Math.floor(l.valorCentavos / 100)).length)},**` : '' },
      { campo: 'Número do documento', resultado: ok(l.numeroDocumento), valor: l.numeroDocumento ? mascararNumero(l.numeroDocumento) : '' },
      { campo: 'Nome × conteúdo', resultado: esperado ? (conf!.contradicoes.length ? 'CONTRADIÇÃO' : conf!.resultado) : 'nome fora do padrão SN_DAS_<CNPJ>_<AAAA-MM>.pdf', valor: conf?.confirmados.join(', ') ?? '' },
    ]);
    if (l.textoDisponivel) resumo.comTexto++;
    if (l.cnpjs.length) resumo.cnpj++;
    if (l.periodo) resumo.periodo++;
    if (l.vencimento) resumo.vencimento++;
    if (l.valorCentavos !== null) resumo.valor++;
    if (l.numeroDocumento) resumo.numero++;
    if (esperado) resumo.nomePadrao++;
    if (conf) {
      if (conf.contradicoes.length) resumo.contradicao++;
      else if (conf.resultado === 'CONTEUDO') resumo.conteudoConfere++;
      else if (conf.resultado === 'PARCIAL') resumo.parcial++;
      else resumo.apenasNome++;
    }
    if (mostrarTexto && l.textoDisponivel) {
      const { extrairTextoPdf } = await import('../server/src/modules/lotes/leituraDocumento');
      const r = await extrairTextoPdf(conteudo);
      if ('texto' in r) console.log('--- texto extraído (somente terminal) ---\n' + r.texto);
    }
  }
  console.log('\n=== RESUMO (sem dados identificáveis) ===');
  console.table([
    { item: 'PDFs encontrados (recursivo)', total: resumo.pdfs },
    { item: 'Subpastas com PDF', total: resumo.subpastas },
    { item: 'Nome no padrão SN_DAS_<CNPJ>_<AAAA-MM>.pdf', total: resumo.nomePadrao },
    { item: 'Com texto extraível', total: resumo.comTexto },
    { item: 'CNPJ lido', total: resumo.cnpj },
    { item: 'Período lido', total: resumo.periodo },
    { item: 'Vencimento lido', total: resumo.vencimento },
    { item: 'Valor lido', total: resumo.valor },
    { item: 'Número do documento lido', total: resumo.numero },
    { item: 'Conteúdo confere com o nome (CNPJ + período)', total: resumo.conteudoConfere },
    { item: 'Confere parcialmente', total: resumo.parcial },
    { item: 'Só pelo nome (sem texto)', total: resumo.apenasNome },
    { item: 'Contradição nome × conteúdo', total: resumo.contradicao },
  ]);
}

main();
