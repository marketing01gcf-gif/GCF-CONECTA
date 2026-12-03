import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { ClienteHttp, SENHA_PADRAO, criarUsuario, limparBanco, logar } from './helpers';
import { codigoTotp, passoAtual } from '../src/modules/auth/totp';
import { decifrar } from '../src/lib/cripto';
import { criarTokenSenha } from '../src/modules/auth/auth.service';

describe('Autenticação', () => {
  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
  });

  it('cadastro exige senha forte e aceite do termo', async () => {
    const c = new ClienteHttp();
    const fraca = await c.post('/api/auth/cadastro', { nome: 'Maria Cliente', email: 'maria@cliente.test', senha: 'abc', aceiteTermos: true });
    expect(fraca.status).toBe(400);
    const semTermo = await c.post('/api/auth/cadastro', { nome: 'Maria Cliente', email: 'maria@cliente.test', senha: SENHA_PADRAO, aceiteTermos: false });
    expect(semTermo.status).toBe(400);
  });

  it('cadastra, já entra logado e registra o aceite do termo', async () => {
    const c = new ClienteHttp();
    const r = await c.post('/api/auth/cadastro', { nome: 'Maria Cliente', email: 'MARIA@cliente.test', senha: SENHA_PADRAO, aceiteTermos: true });
    expect(r.status).toBe(201);
    const me = await c.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.usuario.email).toBe('maria@cliente.test');
    expect(me.body.usuario.tipo).toBe('EXTERNO');
    const u = await prisma.usuario.findUniqueOrThrow({ where: { email: 'maria@cliente.test' } });
    expect(u.termoAceitoEm).not.toBeNull();
    expect(u.senhaHash.startsWith('$argon2id$')).toBe(true);
    const aceite = await prisma.auditLog.count({ where: { acao: 'termo.aceite', usuarioId: u.id } });
    expect(aceite).toBe(1);
  });

  it('não permite e-mail duplicado', async () => {
    const r = await new ClienteHttp().post('/api/auth/cadastro', { nome: 'Outra Maria', email: 'maria@cliente.test', senha: SENHA_PADRAO, aceiteTermos: true });
    expect(r.status).toBe(409);
  });

  it('rejeita requisições sem token CSRF', async () => {
    const c = new ClienteHttp();
    const r = await c.agente.post('/api/auth/login').send({ email: 'maria@cliente.test', senha: SENHA_PADRAO });
    expect(r.status).toBe(403);
  });

  it('login inválido retorna mensagem genérica e é auditado', async () => {
    const r = await new ClienteHttp().post('/api/auth/login', { email: 'naoexiste@x.test', senha: 'Qualquer123' });
    expect(r.status).toBe(401);
    expect(r.body.erro).toBe('E-mail ou senha inválidos.');
    expect(await prisma.auditLog.count({ where: { acao: 'login.falha', usuarioEmail: 'naoexiste@x.test' } })).toBe(1);
  });

  it('bloqueia temporariamente após tentativas falhas', async () => {
    await criarUsuario({ email: 'bloqueio@cliente.test' });
    const c = new ClienteHttp();
    for (let i = 0; i < 4; i++) {
      const r = await c.post('/api/auth/login', { email: 'bloqueio@cliente.test', senha: 'Errada12345' });
      expect(r.status).toBe(401);
    }
    const quinta = await c.post('/api/auth/login', { email: 'bloqueio@cliente.test', senha: 'Errada12345' });
    expect(quinta.status).toBe(429);
    // Mesmo com a senha correta, continua bloqueado
    const correta = await c.post('/api/auth/login', { email: 'bloqueio@cliente.test', senha: SENHA_PADRAO });
    expect(correta.status).toBe(429);
  });

  it('logout encerra a sessão', async () => {
    const c = await logar('maria@cliente.test');
    expect((await c.get('/api/auth/me')).status).toBe(200);
    await c.post('/api/auth/logout');
    expect((await c.get('/api/auth/me')).status).toBe(401);
  });

  it('troca de senha invalida as outras sessões', async () => {
    const a = await logar('maria@cliente.test');
    const b = await logar('maria@cliente.test');
    const r = await a.post('/api/auth/senha/alterar', { senhaAtual: SENHA_PADRAO, novaSenha: 'NovaSenha4567' });
    expect(r.status).toBe(200);
    expect((await a.get('/api/auth/me')).status).toBe(200);
    expect((await b.get('/api/auth/me')).status).toBe(401);
    await a.post('/api/auth/senha/alterar', { senhaAtual: 'NovaSenha4567', novaSenha: SENHA_PADRAO });
  });

  it('bloqueio do usuário pelo admin derruba a sessão imediatamente', async () => {
    const alvo = await criarUsuario({ email: 'alvo@cliente.test' });
    const sessaoAlvo = await logar('alvo@cliente.test');
    const admin = await logar('admin@gcf.test');
    const r = await admin.patch(`/api/interno/usuarios/${alvo.id}`, { status: 'BLOQUEADO' });
    expect(r.status).toBe(200);
    expect((await sessaoAlvo.get('/api/auth/me')).status).toBe(401);
    const novoLogin = await new ClienteHttp().post('/api/auth/login', { email: 'alvo@cliente.test', senha: SENHA_PADRAO });
    expect(novoLogin.status).toBe(403);
  });

  it('recuperação de senha responde de forma neutra e redefine via token', async () => {
    const c = new ClienteHttp();
    const r1 = await c.post('/api/auth/senha/esqueci', { email: 'maria@cliente.test' });
    const r2 = await c.post('/api/auth/senha/esqueci', { email: 'ninguem@cliente.test' });
    expect(r1.status).toBe(200);
    expect(r1.body.mensagem).toBe(r2.body.mensagem);

    const u = await prisma.usuario.findUniqueOrThrow({ where: { email: 'maria@cliente.test' } });
    const link = await criarTokenSenha(u.id, 'RECUPERACAO', 1);
    const token = new URL(link).searchParams.get('token')!;
    const red = await c.post('/api/auth/senha/redefinir', { token, senha: 'Recuperada789' });
    expect(red.status).toBe(200);
    const reuso = await c.post('/api/auth/senha/redefinir', { token, senha: 'Outra1234567' });
    expect(reuso.status).toBe(422);
    await logar('maria@cliente.test', 'Recuperada789');
  });

  it('cliente não acessa a área interna', async () => {
    const c = await logar('maria@cliente.test', 'Recuperada789');
    expect((await c.get('/api/interno/usuarios')).status).toBe(403);
    expect((await c.get('/api/interno/empresas')).status).toBe(403);
  });

  it('usuário interno não acessa a área do cliente', async () => {
    const admin = await logar('admin@gcf.test');
    expect((await admin.get('/api/cliente/empresas')).status).toBe(403);
  });

  it('MFA (TOTP): ativa, exige o código no login e impede reuso', async () => {
    await criarUsuario({ email: 'fiscal.mfa@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const c = await logar('fiscal.mfa@gcf.test');
    const cfg = await c.post('/api/auth/mfa/configurar');
    expect(cfg.status).toBe(200);
    const segredo: string = cfg.body.segredo;
    const ativar = await c.post('/api/auth/mfa/ativar', { codigo: codigoTotp(segredo, passoAtual()) });
    expect(ativar.status).toBe(200);

    const u = await prisma.usuario.findUniqueOrThrow({ where: { email: 'fiscal.mfa@gcf.test' } });
    expect(u.mfaAtivo).toBe(true);
    expect(decifrar(u.mfaSegredo!)).toBe(segredo);
    expect(u.mfaSegredo).not.toContain(segredo); // gravado cifrado

    const novo = new ClienteHttp();
    const login = await novo.post('/api/auth/login', { email: 'fiscal.mfa@gcf.test', senha: SENHA_PADRAO, contexto: 'EQUIPE' });
    expect(login.body.mfaRequerido).toBe(true);
    expect((await novo.get('/api/interno/empresas')).status).toBe(401);
    const me = await novo.get('/api/auth/me');
    expect(me.body.mfaPendente).toBe(true);

    // O mesmo código já usado na ativação não pode ser reutilizado
    const passoUsado = u.mfaUltimoPasso!;
    const reuso = await novo.post('/api/auth/mfa/verificar', { codigo: codigoTotp(segredo, passoUsado) });
    expect(reuso.status).toBe(400);
    const ok = await novo.post('/api/auth/mfa/verificar', { codigo: codigoTotp(segredo, passoUsado + 1) });
    expect(ok.status).toBe(200);
    expect((await novo.get('/api/interno/empresas')).status).toBe(200);
  });

  it('MFA obrigatório para internos bloqueia quem não configurou', async () => {
    const admin = await logar('admin@gcf.test');
    await admin.put('/api/interno/configuracoes/mfa.obrigatorioInternos', { valor: true });
    await criarUsuario({ email: 'gestor.semmfa@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const g = await logar('gestor.semmfa@gcf.test');
    const r = await g.get('/api/interno/empresas');
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('MFA_CONFIGURACAO_OBRIGATORIA');
    expect((await g.get('/api/auth/me')).body.mfaConfiguracaoObrigatoria).toBe(true);
    await prisma.configuracao.deleteMany({ where: { chave: 'mfa.obrigatorioInternos' } });
  });
});
