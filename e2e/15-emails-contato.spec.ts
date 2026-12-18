import crypto from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { calcularDigitosCnpj, formatarCnpj } from '../shared/cnpj';
import { abrirFichaEmpresa, entrar, print, SENHA_SEED } from './apoio';

/**
 * 8.4 — E-mails de contato (dados SINTÉTICOS). O pedido de acesso de quem usa um e-mail de contato
 * da empresa aparece como "e-mail confere com o cadastro" (aprovação em um clique); com a configuração
 * ligada e o e-mail CONFIRMADO por link, o acesso é aprovado sozinho como Responsável — e a resposta
 * ao cliente continua neutra.
 */

test.describe.configure({ mode: 'serial' });

const CNPJ_CONTATO = '55443322' + '0001' + calcularDigitosCnpj('554433220001');
const RAZAO = 'Contato Exemplo Comércio Ltda';
const EMAIL_CLIENTE = 'dono@contato-exemplo.local';
/** Mesma frase de MENSAGEM_SOLICITACAO_NEUTRA (server/src/modules/vinculos/vinculos.service.ts) */
const MENSAGEM_SOLICITACAO_NEUTRA = 'Solicitação registrada. Se o CNPJ estiver cadastrado em nossa base, o escritório analisará o pedido e você será avisado por aqui.';

async function csrf(page: Page) {
  return { 'x-csrf-token': (await (await page.request.get('/api/auth/csrf')).json()).csrfToken as string };
}

async function aprovacaoAutomatica(page: Page, valor: boolean) {
  const r = await page.request.put('/api/interno/configuracoes/vinculo.aprovarAutomaticoPorEmail', { data: { valor }, headers: await csrf(page) });
  expect(r.ok()).toBeTruthy();
}

test.describe('8.4 — e-mails de contato e confirmação de e-mail', () => {
  test('admin: e-mails de contato na ficha e no cadastro da empresa', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await abrirFichaEmpresa(page, 'Gama', 'Empresa Gama Indústria Ltda');
    const ficha = page.getByTestId('ficha-emails-contato');
    await expect(ficha).toContainText('contato@gama.local');
    await expect(ficha).toContainText('novo@cliente.local');
    await print(page, '180-ficha-emails-contato');

    await page.getByRole('button', { name: 'Editar' }).click();
    const campo = page.getByTestId('campo-emails-contato');
    await expect(campo).toHaveValue(/contato@gama\.local/);
    await campo.fill('contato@gama.local\nnovo@cliente.local\nfiscal@gama.local');
    await print(page, '181-cadastro-emails-contato');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Empresa atualizada.')).toBeVisible();
    await expect(ficha).toContainText('fiscal@gama.local');

    // A configuração existe e começa desligada
    await page.goto('/interno/configuracoes');
    await expect(page.getByText('Aprovar automaticamente, como Responsável')).toBeVisible();
    await print(page, '182-configuracao-aprovacao-automatica');
  });

  test('admin: pedido com "e-mail confere com o cadastro" e aprovação em um clique', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/vinculos');
    const linha = page.getByRole('row').filter({ hasText: 'novo@cliente.local' });
    await expect(linha.getByTestId('email-confere')).toContainText('E-mail confere com o cadastro');
    await expect(linha.getByTestId('email-confere')).toContainText('E-mail ainda não confirmado');
    await print(page, '183-vinculos-email-confere');
    await linha.getByTestId('aprovar-um-clique').click();
    await expect(page.getByText('Acesso aprovado como Responsável.')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'novo@cliente.local' })).toHaveCount(0);
    await print(page, '184-vinculos-aprovado-um-clique');
  });

  test('admin: prepara empresa sintética com e-mail de contato e liga a aprovação automática', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    const r = await page.request.post('/api/interno/empresas', {
      data: { razaoSocial: RAZAO, cnpj: CNPJ_CONTATO, regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', emailsContato: [EMAIL_CLIENTE] },
      headers: await csrf(page),
    });
    expect(r.status()).toBe(201);
    await aprovacaoAutomatica(page, true);
  });

  test('cliente novo: aviso "Confirme seu e-mail", confirmação pelo link e acesso aprovado sozinho (resposta neutra)', async ({ page }) => {
    await page.goto('/cadastro');
    await page.getByLabel('Nome completo').fill('Dona Contato Exemplo');
    await page.getByLabel('E-mail').fill(EMAIL_CLIENTE);
    const senhas = page.locator('input[autocomplete="new-password"]');
    await senhas.nth(0).fill(SENHA_SEED);
    await senhas.nth(1).fill(SENHA_SEED);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await expect(page).toHaveURL(/solicitar-acesso/);
    const aviso = page.getByTestId('aviso-confirmar-email');
    await expect(aviso).toContainText('Confirme seu e-mail');
    await aviso.getByRole('button', { name: 'Reenviar link' }).click();
    await expect(aviso).toContainText('Enviamos um link de confirmação');
    await print(page, '185-cliente-aviso-confirmar-email');

    // O link chega por e-mail; no teste, o token é gravado direto no banco do e2e (o envio está desligado)
    const token = crypto.randomBytes(24).toString('hex');
    const db = new PrismaClient({ datasources: { db: { url: 'file:./e2e.db' } } });
    try {
      const u = await db.usuario.findUniqueOrThrow({ where: { email: EMAIL_CLIENTE } });
      await db.tokenConfirmacaoEmail.create({
        data: { usuarioId: u.id, email: EMAIL_CLIENTE, tokenHash: crypto.createHash('sha256').update(token).digest('hex'), expiraEm: new Date(Date.now() + 3600_000) },
      });
    } finally {
      await db.$disconnect();
    }
    await page.goto(`/confirmar-email?token=${token}`);
    await print(page, '186-confirmar-email');
    await page.getByTestId('confirmar-email').click();
    await expect(page.getByText('E-mail confirmado. Obrigado!')).toBeVisible();
    await print(page, '187-email-confirmado');

    await page.goto('/solicitar-acesso');
    await expect(page.getByTestId('aviso-confirmar-email')).toHaveCount(0);
    await page.getByLabel('CNPJ').fill(formatarCnpj(CNPJ_CONTATO));
    await page.getByRole('button', { name: 'Solicitar acesso' }).click();
    // Resposta neutra (igual à de qualquer CNPJ), mesmo aprovado sozinho
    await expect(page.getByText(MENSAGEM_SOLICITACAO_NEUTRA)).toBeVisible();
    await print(page, '188-pedido-resposta-neutra');

    // O acesso foi aprovado (perfil Responsável): a empresa aparece para o cliente e a notificação chega
    await page.goto('/');
    await expect(page.getByText(RAZAO).first()).toBeVisible();
    await page.goto('/notificacoes');
    await expect(page.getByText('Acesso aprovado').first()).toBeVisible();
    await print(page, '189-cliente-acesso-aprovado-por-email');
  });

  test('admin: o acesso aparece como "Aprovado pelo e-mail de contato"; desliga a configuração', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/vinculos');
    await page.getByRole('tab', { name: 'Acessos ativos' }).click();
    await page.getByPlaceholder('Buscar por CNPJ, empresa ou e-mail').fill(EMAIL_CLIENTE);
    const linha = page.getByRole('row').filter({ hasText: EMAIL_CLIENTE });
    await expect(linha).toContainText('Aprovado pelo e-mail de contato');
    await print(page, '190-vinculos-aprovado-por-email');
    await aprovacaoAutomatica(page, false);
  });
});
