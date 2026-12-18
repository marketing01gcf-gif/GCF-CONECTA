import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const enviados = vi.hoisted(() => [] as { to: string; subject: string; headers?: Record<string, string> }[]);
vi.mock('nodemailer', () => ({
  default: {
    createTransport: () => ({
      sendMail: async (m: { to: string; subject: string; headers?: Record<string, string> }) => {
        enviados.push(m);
        return { messageId: 'teste' };
      },
    }),
  },
}));

import { env } from '../src/config/env';
import { prisma } from '../src/lib/prisma';
import { canalEmail, destinoDoEmail, enviarEmailDireto, estadoEnvioEmails } from '../src/modules/notificacoes/canais';
import { notificar } from '../src/modules/notificacoes/notificacoes.service';
import { fazerBackup, listarBackups, restaurarBackup, ultimoBackup } from '../src/modules/sistema/backup.service';
import { errosRecentes, limparRota } from '../src/modules/sistema/erros.service';
import { tratadorErros } from '../src/middleware/erros';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/** Bloco 9 — chave ENVIO_EMAILS, página /saude, registro de erros e backup com restauração conferida (dados sintéticos). */

const original = { modo: env.modoEnvioEmails, smtp: env.SMTP_HOST, teste: env.EMAIL_TESTE, envio: env.ENVIO_EMAILS };
function modo(m: 'desligado' | 'teste' | 'ligado', extra: { smtp?: string; emailTeste?: string } = {}) {
  env.modoEnvioEmails = m;
  env.ENVIO_EMAILS = m;
  env.SMTP_HOST = 'smtp' in extra ? extra.smtp : 'smtp.teste.local';
  env.EMAIL_TESTE = 'emailTeste' in extra ? extra.emailTeste : 'caixa-de-teste@gcf.test';
  enviados.length = 0;
}
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Bloco 9 — chave ENVIO_EMAILS', () => {
  afterAll(() => {
    env.modoEnvioEmails = original.modo;
    env.SMTP_HOST = original.smtp;
    env.EMAIL_TESTE = original.teste;
    env.ENVIO_EMAILS = original.envio;
  });

  it('desligado (padrão): nenhum e-mail sai', async () => {
    modo('desligado');
    expect(canalEmail.ativo()).toBe(false);
    expect(await enviarEmailDireto('cliente@empresa.test', 'Cliente', { tipo: 'SISTEMA', titulo: 'Teste', mensagem: 'x' })).toBe(false);
    expect(enviados).toHaveLength(0);
    expect(estadoEnvioEmails()).toMatchObject({ modo: 'desligado', saem: false });
  });

  it('teste: TODOS os e-mails vão para EMAIL_TESTE (destinatário original só no cabeçalho) e a tela continua mostrando o link', async () => {
    modo('teste');
    expect(destinoDoEmail('cliente@empresa.test')).toBe('caixa-de-teste@gcf.test');
    // envio direto (convite, senha): vai para a caixa de teste, mas devolve false (o cliente não recebeu)
    expect(await enviarEmailDireto('cliente@empresa.test', 'Cliente', { tipo: 'SISTEMA', titulo: 'Convite', mensagem: 'x', link: 'http://x' })).toBe(false);
    // notificações: também redirecionadas
    await limparBanco();
    const u1 = await criarUsuario({ email: 'um@cliente.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const u2 = await criarUsuario({ email: 'dois@cliente.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    await notificar([u1.id, u2.id], { tipo: 'SISTEMA', titulo: 'Aviso', mensagem: 'Teste do modo teste' });
    await esperar(50);
    expect(enviados.length).toBe(3);
    expect(enviados.every((m) => m.to === 'caixa-de-teste@gcf.test')).toBe(true);
    expect(enviados.map((m) => m.headers?.['X-GCF-Destinatario-Original']).sort()).toEqual(['cliente@empresa.test', 'dois@cliente.test', 'um@cliente.test']);
    expect(estadoEnvioEmails()).toMatchObject({ modo: 'teste', saem: true, emailTeste: 'caixa-de-teste@gcf.test' });
  });

  it('teste sem EMAIL_TESTE ou sem SMTP: nada sai e o estado explica por quê', async () => {
    modo('teste', { emailTeste: undefined });
    expect(canalEmail.ativo()).toBe(false);
    expect(estadoEnvioEmails().descricao).toMatch(/sem EMAIL_TESTE/);
    modo('ligado', { smtp: undefined });
    expect(canalEmail.ativo()).toBe(false);
    expect(estadoEnvioEmails().descricao).toMatch(/SMTP não está configurado/);
  });

  it('ligado: e-mail sai para o destinatário real', async () => {
    modo('ligado');
    expect(await enviarEmailDireto('cliente@empresa.test', 'Cliente', { tipo: 'SISTEMA', titulo: 'Teste', mensagem: 'x' })).toBe(true);
    expect(enviados).toHaveLength(1);
    expect(enviados[0].to).toBe('cliente@empresa.test');
    expect(enviados[0].headers).toBeUndefined();
  });
});

