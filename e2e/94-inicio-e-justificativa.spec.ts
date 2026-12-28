import { expect, test, type Page } from '@playwright/test';
import { pdfSemTexto } from '../prisma/seed-util';
import { apiComo, entrar, print } from './apoio';
import { ANA, SUPERVISORA, api, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * Linha do tempo (D540 e D541): o "Feito" da etapa inicia a apuração, e a verificação dos arquivos que o sistema não consegue ler é
 * concluída com justificativa pelo Supervisor, não pelo Fiscal. Dados SINTÉTICOS do seed e PDF criado aqui. Prints 580 a 584.
 */
interface Linha {
  id: string;
  status: string;
  etapasApuracao: number;
  entregas: number;
}

const ETAPAS = ['BAIXAR_NOTAS', 'IMPORTAR_NOTAS', 'APURACAO', 'DIFAL'];

test.describe.serial('Início pela etapa e justificativa', () => {
  let rotina: Linha;
  const abrir = async (page: Page) => {
    await page.goto(`/interno/rotinas/${rotina.id}`);
    await esperarTela(page);
  };

  test.beforeAll(async () => {
    const ana = await apiComo(ANA);
    const { itens } = (await (await ana.get('/api/interno/painel?competencia=todas&porPagina=100')).json()) as { itens: Linha[] };
    await ana.dispose();
    // Esperando o cliente, sem etapa marcada e sem guia: o caso que pede justificativa
    rotina = itens.find((r) => r.status === 'AGUARDANDO_CLIENTE' && r.etapasApuracao === 0 && r.entregas === 0)!;
    expect(rotina, 'o seed tem uma rotina da Ana esperando o cliente').toBeTruthy();
  });

  test('sem "Iniciar apuração": o "Feito" pede a justificativa, porque falta documento, e a rotina entra em andamento', async ({ page }) => {
    await entrar(page, ANA);
    await abrir(page);
    await expect(page.getByRole('button', { name: 'Iniciar apuração' })).toHaveCount(0);
    await expect(page.getByText('A apuração começa quando você marca')).toBeVisible();
    await print(page, '580-inicio-pela-etapa');
    await page.getByTestId('feito').click();
    const janela = page.getByRole('dialog', { name: 'Baixar ou colocar as notas (Dropbox)' });
    await expect(janela).toContainText('Ainda falta documento do cliente');
    await expect(janela.getByRole('button', { name: 'Marcar como feito' })).toBeDisabled();
    await janela.getByLabel('Justificativa').fill('Notas recebidas por e-mail');
    await print(page, '581-inicio-com-justificativa');
    await janela.getByRole('button', { name: 'Marcar como feito' }).click();
    await expect(janela).toBeHidden();
    await expect(page.getByTestId('progresso-da-rotina')).toHaveText('1 de 5');
    expect(((await (await page.request.get(`/api/interno/rotinas/${rotina.id}`)).json()) as Linha).status).toBe('EM_ANDAMENTO');
    await expect(page.getByText('A apuração começa quando você marca')).toHaveCount(0);
  });

  test('PDF escaneado: o Fiscal vê quem pode concluir; a Supervisora conclui com justificativa', async ({ page, browser }) => {
    await entrar(page, ANA);
    for (const etapa of ETAPAS.slice(1)) expect(await api(page, 'POST', `/api/interno/rotinas/${rotina.id}/apuracao/${etapa}/feito`)).toBe(200);
    const { csrfToken } = (await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const r = await page.request.post(`/api/interno/rotinas/${rotina.id}/entregas`, {
      headers: { 'x-csrf-token': csrfToken },
      multipart: { tipo: 'GUIA', titulo: 'Guia escaneada', prontaParaEnvio: 'true', arquivo: { name: 'escaneada.pdf', mimeType: 'application/pdf', buffer: pdfSemTexto() } },
    });
    expect(r.status(), await r.text()).toBe(201);
    await abrir(page);
    const daAna = page.getByTestId('etapa-ARQUIVOS');
    await expect(daAna).toContainText('o Supervisor ou o Administrador pode concluir com justificativa');
    await expect(page.getByTestId('concluir-com-justificativa')).toHaveCount(0);
    await expect(page.getByTestId('feito')).toBeDisabled();
    await print(page, '582-etapa-5-fiscal');

    const outra = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', reducedMotion: 'reduce' })).newPage();
    await entrar(outra, SUPERVISORA);
    await abrir(outra);
    await semRolagemLateral(outra, 'rotina 390');
    const botao = outra.getByTestId('concluir-com-justificativa');
    expect((await botao.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await botao.tap();
    const janela = outra.getByRole('dialog', { name: 'Verificação dos arquivos' });
    await janela.getByLabel('Justificativa').fill('Guia escaneada, conferida com o original');
    await print(outra, '583-etapa-5-justificativa-celular');
    await janela.getByRole('button', { name: 'Marcar como feito' }).tap();
    await expect(outra.getByTestId('progresso-da-rotina')).toHaveText('5 de 5');
    const etapa = outra.getByTestId('etapa-ARQUIVOS');
    await expect(etapa.getByTestId('etapa-justificada')).toContainText('conferida com o original');
    await expect(etapa).not.toContainText('Os arquivos mudaram');
    await outra.context().close();

    await page.reload();
    await esperarTela(page);
    await expect(page.getByTestId('etapa-justificada')).toBeVisible();
    await print(page, '584-etapa-5-concluida-com-justificativa');
  });
});
