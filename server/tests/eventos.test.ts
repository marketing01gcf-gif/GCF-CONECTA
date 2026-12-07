import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { assinar, emitir, type EventosDominio } from '../src/lib/eventos';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { importarDeFonte, type FonteEmpresas } from '../src/modules/empresas/importacao.service';
import { calcularDigitosCnpj } from '../../shared/cnpj';
import { PDF, abrirEntregasDaRotina, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

const esperar = () => new Promise((r) => setTimeout(r, 20));

describe('Pontos de extensão para integrações', () => {
  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
  });

  it('ouvinte com erro não afeta os demais nem quem emitiu', async () => {
    const recebidos: string[] = [];
    const c1 = assinar('competencia.aberta', () => {
      throw new Error('falha simulada');
    });
    const c2 = assinar('competencia.aberta', (e) => {
      recebidos.push(`${e.mes}/${e.ano}`);
    });
    expect(() => emitir('competencia.aberta', { competenciaId: 'x', ano: 2026, mes: 11, criadas: 0 })).not.toThrow();
    await esperar();
    expect(recebidos).toEqual(['11/2026']);
    c1();
    c2();
  });

  it('o fluxo real emite eventos após gravar: abertura, publicação e confirmação', async () => {
    const eventos: (keyof EventosDominio)[] = [];
    const cancelar = (['competencia.aberta', 'rotina.statusAlterado', 'entrega.publicada', 'entrega.recebimentoConfirmado'] as const).map((n) => assinar(n, () => void eventos.push(n)));

    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const e = await criarEmpresa({ razaoSocial: 'Empresa Eventos' });
    const u = await criarUsuario({ email: 'cli@eventos.test' });
    await vincular(u.id, e, 'RESPONSAVEL');
    const admin = await logar('admin@gcf.test');
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post(`/api/interno/empresas/${e.id}/rotinas`, { tipoRotinaId: das.id });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    const rc = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: e.id } });
    await admin.post(`/api/interno/rotinas/${rc.id}/status`, { para: 'EM_ANDAMENTO' });
    await admin.upload(`/api/interno/rotinas/${rc.id}/entregas`, { nome: 'guia.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS' });
    const cli = await logar('cli@eventos.test');
    await abrirEntregasDaRotina(cli, e.id, rc.id);
    await cli.post(`/api/cliente/empresas/${e.id}/rotinas/${rc.id}/confirmar`);
    await esperar();
    expect(eventos).toEqual(['competencia.aberta', 'rotina.statusAlterado', 'entrega.publicada', 'entrega.recebimentoConfirmado']);
    cancelar.forEach((c) => c());
  });

  it('importação aceita uma fonte externa (ex.: futura API do sistema contábil)', async () => {
    const base = '77000001' + '0001';
    const fonte: FonteEmpresas = {
      nome: 'api-sistema-contabil (teste)',
      ler: async () => [{ cnpj: base + calcularDigitosCnpj(base), razaoSocial: 'Empresa Vinda da API', regime: 'Lucro Real', uf: 'MA', municipio: 'Caxias' }],
    };
    const r = await importarDeFonte(undefined, fonte);
    expect(r.resultado.criadas).toBe(1);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'empresa.importacao' }, orderBy: { criadoEm: 'desc' } });
    expect(log.depois).toContain('api-sistema-contabil');
  });
});