describe('Bloco 9 — página /saude e registro de erros', () => {
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let fiscal: ClienteHttp;
  let cliente: ClienteHttp;

  beforeAll(async () => {
    env.modoEnvioEmails = 'desligado';
    await limparBanco();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    await criarUsuario({ email: 'fiscal@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const e = await criarEmpresa({ razaoSocial: 'Comercial Saúde Ltda' });
    const u = await criarUsuario({ email: 'resp@saude.test' });
    await vincular(u.id, e, 'RESPONSAVEL');
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    fiscal = await logar('fiscal@gcf.test');
    cliente = await logar('resp@saude.test');
  });

  it('só o Administrador vê a /saude e o estado do envio de e-mails (bloqueado no servidor)', async () => {
    const r = await admin.get('/api/interno/sistema/saude');
    expect(r.status).toBe(200);
    expect(r.body.banco).toMatchObject({ ok: true });
    expect(r.body.banco.latenciaMs).toBeGreaterThanOrEqual(0);
    expect(r.body.disco.livreBytes).toBeGreaterThan(0);
    expect(r.body.email).toMatchObject({ modo: 'desligado' });
    expect(r.body.erros).toHaveProperty('total');
    expect(r.body).toHaveProperty('backup.automatico');
    expect((await admin.get('/api/interno/sistema/envio-emails')).body).toMatchObject({ modo: 'desligado', saem: false });
    for (const c of [gestor, fiscal, cliente]) {
      expect((await c.get('/api/interno/sistema/saude')).status).toBe(403);
      expect((await c.get('/api/interno/sistema/envio-emails')).status).toBe(403);
    }
    expect((await new ClienteHttp().get('/api/interno/sistema/saude')).status).toBe(401);
  });

  it('erro de tela: registrado sem dados pessoais na rota; aparece na /saude', async () => {
    const anonimo = new ClienteHttp();
    const r = await anonimo.post('/api/erros-tela', { mensagem: 'TypeError: x is undefined', detalhe: 'stack', rota: '/redefinir-senha?token=abc123&email=fulano@empresa.com.br' });
    expect(r.status).toBe(204);
    const reg = await prisma.registroErro.findFirstOrThrow({ where: { origem: 'TELA' } });
    expect(reg.rota).not.toContain('abc123');
    expect(reg.rota).not.toContain('fulano@');
    expect(limparRota('/x/12345678000195')).toBe('/x/***');
    const s = await admin.get('/api/interno/sistema/saude');
    expect(s.body.erros.total).toBeGreaterThanOrEqual(1);
    expect(s.body.erros.itens[0]).toMatchObject({ origem: 'TELA', mensagem: 'TypeError: x is undefined' });
    expect((await anonimo.post('/api/erros-tela', { mensagem: '' })).status).toBe(400);
  });

  it('erro inesperado no servidor: o usuário vê mensagem em português (sem detalhe técnico) e o erro vai para o registro', async () => {
    let status = 0;
    let corpo: { erro: string; codigo: string } | null = null;
    const res = { headersSent: false, status: (s: number) => ((status = s), res), json: (b: typeof corpo) => ((corpo = b), res) };
    const antes = await prisma.registroErro.count({ where: { origem: 'SERVIDOR' } });
    const silencio = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    tratadorErros(new TypeError("Cannot read properties of undefined (reading 'id')"), { method: 'GET', originalUrl: '/api/interno/x', auth: undefined } as never, res as never, () => undefined);
    silencio.mockRestore();
    expect(status).toBe(500);
    expect(corpo!.erro).toMatch(/^Algo deu errado do nosso lado/);
    expect(corpo!.erro).not.toMatch(/Cannot read|undefined|TypeError/);
    await esperar(100);
    expect(await prisma.registroErro.count({ where: { origem: 'SERVIDOR' } })).toBe(antes + 1);
    expect((await errosRecentes()).itens[0].mensagem).toMatch(/TypeError: Cannot read properties/);
  });
});

describe('Bloco 9 — backup e restauração conferida', () => {
  const base = path.resolve(process.cwd(), 'backups-test');
  const destino = path.join(base, 'pasta-backups');
  const marcador = path.join(env.STORAGE_DIR, 'teste-backup', 'guia-sintetica.pdf');

  beforeAll(async () => {
    fs.rmSync(base, { recursive: true, force: true });
    await limparBanco();
    const e = await criarEmpresa({ razaoSocial: 'Comercial Backup Ltda' });
    const u = await criarUsuario({ email: 'resp@backup.test' });
    await vincular(u.id, e, 'RESPONSAVEL');
    fs.mkdirSync(path.dirname(marcador), { recursive: true });
    fs.writeFileSync(marcador, '%PDF-1.4 guia sintética para o teste de backup');
  });
  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  it('backup gera banco consistente + arquivos + manifesto; restauração num banco SEPARADO confere tudo', async () => {
    const b = await fazerBackup({ destino, manter: 5 });
    expect(fs.existsSync(path.join(b.caminho, 'banco.db'))).toBe(true);
    expect(fs.existsSync(path.join(b.caminho, 'manifesto.json'))).toBe(true);
    expect(b.contagens.empresas).toBe(1);
    expect(b.storage.arquivos).toBeGreaterThanOrEqual(1);
    expect(ultimoBackup(destino)).toMatchObject({ pasta: b.pasta });

    // Depois do backup o banco muda: a restauração traz o estado do backup
    await criarEmpresa({ razaoSocial: 'Empresa Criada Depois Ltda' });

    const r = await restaurarBackup({ origem: b.caminho, banco: path.join(base, 'restaurado.db'), storage: path.join(base, 'storage-restaurado') });
    expect(r.integridade).toBe('ok');
    expect(r.conferido).toBe(true);
    expect(r.contagens.empresas).toBe(1);
    expect(fs.readFileSync(path.join(base, 'storage-restaurado', 'teste-backup', 'guia-sintetica.pdf'), 'utf8')).toContain('guia sintética');
    // o banco em uso não foi tocado
    expect(await prisma.empresa.count()).toBe(2);
  });

  it('não sobrescreve sem --substituir; com --substituir guarda o anterior; backup corrompido é recusado', async () => {
    const b = listarBackups(destino)[0];
    await expect(restaurarBackup({ origem: b.caminho, banco: path.join(base, 'restaurado.db'), storage: path.join(base, 'storage-restaurado') })).rejects.toThrow(/já existe/);
    const r = await restaurarBackup({ origem: b.caminho, banco: path.join(base, 'restaurado.db'), storage: path.join(base, 'storage-restaurado'), substituir: true });
    expect(r.conferido).toBe(true);
    expect(r.guardados.length).toBe(2);
    for (const g of r.guardados) expect(fs.existsSync(g)).toBe(true);

    const copia = path.join(base, 'backup-corrompido');
    fs.cpSync(b.caminho, copia, { recursive: true });
    fs.appendFileSync(path.join(copia, 'banco.db'), 'lixo');
    await expect(restaurarBackup({ origem: copia, banco: path.join(base, 'outro.db'), storage: path.join(base, 'outro-storage') })).rejects.toThrow(/corrompido/);
  });

  it('retenção mantém só os N mais recentes; pasta de backup dentro da pasta de arquivos é recusada', async () => {
    for (let i = 0; i < 3; i++) await fazerBackup({ destino, manter: 2 });
    expect(listarBackups(destino)).toHaveLength(2);
    await expect(fazerBackup({ destino: path.join(env.STORAGE_DIR, 'backups') })).rejects.toThrow(/não pode ficar dentro/);
  });
});
