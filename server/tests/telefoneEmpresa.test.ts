import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { formatarCnpj } from '../../shared/cnpj';
import { formatarTelefone, mascararTelefone, normalizarTelefone, telefoneValido } from '../../shared/telefone';
import { ClienteHttp, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/** D316 — telefone da empresa: opcional, com DDD, só para a equipe. Números sintéticos. */
describe('D316 — telefone da empresa', () => {
  it('normaliza, confere, formata e mascara', () => {
    expect(['(98) 3222-0000', '+55 98 98888-0000', '098 3222 0000', '', null].map(normalizarTelefone)).toEqual(['9832220000', '98988880000', '9832220000', null, null]);
    expect(['9832220000', '98988880000'].map(telefoneValido)).toEqual([true, true]);
    // Sem DDD, DDD que não existe, celular sem o 9, fixo começando com 9 e número comprido demais
    expect(['32220000', '2032220000', '98888800000', '9892220000', '989888800001'].map(telefoneValido)).toEqual([false, false, false, false, false]);
    expect(formatarTelefone('9832220000')).toBe('(98) 3222-0000');
    expect(formatarTelefone('98988880000')).toBe('(98) 98888-0000');
    expect(formatarTelefone(null)).toBe('—');
    expect(['9', '98', '9832', '9832220000', '98988880000', '+5598988880000'].map(mascararTelefone)).toEqual(['(9', '(98', '(98) 32', '(98) 3222-0000', '(98) 98888-0000', '(98) 98888-0000']);
  });

  describe('na API', () => {
    let admin: ClienteHttp;
    let cliente: ClienteHttp;
    let id: string;
    let cnpj: string;
    const noBanco = async () => (await prisma.empresa.findUniqueOrThrow({ where: { id } })).telefone;

    beforeAll(async () => {
      await limparBanco();
      await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
      const u = await criarUsuario({ email: 'cliente@x.test' });
      const e = await criarEmpresa({ razaoSocial: 'Empresa Com Telefone Ltda' });
      ({ id, cnpj } = e);
      await vincular(u.id, e);
      admin = await logar('admin@gcf.test');
      cliente = await logar('cliente@x.test');
    });

    it('grava só os dígitos, recusa número inválido, mantém quando ausente e limpa com vazio', async () => {
      expect((await admin.patch(`/api/interno/empresas/${id}`, { telefone: '(98) 3222-0000' })).status).toBe(200);
      expect(await noBanco()).toBe('9832220000');
      const ruim = await admin.patch(`/api/interno/empresas/${id}`, { telefone: '3222-0000' });
      expect(ruim.status).toBe(400);
      expect(JSON.stringify(ruim.body)).toContain('informe o DDD');
      expect((await admin.patch(`/api/interno/empresas/${id}`, { municipio: 'São Luís' })).status).toBe(200);
      expect(await noBanco()).toBe('9832220000');
      expect((await admin.get(`/api/interno/empresas/${id}`)).body.telefone).toBe('9832220000');
      expect((await admin.patch(`/api/interno/empresas/${id}`, { telefone: '' })).status).toBe(200);
      expect(await noBanco()).toBeNull();
    });

    it('o cliente não recebe o telefone do cadastro em nenhuma resposta', async () => {
      await admin.patch(`/api/interno/empresas/${id}`, { telefone: '98988880000' });
      for (const url of ['/api/cliente/empresas', `/api/cliente/empresas/${id}`, `/api/cliente/empresas/${id}/dashboard`, '/api/auth/me']) {
        const r = await cliente.get(url);
        expect(r.status, url).toBe(200);
        expect(JSON.stringify(r.body), url).not.toContain('98988880000');
      }
    });

    it('importação: coluna opcional; em branco não altera, fora do padrão só avisa e o modelo traz a coluna', async () => {
      const planilha = (telefone: string) => Buffer.from(`cnpj;razao_social;regime;uf;municipio;telefone\r\n${formatarCnpj(cnpj)};Empresa Com Telefone Ltda;Simples Nacional;MA;São Luís;${telefone}`, 'utf8');
      const importar = (telefone: string) => admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'fones.csv', conteudo: planilha(telefone) });
      expect((await importar('(98) 3222-1111')).status).toBe(200);
      expect(await noBanco()).toBe('9832221111');
      expect((await importar('')).status).toBe(200);
      expect(await noBanco()).toBe('9832221111');
      const previa = await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'fones.csv', conteudo: planilha('1234') });
      expect(previa.body.linhas[0]).toMatchObject({ acao: 'ATUALIZAR', erros: [] });
      expect(previa.body.linhas[0].avisos.join(' ')).toContain('Telefone "1234" inválido');
      expect((await importar('1234')).status).toBe(200);
      expect(await noBanco()).toBe('9832221111');
      const modelo = await admin.get('/api/interno/empresas/importacao/modelo?formato=csv');
      expect(modelo.text.split('\r\n')[0].split(';')).toContain('telefone');
    });

    it('cadastro novo já com telefone', async () => {
      const r = await admin.post('/api/interno/empresas', { razaoSocial: 'Nova Com Telefone Ltda', cnpj: formatarCnpj(cnpjTeste()), regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', telefone: '+55 (98) 98888-1234' });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.telefone).toBe('98988881234');
    });
  });
});
