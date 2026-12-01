import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { ClienteHttp, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';
import { formatarCnpj } from '../../shared/cnpj';

describe('Importação de empresas (CSV/XLSX)', () => {
  let admin: ClienteHttp;
  let existente: { id: string; cnpj: string };
  const novo = cnpjTeste();

  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'fiscal@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    existente = await criarEmpresa({ razaoSocial: 'Nome Antigo' });
    admin = await logar('admin@gcf.test');
  });

  const csv = () =>
    Buffer.from(
      [
        'cnpj;razao_social;nome_fantasia;regime;uf;municipio;responsavel_email;grupo',
        `${formatarCnpj(novo)};Empresa Nova Ltda;Nova;Simples Nacional;MA;São Luís;fiscal@gcf.test;Grupo Importado`,
        `${existente.cnpj};Nome Atualizado;;Lucro Presumido;ma;Imperatriz;;`,
        '12.345.678/0001-01;CNPJ Inválido;;Simples;MA;São Luís;;',
        `${formatarCnpj(novo)};Duplicada;;MEI;MA;São Luís;;`,
        `${cnpjTeste()};Regime Errado;;Lucro Imaginário;XX;São Luís;;`,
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

  it('prévia valida CNPJ, duplicidade, regime e UF sem gravar nada', async () => {
    const r = await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'carteira.csv', conteudo: csv() });
    expect(r.status).toBe(200);
    expect(r.body.resumo).toEqual({ total: 5, criar: 1, atualizar: 1, erros: 3 });
    const erros = r.body.linhas.filter((l: { acao: string }) => l.acao === 'ERRO');
    expect(erros.map((l: { linha: number }) => l.linha)).toEqual([4, 5, 6]);
    expect(await prisma.empresa.count()).toBe(1);
  });

  it('confirma: cria, atualiza por CNPJ, cria grupo e ignora erros', async () => {
    const r = await admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'carteira.csv', conteudo: csv() });
    expect(r.status).toBe(200);
    expect(r.body.resultado).toMatchObject({ criadas: 1, atualizadas: 1, ignoradas: 3 });
    const nova = await prisma.empresa.findUniqueOrThrow({ where: { cnpj: novo }, include: { grupo: true, responsavelFiscal: true } });
    expect(nova.grupo?.nome).toBe('Grupo Importado');
    expect(nova.responsavelFiscal?.email).toBe('fiscal@gcf.test');
    const atualizada = await prisma.empresa.findUniqueOrThrow({ where: { id: existente.id } });
    expect(atualizada).toMatchObject({ razaoSocial: 'Nome Atualizado', regime: 'LUCRO_PRESUMIDO', uf: 'MA', municipio: 'Imperatriz' });
  });

  it('fiscal não importa', async () => {
    const f = await logar('fiscal@gcf.test');
    expect((await f.upload('/api/interno/empresas/importacao/previa', { nome: 'c.csv', conteudo: csv() })).status).toBe(403);
  });
});
