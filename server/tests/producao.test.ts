import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { prisma } from '../src/lib/prisma';
import { criarMiddlewareIpReal, ehIpDoCloudflare, resolverIpCliente } from '../src/lib/ipCliente';
import { arquivoDoBanco, pastasDaAplicacao, problemasPastasDeDados } from '../src/lib/pastasDados';
import { formatarRelatorio, verificarConfiguracao } from '../src/modules/sistema/verificacaoProducao';
import { ClienteHttp, criarUsuario, limparBanco, obterApp } from './helpers';

/**
 * Preparação da hospedagem (Hostinger + Cloudflare): IP real atrás do Cloudflare (D214), dados fora da pasta
 * da aplicação (D215) e a conferência "npm run verificar-producao" (D216). Só dados sintéticos.
 */

const CF_V4 = '173.245.48.10'; // dentro de 173.245.48.0/20 (Cloudflare)
const CF_V6 = '2606:4700::6810:84e5'; // dentro de 2606:4700::/32 (Cloudflare)
const FORA = '203.0.113.50'; // faixa de documentação: não é do Cloudflare
const VISITANTE = '198.51.100.23';
const RAIZ = path.resolve(__dirname, '..', '..');

describe('D214 — IP real atrás do Cloudflare', () => {
  it('reconhece só as faixas oficiais do Cloudflare (IPv4, IPv6 e IPv4 dentro de IPv6)', () => {
    expect(ehIpDoCloudflare(CF_V4)).toBe(true);
    expect(ehIpDoCloudflare(`::ffff:${CF_V4}`)).toBe(true);
    expect(ehIpDoCloudflare(CF_V6)).toBe(true);
    expect(ehIpDoCloudflare('104.16.0.1')).toBe(true);
    for (const ip of [FORA, '127.0.0.1', '::1', '10.0.0.1', '2001:db8::1', 'lixo', '', undefined]) expect(ehIpDoCloudflare(ip), String(ip)).toBe(false);
  });

  it('sem a chave, o cabeçalho é ignorado; com a chave, só vale vindo do Cloudflare e com IP válido', () => {
    expect(resolverIpCliente(CF_V4, VISITANTE, false)).toBe(CF_V4);
    expect(resolverIpCliente(CF_V4, VISITANTE, true)).toBe(VISITANTE);
    expect(resolverIpCliente(CF_V6, '2001:db8::7', true)).toBe('2001:db8::7');
    expect(resolverIpCliente(FORA, VISITANTE, true)).toBe(FORA); // forjado: não veio do Cloudflare
    expect(resolverIpCliente(CF_V4, 'nao-e-ip', true)).toBe(CF_V4);
    expect(resolverIpCliente(CF_V4, undefined, true)).toBe(CF_V4);
    expect(resolverIpCliente(CF_V4, [VISITANTE, FORA], true)).toBe(VISITANTE);
  });

  describe('no Express (proxy da hospedagem na frente: TRUST_PROXY=1)', () => {
    let ativo = false;
    const app = express();
    app.set('trust proxy', 1);
    app.use(criarMiddlewareIpReal(() => ativo));
    app.use(rateLimit({ windowMs: 60_000, limit: 2, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: (req) => ipKeyGenerator(req.ip ?? '0.0.0.0') }));
    app.get('/ip', (req, res) => res.json({ ip: req.ip }));
    // O proxy da hospedagem acrescenta em X-Forwarded-For quem se conectou a ele (o servidor do Cloudflare ou um atacante direto)
    const pedido = (quemConectou: string, cf?: string) => {
      const r = request(app).get('/ip').set('X-Forwarded-For', quemConectou);
      return cf ? r.set('CF-Connecting-IP', cf) : r;
    };

    it('chave desligada: o IP é o do servidor do Cloudflare (o cabeçalho é ignorado)', async () => {
      ativo = false;
      expect((await pedido(CF_V4, VISITANTE)).body.ip).toBe(CF_V4);
    });

    it('chave ligada: o IP do visitante vem do CF-Connecting-IP', async () => {
      ativo = true;
      expect((await pedido(CF_V4, '198.51.100.1')).body.ip).toBe('198.51.100.1');
      expect((await pedido(CF_V6, '198.51.100.2')).body.ip).toBe('198.51.100.2');
    });

    it('cabeçalho forjado por quem NÃO é o Cloudflare é ignorado — e o rate limit continua pegando o atacante', async () => {
      ativo = true;
      const status: number[] = [];
      const ips: string[] = [];
      for (let i = 1; i <= 4; i++) {
        const r = await pedido('203.0.113.77', `198.51.100.${100 + i}`); // troca o "IP" a cada pedido
        status.push(r.status);
        if (r.status === 200) ips.push(r.body.ip);
      }
      expect(ips).toEqual(['203.0.113.77', '203.0.113.77']);
      expect(status).toEqual([200, 200, 429, 429]);
    });

    it('visitantes diferentes atrás do Cloudflare têm limites separados', async () => {
      ativo = true;
      for (let i = 1; i <= 4; i++) expect((await pedido(CF_V4, `198.51.100.${200 + i}`)).status).toBe(200);
    });
  });

  describe('no portal: sessão, auditoria e limite de login usam o IP real', () => {
    beforeAll(async () => {
      await limparBanco();
      await criarUsuario({ email: 'cf.equipe@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
      // Como na hospedagem: um proxy (Nginx/Hostinger) na frente do Node
      obterApp().set('trust proxy', 1);
    });
    afterAll(() => {
      env.ATRAS_DO_CLOUDFLARE = false;
      env.RATE_LIMIT_DESATIVADO = true;
      obterApp().set('trust proxy', env.TRUST_PROXY);
    });

    const login = (xff: string, cf: string | undefined, email: string, senha: string) => {
      const c = new ClienteHttp();
      return c.garantirCsrf().then((t) => {
        let r = c.agente.post('/api/auth/login').set('X-CSRF-Token', t).set('X-Forwarded-For', xff);
        if (cf) r = r.set('CF-Connecting-IP', cf);
        return r.send({ email, senha, contexto: 'EQUIPE' });
      });
    };

    it('com a chave ligada, a sessão e a auditoria gravam o IP do visitante; forjado de fora do Cloudflare, não', async () => {
      env.ATRAS_DO_CLOUDFLARE = true;
      expect((await login(CF_V4, VISITANTE, 'cf.equipe@gcf.test', 'SenhaForte123')).status).toBe(200);
      const sessao = await prisma.sessao.findFirstOrThrow({ where: { usuario: { email: 'cf.equipe@gcf.test' } }, orderBy: { criadaEm: 'desc' } });
      expect(sessao.ip).toBe(VISITANTE);

      expect((await login(FORA, '198.51.100.99', 'naoexiste.cf@gcf.test', 'Errada12345')).status).toBe(401);
      const falha = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'login.falha', usuarioEmail: 'naoexiste.cf@gcf.test' } });
      expect(falha.ip).toBe(FORA);

      env.ATRAS_DO_CLOUDFLARE = false;
      expect((await login(CF_V4, VISITANTE, 'cf.equipe@gcf.test', 'SenhaForte123')).status).toBe(200);
      const semChave = await prisma.sessao.findFirstOrThrow({ where: { usuario: { email: 'cf.equipe@gcf.test' } }, orderBy: { criadaEm: 'desc' } });
      expect(semChave.ip).toBe(CF_V4);
    });

    it('limite de login: trocar o CF-Connecting-IP sem vir do Cloudflare não escapa do bloqueio', async () => {
      env.ATRAS_DO_CLOUDFLARE = true;
      env.RATE_LIMIT_DESATIVADO = false;
      const status: number[] = [];
      for (let i = 0; i < 12; i++) status.push((await login('203.0.113.88', `198.51.100.${i + 1}`, 'alvo.cf@gcf.test', 'Errada12345')).status);
      expect(status.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(status.slice(10)).toEqual([429, 429]);
      // Já pelo Cloudflare, cada visitante real tem o seu próprio limite
      expect((await login(CF_V4, '198.51.100.250', 'alvo.cf@gcf.test', 'Errada12345')).status).toBe(401);
    });
  });
});

