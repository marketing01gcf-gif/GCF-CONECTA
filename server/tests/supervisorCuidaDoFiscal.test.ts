import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { type ClienteHttp, SENHA_PADRAO, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D613 — o Supervisor cuida do acesso de quem é do perfil Fiscal: gera a senha temporária, bloqueia e desbloqueia.
 * É uma permissão separada ('usuario.gerenciarFiscal'), que nunca vale para cliente, Gestor, outro Supervisor ou
 * Administrador, e não deixa mudar nome, telefone ou perfil, nem revogar o acesso. O Administrador continua com tudo.
 */
describe('D613 — o Supervisor gera senha temporária, bloqueia e desbloqueia só usuário do perfil Fiscal', () => {
  const quem = {} as Record<'ADMIN' | 'SUPERVISOR' | 'GESTOR' | 'FISCAL', ClienteHttp>;
  const ids = {} as Record<'admin' | 'supervisora' | 'outraSupervisora' | 'gestor' | 'ana' | 'bruno' | 'cliente', string>;
  const usuario = (id: string) => prisma.usuario.findUniqueOrThrow({ where: { id } });
  const senha = (q: ClienteHttp, id: string, corpo: object = { modo: 'GERAR' }) => q.post(`/api/interno/usuarios/${id}/senha-temporaria`, corpo);
  const mudar = (q: ClienteHttp, id: string, corpo: object) => q.patch(`/api/interno/usuarios/${id}`, corpo);
  const auditoria = (acao: string, entidadeId: string) => prisma.auditLog.findMany({ where: { acao, entidadeId }, orderBy: { criadoEm: 'asc' } });

  beforeAll(async () => {
    await limparBanco();
    for (const [chave, email, nome, perfilInterno] of [
      ['admin', 'admin@gcf.test', 'Admin', 'ADMIN'],
      ['supervisora', 'supervisora@gcf.test', 'Supervisora', 'SUPERVISOR'],
      ['outraSupervisora', 'outra.supervisora@gcf.test', 'Outra Supervisora', 'SUPERVISOR'],
      ['gestor', 'gestor@gcf.test', 'Gestora', 'GESTOR'],
      ['ana', 'ana@gcf.test', 'Ana', 'FISCAL'],
      ['bruno', 'bruno@gcf.test', 'Bruno', 'FISCAL'],
    ] as const)
      ids[chave] = (await criarUsuario({ email, nome, tipo: 'INTERNO', perfilInterno })).id;
    const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: ids.ana });
    ids.cliente = (await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' })).id;
    await vincular(ids.cliente, alfa, 'RESPONSAVEL');
    quem.ADMIN = await logar('admin@gcf.test');
    quem.SUPERVISOR = await logar('supervisora@gcf.test');
    quem.GESTOR = await logar('gestor@gcf.test');
    quem.FISCAL = await logar('ana@gcf.test');
  });

  it('gera a senha temporária do Fiscal: volta uma vez, obriga a troca, encerra as sessões e fica na auditoria', async () => {
    const bruno = await logar('bruno@gcf.test');
    expect((await bruno.get('/api/auth/me')).status).toBe(200);

    const r = await senha(quem.SUPERVISOR, ids.bruno);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ modo: 'GERADA' });
    expect(typeof r.body.senhaTemporaria).toBe('string');
    expect((await usuario(ids.bruno)).trocarSenhaObrigatoria).toBe(true);
    expect((await bruno.get('/api/auth/me')).status).toBe(401); // a sessão antiga caiu

    const [linha, ...outras] = await auditoria('usuario.senha_temporaria', ids.bruno);
    expect(outras).toHaveLength(0);
    expect(linha.usuarioEmail).toBe('supervisora@gcf.test');
    expect(linha.depois).not.toContain(r.body.senhaTemporaria); // a senha nunca vai para a auditoria

    // Com a senha temporária, o Bruno entra
    expect((await logar('bruno@gcf.test', r.body.senhaTemporaria).then((c) => c.get('/api/auth/me'))).status).toBe(200);
    // Digitar a senha continua só do Administrador
    expect((await senha(quem.SUPERVISOR, ids.bruno, { modo: 'DIGITAR', senha: SENHA_PADRAO })).status).toBe(403);
  });

  it('bloqueia e desbloqueia o Fiscal: bloqueado não entra; desbloqueado volta a entrar', async () => {
    const antes = await logar('ana@gcf.test');
    const bloqueio = await mudar(quem.SUPERVISOR, ids.ana, { status: 'BLOQUEADO' });
    expect(bloqueio.status, JSON.stringify(bloqueio.body)).toBe(200);
    expect((await usuario(ids.ana)).status).toBe('BLOQUEADO');
    expect((await antes.get('/api/auth/me')).status).toBe(401);
    expect((await auditoria('usuario.status_bloqueado', ids.ana))[0].usuarioEmail).toBe('supervisora@gcf.test');

    const volta = await mudar(quem.SUPERVISOR, ids.ana, { status: 'ATIVO', desbloquear: true });
    expect(volta.status, JSON.stringify(volta.body)).toBe(200);
    expect((await usuario(ids.ana)).status).toBe('ATIVO');
    quem.FISCAL = await logar('ana@gcf.test');
    expect((await quem.FISCAL.get('/api/auth/me')).status).toBe(200);

    // O bloqueio por tentativas erradas também sai
    await prisma.usuario.update({ where: { id: ids.ana }, data: { tentativasFalhas: 5, bloqueadoAte: new Date(Date.now() + 600_000) } });
    expect((await mudar(quem.SUPERVISOR, ids.ana, { desbloquear: true })).status).toBe(200);
    expect(await usuario(ids.ana)).toMatchObject({ tentativasFalhas: 0, bloqueadoAte: null });
  });

  it('do Fiscal, só isso: não muda nome, telefone nem perfil, não revoga e não reativa quem o Administrador revogou', async () => {
    for (const corpo of [{ nome: 'Ana Trocada' }, { telefone: '98999990000' }, { perfilInterno: 'SUPERVISOR' }, { status: 'REVOGADO' }, { status: 'BLOQUEADO', nome: 'Ana Trocada' }]) {
      const r = await mudar(quem.SUPERVISOR, ids.ana, corpo);
      expect(r.status, JSON.stringify(corpo)).toBe(403);
    }
    expect(await usuario(ids.ana)).toMatchObject({ nome: 'Ana', status: 'ATIVO', perfilInterno: 'FISCAL' });

    expect((await mudar(quem.ADMIN, ids.bruno, { status: 'REVOGADO' })).status).toBe(200);
    expect((await mudar(quem.SUPERVISOR, ids.bruno, { status: 'ATIVO', desbloquear: true })).status).toBe(403);
    expect((await usuario(ids.bruno)).status).toBe('REVOGADO');
    expect((await mudar(quem.ADMIN, ids.bruno, { status: 'ATIVO', desbloquear: true })).status).toBe(200);
  });

  it('nunca vale para cliente, Gestor, outro Supervisor ou Administrador', async () => {
    for (const alvo of ['cliente', 'gestor', 'outraSupervisora', 'admin'] as const) {
      const antes = await usuario(ids[alvo]);
      expect((await senha(quem.SUPERVISOR, ids[alvo])).status, `senha: ${alvo}`).toBe(403);
      expect((await mudar(quem.SUPERVISOR, ids[alvo], { status: 'BLOQUEADO' })).status, `bloquear: ${alvo}`).toBe(403);
      expect((await mudar(quem.SUPERVISOR, ids[alvo], { desbloquear: true })).status, `desbloquear: ${alvo}`).toBe(403);
      expect(await usuario(ids[alvo])).toMatchObject({ senhaHash: antes.senhaHash, status: 'ATIVO', trocarSenhaObrigatoria: antes.trocarSenhaObrigatoria });
    }
    // Nem a própria senha por aqui (como todo mundo: é em "Meu perfil")
    expect((await senha(quem.SUPERVISOR, ids.supervisora)).status).toBe(422);
    expect(await prisma.auditLog.count({ where: { acao: 'usuario.senha_temporaria', entidadeId: { in: [ids.cliente, ids.gestor, ids.outraSupervisora, ids.admin, ids.supervisora] } } })).toBe(0);
  });

  it('o Fiscal e a Gestora continuam sem nada; o Administrador continua com tudo', async () => {
    for (const q of [quem.FISCAL, quem.GESTOR]) {
      expect((await senha(q, ids.bruno)).status).toBe(403);
      expect((await mudar(q, ids.bruno, { status: 'BLOQUEADO' })).status).toBe(403);
    }
    expect((await usuario(ids.bruno)).status).toBe('ATIVO');
    expect((await senha(quem.ADMIN, ids.cliente)).status).toBe(200);
    expect((await senha(quem.ADMIN, ids.gestor, { modo: 'DIGITAR', senha: 'Outra-Senha-Forte-2026!' })).status).toBe(200);
    expect((await mudar(quem.ADMIN, ids.ana, { nome: 'Ana Maria' })).status).toBe(200);
  });
});
