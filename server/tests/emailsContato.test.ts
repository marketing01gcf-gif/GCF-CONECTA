import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { ClienteHttp, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';
import { formatarCnpj } from '../../shared/cnpj';
import { MENSAGEM_SOLICITACAO_NEUTRA } from '../src/modules/vinculos/vinculos.service';
import { criarTokenConfirmacao } from '../src/modules/auth/confirmacaoEmail.service';
import { limparCacheConfig } from '../src/modules/config/config.service';

/** 8.4 — e-mails de contato da empresa, confirmação de e-mail e aprovação automática (sempre com dados sintéticos). */
describe('8.4 — e-mails de contato', () => {
  let admin: ClienteHttp;
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };

  async function ligarAprovacaoAutomatica(valor: boolean) {
    const r = await admin.put('/api/interno/configuracoes/vinculo.aprovarAutomaticoPorEmail', { valor });
    expect(r.status).toBe(200);
    limparCacheConfig();
  }

  /** Cliente com e-mail confirmado (token criado pelo serviço; a confirmação passa pela rota pública) */
  async function clienteConfirmado(email: string) {
    const u = await criarUsuario({ email });
    const link = await criarTokenConfirmacao(u.id, email);
    const token = new URL(link).searchParams.get('token')!;
    const r = await new ClienteHttp().post('/api/auth/email/confirmar', { token });
    expect(r.status).toBe(200);
    return { usuario: u, cliente: await logar(email) };
  }

  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'fiscal@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Contato Alfa Ltda' });
    beta = await criarEmpresa({ razaoSocial: 'Contato Beta Ltda' });
    admin = await logar('admin@gcf.test');
  });

  it('cadastro e ficha: lista normalizada (minúsculas, sem repetidos), substituída na edição, inválido = 400, auditado', async () => {
    const cnpj = cnpjTeste();
    const criada = await admin.post('/api/interno/empresas', {
      razaoSocial: 'Empresa com Contatos Ltda',
      cnpj: formatarCnpj(cnpj),
      regime: 'SIMPLES_NACIONAL',
      uf: 'MA',
      municipio: 'São Luís',
      emailsContato: ['Contato@Exemplo.test', 'contato@exemplo.test', ' financeiro@exemplo.test '],
    });
    expect(criada.status).toBe(201);
    const ficha = await admin.get(`/api/interno/empresas/${criada.body.id}`);
    expect(ficha.body.emailsContato).toEqual(['contato@exemplo.test', 'financeiro@exemplo.test']);

    const editada = await admin.patch(`/api/interno/empresas/${criada.body.id}`, { emailsContato: ['dono@exemplo.test'] });
    expect(editada.status).toBe(200);
    expect((await admin.get(`/api/interno/empresas/${criada.body.id}`)).body.emailsContato).toEqual(['dono@exemplo.test']);

    // Editar outro campo sem mandar a lista não mexe nos contatos
    await admin.patch(`/api/interno/empresas/${criada.body.id}`, { nomeFantasia: 'Contatos' });
    expect((await admin.get(`/api/interno/empresas/${criada.body.id}`)).body.emailsContato).toEqual(['dono@exemplo.test']);

    const invalida = await admin.patch(`/api/interno/empresas/${criada.body.id}`, { emailsContato: ['sem-arroba'] });
    expect(invalida.status).toBe(400);
    expect(invalida.body.erro).toContain('sem-arroba');

    const auditoria = await prisma.auditLog.findMany({ where: { acao: 'empresa.emails_contato', empresaId: criada.body.id } });
    expect(auditoria.length).toBe(2);
  });

  it('planilha de empresas: coluna emails_contato opcional — acrescenta, em branco não altera, inválido = erro na linha', async () => {
    await prisma.emailContatoEmpresa.create({ data: { empresaId: alfa.id, email: 'ja@alfa.test' } });
    const csv = (linhas: string[]) => Buffer.from(['cnpj;razao_social;regime;uf;municipio;emails_contato', ...linhas].join('\r\n'), 'utf8');
    const nova = cnpjTeste();
    const previa = await admin.upload('/api/interno/empresas/importacao/previa', {
      nome: 'c.csv',
      conteudo: csv([`${alfa.cnpj};Contato Alfa Ltda;Simples Nacional;MA;São Luís;novo@alfa.test, Ja@alfa.test`, `${formatarCnpj(nova)};Nova Contatos Ltda;Simples Nacional;MA;São Luís;errado@`, `${beta.cnpj};Contato Beta Ltda;Simples Nacional;MA;São Luís;`]),
    });
    expect(previa.status).toBe(200);
    expect(previa.body.linhas[1].acao).toBe('ERRO');
    expect(previa.body.linhas[1].erros.join(' ')).toContain('E-mail(s) de contato inválido(s)');

    const r = await admin.upload('/api/interno/empresas/importacao/confirmar', {
      nome: 'c.csv',
      conteudo: csv([`${alfa.cnpj};Contato Alfa Ltda;Simples Nacional;MA;São Luís;novo@alfa.test, Ja@alfa.test`, `${beta.cnpj};Contato Beta Ltda;Simples Nacional;MA;São Luís;`]),
    });
    expect(r.status).toBe(200);
    const alfaContatos = await prisma.emailContatoEmpresa.findMany({ where: { empresaId: alfa.id }, orderBy: { email: 'asc' } });
    expect(alfaContatos.map((c) => c.email)).toEqual(['ja@alfa.test', 'novo@alfa.test']);
    expect(await prisma.emailContatoEmpresa.count({ where: { empresaId: beta.id } })).toBe(0);
  });

  it('cadastro do cliente gera o link de confirmação; confirmar marca o e-mail; link usado/inválido não confirma outro', async () => {
    const c = new ClienteHttp();
    const r = await c.post('/api/auth/cadastro', { nome: 'Cliente Confirmação', email: 'confirma@cliente.test', senha: 'SenhaForte123!', aceiteTermos: true });
    expect(r.status).toBe(201);
    expect(r.body.usuario.emailConfirmado).toBe(false);
    const u = await prisma.usuario.findUniqueOrThrow({ where: { email: 'confirma@cliente.test' } });
    expect(await prisma.tokenConfirmacaoEmail.count({ where: { usuarioId: u.id, usadoEm: null } })).toBe(1);

    // Reenviar invalida o link anterior (só o último vale)
    const reenvio = await c.post('/api/auth/email/enviar-confirmacao');
    expect(reenvio.status).toBe(200);
    expect(await prisma.tokenConfirmacaoEmail.count({ where: { usuarioId: u.id, usadoEm: null } })).toBe(1);

    expect((await new ClienteHttp().post('/api/auth/email/confirmar', { token: 'x'.repeat(40) })).status).toBe(422);

    const token = new URL(await criarTokenConfirmacao(u.id, u.email)).searchParams.get('token')!;
    const ok = await new ClienteHttp().post('/api/auth/email/confirmar', { token });
    expect(ok.status).toBe(200);
    expect(ok.body.jaConfirmado).toBe(false);
    // Duplo clique: sucesso, sem repetir
    const de_novo = await new ClienteHttp().post('/api/auth/email/confirmar', { token });
    expect(de_novo.status).toBe(200);
    expect(de_novo.body.jaConfirmado).toBe(true);
    expect((await c.get('/api/auth/me')).body.usuario.emailConfirmado).toBe(true);
    expect(await prisma.auditLog.count({ where: { acao: 'email.confirmado', usuarioId: u.id } })).toBe(1);

    // Link de um e-mail antigo não vale depois que o e-mail da conta mudou
    const outro = await criarUsuario({ email: 'troca@cliente.test' });
    const tokenAntigo = new URL(await criarTokenConfirmacao(outro.id, outro.email)).searchParams.get('token')!;
    await prisma.usuario.update({ where: { id: outro.id }, data: { email: 'trocado@cliente.test' } });
    expect((await new ClienteHttp().post('/api/auth/email/confirmar', { token: tokenAntigo })).status).toBe(422);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: outro.id } })).emailConfirmadoEm).toBeNull();
  });

  it('pedido com e-mail de contato: "e-mail confere" só na empresa do contato; resposta neutra idêntica em todos os casos', async () => {
    await prisma.emailContatoEmpresa.create({ data: { empresaId: alfa.id, email: 'socio@alfa.test' } });
    const { cliente } = await clienteConfirmado('socio@alfa.test');
    const naAlfa = await cliente.post('/api/cliente/vinculos/solicitar', { cnpj: formatarCnpj(alfa.cnpj) });
    const naBeta = await cliente.post('/api/cliente/vinculos/solicitar', { cnpj: formatarCnpj(beta.cnpj) });
    const inexistente = await cliente.post('/api/cliente/vinculos/solicitar', { cnpj: cnpjTeste() });
    for (const r of [naAlfa, naBeta, inexistente]) {
      expect(r.status).toBe(200);
      expect(r.body).toEqual(inexistente.body);
      expect(r.body.mensagem).toBe(MENSAGEM_SOLICITACAO_NEUTRA);
    }
    const lista = await admin.get('/api/interno/vinculos?status=SOLICITADO&busca=socio@alfa.test');
    const porEmpresa = Object.fromEntries(lista.body.itens.map((v: { empresa: { id: string } | null; emailConfere: boolean }) => [v.empresa?.id ?? 'sem', v.emailConfere]));
    expect(porEmpresa[alfa.id]).toBe(true);
    expect(porEmpresa[beta.id]).toBe(false); // isolamento: contato da Alfa não "confere" na Beta
    expect(porEmpresa.sem).toBe(false);
    // Configuração desligada (padrão): nada é aprovado sozinho
    expect(await prisma.vinculoUsuarioEmpresa.count({ where: { usuario: { email: 'socio@alfa.test' }, status: 'APROVADO' } })).toBe(0);

    // Aprovação em um clique pelo escritório (perfil Responsável)
    const pendente = lista.body.itens.find((v: { empresa: { id: string } | null }) => v.empresa?.id === alfa.id);
    const aprovado = await admin.post(`/api/interno/vinculos/${pendente.id}/aprovar`, { perfil: 'RESPONSAVEL' });
    expect(aprovado.status).toBe(200);
    expect((await cliente.get(`/api/cliente/empresas/${alfa.id}`)).body.perfis).toEqual(['RESPONSAVEL']);
    expect((await cliente.get(`/api/cliente/empresas/${beta.id}`)).status).toBe(404);
  });

  it('configuração ligada: aprova sozinho só com e-mail confirmado + contato DESTA empresa + perfil Responsável', async () => {
    await ligarAprovacaoAutomatica(true);
    try {
      await prisma.emailContatoEmpresa.createMany({
        data: [
          { empresaId: beta.id, email: 'auto@beta.test' },
          { empresaId: beta.id, email: 'financeiro@beta.test' },
        ],
      });
      // Contato da Beta, confirmado → aprovado sozinho; a resposta continua neutra
      const { cliente, usuario } = await clienteConfirmado('auto@beta.test');
      const r = await cliente.post('/api/cliente/vinculos/solicitar', { cnpj: formatarCnpj(beta.cnpj) });
      expect(r.body.mensagem).toBe(MENSAGEM_SOLICITACAO_NEUTRA);
      expect(r.body.resultado).toBe('SOLICITADO');
      const v = await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { usuarioId: usuario.id, empresaId: beta.id } });
      expect(v).toMatchObject({ status: 'APROVADO', perfil: 'RESPONSAVEL', origem: 'EMAIL_CONTATO', aprovadoPorId: null });
      expect(await prisma.auditLog.count({ where: { acao: 'vinculo.aprovado_por_email', entidadeId: v.id } })).toBe(1);
      const notif = await cliente.get(`/api/notificacoes?empresaId=${beta.id}`);
      expect(notif.body.itens.some((n: { tipo: string }) => n.tipo === 'VINCULO_APROVADO')).toBe(true);

      // Mesmo usuário pedindo a Alfa (não é contato da Alfa) → fica em análise
      await cliente.post('/api/cliente/vinculos/solicitar', { cnpj: formatarCnpj(alfa.cnpj) });
      expect((await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { usuarioId: usuario.id, empresaId: alfa.id } })).status).toBe('SOLICITADO');

      // Contato confirmado pedindo outro perfil → fica em análise (só Responsável é automático)
      const fin = await clienteConfirmado('financeiro@beta.test');
      await fin.cliente.post('/api/cliente/vinculos/solicitar', { cnpj: formatarCnpj(beta.cnpj), perfilSolicitado: 'FINANCEIRO' });
      expect((await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { usuarioId: fin.usuario.id } })).status).toBe('SOLICITADO');
    } finally {
      await ligarAprovacaoAutomatica(false);
    }
  });

  it('configuração ligada + e-mail NÃO confirmado: fica em análise; ao confirmar, o pedido pendente é aprovado', async () => {
    await ligarAprovacaoAutomatica(true);
    try {
      await prisma.emailContatoEmpresa.create({ data: { empresaId: beta.id, email: 'depois@beta.test' } });
      const u = await criarUsuario({ email: 'depois@beta.test' });
      const c = await logar('depois@beta.test');
      await c.post('/api/cliente/vinculos/solicitar', { cnpj: formatarCnpj(beta.cnpj) });
      expect((await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { usuarioId: u.id } })).status).toBe('SOLICITADO');

      const token = new URL(await criarTokenConfirmacao(u.id, u.email)).searchParams.get('token')!;
      expect((await new ClienteHttp().post('/api/auth/email/confirmar', { token })).status).toBe(200);
      expect((await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { usuarioId: u.id } })).status).toBe('APROVADO');
    } finally {
      await ligarAprovacaoAutomatica(false);
    }
  });

  it('configuração desligada: confirmar o e-mail não aprova nada sozinho', async () => {
    await prisma.emailContatoEmpresa.create({ data: { empresaId: beta.id, email: 'manual@beta.test' } });
    const u = await criarUsuario({ email: 'manual@beta.test' });
    await (await logar('manual@beta.test')).post('/api/cliente/vinculos/solicitar', { cnpj: formatarCnpj(beta.cnpj) });
    const token = new URL(await criarTokenConfirmacao(u.id, u.email)).searchParams.get('token')!;
    await new ClienteHttp().post('/api/auth/email/confirmar', { token });
    expect((await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { usuarioId: u.id } })).status).toBe('SOLICITADO');
  });

  it('e-mail de contato não recebe nada: contato sem vínculo não ganha notificação nem acesso', async () => {
    // Conta cujo e-mail é contato da Alfa, sem vínculo: os eventos da Alfa não chegam a ela
    const z = await criarUsuario({ email: 'ja@alfa.test' });
    const antes = await prisma.notificacao.count({ where: { usuarioId: z.id } });
    const outro = await clienteConfirmado('terceiro@cliente.test');
    const pedido = await outro.cliente.post('/api/cliente/vinculos/solicitar', { cnpj: formatarCnpj(alfa.cnpj) });
    expect(pedido.status).toBe(200);
    const v = await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { usuarioId: outro.usuario.id, empresaId: alfa.id } });
    await admin.post(`/api/interno/vinculos/${v.id}/aprovar`, { perfil: 'RESPONSAVEL' });
    expect(await prisma.notificacao.count({ where: { usuarioId: z.id } })).toBe(antes);
    expect((await (await logar('ja@alfa.test')).get(`/api/cliente/empresas/${alfa.id}`)).status).toBe(404);

    // Garantia estrutural: o módulo de notificações nunca consulta a lista de contatos
    const dir = join(__dirname, '../src/modules/notificacoes');
    for (const arq of readdirSync(dir)) {
      const fonte = readFileSync(join(dir, arq), 'utf8');
      expect(fonte).not.toMatch(/emailContatoEmpresa|emailsContato/);
    }
  });
});
