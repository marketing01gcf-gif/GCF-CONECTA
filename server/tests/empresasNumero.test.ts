import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { calcularDigitosCnpj, formatarCnpj } from '../../shared/cnpj';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/** CNPJ sintético válido a partir de uma raiz de 12 dígitos. */
const cnpjDe = (base12: string) => base12 + calcularDigitosCnpj(base12);

/**
 * Ajustes de 10/12 — item 3 (D260–D262): número interno da empresa (opcional, único quando preenchido) e filtro por grupo.
 */
describe('D260–D262 — número da empresa e filtro por grupo', () => {
  let admin: ClienteHttp;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    admin = await logar('admin@gcf.test');
    const grupo = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Teste' } });
    ids.grupo = grupo.id;
    ids.noGrupo = (await criarEmpresa({ razaoSocial: 'Empresa No Grupo Ltda', grupoId: grupo.id })).id;
    ids.semGrupo = (await criarEmpresa({ razaoSocial: 'Empresa Sem Grupo Ltda' })).id;
  });

  const nova = (numero: string | null, razaoSocial: string, base12: string) =>
    admin.post('/api/interno/empresas', { numero, razaoSocial, cnpj: formatarCnpj(cnpjDe(base12)), regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís' });

  it('cadastro: número opcional, normalizado, único e com formato válido', async () => {
    const r = await nova(' 474 ', 'Comércio Número Ltda', '777000010001');
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.numero).toBe('474');
    ids.n474 = r.body.id;
    const sem = await nova(null, 'Comércio Sem Número Ltda', '777000020001');
    expect(sem.status).toBe(201);
    expect(sem.body.numero).toBeNull();
    ids.semNumero = sem.body.id;
    // Duplicado → 409 com mensagem clara; formato inválido → 400
    const dup = await nova('474', 'Outra Com Mesmo Número Ltda', '777000030001');
    expect(dup.status).toBe(409);
    expect(dup.body.erro).toContain('O número 474 já é da empresa Comércio Número Ltda');
    expect((await nova('47 4', 'Número Com Espaço Ltda', '777000040001')).status).toBe(400);
    expect((await nova('-474', 'Número Com Hífen No Início Ltda', '777000050001')).status).toBe(400);
    // Letras viram maiúsculas
    const letra = await nova('514-a', 'Filial Letra Ltda', '777000060001');
    expect(letra.status).toBe(201);
    expect(letra.body.numero).toBe('514-A');
  });

  it('edição: troca, mantém quando não informado, limpa com vazio e recusa número de outra empresa', async () => {
    expect((await admin.patch(`/api/interno/empresas/${ids.semNumero}`, { numero: '474' })).status).toBe(409);
    expect((await admin.patch(`/api/interno/empresas/${ids.semNumero}`, { numero: '600' })).status).toBe(200);
    // Edição parcial sem o campo: o número continua (e a busca também)
    expect((await admin.patch(`/api/interno/empresas/${ids.semNumero}`, { razaoSocial: 'Comércio Agora Com Número Ltda' })).status).toBe(200);
    const e = await prisma.empresa.findUniqueOrThrow({ where: { id: ids.semNumero } });
    expect(e.numero).toBe('600');
    expect(e.busca).toContain('600');
    // A própria empresa pode "salvar de novo" o mesmo número
    expect((await admin.patch(`/api/interno/empresas/${ids.semNumero}`, { numero: '600' })).status).toBe(200);
    // Vazio = sem número
    expect((await admin.patch(`/api/interno/empresas/${ids.semNumero}`, { numero: '' })).status).toBe(200);
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: ids.semNumero } })).numero).toBeNull();
  });

  it('busca pelo número e coluna na lista', async () => {
    const r = await admin.get('/api/interno/empresas?busca=474&porPagina=50');
    expect(r.status).toBe(200);
    expect(r.body.itens[0]).toMatchObject({ id: ids.n474, numero: '474' });
    const letra = await admin.get('/api/interno/empresas?busca=514-a');
    expect(letra.body.itens.map((x: { numero: string | null }) => x.numero)).toContain('514-A');
  });

  it('filtro "Grupo": um grupo ou "Sem grupo"', async () => {
    const doGrupo = await admin.get(`/api/interno/empresas?grupoId=${ids.grupo}&porPagina=100`);
    expect(doGrupo.body.itens.map((x: { id: string }) => x.id)).toEqual([ids.noGrupo]);
    const semGrupo = await admin.get('/api/interno/empresas?semGrupo=true&porPagina=100');
    const idsSem = semGrupo.body.itens.map((x: { id: string }) => x.id);
    expect(idsSem).toContain(ids.semGrupo);
    expect(idsSem).not.toContain(ids.noGrupo);
    expect(semGrupo.body.itens.every((x: { grupoId: string | null }) => x.grupoId === null)).toBe(true);
    // Agrupado, o filtro vale antes de agrupar
    const agrupada = await admin.get('/api/interno/empresas?semGrupo=true&agrupar=true&porPagina=100');
    expect(agrupada.body.grupos.map((g: { id: string | null }) => g.id)).toEqual([null]);
  });

  it('importação: coluna opcional "numero" (cria, mantém em branco, recusa repetido e número de outra empresa)', async () => {
    const cnpjNova = cnpjDe('777000070001');
    const cnpj474 = (await prisma.empresa.findUniqueOrThrow({ where: { id: ids.n474 } })).cnpj;
    const csv = [
      'numero;cnpj;razao_social;regime;uf;municipio',
      `900;${formatarCnpj(cnpjNova)};Importada Com Número Ltda;Simples Nacional;MA;São Luís`,
      `;${formatarCnpj(cnpj474)};Comércio Número Ltda;Simples Nacional;MA;São Luís`,
    ].join('\r\n');
    const r = await admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'empresas.csv', conteudo: Buffer.from(csv, 'utf8') });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.resultado).toMatchObject({ criadas: 1, atualizadas: 1 });
    expect((await prisma.empresa.findUniqueOrThrow({ where: { cnpj: cnpjNova } })).numero).toBe('900');
    // Em branco não apaga o número que a empresa já tem (nem tira da busca)
    const e474 = await prisma.empresa.findUniqueOrThrow({ where: { id: ids.n474 } });
    expect(e474.numero).toBe('474');
    expect(e474.busca).toContain('474');

    const ruim = [
      'numero;cnpj;razao_social;regime;uf;municipio',
      `474;${formatarCnpj(cnpjDe('777000080001'))};Quer O Número De Outra Ltda;Simples Nacional;MA;São Luís`,
      `901;${formatarCnpj(cnpjDe('777000090001'))};Primeira Com 901 Ltda;Simples Nacional;MA;São Luís`,
      `901;${formatarCnpj(cnpjDe('777000100001'))};Segunda Com 901 Ltda;Simples Nacional;MA;São Luís`,
    ].join('\r\n');
    const previa = await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'ruim.csv', conteudo: Buffer.from(ruim, 'utf8') });
    expect(previa.status).toBe(200);
    const erros = previa.body.linhas.map((l: { erros: string[] }) => l.erros.join(' | '));
    expect(erros[0]).toContain('O número 474 já é da empresa Comércio Número Ltda');
    expect(erros[1]).toBe('');
    expect(erros[2]).toContain('Número 901 repetido na planilha (linha 3)');
    // O modelo de importação traz a coluna
    const modelo = await admin.get('/api/interno/empresas/importacao/modelo?formato=csv');
    expect(modelo.text.split('\r\n')[0].replace(/^﻿/, '').split(';')[0]).toBe('numero');
  });

  it('o Painel traz o número da empresa ("474 · Razão social" na tela)', async () => {
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [ids.n474] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11', empresaIds: [ids.n474] });
    const p = await admin.get('/api/interno/painel?competencia=2026-11&busca=474');
    expect(p.status).toBe(200);
    expect(p.body.itens[0].empresa).toMatchObject({ id: ids.n474, numero: '474' });
  });
});