describe('D215 — banco, arquivos e backups fora da pasta da aplicação', () => {
  const app = [path.resolve(RAIZ)];
  const fora = path.join(os.tmpdir(), 'gcf-conecta-dados-teste');

  it('aceita caminhos absolutos fora da aplicação e ignora banco que não é arquivo', () => {
    expect(problemasPastasDeDados({ DATABASE_URL: `file:${path.join(fora, 'portal.db')}`, STORAGE_DIR: path.join(fora, 'arquivos'), BACKUP_DIR: path.join(fora, 'backups') }, app)).toEqual([]);
    expect(problemasPastasDeDados({ DATABASE_URL: 'postgresql://u:p@host:5432/portal', STORAGE_DIR: path.join(fora, 'a'), BACKUP_DIR: path.join(fora, 'b') }, app)).toEqual([]);
    expect(arquivoDoBanco('file:///home/u/dados/portal.db')).toBe('/home/u/dados/portal.db');
    expect(arquivoDoBanco('"file:/home/u/dados/portal.db?connection_limit=1"')).toBe('/home/u/dados/portal.db');
  });

  it('recusa caminho relativo e caminho dentro da pasta da aplicação', () => {
    const p = problemasPastasDeDados({ DATABASE_URL: 'file:./dev.db', STORAGE_DIR: path.join(RAIZ, 'storage'), BACKUP_DIR: '' }, app);
    expect(p.map((x) => x.variavel)).toEqual(['DATABASE_URL', 'STORAGE_DIR', 'BACKUP_DIR']);
    expect(p[0].mensagem).toContain('caminho relativo');
    expect(p[1].mensagem).toContain('dentro da pasta da aplicação');
    expect(p[2].mensagem).toContain('não está definida');
  });

  it('a pasta da aplicação é a do package.json do script em execução', () => {
    expect(pastasDaAplicacao(path.join(RAIZ, 'dist', 'server', 'index.js'), os.tmpdir())).toContain(RAIZ);
  });

  // O servidor de verdade, em produção, se recusa a iniciar
  const iniciarEmProducao = (extra: Record<string, string>) => {
    const variaveis = { ...process.env, NODE_ENV: 'production', PORT: '0', JOBS_ATIVOS: 'false', CHAVE_CRIPTOGRAFIA: crypto.randomBytes(32).toString('base64'), ...extra };
    return spawnSync(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], { cwd: RAIZ, env: variaveis, encoding: 'utf8', timeout: 60_000 });
  };

  it('em produção, com caminhos relativos, o servidor NÃO inicia e explica em português', () => {
    const r = iniciarEmProducao({ DATABASE_URL: 'file:./producao-teste.db', STORAGE_DIR: './storage', BACKUP_DIR: './backups' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('O servidor NÃO foi iniciado');
    expect(r.stderr).toContain('DATABASE_URL usa um caminho relativo');
    expect(r.stderr).toContain('STORAGE_DIR usa um caminho relativo');
    expect(r.stdout).not.toContain('Servidor ouvindo');
    expect(fs.existsSync(path.join(RAIZ, 'prisma', 'producao-teste.db'))).toBe(false);
  });

  it('em produção, com as pastas dentro da aplicação, o servidor NÃO inicia', () => {
    const r = iniciarEmProducao({ DATABASE_URL: `file:${path.join(RAIZ, 'prisma', 'producao-teste.db')}`, STORAGE_DIR: path.join(RAIZ, 'dados'), BACKUP_DIR: path.join(fora, 'backups') });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('fica dentro da pasta da aplicação');
    expect(r.stderr).toContain('npm run verificar-producao');
    expect(r.stderr).not.toContain('BACKUP_DIR');
  });
});

describe('D216 — npm run verificar-producao', () => {
  let base: string;
  const CHAVE = crypto.randomBytes(32).toString('base64');
  const SEGREDOS = { SMTP_PASS: 'senha-smtp-sintetica-123', ADMIN_SENHA_INICIAL: 'Inicial@Sintetica9', EMAIL_TESTE: 'caixa.teste@exemplo.test', SMTP_USER: 'usuario.smtp@exemplo.test' };

  beforeAll(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'gcf-verificar-'));
    for (const p of ['banco', 'arquivos', 'backups']) fs.mkdirSync(path.join(base, p));
  });
  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  const boa = () => ({
    NODE_ENV: 'production',
    APP_URL: 'https://conecta.grupoconceitofiscal.app.br',
    COOKIE_SECURE: 'true',
    TRUST_PROXY: '1',
    CHAVE_CRIPTOGRAFIA: CHAVE,
    DATABASE_URL: `file:${path.join(base, 'banco', 'portal.db')}`,
    STORAGE_DIR: path.join(base, 'arquivos'),
    BACKUP_DIR: path.join(base, 'backups'),
    ENVIO_EMAILS: 'desligado',
    ATRAS_DO_CLOUDFLARE: 'true',
    JOBS_ATIVOS: 'true',
    BACKUP_AUTOMATICO: 'true',
    SMTP_HOST: 'smtp.exemplo.test',
    ...SEGREDOS,
  });

  it('configuração certa: nenhum PROBLEMA, escrita testada, disco medido e nenhum segredo no texto', async () => {
    const itens = await verificarConfiguracao(boa(), { aplicacao: [RAIZ] });
    const problemas = itens.filter((i) => i.situacao === 'PROBLEMA');
    expect(problemas, JSON.stringify(problemas)).toEqual([]);
    for (const nome of ['NODE_ENV', 'APP_URL', 'COOKIE_SECURE', 'CHAVE_CRIPTOGRAFIA', 'DATABASE_URL', 'STORAGE_DIR', 'BACKUP_DIR', 'ENVIO_EMAILS', 'ATRAS_DO_CLOUDFLARE', 'JOBS_ATIVOS', 'BACKUP_AUTOMATICO', 'Espaço em disco']) {
      expect(itens.find((i) => i.item === nome)?.situacao, nome).toBe('OK');
    }
    expect(itens.filter((i) => i.item.startsWith('Escrita:')).every((i) => i.situacao === 'OK')).toBe(true);
    const texto = formatarRelatorio(itens);
    for (const s of [CHAVE, ...Object.values(SEGREDOS)]) expect(texto).not.toContain(s);
    expect(texto).toContain('ADMIN_SENHA_INICIAL'); // avisa para apagar, sem mostrar o valor
  });

  it('configuração errada: aponta cada problema, sem mostrar segredos', async () => {
    const itens = await verificarConfiguracao(
      {
        ...boa(),
        NODE_ENV: 'development',
        APP_URL: 'http://conecta.grupoconceitofiscal.app.br',
        COOKIE_SECURE: 'false',
        CHAVE_CRIPTOGRAFIA: 'senha-fraca',
        DATABASE_URL: 'file:./dev.db',
        STORAGE_DIR: path.join(RAIZ, 'storage'),
        ENVIO_EMAILS: 'ligado',
        SMTP_HOST: '',
        ATRAS_DO_CLOUDFLARE: 'false',
        BACKUP_AUTOMATICO: 'false',
      },
      { aplicacao: [RAIZ] },
    );
    const situacao = (nome: string) => itens.find((i) => i.item === nome)?.situacao;
    for (const nome of ['NODE_ENV', 'APP_URL', 'COOKIE_SECURE', 'CHAVE_CRIPTOGRAFIA', 'DATABASE_URL', 'STORAGE_DIR', 'ATRAS_DO_CLOUDFLARE', 'SMTP_HOST']) expect(situacao(nome), nome).toBe('PROBLEMA');
    expect(situacao('ENVIO_EMAILS')).toBe('AVISO');
    expect(situacao('BACKUP_AUTOMATICO')).toBe('AVISO');
    expect(formatarRelatorio(itens)).not.toContain('senha-fraca');
  });

  it('domínio diferente, chave dos testes, backup dentro dos arquivos e valores PENDENTE são problemas', async () => {
    const itens = await verificarConfiguracao(
      {
        ...boa(),
        APP_URL: 'https://outro.grupoconceitofiscal.app.br',
        CHAVE_CRIPTOGRAFIA: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
        BACKUP_DIR: path.join(base, 'arquivos', 'backups'),
        SMTP_FROM: 'PENDENTE',
      },
      { aplicacao: [RAIZ] },
    );
    const problemas = itens.filter((i) => i.situacao === 'PROBLEMA');
    expect(problemas.map((p) => p.item).sort()).toEqual(['APP_URL', 'BACKUP_DIR', 'CHAVE_CRIPTOGRAFIA', 'Valores PENDENTE']);
    expect(problemas.find((p) => p.item === 'Valores PENDENTE')!.detalhe).toContain('SMTP_FROM');
  });

  it('linha de comando: lê o .env informado e sai com código 1 quando há problema', () => {
    const arquivo = path.join(base, '.env.teste');
    fs.writeFileSync(arquivo, Object.entries({ ...boa(), ATRAS_DO_CLOUDFLARE: 'false' }).map(([k, v]) => `${k}="${v}"`).join('\n'));
    const ambiente = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(NODE_ENV|DATABASE_URL|STORAGE_DIR|BACKUP_DIR|CHAVE_CRIPTOGRAFIA|APP_URL|COOKIE_SECURE|ENVIO_EMAILS|EMAIL_|SMTP_|JOBS_ATIVOS|BACKUP_|ATRAS_|TRUST_PROXY|ADMIN_)/.test(k)));
    const r = spawnSync(process.execPath, ['--import', 'tsx', 'server/src/cli/verificarProducao.ts', '--arquivo', arquivo], { cwd: RAIZ, env: ambiente, encoding: 'utf8', timeout: 60_000 });
    expect(r.status, r.stderr).toBe(1);
    expect(r.stdout).toContain('[PROBLEMA] ATRAS_DO_CLOUDFLARE');
    expect(r.stdout).toContain('[OK]       NODE_ENV');
    expect(r.stdout).not.toContain(CHAVE);
    expect(r.stdout).not.toContain(SEGREDOS.SMTP_PASS);
  });
});
