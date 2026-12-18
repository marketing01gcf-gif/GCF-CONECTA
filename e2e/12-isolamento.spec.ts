import { expect, test, type Page } from '@playwright/test';
import { pdfDasSintetico, pdfDemo } from '../prisma/seed-util';
import { calcularDigitosCnpj, formatarCnpj, ocultarCnpj } from '../shared/cnpj';
import { apiComo, entrar, print } from './apoio';

/**
 * Isolamento entre empresas — telas. Dados do seed de demonstração (fictícios) e PDFs sintéticos.
 * Financeiro da Alfa também é Financeiro da Beta: um login, uma empresa aberta por vez.
 */

interface EmpresaSessao {
  id: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  cnpj: string;
}

async function empresasDaSessao(page: Page) {
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: EmpresaSessao[] };
  const porNome = (trecho: string) => {
    const e = me.empresas.find((x) => x.razaoSocial.includes(trecho));
    expect(e, `empresa ${trecho} na sessão`).toBeTruthy();
    return e!;
  };
  return { empresas: me.empresas, porNome };
}

const cnpjFicticio = (base8: string) => base8 + '0001' + calcularDigitosCnpj(base8 + '0001');
const pdfComCnpj = (cnpj: string, razaoSocial: string) =>
  pdfDasSintetico({ cnpj, razaoSocial, ano: 2026, mes: 11, vencimento: new Date('2026-12-20T00:00:00Z'), valorCentavos: 4321, numeroDocumento: '07.20.99999.0000000-1' });

/** O conteúdo principal não mostra nada da empresa (nome, fantasia ou CNPJ). */
async function semNadaDa(page: Page, e: EmpresaSessao) {
  const texto = (await page.locator('main').innerText()).toLowerCase();
  for (const v of [e.razaoSocial, formatarCnpj(e.cnpj)]) expect(texto, `"${v}" apareceu na tela da outra empresa`).not.toContain(v.toLowerCase());
}

