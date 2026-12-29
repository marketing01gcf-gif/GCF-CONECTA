import { expect, test, type Locator, type Page } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { apiComo, entrar, print } from './apoio';
import { ADMIN, ANA, SUPERVISORA, abrirAnexar, api, esperarTela, rotinaNaJanela } from './apoioPerfis';

/**
 * PIS e COFINS até 12/2026; CBS e IBS a partir de 01/2027 (D537 e D538): o período no cadastro "Tipos de entrega" e a lista oferecida ao
 * publicar em 11/2026, 12/2026 e 01/2027. Dados SINTÉTICOS do seed e PDF criado aqui. Prints 574 a 578.
 */
interface Linha {
  id: string;
  competencia: string;
  empresa: { razaoSocial: string };
  rotina: { codigo: string };
}

const ANTES = ['Guia ICMS', 'Guia PIS', 'Guia COFINS', 'Guia IRPJ', 'Guia CSLL', 'Guia ISS (DAM)', 'Guia DIFAL (DARE)', 'Guia', 'Outro documento'];
const DEPOIS = ['Guia ICMS', 'Guia CBS', 'Guia IBS', 'Guia IRPJ', 'Guia CSLL', 'Guia ISS (DAM)', 'Guia DIFAL (DARE)', 'Guia', 'Outro documento'];

