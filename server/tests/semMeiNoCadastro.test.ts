import { beforeAll, describe, expect, it } from 'vitest';
import { formatarCnpj } from '../../shared/cnpj';
import { prisma } from '../src/lib/prisma';
import { type ClienteHttp, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D567 — a API de cadastro de empresa também recusa o MEI (decisão do T.I. de 30/12/2026; a D560 tinha tirado a opção só
 * das telas e da importação). A empresa que já é MEI, de antes da regra, continua como está e pode ser salva.
 */
describe('D567 — o cadastro de empresa recusa o MEI também na API', () => {
  let admin: ClienteHttp;
  const nova = (regime: string) => ({ razaoSocial: `Empresa ${regime} Ltda`, cnpj: formatarCnpj(cnpjTeste()), regime, uf: 'MA', municipio: 'São Luís' });
  const recusa = { codigo: 'TRIBUTACAO_NAO_ATENDIDA', erro: 'O GCF não atende MEI. Escolha Simples Nacional, Lucro Presumido ou Lucro Real.' };

  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    admin = await logar('admin@gcf.test');
  });

  it('empresa nova: MEI é recusado, com o motivo, e nada é gravado; as três tributações atendidas passam', async () => {
    const r = await admin.post('/api/interno/empresas', nova('MEI'));
    expect(r.status, JSON.stringify(r.body)).toBe(422);
    expect(r.body).toMatchObject(recusa);
    expect(await prisma.empresa.count()).toBe(0);
    for (const regime of ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL']) expect((await admin.post('/api/interno/empresas', nova(regime))).status, regime).toBe(201);
    expect(await prisma.empresa.count({ where: { regime: 'MEI' } })).toBe(0);
  });

  it('empresa que existe: não pode passar a ser MEI', async () => {
    const simples = await criarEmpresa({ razaoSocial: 'Padaria Sintética Ltda', regime: 'SIMPLES_NACIONAL' });
    const r = await admin.patch(`/api/interno/empresas/${simples.id}`, { regime: 'MEI' });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject(recusa);
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: simples.id } })).regime).toBe('SIMPLES_NACIONAL');
  });

  it('empresa que já era MEI: continua abrindo e salvando com a tributação dela; depois de trocar, não volta', async () => {
    const antiga = await criarEmpresa({ razaoSocial: 'Costura Sintética', regime: 'MEI' });
    expect((await admin.get(`/api/interno/empresas/${antiga.id}`)).body.regime).toBe('MEI');
    // A ficha envia a tributação gravada junto com o que mudou: não é recusa
    expect((await admin.patch(`/api/interno/empresas/${antiga.id}`, { regime: 'MEI', municipio: 'Imperatriz' })).status).toBe(200);
    expect(await prisma.empresa.findUniqueOrThrow({ where: { id: antiga.id } })).toMatchObject({ regime: 'MEI', municipio: 'Imperatriz' });

    expect((await admin.patch(`/api/interno/empresas/${antiga.id}`, { regime: 'SIMPLES_NACIONAL' })).status).toBe(200);
    expect((await admin.patch(`/api/interno/empresas/${antiga.id}`, { regime: 'MEI' })).status).toBe(422);
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: antiga.id } })).regime).toBe('SIMPLES_NACIONAL');
  });
});
