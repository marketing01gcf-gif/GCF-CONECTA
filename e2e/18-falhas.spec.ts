import { expect, test, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { pdfDasSintetico } from '../prisma/seed-util';
import { calcularDigitosCnpj } from '../shared/cnpj';
import { entrar, print } from './apoio';

/**
 * Bloco 9 — Testes de falha (dados SINTÉTICOS): arquivo inválido, vazio, grande demais e com nome estranho;
 * sessão expirada no meio do envio; duplo clique em salvar/conferir; duas pessoas na mesma guia.
 * Nenhuma tela pode mostrar erro técnico: sempre mensagem clara em português.
 */

test.describe.configure({ mode: 'serial' });

const PDF_SINTETICO = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const TECNICO = /TypeError|SyntaxError|Cannot read|undefined|stack|ERRO_INTERNO|Internal Server Error|Unexpected token|prisma/i;

async function csrf(page: Page) {
  return { 'x-csrf-token': ((await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken };
}

async function alfaDoCliente(page: Page) {
  const me = await (await page.request.get('/api/auth/me')).json();
  return (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
}

/** Abre "Enviar outro documento", escolhe o arquivo e confirma o envio para a empresa. */
async function enviarAvulso(page: Page, arquivo: { name: string; mimeType: string; buffer: Buffer }) {
  await page.getByRole('button', { name: 'Enviar outro documento' }).click();
  const modal = page.getByRole('dialog', { name: 'Enviar outro documento' });
  await modal.getByLabel('Do que se trata?').fill('Teste de envio com problema');
  await modal.locator('input[type="file"]').setInputFiles(arquivo);
  await modal.getByRole('button', { name: 'Enviar', exact: true }).click();
  await page.getByRole('dialog', { name: 'Confirmar envio' }).getByRole('button', { name: 'Enviar', exact: true }).click();
  return page.getByRole('dialog', { name: 'Enviar outro documento' });
}

async function semErroTecnico(page: Page) {
  expect(await page.locator('main').innerText()).not.toMatch(TECNICO);
}

/** Empresa sintética com DAS 11/2026 em andamento e uma guia da automação aguardando conferência. */
async function guiaAguardando(page: Page, razaoSocial: string, raizCnpj: string, responsavelFiscalId?: string) {
  const cnpj = raizCnpj + calcularDigitosCnpj(raizCnpj);
  const nova = await page.request.post('/api/interno/empresas', { data: { razaoSocial, cnpj, regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', responsavelFiscalId }, headers: await csrf(page) });
  expect(nova.status(), await nova.text()).toBe(201);
  const empresa = await nova.json();
  const das = ((await (await page.request.get('/api/interno/tipos-rotina')).json()) as { id: string; codigo: string }[]).find((t) => t.codigo === 'SIMPLES_DAS')!;
  expect((await page.request.post(`/api/interno/empresas/${empresa.id}/rotinas`, { data: { tipoRotinaId: das.id }, headers: await csrf(page) })).ok()).toBeTruthy();
  expect((await page.request.post('/api/interno/competencias/abrir', { data: { competencia: '2026-11', empresaIds: [empresa.id] }, headers: await csrf(page) })).ok()).toBeTruthy();
  const painel = await (await page.request.get(`/api/interno/painel?competencia=2026-11&minhaCarteira=false&busca=${cnpj}`)).json();
  const rotinaId = (painel.itens as { id: string }[])[0].id;
  const st = await page.request.post(`/api/interno/rotinas/${rotinaId}/status`, { data: { para: 'EM_ANDAMENTO', justificativa: 'Teste de falhas' }, headers: await csrf(page) });
  expect(st.ok(), await st.text()).toBeTruthy();
  const lote = await (await page.request.post('/api/interno/lotes', { data: { nome: 'guias-coletadas' }, headers: await csrf(page) })).json();
  const pdf = pdfDasSintetico({ cnpj, razaoSocial, ano: 2026, mes: 11, vencimento: new Date('2026-12-21T00:00:00.000Z'), valorCentavos: 54321, numeroDocumento: '07.20.26335.1234567-0' });
  const caminho = `guias-coletadas/${razaoSocial.toUpperCase()} - 11.2026/SN_DAS_${cnpj}_2026-11.pdf`;
  const envio = await page.request.post(`/api/interno/lotes/${lote.id}/arquivos`, {
    headers: await csrf(page),
    multipart: { caminhos: JSON.stringify([caminho]), arquivo: { name: `SN_DAS_${cnpj}_2026-11.pdf`, mimeType: 'application/pdf', buffer: pdf } },
  });
  expect(envio.ok(), await envio.text()).toBeTruthy();
  expect((await page.request.post(`/api/interno/lotes/${lote.id}/concluir`, { headers: await csrf(page) })).ok()).toBeTruthy();
  return { empresaId: empresa.id as string, rotinaId, razaoSocial };
}

async function abrirGuia(page: Page, razaoSocial: string) {
  await page.goto('/interno/conferencia?aba=guias');
  await page.getByTestId('guia-aguardando').filter({ hasText: razaoSocial }).click();
  await expect(page.getByTestId('detalhe-guia')).toContainText(razaoSocial);
}

test.describe('Bloco 9 — falhas', () => {
  test('cliente: arquivo vazio, inválido, grande demais e com nome estranho — mensagens claras, nada técnico', async ({ page }) => {
    test.setTimeout(120_000);
    await entrar(page, 'responsavel@alfa.local');
    const alfa = await alfaDoCliente(page);
    // Meus envios (onde fica "Enviar outro documento")
    await page.goto(`/empresas/${alfa}/envios`);

    // D539 — o arquivo vazio é avisado na escolha, e não dá para enviar
    await page.getByRole('button', { name: 'Enviar outro documento' }).click();
    let modal = page.getByRole('dialog', { name: 'Enviar outro documento' });
    await modal.getByLabel('Do que se trata?').fill('Teste de envio com problema');
    await modal.locator('input[type="file"]').setInputFiles({ name: 'vazio.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) });
    await expect(modal.getByTestId('arquivo-vazio')).toContainText('O arquivo "vazio.pdf" está vazio (0 B) e não foi anexado.');
    await expect(modal.getByRole('button', { name: 'Enviar', exact: true })).toBeDisabled();
    await print(page, '220-falha-arquivo-vazio');
    await modal.getByRole('button', { name: 'Cancelar' }).click();

    modal = await enviarAvulso(page, { name: 'nota-fiscal.pdf', mimeType: 'application/pdf', buffer: Buffer.from('MZ isto é um programa renomeado para .pdf') });
    await expect(modal.getByRole('alert').filter({ hasText: 'não corresponde a um PDF válido' })).toBeVisible();
    await print(page, '221-falha-arquivo-invalido');
    await modal.getByRole('button', { name: 'Cancelar' }).click();

    modal = await enviarAvulso(page, { name: 'extrato-grande.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([PDF_SINTETICO, Buffer.alloc(26 * 1024 * 1024, 0x20)]) });
    await expect(modal.getByRole('alert').filter({ hasText: 'Arquivo maior que o limite de 25 MB.' })).toBeVisible({ timeout: 30_000 });
    await print(page, '222-falha-arquivo-grande-demais');
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    await semErroTecnico(page);

    const estranho = 'Extrato çãõ #1 50% (cópia) [final].pdf';
    await enviarAvulso(page, { name: estranho, mimeType: 'application/pdf', buffer: Buffer.concat([PDF_SINTETICO, Buffer.from(`%${Date.now()}`)]) });
    await expect(page.getByText('Documento enviado. A equipe fiscal vai analisar.')).toBeVisible();
    await expect(page.getByText(estranho).first()).toBeVisible();
    await print(page, '223-falha-nome-estranho-enviado');
  });

  test('cliente: sessão expirada no meio do envio leva ao login com aviso (nada é gravado)', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const alfa = await alfaDoCliente(page);
    await page.goto(`/empresas/${alfa}/envios`);
    await page.getByRole('button', { name: 'Enviar outro documento' }).click();
    const modal = page.getByRole('dialog', { name: 'Enviar outro documento' });
    await modal.getByLabel('Do que se trata?').fill('Enviado depois de a sessão expirar');
    await modal.locator('input[type="file"]').setInputFiles({ name: 'tarde-demais.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([PDF_SINTETICO, Buffer.from(`%${Date.now()}`)]) });
    // A sessão expira no servidor enquanto a pessoa preenche o formulário
    const db = new PrismaClient({ datasources: { db: { url: 'file:./e2e.db' } } });
    try {
      const u = await db.usuario.findUniqueOrThrow({ where: { email: 'responsavel@alfa.local' } });
      await db.sessao.deleteMany({ where: { usuarioId: u.id } });
      await modal.getByRole('button', { name: 'Enviar', exact: true }).click();
      await page.getByRole('dialog', { name: 'Confirmar envio' }).getByRole('button', { name: 'Enviar', exact: true }).click();
      await expect(page).toHaveURL(/\/login\?expirada=1/);
      await expect(page.getByText('Sua sessão expirou por inatividade. Entre novamente.')).toBeVisible();
      await print(page, '224-falha-sessao-expirada-no-envio');
      expect(await db.arquivo.count({ where: { nomeOriginal: 'tarde-demais.pdf' } })).toBe(0);
    } finally {
      await db.$disconnect();
    }
  });

  test('admin: duplo clique em "Salvar" cadastra a empresa uma vez só', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    const raiz = '556677880001';
    const cnpj = raiz + calcularDigitosCnpj(raiz);
    await page.goto('/interno/empresas');
    await page.getByRole('button', { name: 'Nova empresa' }).click();
    const modal = page.getByRole('dialog', { name: 'Nova empresa' });
    await modal.getByLabel('Razão social').fill('Duplo Clique Comércio Ltda');
    await modal.getByLabel('CNPJ').fill(cnpj);
    await modal.getByLabel('Município').fill('São Luís');
    await modal.getByRole('button', { name: 'Salvar' }).dblclick();
    await expect(modal).toHaveCount(0);
    const busca = await (await page.request.get(`/api/interno/empresas?busca=${cnpj}`)).json();
    expect(busca.total).toBe(1);
    await semErroTecnico(page);
    await print(page, '225-falha-duplo-clique-salvar-empresa');
  });

  test('admin: duplo clique em "Publicar para o cliente" publica uma vez só', async ({ page }) => {
    test.setTimeout(120_000);
    await entrar(page, 'admin@gcf.local');
    const g = await guiaAguardando(page, 'Duplo Clique Guias Ltda', '446688220001');
    await abrirGuia(page, g.razaoSocial);
    await page.getByTestId('detalhe-guia').getByTestId('conferir-uma').click();
    await page.getByTestId('confirmar-publicacao').dblclick();
    await expect(page.getByText('1 guia(s) conferida(s) e publicada(s) ao cliente.')).toBeVisible();
    const auditoria = await (await page.request.get(`/api/interno/auditoria?acao=entrega.conferida&empresaId=${g.empresaId}&porPagina=10`)).json();
    expect(auditoria.total).toBe(1);
    await semErroTecnico(page);
    await print(page, '226-falha-duplo-clique-conferir');
  });

  test('duas pessoas na mesma guia: a segunda recebe aviso claro de que já foi conferida', async ({ browser }) => {
    test.setTimeout(150_000);
    const ctxAdmin = await browser.newContext();
    const ctxSupervisora = await browser.newContext();
    const admin = await ctxAdmin.newPage();
    const supervisora = await ctxSupervisora.newPage();
    try {
      await entrar(admin, 'admin@gcf.local');
      // D529: quem confere é o Administrador e o Supervisor
      await entrar(supervisora, 'supervisor@gcf.local');
      const supervisoraId = (await (await supervisora.request.get('/api/auth/me')).json()).usuario.id as string;
      const g = await guiaAguardando(admin, 'Duas Pessoas Guias Ltda', '335577990001', supervisoraId);
      await abrirGuia(admin, g.razaoSocial);
      await abrirGuia(supervisora, g.razaoSocial);
      // Os dois estão com a mesma guia aberta; a Administradora publica primeiro
      await admin.getByTestId('detalhe-guia').getByTestId('conferir-uma').click();
      await admin.getByTestId('confirmar-publicacao').click();
      await expect(admin.getByText('1 guia(s) conferida(s) e publicada(s) ao cliente.')).toBeVisible();
      await supervisora.getByTestId('detalhe-guia').getByTestId('conferir-uma').click();
      await supervisora.getByTestId('confirmar-publicacao').click();
      await expect(supervisora.getByTestId('resultado-nao-publicadas')).toContainText('Já conferida');
      await semErroTecnico(supervisora);
      await print(supervisora, '227-falha-duas-pessoas-mesma-guia');
      const auditoria = await (await admin.request.get(`/api/interno/auditoria?acao=entrega.conferida&empresaId=${g.empresaId}&porPagina=10`)).json();
      expect(auditoria.total).toBe(1);
    } finally {
      await ctxAdmin.close();
      await ctxSupervisora.close();
    }
  });
});
