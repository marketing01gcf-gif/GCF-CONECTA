import { expect, test, type Locator, type Page } from '@playwright/test';
import { MOTIVOS, OUTRO_MOTIVO } from '../shared/motivos';
import { abrirEmpresasDaFila, apiComo, entrar, print } from './apoio';
import { central, CLIENTE, empresaDaSessao, enviarAvulso } from './apoioEnvios';
import { ADMIN, ANA, esperarTela, linhaDoTempo, rotinaNaJanela, semRolagemLateral, SUPERVISORA } from './apoioPerfis';

/**
 * D557 — toda janela que pede motivo tem a lista de justificativas prontas; "Outro motivo" abre o texto. Dados SINTÉTICOS.
 * Prints 616 a 619.
 */
const lista = (janela: Locator) => janela.getByTestId('motivo-lista');
const texto = (janela: Locator) => janela.getByTestId('motivo-texto');

/** A lista certa, começando vazia, sem o texto à vista e com o botão desligado. */
async function conferirLista(janela: Locator, opcoes: readonly string[], confirmar: string) {
  expect(await lista(janela).locator('option').allInnerTexts()).toEqual(['Escolha o motivo', ...opcoes, OUTRO_MOTIVO]);
  await expect(texto(janela)).toHaveCount(0);
  await expect(janela.getByRole('button', { name: confirmar })).toBeDisabled();
}

async function abrirDocumento(page: Page, id: string) {
  await page.goto('/interno/documentos');
  await abrirEmpresasDaFila(page);
  await page.locator(`[data-testid="item-fila"][data-id="${id}"]`).click();
  await page.getByTestId('acoes-documento').getByRole('button', { name: 'Pedir complemento' }).click();
  return page.getByRole('dialog', { name: /^Pedir complemento/ });
}

test('Fiscal: escolhe a justificativa pronta, e o cliente lê a frase escolhida', async ({ page }) => {
  const cliente = await apiComo(CLIENTE);
  const alfa = await empresaDaSessao(cliente, 'Empresa Alfa');
  const envio = await enviarAvulso(cliente, alfa.id, 'Extrato do roteiro 101');
  await entrar(page, ANA);
  const janela = await abrirDocumento(page, envio.id);
  await conferirLista(janela, MOTIVOS.PEDIR_COMPLEMENTO, 'Enviar ao cliente');
  await lista(janela).selectOption('Faltam páginas no arquivo');
  await expect(texto(janela)).toHaveCount(0);
  await page.screenshot({ path: 'e2e/prints/616-motivo-pronto.png' });
  await janela.getByRole('button', { name: 'Enviar ao cliente' }).click();
  await expect(janela).toHaveCount(0);
  await expect.poll(async () => (await central(cliente, alfa.id)).solicitacoes.find((s) => s.id === envio.id)).toMatchObject({ status: 'COMPLEMENTO_SOLICITADO', motivoRecusa: 'Faltam páginas no arquivo' });
  await cliente.dispose();
});

test('celular: "Outro motivo" abre o texto, com o mínimo de letras; voltar para a lista descarta o que foi escrito', async ({ page }) => {
  const cliente = await apiComo(CLIENTE);
  const alfa = await empresaDaSessao(cliente, 'Empresa Alfa');
  const envio = await enviarAvulso(cliente, alfa.id, 'Contrato do roteiro 101');
  await page.setViewportSize({ width: 360, height: 780 });
  await entrar(page, ANA);
  const janela = await abrirDocumento(page, envio.id);
  const enviar = janela.getByRole('button', { name: 'Enviar ao cliente' });
  expect((await lista(janela).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await lista(janela).selectOption(OUTRO_MOTIVO);
  await expect(texto(janela)).toBeFocused();
  await expect(enviar).toBeDisabled();
  await texto(janela).fill('abc');
  await expect(enviar).toBeDisabled();
  await texto(janela).fill('Falta a assinatura na última folha');
  await expect(enviar).toBeEnabled();
  await semRolagemLateral(page, 'janela do complemento');
  await page.screenshot({ path: 'e2e/prints/617-celular-outro-motivo.png' });
  await lista(janela).selectOption('Não é o documento pedido');
  await expect(texto(janela)).toHaveCount(0);
  await lista(janela).selectOption(OUTRO_MOTIVO);
  await expect(texto(janela)).toHaveValue('');
  await expect(enviar).toBeDisabled();
  await cliente.dispose();
});

test('Supervisora: desfazer o passo, voltar a etapa e cancelar a entrega, cada um com a sua lista', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  const supervisora = await apiComo(SUPERVISORA);
  // Uma empresa com guia publicada e pelo menos um passo feito em 11/2026
  const { itens } = (await (await supervisora.get('/api/interno/painel?competencia=2026-11&status=DISPONIVEL&porPagina=100')).json()) as { itens: { id: string; empresa: { id: string } }[] };
  let rotina: (typeof itens)[number] | undefined;
  for (const r of itens) {
    if ((await linhaDoTempo(supervisora, r.empresa.id)).etapas.some((p) => p.situacao === 'FEITA')) {
      rotina = r;
      break;
    }
  }
  await supervisora.dispose();
  expect(rotina, 'o seed tem uma empresa com guia publicada e passo feito').toBeTruthy();
  await rotinaNaJanela(page, rotina!.id);
  const janela = page.getByTestId('janela-empresa');
  const motivo = page.getByRole('dialog').filter({ has: page.getByTestId('motivo-lista') }).last();

  await janela.getByTestId('rotina-da-empresa').first().getByRole('button', { name: /^Cancelar/ }).first().click();
  await conferirLista(motivo, MOTIVOS.CANCELAR_ENTREGA, 'Cancelar entrega');
  await print(page, '618-supervisora-cancelar-entrega');
  await motivo.getByRole('button', { name: 'Voltar', exact: true }).click();

  await janela.getByTestId('aba-etapas').click();
  await janela.getByTestId('checklist-empresa').getByRole('button', { name: /^Desfazer/ }).click();
  await conferirLista(motivo, MOTIVOS.DESFAZER_PASSO, 'Desfazer o passo');
  await motivo.getByRole('button', { name: 'Voltar', exact: true }).click();

  await janela.getByTestId('aba-rotina').click();
  await janela.getByRole('button', { name: 'Reabrir / voltar etapa' }).first().click();
  await conferirLista(motivo, MOTIVOS.VOLTAR_ETAPA, 'Confirmar');
  await motivo.getByRole('button', { name: 'Cancelar', exact: true }).click();
});

test('Administrador: recusar um pedido de acesso usa a lista, e o Supervisor descarta um item da Conferência com a dele', async ({ page, browser }) => {
  await entrar(page, ADMIN);
  await page.goto('/interno/vinculos');
  await esperarTela(page);
  await page.getByRole('button', { name: 'Recusar' }).first().click();
  const acesso = page.getByRole('dialog', { name: 'Recusar solicitação' });
  await conferirLista(acesso, MOTIVOS.RECUSAR_ACESSO, 'Confirmar');
  await expect(acesso).toContainText('O cliente verá este motivo.');
  await print(page, '619-recusar-acesso');

  const outra = await browser.newPage();
  await entrar(outra, SUPERVISORA);
  await outra.goto('/interno/conferencia?aba=documentos');
  await esperarTela(outra);
  await outra.getByRole('button', { name: 'Descartar' }).first().click();
  await conferirLista(outra.getByRole('dialog'), MOTIVOS.DESCARTAR_ITEM, 'Descartar');
  await outra.close();
});
