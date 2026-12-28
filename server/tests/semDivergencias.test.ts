import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/** D522 — as divergências saíram do sistema, e importar ficou só com o Administrador e o Supervisor. */
describe('D522 — sem divergências; importar só para Administrador e Supervisor', () => {
  const quem = {} as Record<'ADMIN' | 'GESTOR' | 'SUPERVISOR' | 'FISCAL', ClienteHttp>;
  let anaId = '';

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    for (const p of ['ADMIN', 'GESTOR', 'SUPERVISOR', 'FISCAL'] as const) {
      const u = await criarUsuario({ email: `${p.toLowerCase()}@gcf.test`, nome: p, tipo: 'INTERNO', perfilInterno: p });
      if (p === 'FISCAL') anaId = u.id;
      quem[p] = await logar(`${p.toLowerCase()}@gcf.test`);
    }
    const empresa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: anaId });
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    expect((await quem.ADMIN.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [empresa.id] })).status).toBe(200);
    // Competência antiga: as rotinas já nascem atrasadas, o que antes abria divergência e aviso
    expect((await quem.ADMIN.post('/api/interno/competencias/abrir', { competencia: '2025-10' })).status).toBe(200);
  });

  it('a rotina atrasada não vira divergência, nem aviso, e a rota não existe mais', async () => {
    const r = await prisma.rotinaCompetencia.findFirstOrThrow();
    expect((await quem.SUPERVISOR.patch(`/api/interno/rotinas/${r.id}`, { prazoInterno: '2025-11-05' })).status).toBe(200);
    expect(await prisma.divergencia.count()).toBe(0);
    expect(await prisma.notificacao.count({ where: { tipo: 'DIVERGENCIA_CRITICA' } })).toBe(0);
    for (const c of Object.values(quem)) expect((await c.get('/api/interno/divergencias')).status).toBe(404);
    expect((await quem.FISCAL.get('/api/interno/pendencias-menu')).body).not.toHaveProperty('divergencias');
    expect(JSON.stringify((await quem.GESTOR.get('/api/interno/visao-geral')).body)).not.toMatch(/diverg/i);
    expect(JSON.stringify((await quem.GESTOR.get('/api/interno/painel?competencia=todas')).body)).not.toMatch(/diverg/i);
    // O atraso continua aparecendo como atraso
    expect((await quem.FISCAL.get('/api/interno/pendencias-menu')).body.atrasadas).toBe(1);
  });

  it('o aviso antigo de divergência não aparece nem conta no sino', async () => {
    await prisma.notificacao.create({ data: { usuarioId: anaId, tipo: 'DIVERGENCIA_CRITICA', titulo: '1 divergência crítica', mensagem: 'Teste', link: '/interno/divergencias' } });
    await prisma.notificacao.create({ data: { usuarioId: anaId, tipo: 'PRAZO_INTERNO', titulo: 'Prazo perto', mensagem: 'Teste' } });
    const r = (await quem.FISCAL.get('/api/notificacoes')).body;
    expect(r.itens.map((n: { titulo: string }) => n.titulo)).not.toContain('1 divergência crítica');
    expect(r.itens.map((n: { titulo: string }) => n.titulo)).toContain('Prazo perto');
    expect(r.naoLidas).toBe(r.itens.length);
  });

  it('importar documentos: só o Administrador (D533)', async () => {
    for (const [perfil, status] of [['ADMIN', 201], ['SUPERVISOR', 403], ['FISCAL', 403], ['GESTOR', 403]] as const)
      expect((await quem[perfil].post('/api/interno/lotes', { nome: 'Teste' })).status, perfil).toBe(status);
    for (const p of ['SUPERVISOR', 'FISCAL'] as const) expect((await quem[p].get('/api/interno/lotes')).status, p).toBe(403);
  });
});
