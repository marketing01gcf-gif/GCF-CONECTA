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

/** Gerador pseudoaleatório determinístico (seed reproduzível). */
export function aleatorio(semente = 42) {
  let s = semente >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
