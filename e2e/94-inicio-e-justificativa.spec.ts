import { expect, test, type Page } from '@playwright/test';
import type { RespostaChecklistEmpresas } from '../shared/checklistEmpresa';
import { pdfDemo, pdfSemTexto } from '../prisma/seed-util';
import { apiComo, entrar, print } from './apoio';
import { ANA, SUPERVISORA, desfazerPasso, esperarTela, linhaDoTempo, marcarPasso, semRolagemLateral } from './apoioPerfis';

/**
 * Linha do tempo única (D540, D541 e D544), na janela da empresa: o "Feito" inicia a apuração, e a conferência dos arquivos que o sistema
 * não consegue ler é concluída com justificativa pelo Supervisor, não pelo Fiscal. Dados SINTÉTICOS do seed e PDF criado aqui. Prints 580 a 584 e 594.
 */
interface Linha {
  id: string;
  status: string;
  etapasApuracao: number;
  entregas: number;
  empresa: { id: string; razaoSocial: string };
}

test.describe.serial('Início pelo passo e justificativa', () => {
  let rotina: Linha;
  /** Por Minhas atividades, como a pessoa faz */
  const abrir = async (page: Page) => {
    await page.goto(`/interno/minha-carteira?competencia=2026-11&busca=${encodeURIComponent(rotina.empresa.razaoSocial)}`);
    await esperarTela(page);
    await page.getByTestId('linha-empresa').filter({ hasText: rotina.empresa.razaoSocial }).click();
    await expect(page.getByTestId('janela-empresa').getByTestId('checklist-empresa')).toBeVisible();
  };

  test.beforeAll(async () => {
    const ana = await apiComo(ANA);
    const { itens: empresas } = (await (await ana.get('/api/interno/checklist-empresas?competencia=2026-11')).json()) as RespostaChecklistEmpresas;
    const { itens } = (await (await ana.get('/api/interno/painel?competencia=2026-11&porPagina=100')).json()) as { itens: Linha[] };
    await ana.dispose();
    // Esperando o cliente, sem passo marcado, sem guia e a única da empresa: o caso que pede justificativa
    const livres = new Set(empresas.filter((e) => e.rotinas.length === 1 && e.documentos.faltamDeOutroResponsavel === 0 && e.etapas.every((p) => p.situacao !== 'FEITA')).map((e) => e.id));
    rotina = itens.find((r) => r.status === 'AGUARDANDO_CLIENTE' && r.entregas === 0 && livres.has(r.empresa.id))!;
    expect(rotina, 'o seed tem uma rotina da Ana esperando o cliente').toBeTruthy();
  });

  test('o "Feito" pede a justificativa, porque falta documento, e a rotina entra em andamento', async ({ page }) => {
    await entrar(page, ANA);
    await abrir(page);
    await print(page, '580-inicio-pela-etapa');
    const passo = page.getByTestId('passo-BAIXAR_NOTAS');
    await passo.getByTestId('feito-passo').click();
    const janela = page.getByRole('dialog', { name: /Baixar/ });
    await expect(janela).toContainText('Ainda falta documento do cliente');
    await expect(janela.getByRole('button', { name: 'Marcar como feito' })).toBeDisabled();
    await janela.getByLabel('Justificativa').fill('Notas recebidas por e-mail');
    await print(page, '581-inicio-com-justificativa');
    await janela.getByRole('button', { name: 'Marcar como feito' }).click();
    await expect(janela).toBeHidden();
    await expect(passo).toHaveAttribute('data-situacao', 'FEITA');
    await expect.poll(async () => ((await (await page.request.get(`/api/interno/rotinas/${rotina.id}`)).json()) as Linha).status).toBe('EM_ANDAMENTO');
    // Já iniciada, o próximo passo não pergunta de novo
    await page.getByTestId('passo-IMPORTAR_NOTAS').getByTestId('feito-passo').click();
    await expect(page.getByTestId('passo-IMPORTAR_NOTAS')).toHaveAttribute('data-situacao', 'FEITA');
  });

  test('PDF escaneado: o Fiscal vê quem pode concluir; a Supervisora conclui com justificativa', async ({ page, browser }) => {
    await entrar(page, ANA);
    for (const e of (await linhaDoTempo(page.request, rotina.empresa.id)).etapas.filter((x) => x.situacao === 'A_FAZER' && x.etapa !== 'ENVIAR_ARQUIVOS')) expect(await marcarPasso(page.request, rotina.empresa.id, e.etapa), e.etapa).toMatchObject({ status: 200 });
    const { csrfToken } = (await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const r = await page.request.post(`/api/interno/rotinas/${rotina.id}/entregas`, {
      headers: { 'x-csrf-token': csrfToken },
      multipart: { tipo: 'GUIA', titulo: 'Guia escaneada', prontaParaEnvio: 'true', arquivo: { name: 'escaneada.pdf', mimeType: 'application/pdf', buffer: pdfSemTexto() } },
    });
    expect(r.status(), await r.text()).toBe(201);
    await abrir(page);
    const daAna = page.getByTestId('passo-ENVIAR_ARQUIVOS');
    await expect(daAna).toContainText('o Supervisor ou o Administrador conclui com justificativa');
    await expect(page.getByTestId('concluir-com-justificativa')).toHaveCount(0);
    await expect(daAna.getByTestId('feito-passo')).toBeDisabled();
    await print(page, '582-etapa-5-fiscal');

    const outra = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', reducedMotion: 'reduce' })).newPage();
    await entrar(outra, SUPERVISORA);
    await abrir(outra);
    await semRolagemLateral(outra, 'janela 390');
    const botao = outra.getByTestId('concluir-com-justificativa');
    expect((await botao.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await botao.tap();
    const janela = outra.getByRole('dialog', { name: /Enviar arquivos/ });
    await janela.getByLabel('Justificativa').fill('Guia escaneada, conferida com o original');
    await print(outra, '583-etapa-5-justificativa-celular');
    await janela.getByRole('button', { name: 'Marcar como feito' }).tap();
    const passo = outra.getByTestId('passo-ENVIAR_ARQUIVOS');
    await expect(passo).toHaveAttribute('data-situacao', 'FEITA');
    await expect(passo.getByTestId('passo-justificado')).toContainText('conferida com o original');
    await expect(passo).not.toContainText('Os arquivos mudaram');
    await outra.context().close();

    await abrir(page);
    await expect(page.getByTestId('passo-justificado')).toBeVisible();
    await print(page, '584-etapa-5-concluida-com-justificativa');
  });

  test('com a guia já publicada, o pedido obrigatório em aberto também pede a justificativa (D547)', async ({ page }) => {
    await entrar(page, ANA);
    const { csrfToken } = (await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const r = await page.request.post(`/api/interno/rotinas/${rotina.id}/entregas`, {
      headers: { 'x-csrf-token': csrfToken },
      multipart: { tipo: 'GUIA', titulo: 'Guia do roteiro 94', arquivo: { name: 'guia-94.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Guia do roteiro 94', ['Documento fictício']) } },
    });
    expect(r.status(), await r.text()).toBe(201);
    await page.goto(`/interno/rotinas/${rotina.id}?aba=pedir`);
    const pedir = page.getByTestId('pedir-ao-cliente');
    await pedir.getByLabel('Tipo de documento').selectOption({ label: 'Outro documento' });
    await pedir.getByLabel(/^Título/).fill('Contrato do roteiro 94');
    await pedir.getByRole('button', { name: 'Pedir ao cliente' }).click();
    await expect(pedir.getByTestId('ja-pedidos')).toContainText('Contrato do roteiro 94');
    expect(((await (await page.request.get(`/api/interno/rotinas/${rotina.id}`)).json()) as Linha).status).toBe('DISPONIVEL');
    const supervisora = await apiComo(SUPERVISORA);
    const feitos = (await linhaDoTempo(supervisora, rotina.empresa.id)).etapas.filter((e) => e.situacao === 'FEITA').slice(-2).reverse();
    for (const { etapa } of feitos) expect(await desfazerPasso(supervisora, rotina.empresa.id, etapa), etapa).toMatchObject({ status: 200 });
    await supervisora.dispose();

    await abrir(page);
    const passo = page.getByTestId(`passo-${feitos[1].etapa}`);
    await passo.getByTestId('feito-passo').click();
    const janela = page.getByRole('dialog').filter({ hasText: 'Ainda falta documento do cliente' });
    await print(page, '594-pedido-aberto-com-guia');
    await janela.getByLabel('Justificativa').fill('O cliente manda o contrato amanhã');
    await janela.getByRole('button', { name: 'Marcar como feito' }).click();
    await expect(passo).toHaveAttribute('data-situacao', 'FEITA');
  });
});
