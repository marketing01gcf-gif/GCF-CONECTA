import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { cifrar } from '../src/lib/cripto';
import { codigoTotp, gerarSegredoTotp, passoAtual } from '../src/modules/auth/totp';
import { criarTokenSenha } from '../src/modules/auth/auth.service';
import { problemasSenha } from '../../shared/dominio';
import { ClienteHttp, SENHA_PADRAO, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/** Item 2 — "Redefinir senha" (senha temporária) por Gestor e Administrador. Só dados sintéticos. */
describe('Redefinir senha (senha temporária)', () => {
  const ids: Record<string, string> = {};
  let admin: ClienteHttp;
  let gestor: ClienteHttp;

  const rota = (id: string) => `/api/interno/usuarios/${id}/senha-temporaria`;

  beforeAll(async () => {
    await limparBanco();
    for (const [chave, dados] of Object.entries({
      admin: { email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' },
      admin2: { email: 'admin2@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' },
      gestor: { email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' },
      gestor2: { email: 'gestor2@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' },
      fiscal: { email: 'fiscal@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' },
      fiscalAlvo: { email: 'fiscal.alvo@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' },
      cliente: { email: 'cliente@cliente.test', tipo: 'EXTERNO' },
      clienteMfa: { email: 'cliente.mfa@cliente.test', tipo: 'EXTERNO' },
    } as const)) {
      ids[chave] = (await criarUsuario(dados)).id;
    }
    const empresa = await criarEmpresa({ razaoSocial: 'Empresa Sintética Senha Ltda' });
    await vincular(ids.cliente, empresa);
    await vincular(ids.clienteMfa, empresa);
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
  });

  it('Administrador gera senha temporária para o Fiscal: sessões encerradas e troca obrigatória no próximo login', async () => {
    const sessaoAntiga = await logar('fiscal.alvo@gcf.test');
    expect((await sessaoAntiga.get('/api/interno/empresas')).status).toBe(200);
    // Um link de senha pendente também deixa de valer
    const link = await criarTokenSenha(ids.fiscalAlvo, 'RECUPERACAO', 1);

    const r = await admin.post(rota(ids.fiscalAlvo), { modo: 'GERAR' });
    expect(r.status).toBe(200);
    const senha: string = r.body.senhaTemporaria;
    expect(typeof senha).toBe('string');
    expect(problemasSenha(senha)).toEqual([]);
    expect(r.body.modo).toBe('GERADA');
    expect(r.body.sessoesEncerradas).toBeGreaterThanOrEqual(1);

    // Sessões do alvo encerradas na hora
    expect((await sessaoAntiga.get('/api/auth/me')).status).toBe(401);
    expect(await prisma.sessao.count({ where: { usuarioId: ids.fiscalAlvo } })).toBe(0);
    const u = await prisma.usuario.findUniqueOrThrow({ where: { id: ids.fiscalAlvo } });
    expect(u.trocarSenhaObrigatoria).toBe(true);
    expect(u.senhaHash).not.toContain(senha);
    // A senha antiga e o link antigo não valem mais
    expect((await new ClienteHttp().post('/api/auth/login', { email: 'fiscal.alvo@gcf.test', senha: SENHA_PADRAO, contexto: 'EQUIPE' })).status).toBe(401);
    const token = new URL(link).searchParams.get('token')!;
    expect((await new ClienteHttp().post('/api/auth/senha/redefinir', { token, senha: 'OutraSenha12345' })).status).toBe(422);

    // Entra com a temporária: só a troca de senha fica liberada
    const c = await logar('fiscal.alvo@gcf.test', senha);
    const me = await c.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.trocaSenhaObrigatoria).toBe(true);
    const bloqueada = await c.get('/api/interno/empresas');
    expect(bloqueada.status).toBe(422);
    expect(bloqueada.body.codigo).toBe('TROCA_SENHA_OBRIGATORIA');
    expect((await c.get('/api/notificacoes')).body.codigo).toBe('TROCA_SENHA_OBRIGATORIA');

    // A nova senha tem de ser diferente da temporária
    expect((await c.post('/api/auth/senha/alterar', { senhaAtual: senha, novaSenha: senha })).status).toBe(400);
    const troca = await c.post('/api/auth/senha/alterar', { senhaAtual: senha, novaSenha: 'NovaSenhaFiscal2026' });
    expect(troca.status).toBe(200);
    const depois = await c.get('/api/auth/me');
    expect(depois.body.trocaSenhaObrigatoria).toBe(false);
    expect((await c.get('/api/interno/empresas')).status).toBe(200);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: ids.fiscalAlvo } })).trocarSenhaObrigatoria).toBe(false);
  });

  it('senha digitada fraca é recusada com mensagem clara; a forte é aceita e não volta na resposta', async () => {
    const fraca = await admin.post(rota(ids.cliente), { modo: 'DIGITAR', senha: 'abc12' });
    expect(fraca.status).toBe(400);
    expect(fraca.body.erro).toMatch(/^A senha deve/);
    const comEmail = await admin.post(rota(ids.cliente), { modo: 'DIGITAR', senha: 'Cliente2026xyz' });
    expect(comEmail.status).toBe(400);
    expect(comEmail.body.erro).toContain('não conter seu e-mail');
    expect((await admin.post(rota(ids.cliente), { modo: 'OUTRO' })).status).toBe(400);
    // Nada mudou com as tentativas recusadas
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: ids.cliente } })).trocarSenhaObrigatoria).toBe(false);

    const ok = await admin.post(rota(ids.cliente), { modo: 'DIGITAR', senha: 'DigitadaForte2026' });
    expect(ok.status).toBe(200);
    expect(ok.body.modo).toBe('DIGITADA');
    expect(ok.body.senhaTemporaria).toBeUndefined();
    const c = await logar('cliente@cliente.test', 'DigitadaForte2026');
    expect((await c.get('/api/auth/me')).body.trocaSenhaObrigatoria).toBe(true);
    expect((await c.get('/api/cliente/empresas')).body.codigo).toBe('TROCA_SENHA_OBRIGATORIA');
    // O link de senha (por token) também encerra a troca obrigatória
    const link = await criarTokenSenha(ids.cliente, 'RECUPERACAO', 1);
    const token = new URL(link).searchParams.get('token')!;
    expect((await new ClienteHttp().post('/api/auth/senha/redefinir', { token, senha: SENHA_PADRAO })).status).toBe(200);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: ids.cliente } })).trocarSenhaObrigatoria).toBe(false);
  });

  it('Gestor redefine a senha de Fiscal e de cliente', async () => {
    const fiscal = await gestor.post(rota(ids.fiscal), { modo: 'GERAR' });
    expect(fiscal.status).toBe(200);
    expect(fiscal.body.senhaTemporaria).toBeTruthy();
    const cliente = await gestor.post(rota(ids.cliente), { modo: 'GERAR' });
    expect(cliente.status).toBe(200);
    expect(cliente.body.senhaTemporaria).toBeTruthy();
  });

  it('Gestor não redefine a senha de Administrador nem de outro Gestor (403)', async () => {
    const hashAntes = (await prisma.usuario.findUniqueOrThrow({ where: { id: ids.admin2 } })).senhaHash;
    expect((await gestor.post(rota(ids.admin2), { modo: 'GERAR' })).status).toBe(403);
    expect((await gestor.post(rota(ids.gestor2), { modo: 'DIGITAR', senha: 'SenhaDoGestor2026' })).status).toBe(403);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: ids.admin2 } })).senhaHash).toBe(hashAntes);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: ids.gestor2 } })).trocarSenhaObrigatoria).toBe(false);
  });

  it('Administrador redefine a senha de outro Administrador e de Gestor', async () => {
    expect((await admin.post(rota(ids.admin2), { modo: 'GERAR' })).status).toBe(200);
    expect((await admin.post(rota(ids.gestor2), { modo: 'GERAR' })).status).toBe(200);
  });

  it('ninguém redefine a própria senha por aqui (usa "Meu perfil")', async () => {
    const proprioAdmin = await admin.post(rota(ids.admin), { modo: 'GERAR' });
    expect(proprioAdmin.status).toBe(422);
    expect(proprioAdmin.body.erro).toContain('Meu perfil');
    expect((await gestor.post(rota(ids.gestor), { modo: 'GERAR' })).status).toBe(422);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: ids.admin } })).trocarSenhaObrigatoria).toBe(false);
  });

  it('usuário inexistente → 404', async () => {
    expect((await admin.post(rota('nao-existe'), { modo: 'GERAR' })).status).toBe(404);
  });

  it('Fiscal recebe 403 (redefinir senha, Usuários e Acessos de clientes); Gestor vê Usuários e Acessos de clientes', async () => {
    const fiscal = await logar('fiscal.alvo@gcf.test', 'NovaSenhaFiscal2026');
    expect((await fiscal.post(rota(ids.cliente), { modo: 'GERAR' })).status).toBe(403);
    expect((await fiscal.get('/api/interno/vinculos')).status).toBe(403);
    expect((await fiscal.get('/api/interno/usuarios')).status).toBe(403);
    expect((await gestor.get('/api/interno/vinculos')).status).toBe(200);
    expect((await gestor.get('/api/interno/usuarios')).status).toBe(200);
    // O link de senha continua só do Administrador
    expect((await gestor.post(`/api/interno/usuarios/${ids.cliente}/redefinir-senha`)).status).toBe(403);
    // Cliente também não
    await criarUsuario({ email: 'outro.cliente@cliente.test' });
    const c = await logar('outro.cliente@cliente.test');
    expect((await c.post(rota(ids.clienteMfa), { modo: 'GERAR' })).status).toBe(403);
  });

  it('auditoria registra quem, de quem e quando — nunca a senha', async () => {
    const gerada = await gestor.post(rota(ids.cliente), { modo: 'GERAR' });
    const senhaGerada: string = gerada.body.senhaTemporaria;
    const senhaDigitada = 'AuditoriaDigitada2026';
    expect((await admin.post(rota(ids.fiscal), { modo: 'DIGITAR', senha: senhaDigitada })).status).toBe(200);

    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'usuario.senha_temporaria', entidadeId: ids.cliente }, orderBy: { criadoEm: 'desc' } });
    expect(log.usuarioId).toBe(ids.gestor);
    expect(log.usuarioEmail).toBe('gestor@gcf.test');
    expect(log.criadoEm).toBeInstanceOf(Date);
    const depois = JSON.parse(log.depois!);
    expect(depois.alvo).toMatchObject({ id: ids.cliente, email: 'cliente@cliente.test', tipo: 'EXTERNO' });
    expect(depois.modo).toBe('GERADA');
    expect(depois.trocaObrigatoria).toBe(true);
    expect(typeof depois.sessoesEncerradas).toBe('number');
    const logDigitada = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'usuario.senha_temporaria', entidadeId: ids.fiscal, usuarioId: ids.admin }, orderBy: { criadoEm: 'desc' } });
    expect(JSON.parse(logDigitada.depois!).modo).toBe('DIGITADA');

    // Nenhuma senha (gerada ou digitada) em nenhum registro de auditoria
    const todos = JSON.stringify(await prisma.auditLog.findMany());
    expect(todos).not.toContain(senhaGerada);
    expect(todos).not.toContain(senhaDigitada);
    expect(todos).not.toContain('DigitadaForte2026');
    expect(todos).not.toContain('SenhaDoGestor2026');
  });

  it('MFA do alvo continua valendo: primeiro o código, depois a troca de senha', async () => {
    const segredo = gerarSegredoTotp();
    await prisma.usuario.update({ where: { id: ids.clienteMfa }, data: { mfaAtivo: true, mfaSegredo: cifrar(segredo), mfaConfirmadoEm: new Date() } });
    const antes = await prisma.usuario.findUniqueOrThrow({ where: { id: ids.clienteMfa } });

    const r = await gestor.post(rota(ids.clienteMfa), { modo: 'GERAR' });
    expect(r.status).toBe(200);
    const senha: string = r.body.senhaTemporaria;
    const u = await prisma.usuario.findUniqueOrThrow({ where: { id: ids.clienteMfa } });
    expect(u.mfaAtivo).toBe(true);
    expect(u.mfaSegredo).toBe(antes.mfaSegredo);

    const c = new ClienteHttp();
    const login = await c.post('/api/auth/login', { email: 'cliente.mfa@cliente.test', senha, contexto: 'CLIENTE' });
    expect(login.body.mfaRequerido).toBe(true);
    const me = await c.get('/api/auth/me');
    expect(me.body.mfaPendente).toBe(true);
    expect(me.body.trocaSenhaObrigatoria).toBe(true);
    // Sem o código, nem a troca de senha
    const semCodigo = await c.post('/api/auth/senha/alterar', { senhaAtual: senha, novaSenha: 'ClienteMfaNova2026' });
    expect(semCodigo.status).toBe(401);
    expect(semCodigo.body.codigo).toBe('MFA_REQUERIDO');

    expect((await c.post('/api/auth/mfa/verificar', { codigo: codigoTotp(segredo, passoAtual()) })).status).toBe(200);
    expect((await c.get('/api/cliente/empresas')).body.codigo).toBe('TROCA_SENHA_OBRIGATORIA');
    expect((await c.post('/api/auth/senha/alterar', { senhaAtual: senha, novaSenha: 'ClienteMfaNova2026' })).status).toBe(200);
    const final = await c.get('/api/auth/me');
    expect(final.body.mfaPendente).toBe(false);
    expect(final.body.trocaSenhaObrigatoria).toBe(false);
    expect((await c.get('/api/cliente/empresas')).status).toBe(200);
  });

  it('zera o bloqueio temporário por tentativas falhas do alvo', async () => {
    await prisma.usuario.update({ where: { id: ids.cliente }, data: { bloqueadoAte: new Date(Date.now() + 3600_000), tentativasFalhas: 3 } });
    const r = await admin.post(rota(ids.cliente), { modo: 'GERAR' });
    const u = await prisma.usuario.findUniqueOrThrow({ where: { id: ids.cliente } });
    expect(u.bloqueadoAte).toBeNull();
    expect(u.tentativasFalhas).toBe(0);
    await logar('cliente@cliente.test', r.body.senhaTemporaria);
  });
});
