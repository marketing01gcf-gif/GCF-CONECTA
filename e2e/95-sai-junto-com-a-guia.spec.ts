import { expect, test, type Page } from '@playwright/test';
import { pdfDasSintetico, pdfDemo } from '../prisma/seed-util';
import { apiComo, entrar, print } from './apoio';
import { ANA, SUPERVISORA, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D542 — sem a opção "Guardar para publicar depois": o que chega antes da guia fica guardado sozinho e sai junto quando ela é
 * publicada. Dados SINTÉTICOS do seed e PDFs criados aqui. Prints 585 a 587.
 */
interface Linha {
  id: string;
  status: string;
  empresa: { razaoSocial: string; cnpj: string };
  rotina: { codigo: string };
}
interface Detalhe {
  documentosDaApuracao: { situacao: string }[];
  entregas: { id: string; status: string }[];
}

let rotina: Linha;

/** Um DAS de 11/2026 da Ana, do zero: a Supervisora cancela o que o seed e os outros roteiros deixaram. Alfa e Beta são dos roteiros do cliente. */
test.beforeAll(async () => {
  const supervisora = await apiComo(SUPERVISORA);
  const ana = await apiComo(ANA);
  const { itens } = (await (await ana.get('/api/interno/painel?competencia=2026-11&porPagina=100')).json()) as { itens: Linha[] };
  const { csrfToken } = (await (await supervisora.get('/api/auth/csrf')).json()) as { csrfToken: string };
  const detalhe = async (id: string) => (await (await supervisora.get(`/api/interno/rotinas/${id}`)).json()) as Detalhe;
  for (const r of itens.filter((x) => x.rotina.codigo === 'SIMPLES_DAS' && x.status !== 'RECEBIMENTO_CONFIRMADO' && !/^Empresa (Alfa|Beta)/.test(x.empresa.razaoSocial))) {
    for (const e of (await detalhe(r.id)).entregas.filter((x) => x.status !== 'CANCELADA')) {
      await supervisora.post(`/api/interno/entregas/${e.id}/cancelar`, { headers: { 'x-csrf-token': csrfToken }, data: { motivo: 'Roteiro 95: começar do zero' } });
    }
    const { documentosDaApuracao: docs } = await detalhe(r.id);
    if (docs.length !== 4 || docs.some((d) => d.situacao !== 'A_ENVIAR')) continue;
    rotina = r;
    break;
  }
  expect(rotina, 'um DAS da Ana sem entregas').toBeTruthy();
  await Promise.all([ana.dispose(), supervisora.dispose()]);
});

const linha = (page: Page, nome: string) => page.getByTestId('documentos-da-apuracao').getByTestId('documento-da-apuracao').filter({ hasText: nome });

test('o extrato fica guardado sem escolha na tela e sai junto quando a guia é publicada', async ({ page }) => {
  await entrar(page, ANA);
  await page.goto(`/interno/rotinas/${rotina.id}`);
  await esperarTela(page);
  const janela = page.getByRole('dialog', { name: 'Publicar entrega' });
  const anexar = (name: string, buffer: Buffer) => janela.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/pdf', buffer });

  await page.getByRole('button', { name: 'Enviar: Extrato' }).click();
  await anexar('extrato.pdf', pdfDemo('Extrato do Simples Nacional (TESTE)', ['Documento fictício do roteiro 95.']));
  await expect(janela.getByTestId('antes-da-guia')).toContainText('fica guardado e vai para o cliente junto com ela');
  await expect(janela.getByRole('checkbox')).toHaveCount(0);
  await print(page, '585-guardar-ate-a-guia');
  await janela.getByRole('button', { name: 'Alterar' }).click();
  await expect(janela.getByText('Guardar para publicar depois')).toHaveCount(0);
  await janela.getByRole('button', { name: 'Guardar até a guia sair' }).click();
  await expect(janela).toBeHidden();
  await expect(linha(page, 'Extrato')).toContainText('Guardado, sai com a guia');
  await expect(linha(page, 'Guia DAS')).toContainText('Falta enviar');

  await page.getByRole('button', { name: 'Enviar: Guia DAS' }).click();
  await anexar('das.pdf', pdfDasSintetico({ cnpj: rotina.empresa.cnpj, razaoSocial: rotina.empresa.razaoSocial, ano: 2026, mes: 11, vencimento: new Date('2026-12-21T00:00:00Z'), valorCentavos: 95095, numeroDocumento: '07.20.26314.9595951-1' }));
  await expect(janela.getByTestId('vao-junto-com-a-guia')).toHaveText('Vai junto com a guia: Extrato 11/2026.');
  await print(page, '586-guia-leva-os-guardados');
  await page.setViewportSize({ width: 390, height: 844 });
  await semRolagemLateral(page, 'publicar a guia no celular');
  await expect(page.getByText('Documento guardado. Ele sai junto com a guia.')).toBeHidden({ timeout: 15_000 });
  await print(page, '587-guia-leva-os-guardados-celular');
  await page.setViewportSize({ width: 1366, height: 768 });
  await janela.getByRole('button', { name: 'Publicar para o cliente' }).click();
  await expect(janela).toBeHidden();
  for (const nome of ['Guia DAS', 'Extrato']) await expect(linha(page, nome)).toContainText('Disponível ao cliente');
  await expect(page.getByTestId('publicar-prontas')).toHaveCount(0);
});