test.describe.serial('Tipos de entrega por mês', () => {
  const tipo = (janela: Locator) => janela.getByLabel('Tipo', { exact: true });
  const opcoes = async (janela: Locator) => (await tipo(janela).locator('option').allInnerTexts()).map((t) => t.trim());
  /** Rotina de ICMS da Clínica Bem Viver (Lucro Presumido) numa competência. */
  const rotinaDe = async (competencia: string) => {
    const ana = await apiComo(ANA);
    const { itens } = (await (await ana.get('/api/interno/painel?competencia=todas&porPagina=100&busca=Bem Viver')).json()) as { itens: Linha[] };
    await ana.dispose();
    const r = itens.find((l) => l.empresa.razaoSocial.startsWith('Clínica Bem Viver') && l.rotina.codigo === 'ICMS' && l.competencia === competencia);
    expect(r, `rotina de ICMS em ${competencia}`).toBeTruthy();
    return r!.id;
  };
  const abrirPublicar = async (page: Page, competencia: string) => {
    const janela = await abrirAnexar(page, await rotinaDe(competencia));
    // A sugestão vem da rotina, e "Alterar" abre os campos (D521)
    await janela.locator('input[type=file]').setInputFiles({ name: 'guia.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Guia sintética', ['Roteiro 92']) });
    await janela.getByRole('button', { name: 'Alterar' }).click();
    await expect(tipo(janela)).toBeEnabled(); // a lista carregou
    return janela;
  };

  test('Administrador: o cadastro mostra até quando e a partir de quando cada tipo vale', async ({ page }) => {
    await entrar(page, ADMIN);
    for (const competencia of ['2026-12', '2027-01']) expect(await api(page, 'POST', '/api/interno/competencias/abrir', { competencia }), competencia).toBe(200);
    await page.goto('/interno/tipos-entrega');
    await esperarTela(page);
    const linha = (nome: string) => page.getByTestId('tipo-entrega').filter({ hasText: nome });
    await expect(linha('Guia PIS')).toContainText('Vale até 12/2026');
    await expect(linha('Guia COFINS')).toContainText('Vale até 12/2026');
    for (const guia of ['Guia CBS', 'Guia IBS']) await expect(linha(guia)).toContainText('Vale a partir de 01/2027');
    await expect(linha('Guia ICMS')).not.toContainText('Vale');
    await page.getByLabel('Tributação', { exact: true }).selectOption('LUCRO_PRESUMIDO');
    await print(page, '574-tipos-com-periodo');

    // O período é editável, e a regra da API aparece na janela
    await linha('Guia CBS').getByRole('button', { name: 'Editar Guia CBS' }).click();
    const janela = page.getByRole('dialog', { name: 'Editar tipo de entrega' });
    await expect(janela.getByLabel('Primeira competência (opcional)')).toHaveValue('2027-01');
    await expect(janela.getByLabel('Última competência (opcional)')).toHaveValue('');
    await print(page, '575-tipo-com-periodo-editar');
    await janela.getByLabel('Última competência (opcional)').fill('2026-12');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(janela.getByRole('alert')).toContainText('A última competência não pode ser antes da primeira.');
    await janela.getByRole('button', { name: 'Cancelar' }).click();
    await expect(linha('Guia CBS')).toContainText('Vale a partir de 01/2027');
  });

  test('Fiscal: em 11 e 12/2026 aparecem PIS e COFINS; em 01/2027, a CBS e o IBS', async ({ page }) => {
    await entrar(page, ANA);
    for (const [competencia, lista, imagem] of [
      ['11/2026', ANTES, null],
      ['12/2026', ANTES, '576-publicar-12-2026-pis-e-cofins'],
      ['01/2027', DEPOIS, '577-publicar-01-2027-cbs-e-ibs'],
    ] as const) {
      const janela = await abrirPublicar(page, competencia);
      expect(await opcoes(janela), competencia).toEqual(lista);
      await expect(tipo(janela).locator('option:checked'), competencia).toHaveText('Guia ICMS'); // a rotina continua sugerindo a dela
      if (imagem) {
        await tipo(janela).selectOption({ label: competencia === '01/2027' ? 'Guia CBS' : 'Guia COFINS' });
        await print(page, imagem);
      }
    }
  });

  test('Supervisora: guia do IBS de 01/2027 já pronta, e a revisão também não oferece PIS nem COFINS', async ({ page }) => {
    await entrar(page, SUPERVISORA); // a revisão, na janela, é de quem opera a Conferência (D549)
    // Guia pronta, sem publicar: pela API, como chega da importação (a tela não guarda guia, D542)
    const id = await rotinaDe('01/2027');
    const tipos = (await (await page.request.get('/api/interno/tipos-entrega')).json()) as { id: string; nome: string }[];
    const { csrfToken } = (await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const r = await page.request.post(`/api/interno/rotinas/${id}/entregas`, {
      headers: { 'x-csrf-token': csrfToken },
      multipart: { tipoEntregaId: tipos.find((t) => t.nome === 'Guia IBS')!.id, titulo: 'IBS 01/2027 (roteiro 92)', prontaParaEnvio: 'true', arquivo: { name: 'guia.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Guia sintética', ['Roteiro 92']) } },
    });
    expect(r.status(), await r.text()).toBe(201);
    // Aguardando o cliente, a guia não sai: a revisão só aparece com a apuração iniciada
    const inicio = await page.request.post(`/api/interno/rotinas/${id}/status`, { headers: { 'x-csrf-token': csrfToken }, data: { para: 'EM_ANDAMENTO', justificativa: 'Roteiro 92: apuração feita fora do portal.' } });
    expect(inicio.status(), await inicio.text()).toBe(200);
    const rotina = await rotinaNaJanela(page, id);
    const entrega = rotina.getByTestId('documento-anexado').filter({ hasText: 'IBS 01/2027 (roteiro 92)' });
    await expect(entrega).toContainText('(Guia IBS)');
    // D558 — um documento pronto: o botão de publicar da rotina já abre a revisão
    await expect(rotina.getByTestId('publicar-prontas')).toHaveText('Publicar o documento pronto');
    await rotina.getByTestId('publicar-prontas').click();
    const revisao = page.getByRole('dialog', { name: 'Revisar e publicar' });
    await expect(tipo(revisao).locator('option:checked')).toHaveText('Guia IBS');
    expect(await opcoes(revisao)).toEqual(DEPOIS);
    await print(page, '578-revisar-guia-ibs');
  });
});