test.describe('Isolamento entre empresas', () => {
  test('troca de empresa no seletor: nada da anterior aparece, nem enquanto a nova carrega', async ({ page }) => {
    // A equipe disponibiliza um documento para a Alfa e outro para a Beta (o Financeiro é avisado nas duas)
    await entrar(page, 'fiscal1@gcf.local');
    const cabecalho = { 'x-csrf-token': ((await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken };
    for (const nome of ['Empresa Alfa', 'Empresa Beta']) {
      let rotinaId: string | undefined;
      for (const competencia of ['2026-11', '2026-10']) {
        const r = (await (await page.request.get(`/api/interno/painel?competencia=${competencia}&porPagina=100&busca=${nome}&minhaCarteira=true`)).json()) as { itens: { id: string; status: string }[] };
        rotinaId ??= r.itens.find((i) => ['EM_ANDAMENTO', 'DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'].includes(i.status))?.id;
      }
      expect(rotinaId, `rotina da ${nome} que aceite publicação`).toBeTruthy();
      const r = await page.request.post(`/api/interno/rotinas/${rotinaId}/entregas`, {
        headers: cabecalho,
        multipart: { arquivo: { name: 'demonstrativo-teste.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Demonstrativo (TESTE)', ['Documento fictício do teste de isolamento.']) }, tipo: 'RELATORIO', titulo: 'Demonstrativo de isolamento (teste)' },
      });
      expect(r.status(), await r.text()).toBe(201);
    }
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/equipe\/login$/);

    await entrar(page, 'financeiro@alfa.local');
    const { empresas, porNome } = await empresasDaSessao(page);
    expect(empresas.length).toBeGreaterThan(1);
    const alfa = porNome('Alfa');
    const beta = porNome('Beta');

    await page.goto(`/empresas/${alfa.id}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await expect(page.locator('main')).toContainText(alfa.razaoSocial);
    await print(page, '150-isolamento-alfa-aberta');

    // A Beta demora a responder: enquanto carrega, a tela não pode mostrar a Alfa
    let liberar: () => void = () => undefined;
    const segurando = new Promise<void>((r) => (liberar = r));
    await page.route(`**/api/cliente/empresas/${beta.id}/**`, async (rota) => {
      await segurando;
      await rota.continue();
    });
    await page.getByRole('button', { name: /Alfa/ }).first().click();
    await page.getByRole('option', { name: new RegExp(beta.razaoSocial) }).click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${beta.id}$`));
    // O endereço muda alguns milissegundos antes de a tela ser redesenhada. A Beta segue presa: a Alfa tem de sair sem esperar por ela
    await expect(page.locator('main')).not.toContainText(alfa.razaoSocial, { timeout: 2_000 });
    await expect(page.locator('main')).not.toContainText(beta.razaoSocial);
    await semNadaDa(page, alfa);
    await print(page, '151-isolamento-beta-carregando');
    liberar();
    await expect(page.locator('main')).toContainText(beta.razaoSocial);
    await semNadaDa(page, alfa);
    await print(page, '152-isolamento-beta-aberta');
    await page.unroute(`**/api/cliente/empresas/${beta.id}/**`);

    // Calendário da Beta e notificações da Beta: só da Beta
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Calendário' }).click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${beta.id}/calendario`));
    await semNadaDa(page, alfa);
    // "Notificações" saiu do menu: o sino do cabeçalho leva à tela
    await page.getByTestId('sino-notificacoes').click();
    await expect(page.getByRole('heading', { name: 'Notificações' })).toBeVisible();
    await expect(page.locator('main')).toContainText(beta.razaoSocial);
    const chips = page.getByTestId('empresa-da-notificacao');
    await expect(chips.first()).toBeVisible();
    for (const t of await chips.allInnerTexts()) expect(t).toBe(beta.razaoSocial);
    await semNadaDa(page, alfa);
    await print(page, '153-isolamento-notificacoes-beta');

    // De volta à Alfa: as notificações passam a ser só da Alfa
    await page.goto(`/empresas/${alfa.id}`);
    await expect(page.locator('main')).toContainText(alfa.razaoSocial);
    await page.getByTestId('sino-notificacoes').click();
    await expect(page.locator('main')).toContainText(alfa.razaoSocial);
    await expect(page.getByTestId('empresa-da-notificacao').first()).toBeVisible();
    for (const t of await page.getByTestId('empresa-da-notificacao').allInnerTexts()) expect(t).toBe(alfa.razaoSocial);
    await print(page, '153b-isolamento-notificacoes-alfa');
    await semNadaDa(page, beta);
  });

  test('cliente enviando documento: empresa em destaque, confirmação e aviso de CNPJ de outra empresa', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const { porNome } = await empresasDaSessao(page);
    const alfa = porNome('Alfa');
    await page.goto(`/empresas/${alfa.id}/documentos`);
    const destaque = page.getByTestId('empresa-do-envio');
    await expect(destaque).toContainText(alfa.razaoSocial);
    await expect(destaque).toContainText(`CNPJ ${ocultarCnpj(alfa.cnpj)}`);
    await print(page, '154-isolamento-central-empresa-em-destaque');

    // "Enviar outro documento" fica na aba "Meus envios"
    await page.getByTestId('aba-central-envios').click();
    await page.getByRole('button', { name: 'Enviar outro documento' }).click();
    const modal = page.getByRole('dialog', { name: 'Enviar outro documento' });
    await expect(modal.getByTestId('empresa-do-envio')).toContainText(alfa.razaoSocial);
    await modal.getByLabel('Do que se trata?').fill('Nota do fornecedor (teste)');
    // PDF com o CNPJ de um fornecedor fictício
    await modal.locator('input[type=file]').setInputFiles({ name: 'nota-fornecedor-teste.pdf', mimeType: 'application/pdf', buffer: pdfComCnpj(cnpjFicticio('99887766'), 'FORNECEDOR FICTICIO DE TESTE') });
    await modal.getByRole('button', { name: 'Enviar' }).click();

    // 1) Confirmação da empresa de destino
    const confirmar = page.getByRole('dialog', { name: 'Confirmar envio' });
    await expect(confirmar).toContainText(`Enviar para ${alfa.razaoSocial} – CNPJ ${ocultarCnpj(alfa.cnpj)}?`);
    await print(page, '155-isolamento-confirmar-empresa-do-envio');
    await confirmar.getByRole('button', { name: 'Enviar' }).click();

    // 2) O PDF traz outro CNPJ: aviso e confirmação explícita (não bloqueia)
    const aviso = page.getByRole('dialog', { name: 'Documento de outra empresa?' });
    await expect(aviso).toContainText(ocultarCnpj(cnpjFicticio('99887766')));
    await expect(aviso).not.toContainText(formatarCnpj(cnpjFicticio('99887766')));
    await print(page, '156-isolamento-aviso-cnpj-de-outra-empresa');
    await aviso.getByRole('button', { name: 'Enviar mesmo assim' }).click();
    await expect(page.getByText('Documento enviado. A equipe fiscal vai analisar.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('equipe publicando guia com CNPJ de outra empresa: publicação bloqueada', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    const painel = (await (await page.request.get('/api/interno/painel?competencia=2026-11&porPagina=100&busca=Empresa Alfa&minhaCarteira=true')).json()) as {
      itens: { id: string; status: string; empresa: { razaoSocial: string; cnpj: string } }[];
    };
    const rotina = painel.itens.find((i) => i.empresa.razaoSocial.includes('Alfa'));
    expect(rotina, 'rotina da Alfa na carteira').toBeTruthy();
    // D252: a Beta não é da carteira da Ana — o CNPJ vem de uma sessão do Gestor
    const gestor = await apiComo('gestor@gcf.local');
    const beta = (await (await gestor.get('/api/interno/empresas?busca=Empresa Beta')).json()) as { itens: { razaoSocial: string; cnpj: string }[] };
    await gestor.dispose();
    const cnpjBeta = beta.itens.find((e) => e.razaoSocial.includes('Beta'))!.cnpj;
    const antes = (await (await page.request.get(`/api/interno/rotinas/${rotina!.id}`)).json()) as { entregas: unknown[] };

    await page.goto(`/interno/rotinas/${rotina!.id}`);
    await page.getByRole('button', { name: 'Publicar entrega' }).first().click();
    const modal = page.getByRole('dialog', { name: 'Publicar entrega' });
    await modal.locator('input[type=file]').setInputFiles({ name: 'das-empresa-errada.pdf', mimeType: 'application/pdf', buffer: pdfComCnpj(cnpjBeta, 'EMPRESA DE OUTRA EMPRESA') });
    await modal.getByRole('button', { name: /Publicar para o cliente|Salvar como pronta para envio/ }).click();
    const alerta = modal.getByRole('alert').filter({ hasText: 'Publicação bloqueada' });
    await expect(alerta).toBeVisible();
    await expect(alerta).toContainText(rotina!.empresa.razaoSocial);
    await expect(alerta).toContainText(ocultarCnpj(cnpjBeta));
    await expect(alerta).not.toContainText(formatarCnpj(cnpjBeta));
    await print(page, '157-isolamento-publicacao-bloqueada');
    const depois = (await (await page.request.get(`/api/interno/rotinas/${rotina!.id}`)).json()) as { entregas: unknown[] };
    expect(depois.entregas.length).toBe(antes.entregas.length);
  });
});
