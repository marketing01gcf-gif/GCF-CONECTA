import { expect, test, type Page } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { entrar, print } from './apoio';
import { esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D525 — cliente: calendário só com o mês, dia preenchido e janela no centro da tela (também no celular); o comprovante se
 * anexa por um botão. Dados SINTÉTICOS. Prints 549 a 554.
 */
const CELULAR = { width: 390, height: 844 };

async function abrir(page: Page, tela: string, tema: 'claro' | 'escuro' = 'claro') {
  await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
  await entrar(page, 'responsavel@alfa.local');
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const id = me.empresas.find((e) => e.razaoSocial.includes('Alfa'))!.id;
  await page.goto(`/empresas/${id}/${tela}`);
  await esperarTela(page);
  return id;
}

for (const [nome, tamanho, tema, print1, print2] of [
  ['celular', CELULAR, 'escuro', '549-calendario-cliente-celular', '550-calendario-cliente-dia-celular'],
  ['computador', { width: 1366, height: 768 }, 'claro', '551-calendario-cliente-computador', '552-calendario-cliente-dia-computador'],
] as const)
  test(`calendário, ${nome}: só o mês; o dia abre uma janela no centro e devolve o foco ao fechar`, async ({ page }) => {
    await page.setViewportSize(tamanho);
    await abrir(page, 'calendario', tema);
    await expect(page.getByRole('button', { name: 'Lista' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Mês', exact: true })).toHaveCount(0);
    const dia = page.getByTestId('dia-calendario').first();
    await expect(dia).toBeVisible();
    await semRolagemLateral(page, `Calendário ${nome}`);
    await print(page, print1);
    const c = (await dia.boundingBox())!;
    expect(Math.min(c.width, c.height)).toBeGreaterThanOrEqual(44);

    await dia.click();
    const janela = page.getByTestId('painel-dia');
    await expect(janela.getByTestId('evento-dia-completo').first()).toBeVisible();
    // No centro: a mesma folga em cima e embaixo, sem encostar nas bordas
    await expect
      .poll(async () => {
        const j = (await janela.boundingBox())!;
        return Math.abs(j.y - (tamanho.height - j.y - j.height));
      })
      .toBeLessThanOrEqual(4);
    const j = (await janela.boundingBox())!;
    expect(j.x).toBeGreaterThanOrEqual(12);
    await page.waitForTimeout(400); // fim da animação de abertura, só para o print
    await print(page, print2);
    await page.keyboard.press('Escape');
    await expect(janela).toHaveCount(0);
    await expect(dia).toBeFocused();
  });

test('comprovante: um botão de verdade, que mostra o arquivo escolhido e deixa trocar', async ({ page }) => {
  await page.setViewportSize(CELULAR);
  await abrir(page, 'documentos');
  await page.getByRole('button', { name: /Informar pagamento/ }).first().click();
  const modal = page.getByRole('dialog');
  const botao = modal.getByTestId('botao-comprovante');
  await expect(botao).toContainText('Anexar comprovante');
  expect((await botao.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.waitForTimeout(400);
  await print(page, '553-informar-pagamento-botao');
  const escolha = page.waitForEvent('filechooser');
  await botao.click();
  await (await escolha).setFiles({ name: 'comprovante-86.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Comprovante', ['Roteiro 86']) });
  await expect(botao).toContainText('comprovante-86.pdf');
  await expect(botao).toContainText('Trocar');
  await print(page, '554-informar-pagamento-arquivo');
  await modal.getByRole('button', { name: 'Cancelar' }).click();
});
