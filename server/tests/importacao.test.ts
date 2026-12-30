import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { gerarModelo, MENSAGEM_MEI_NAO_ATENDIDO } from '../src/modules/empresas/importacao.service';
import { ClienteHttp, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';
import { formatarCnpj } from '../../shared/cnpj';

describe('Importação de empresas (CSV/XLSX)', () => {
  let admin: ClienteHttp;
  let existente: { id: string; cnpj: string };
  let jaEraMei: { id: string; cnpj: string };
  const novo = cnpjTeste();
  const novoMei = cnpjTeste();

  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'fiscal@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    existente = await criarEmpresa({ razaoSocial: 'Nome Antigo' });
    // D560 — a empresa MEI que já está no banco continua lá: a planilha não a atualiza nem a apaga
    jaEraMei = await criarEmpresa({ razaoSocial: 'Costura Sintética', regime: 'MEI' });
    admin = await logar('admin@gcf.test');
  });

  const csv = () =>
    Buffer.from(
      [
        'cnpj;razao_social;nome_fantasia;regime;uf;municipio;responsavel_email;grupo',
        `${formatarCnpj(novo)};Empresa Nova Ltda;Nova;Simples Nacional;MA;São Luís;fiscal@gcf.test;Grupo Importado`,
        `${existente.cnpj};Nome Atualizado;;Lucro Presumido;ma;Imperatriz;;`,
        '12.345.678/0001-01;CNPJ Inválido;;Simples;MA;São Luís;;',
        `${formatarCnpj(novo)};Duplicada;;Lucro Real;MA;São Luís;;`,
        `${cnpjTeste()};Regime Errado;;Lucro Imaginário;XX;São Luís;;`,
        `${formatarCnpj(novoMei)};Bordados Sintéticos;;MEI;MA;São Luís;;`,
        `${jaEraMei.cnpj};Costura com Nome Novo;;Microempreendedor Individual;MA;São Luís;;`,
      ].join('\r\n'),
      'utf8',
    );

  it('baixa o modelo em XLSX e CSV', async () => {
    const x = await admin.get('/api/interno/empresas/importacao/modelo?formato=xlsx');
    expect(x.status).toBe(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    const c = await admin.get('/api/interno/empresas/importacao/modelo?formato=csv');
    expect(c.text).toContain('razao_social');
  });

  it('D560 — as instruções do modelo não oferecem o MEI e dizem que a linha fica de fora', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await gerarModelo('xlsx')) as unknown as ArrayBuffer);
    const instrucoes: string[] = [];
    wb.getWorksheet('Instruções')!.eachRow((linha) => instrucoes.push(String(linha.getCell(1).value ?? '')));
    const regime = instrucoes.find((t) => t.startsWith('• regime:'))!;
    expect(regime).toContain('Simples Nacional, Lucro Presumido ou Lucro Real.');
    expect(regime).toContain('O GCF não atende MEI');
    expect(regime).not.toMatch(/Lucro Real ou MEI/);
  });

  it('prévia valida CNPJ, duplicidade, regime e UF sem gravar nada', async () => {
    const r = await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'carteira.csv', conteudo: csv() });
    expect(r.status).toBe(200);
    expect(r.body.resumo).toEqual({ total: 7, criar: 1, atualizar: 1, erros: 5 });
    const erros = r.body.linhas.filter((l: { acao: string }) => l.acao === 'ERRO');
    expect(erros.map((l: { linha: number }) => l.linha)).toEqual([4, 5, 6, 7, 8]);
    expect(await prisma.empresa.count()).toBe(2);
  });

  it('D560 — a planilha recusa o MEI com o motivo na linha, escrito de qualquer jeito, e as outras linhas seguem', async () => {
    const r = await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'carteira.csv', conteudo: csv() });
    const linha = (n: number) => r.body.linhas.find((l: { linha: number }) => l.linha === n) as { acao: string; erros: string[] };
    for (const n of [7, 8]) expect(linha(n), `linha ${n}`).toMatchObject({ acao: 'ERRO', erros: [MENSAGEM_MEI_NAO_ATENDIDO] });
    // O regime que não existe continua com a própria mensagem, que já não sugere o MEI
    const invalido = linha(6).erros.find((e) => e.startsWith('Regime inválido'))!;
    expect(invalido).toContain('use Simples Nacional, Lucro Presumido ou Lucro Real');
    expect(invalido).not.toContain('MEI');
    expect([linha(2).acao, linha(3).acao]).toEqual(['CRIAR', 'ATUALIZAR']);
  });

  it('confirma: cria, atualiza por CNPJ, cria grupo e ignora erros', async () => {
    const r = await admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'carteira.csv', conteudo: csv() });
    expect(r.status).toBe(200);
    expect(r.body.resultado).toMatchObject({ criadas: 1, atualizadas: 1, ignoradas: 5 });
    const nova = await prisma.empresa.findUniqueOrThrow({ where: { cnpj: novo }, include: { grupo: true, responsavelFiscal: true } });
    expect(nova.grupo?.nome).toBe('Grupo Importado');
    expect(nova.responsavelFiscal?.email).toBe('fiscal@gcf.test');
    const atualizada = await prisma.empresa.findUniqueOrThrow({ where: { id: existente.id } });
    expect(atualizada).toMatchObject({ razaoSocial: 'Nome Atualizado', regime: 'LUCRO_PRESUMIDO', uf: 'MA', municipio: 'Imperatriz' });
    // D560 — nenhuma empresa MEI entrou, e a que já existia ficou como estava (nada é apagado)
    expect(await prisma.empresa.findUnique({ where: { cnpj: novoMei } })).toBeNull();
    expect(await prisma.empresa.findUniqueOrThrow({ where: { id: jaEraMei.id } })).toMatchObject({ razaoSocial: 'Costura Sintética', regime: 'MEI' });
  });

  it('fiscal não importa', async () => {
    const f = await logar('fiscal@gcf.test');
    expect((await f.upload('/api/interno/empresas/importacao/previa', { nome: 'c.csv', conteudo: csv() })).status).toBe(403);
  });
});
