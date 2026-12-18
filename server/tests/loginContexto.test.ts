import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { ClienteHttp, SENHA_PADRAO, criarUsuario, limparBanco } from './helpers';
import { criarTokenSenha } from '../src/modules/auth/auth.service';
import { MENSAGEM_CONTEXTO_LOGIN, ROTA_LOGIN, TITULO_LOGIN_EQUIPE, contextoDoTipo, destinoAposLogin, rotaLoginPara } from '../../shared/dominio';

const entrar = (email: string, corpo: Record<string, unknown> = {}, c = new ClienteHttp()) => c.post('/api/auth/login', { email, senha: SENHA_PADRAO, ...corpo });
const usuario = (email: string) => prisma.usuario.findUniqueOrThrow({ where: { email } });

describe('Bloco 8.2 — regras puras do login separado', () => {
  it('tela certa por tipo de usuário e por endereço', () => {
    expect(contextoDoTipo('INTERNO')).toBe('EQUIPE');
    expect(contextoDoTipo('EXTERNO')).toBe('CLIENTE');
    expect(ROTA_LOGIN).toEqual({ CLIENTE: '/login', EQUIPE: '/equipe/login' });
    expect(TITULO_LOGIN_EQUIPE).toBe('GCF Conecta — Equipe GCF');
    expect(rotaLoginPara('/interno')).toBe('/equipe/login');
    expect(rotaLoginPara('/interno/rotinas/abc')).toBe('/equipe/login');
    expect(rotaLoginPara('/interno?competencia=2026-11')).toBe('/equipe/login');
    expect(rotaLoginPara('/internos')).toBe('/login');
    expect(rotaLoginPara('/empresas/abc')).toBe('/login');
    expect(rotaLoginPara('/')).toBe('/login');
  });

  it('destino depois de entrar: só caminhos do próprio site, nunca outra tela de login', () => {
    expect(destinoAposLogin('/interno/visao-geral')).toBe('/interno/visao-geral');
    expect(destinoAposLogin('/empresas/abc?aba=1')).toBe('/empresas/abc?aba=1');
    expect(destinoAposLogin(null)).toBe('/');
    expect(destinoAposLogin('')).toBe('/');
    expect(destinoAposLogin('https://exemplo.com')).toBe('/');
    expect(destinoAposLogin('//exemplo.com')).toBe('/');
    expect(destinoAposLogin('/\\exemplo.com')).toBe('/');
    expect(destinoAposLogin('/login')).toBe('/');
    expect(destinoAposLogin('/equipe/login?voltar=%2Finterno')).toBe('/');
    expect(destinoAposLogin('/loginx')).toBe('/loginx');
  });
});

