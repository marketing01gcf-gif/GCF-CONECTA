// Utilitários do seed (somente desenvolvimento).

function escaparPdf(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Gera um PDF válido de uma página com texto (Helvetica/WinAnsi — suporta acentos). */
export function pdfDemo(titulo: string, linhas: string[]): Buffer {
  const conteudo = [
    `BT /F1 16 Tf 50 790 Td (${escaparPdf(titulo)}) Tj ET`,
    ...linhas.map((l, i) => `BT /F1 11 Tf 50 ${755 - i * 18} Td (${escaparPdf(l)}) Tj ET`),
    `BT /F1 9 Tf 50 60 Td (${escaparPdf('DOCUMENTO DE DEMONSTRAÇÃO — SEM VALOR FISCAL')}) Tj ET`,
  ].join('\n');
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(conteudo, 'latin1')} >>\nstream\n${conteudo}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let saida = '%PDF-1.4\n';
  const posicoes: number[] = [];
  objetos.forEach((o, i) => {
    posicoes.push(Buffer.byteLength(saida, 'latin1'));
    saida += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const inicioXref = Buffer.byteLength(saida, 'latin1');
  saida +=
    `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n` +
    posicoes.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`;
  return Buffer.from(saida, 'latin1');
}

/** Monta um PDF de uma página a partir de comandos de texto posicionados ([x, y, tamanho, texto]). */
function pdfComTextos(itens: [number, number, number, string][], extras = ''): Buffer {
  const conteudo = [...itens.map(([x, y, t, txt]) => `BT /F1 ${t} Tf ${x} ${y} Td (${escaparPdf(txt)}) Tj ET`), extras].filter(Boolean).join('\n');
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(conteudo, 'latin1')} >>\nstream\n${conteudo}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let saida = '%PDF-1.4\n';
  const posicoes: number[] = [];
  objetos.forEach((o, i) => {
    posicoes.push(Buffer.byteLength(saida, 'latin1'));
    saida += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const inicioXref = Buffer.byteLength(saida, 'latin1');
  saida +=
    `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n` +
    posicoes.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`;
  return Buffer.from(saida, 'latin1');
}

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const dataBr = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
const moedaBr = (c: number) => (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const cnpjBr = (c: string) => c.replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\w{2})$/, '$1.$2.$3/$4-$5');

export interface DadosDasSintetico {
  cnpj: string;
  razaoSocial: string;
  ano: number;
  mes: number;
  vencimento: Date;
  valorCentavos: number;
  numeroDocumento: string;
}

/**
 * DAS SINTÉTICO (somente testes/demonstração): imita o layout do Documento de Arrecadação do
 * Simples Nacional — rótulos numa linha e valores na linha de baixo, "Pagar este documento até",
 * "Valor Total do Documento" e a composição por tributo. Não contém dados reais.
 */
export function pdfDasSintetico(d: DadosDasSintetico): Buffer {
  const total = d.valorCentavos;
  const partes = [0.055, 0.035, 0.125, 0.025, 0.415, 0.345].map((p) => Math.round(total * p));
  partes[partes.length - 1] += total - partes.reduce((a, b) => a + b, 0);
  const tributos = ['IRPJ - SIMPLES NACIONAL', 'CSLL - SIMPLES NACIONAL', 'COFINS - SIMPLES NACIONAL', 'PIS - SIMPLES NACIONAL', 'INSS - SIMPLES NACIONAL', 'ICMS - SIMPLES NACIONAL'];
  const venc = dataBr(d.vencimento);
  return pdfComTextos([
    [40, 800, 14, 'Documento de Arrecadação'],
    [40, 784, 14, 'do Simples Nacional'],
    [40, 750, 9, 'CNPJ'],
    [200, 750, 9, 'Razão Social'],
    [40, 736, 11, cnpjBr(d.cnpj)],
    [200, 736, 11, d.razaoSocial.toUpperCase()],
    [40, 706, 9, 'Período de Apuração'],
    [200, 706, 9, 'Data de Vencimento'],
    [360, 706, 9, 'Número do Documento'],
    [40, 692, 11, `${MESES[d.mes - 1]}/${d.ano}`],
    [200, 692, 11, venc],
    [360, 692, 11, d.numeroDocumento],
    [40, 662, 9, 'Pagar este documento até'],
    [200, 662, 11, venc],
    [360, 662, 9, 'Valor Total do Documento'],
    [360, 648, 12, moedaBr(total)],
    [40, 610, 10, 'Composição do Documento de Arrecadação'],
    [40, 594, 8, 'Código'],
    [90, 594, 8, 'Denominação'],
    [330, 594, 8, 'Principal'],
    [400, 594, 8, 'Multa'],
    [450, 594, 8, 'Juros'],
    [500, 594, 8, 'Total'],
    ...tributos.flatMap((t, i): [number, number, number, string][] => [
      [40, 580 - i * 14, 8, String(1001 + i * 4)],
      [90, 580 - i * 14, 8, t],
      [330, 580 - i * 14, 8, moedaBr(partes[i])],
      [400, 580 - i * 14, 8, '0,00'],
      [450, 580 - i * 14, 8, '0,00'],
      [500, 580 - i * 14, 8, moedaBr(partes[i])],
    ]),
    [40, 60, 9, 'DOCUMENTO SINTÉTICO PARA TESTES — SEM VALOR FISCAL'],
  ]);
}

/** PDF válido sem nenhum texto (ex.: guia escaneada) — a conferência fica "apenas pelo nome". */
export function pdfSemTexto(): Buffer {
  return pdfComTextos([], '0.8 0.8 0.8 rg 40 600 515 200 re f');
}

/** Gerador pseudoaleatório determinístico (seed reproduzível). */
export function aleatorio(semente = 42) {
  let s = semente >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
