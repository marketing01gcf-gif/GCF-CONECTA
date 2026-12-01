import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { erro } from './erros';

/** Texto de uma célula do Excel (texto rico, fórmula ou data). */
function texto(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    // Datas do Excel chegam como Date (meia-noite UTC): devolve AAAA-MM-DD
    return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
  }
  if (typeof v === 'object' && v && 'text' in v) return String((v as { text: unknown }).text ?? '').trim();
  if (typeof v === 'object' && v && 'result' in v) return texto((v as { result: unknown }).result);
  return String(v).trim();
}

/**
 * Lê uma planilha CSV (UTF-8 ou ANSI, ";" ou ",") ou XLSX (primeira aba) como matriz de textos.
 * Usado pelas importações (empresas, demandas do gestor atual).
 */
export async function lerMatriz(conteudo: Buffer, nomeArquivo: string): Promise<string[][]> {
  const ext = nomeArquivo.split('.').pop()?.toLowerCase();
  let matriz: string[][] = [];
  if (ext === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(conteudo as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) throw erro.requisicao('A planilha está vazia.');
    ws.eachRow({ includeEmpty: false }, (row) => {
      const valores: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        valores[col - 1] = texto(cell.value);
      });
      matriz.push(Array.from(valores, (v) => v ?? ''));
    });
  } else if (ext === 'csv' || ext === 'txt') {
    let t = conteudo.toString('utf8');
    if (t.includes('�')) t = conteudo.toString('latin1'); // planilhas antigas do Excel em ANSI
    const r = Papa.parse<string[]>(t.replace(/^﻿/, ''), { skipEmptyLines: 'greedy', delimiter: '' });
    matriz = r.data.map((l) => l.map((c) => String(c ?? '').trim()));
  } else {
    throw erro.requisicao('Envie um arquivo .xlsx ou .csv.');
  }
  return matriz;
}