describe('Bloco 8.2 — login separado: cliente (/login) × equipe (/equipe/login)', () => {
  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    await criarUsuario({ email: 'maria@cliente.test' });
    await criarUsuario({ email: 'mfa@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    await prisma.usuario.update({ where: { email: 'mfa@gcf.test' }, data: { mfaAtivo: true, mfaSegredo: 'segredo-cifrado-de-teste' } });
  });

  it('cada um entra pela sua tela; sem contexto vale a tela do cliente', async () => {
    const cliente = new ClienteHttp();
    expect((await entrar('maria@cliente.test', {}, cliente)).status).toBe(200);
    expect((await cliente.get('/api/auth/me')).status).toBe(200);
    expect((await entrar('maria@cliente.test', { contexto: 'CLIENTE' })).status).toBe(200);

    const equipe = new ClienteHttp();
    const r = await entrar('ana@gcf.test', { contexto: 'EQUIPE' }, equipe);
    expect(r.status).toBe(200);
    expect((await equipe.get('/api/interno/empresas')).status).toBe(200);
    const auditoria = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'login.sucesso', usuarioEmail: 'ana@gcf.test' }, orderBy: { criadoEm: 'desc' } });
    expect(auditoria.depois).toContain('EQUIPE');
  });

  it('tela errada com a senha certa: 403 com a tela certa, sem sessão e sem contar como tentativa falha', async () => {
    await prisma.usuario.update({ where: { email: 'ana@gcf.test' }, data: { tentativasFalhas: 2 } });
    const sessoesAntes = await prisma.sessao.count({ where: { usuario: { email: 'ana@gcf.test' } } });
    const c = new ClienteHttp();
    const r = await entrar('ana@gcf.test', {}, c); // sem contexto = tela do cliente
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ codigo: 'CONTEXTO_INCORRETO', erro: MENSAGEM_CONTEXTO_LOGIN.EQUIPE, detalhes: { contextoCerto: 'EQUIPE', rota: '/equipe/login' } });
    expect((await c.get('/api/auth/me')).status).toBe(401);
    expect(await prisma.sessao.count({ where: { usuario: { email: 'ana@gcf.test' } } })).toBe(sessoesAntes);
    expect((await usuario('ana@gcf.test')).tentativasFalhas).toBe(2);
    expect(await prisma.auditLog.count({ where: { acao: 'login.contexto_incorreto', usuarioEmail: 'ana@gcf.test' } })).toBe(1);

    const cli = await entrar('maria@cliente.test', { contexto: 'EQUIPE' });
    expect(cli.status).toBe(403);
    expect(cli.body).toMatchObject({ codigo: 'CONTEXTO_INCORRETO', erro: MENSAGEM_CONTEXTO_LOGIN.CLIENTE, detalhes: { contextoCerto: 'CLIENTE', rota: '/login' } });

    // Repetir muitas vezes não bloqueia a conta
    for (let i = 0; i < 6; i++) expect((await entrar('maria@cliente.test', { contexto: 'EQUIPE' })).status).toBe(403);
    const maria = await usuario('maria@cliente.test');
    expect(maria.bloqueadoAte).toBeNull();
    expect(maria.tentativasFalhas).toBe(0);
    expect((await entrar('maria@cliente.test')).status).toBe(200);
  });

  it('senha errada na tela errada: mensagem genérica (não revela a tela) e conta como tentativa falha', async () => {
    await prisma.usuario.update({ where: { email: 'ana@gcf.test' }, data: { tentativasFalhas: 0 } });
    const r = await new ClienteHttp().post('/api/auth/login', { email: 'ana@gcf.test', senha: 'SenhaErrada123', contexto: 'CLIENTE' });
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ codigo: 'LOGIN_INVALIDO', erro: 'E-mail ou senha inválidos.' });
    expect(JSON.stringify(r.body)).not.toMatch(/equipe/i);
    expect((await usuario('ana@gcf.test')).tentativasFalhas).toBe(1);
    // A tela certa zera as tentativas, como antes
    expect((await entrar('ana@gcf.test', { contexto: 'EQUIPE' })).status).toBe(200);
    expect((await usuario('ana@gcf.test')).tentativasFalhas).toBe(0);
  });

  it('a tela é conferida antes do MFA: na tela errada nem chega a pedir o código', async () => {
    const errada = new ClienteHttp();
    const r = await entrar('mfa@gcf.test', { contexto: 'CLIENTE' }, errada);
    expect(r.status).toBe(403);
    expect(r.body.mfaRequerido).toBeUndefined();
    expect((await errada.get('/api/auth/me')).status).toBe(401);

    const certa = new ClienteHttp();
    const ok = await entrar('mfa@gcf.test', { contexto: 'EQUIPE' }, certa);
    expect(ok.status).toBe(200);
    expect(ok.body.mfaRequerido).toBe(true);
    expect((await certa.get('/api/auth/me')).body.mfaPendente).toBe(true);
  });

  it('contexto inválido é recusado; usuário inexistente continua com a mensagem genérica', async () => {
    expect((await entrar('ana@gcf.test', { contexto: 'ADMIN' })).status).toBe(400);
    const r = await new ClienteHttp().post('/api/auth/login', { email: 'ninguem@gcf.test', senha: SENHA_PADRAO, contexto: 'EQUIPE' });
    expect(r.status).toBe(401);
    expect(r.body.codigo).toBe('LOGIN_INVALIDO');
  });

  it('redefinir a senha devolve a tela de login certa', async () => {
    const c = new ClienteHttp();
    const tokenDe = async (email: string) => new URL(await criarTokenSenha((await usuario(email)).id, 'RECUPERACAO', 1)).searchParams.get('token')!;
    const equipe = await c.post('/api/auth/senha/redefinir', { token: await tokenDe('ana@gcf.test'), senha: 'NovaSenhaEquipe789' });
    expect(equipe.status).toBe(200);
    expect(equipe.body.rotaLogin).toBe('/equipe/login');
    const cliente = await c.post('/api/auth/senha/redefinir', { token: await tokenDe('maria@cliente.test'), senha: 'NovaSenhaCliente789' });
    expect(cliente.body.rotaLogin).toBe('/login');
  });
});
