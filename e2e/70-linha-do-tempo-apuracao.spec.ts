import { expect, test, type Page } from '@playwright/test';
import { pdfDasSintetico } from '../prisma/seed-util';
import { apiComo, entrar, print } from './apoio';
import { ANA, GESTORA, SUPERVISORA, api, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * Linha do tempo da apuração (D500 a D505): 5 etapas que a equipe confirma uma por vez, a última só com os arquivos da
 * entrega conferidos pelo sistema (CNPJ e mês). Quem marca é quem trabalha na rotina; a Gestora só vê e o cliente não vê.
 * Dados SINTÉTICOS do seed e PDFs criados aqui. Prints 469 a 475.
 */
interface Linha {
  id: string;
  status: string;
  etapasApuracao: number;
  empresa: { id: string; razaoSocial: string; cnpj: string };
}

const CHAVES = ['BAIXAR_NOTAS', 'IMPORTAR_NOTAS', 'APURACAO', 'DIFAL', 'ARQUIVOS'];

test.describe.serial('Linha do tempo da apuração', () => {
  let rotina: Linha;

  /** Uma rotina da Ana em andamento, do zero: a Supervisora desfaz as etapas e cancela os arquivos que o seed deixou, pela API. */
  test.beforeAll(async () => {
    const supervisora = await apiComo(SUPERVISORA);
    const daAna = ((await (await (await apiComo(ANA)).get('/api/interno/painel?status=EM_ANDAMENTO&porPagina=100')).json()) as { itens: Linha[] }).itens;
    rotina = [...daAna].sort((a, b) => a.etapasApuracao - b.etapasApuracao)[0];
    const { csrfToken } = (await (await supervisora.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const { entregas } = (await (await supervisora.get(`/api/interno/rotinas/${rotina.id}`)).json()) as { entregas: { id: string; status: string }[] };
    for (const e of entregas.filter((e) => e.status !== 'CANCELADA')) {
      const r = await supervisora.post(`/api/interno/entregas/${e.id}/cancelar`, { headers: { 'x-csrf-token': csrfToken }, data: { motivo: 'Roteiro 70: começar do zero' } });
      expect(r.status(), await r.text()).toBe(200);
    }
    for (let n = rotina.etapasApuracao; n > 0; n--) {
      const r = await supervisora.post(`/api/interno/rotinas/${rotina.id}/apuracao/desfazer`, { headers: { 'x-csrf-token': csrfToken }, data: { etapa: CHAVES[n - 1], motivo: 'Roteiro 70: começar do zero' } });
      expect(r.status(), await r.text()).toBe(200);
    }
  });

  const das = (mes: number) => pdfDasSintetico({ cnpj: rotina.empresa.cnpj, razaoSocial: rotina.empresa.razaoSocial, ano: 2026, mes, vencimento: new Date('2026-12-21T00:00:00Z'), valorCentavos: 70000 + mes, numeroDocumento: '07.20.26314.5873691-2' });
  const situacoes = (page: Page) => Promise.all(CHAVES.map((c) => page.getByTestId(`etapa-${c}`).getAttribute('data-situacao')));
  const abrirRotina = async (page: Page) => {
    await page.goto(`/interno/rotinas/${rotina.id}`);
    await esperarTela(page);
  };

  async function prepararArquivo(page: Page, nome: string, mes: number) {
    await page.getByRole('button', { name: 'Publicar entrega' }).first().click();
    const janela = page.getByRole('dialog', { name: 'Publicar entrega' });
    await janela.getByLabel('Título').fill(nome);
    await janela.getByText('Salvar como pronta para envio').click();
    await janela.locator('input[type=file]').setInputFiles({ name: `${nome}.pdf`, mimeType: 'application/pdf', buffer: das(mes) });
    await janela.getByRole('button', { name: 'Salvar como pronta para envio' }).click();
    await expect(janela).toBeHidden();
  }

  test('o fiscal marca uma etapa por vez, e a linha do tempo muda na hora', async ({ page }) => {
    await entrar(page, ANA);
    await abrirRotina(page);
    expect(await situacoes(page)).toEqual(['ATUAL', 'BLOQUEADA', 'BLOQUEADA', 'BLOQUEADA', 'BLOQUEADA']);
    await expect(page.getByTestId('feito')).toHaveCount(1);
    await print(page, '469-linha-do-tempo-comeco');
    for (const [i, nome] of ['Baixar ou colocar as notas (Dropbox)', 'Importar as notas para o Domínio', 'Apuração', 'Verificar DIFAL'].entries()) {
      await page.getByRole('button', { name: `Feito: ${nome}` }).click();
      await expect(page.getByTestId('progresso-da-rotina')).toHaveText(`${i + 1} de 5`);
      const etapa = page.getByTestId(`etapa-${CHAVES[i]}`);
      await expect(etapa).toHaveAttribute('data-situacao', 'CONCLUIDA');
      await expect(etapa).toContainText(/10\/12\/2026.*Ana Fiscal/);
      await expect(page.getByTestId(`etapa-${CHAVES[i + 1]}`)).toHaveAttribute('data-situacao', 'ATUAL');
    }
    // Desfazer é do Supervisor e do Administrador
    await expect(page.getByTestId('desfazer-etapa')).toHaveCount(0);
    // A etapa da rotina continua a mesma
    expect(((await (await page.request.get(`/api/interno/rotinas/${rotina.id}`)).json()) as Linha).status).toBe('EM_ANDAMENTO');
  });

  test('verificação dos arquivos: sem arquivo não conclui; com o mês errado mostra o motivo; com o certo, conclui', async ({ page }) => {
    await entrar(page, ANA);
    await abrirRotina(page);
    const etapa = page.getByTestId('etapa-ARQUIVOS');
    await expect(etapa).toContainText('Anexe os arquivos da entrega');
    await expect(page.getByTestId('feito')).toBeDisabled();

    await prepararArquivo(page, 'Guia do mes errado', 9);
    await expect(etapa.getByTestId('arquivo-conferido')).toHaveAttribute('data-situacao', 'NAO_CONFERE');
    await expect(etapa).toContainText('é de 09/2026, e a rotina é de 11/2026');
    await expect(page.getByTestId('feito')).toBeDisabled();
    await print(page, '470-linha-do-tempo-arquivo-de-outro-mes');
    // A API também recusa
    expect(await api(page, 'POST', `/api/interno/rotinas/${rotina.id}/apuracao/ARQUIVOS/feito`)).toBe(422);

    const entrega = page.getByRole('listitem').filter({ hasText: 'Guia do mes errado' }).filter({ has: page.getByRole('button', { name: 'Cancelar' }) });
    await entrega.getByRole('button', { name: 'Cancelar' }).click();
    const cancelar = page.getByRole('dialog', { name: 'Cancelar entrega' });
    await cancelar.getByLabel('Motivo').fill('Guia do mês errado');
    await cancelar.getByRole('button', { name: 'Cancelar entrega' }).click();
    await expect(cancelar).toBeHidden();

    await prepararArquivo(page, 'Guia do mes certo', 11);
    await expect(etapa.getByTestId('arquivo-conferido')).toHaveAttribute('data-situacao', 'CONFERE');
    await page.getByTestId('feito').click();
    await expect(page.getByTestId('progresso-da-rotina')).toHaveText('5 de 5');
    expect(await situacoes(page)).toEqual(Array(5).fill('CONCLUIDA'));
    await print(page, '471-linha-do-tempo-concluida');
  });

  test('a Supervisora desfaz só a última, com motivo; a Gestora só vê', async ({ page, browser }) => {
    await entrar(page, SUPERVISORA);
    await abrirRotina(page);
    await expect(page.getByTestId('desfazer-etapa')).toHaveCount(1);
    await page.getByRole('button', { name: 'Desfazer: Verificação dos arquivos' }).click();
    const janela = page.getByRole('dialog', { name: 'Desfazer a última etapa' });
    await expect(janela.getByRole('button', { name: 'Desfazer etapa' })).toBeDisabled();
    await janela.getByLabel('Motivo').fill('Falta a guia complementar');
    await print(page, '472-linha-do-tempo-desfazer');
    await janela.getByRole('button', { name: 'Desfazer etapa' }).click();
    await expect(page.getByTestId('progresso-da-rotina')).toHaveText('4 de 5');

    const outra = await (await browser.newContext()).newPage();
    await entrar(outra, GESTORA);
    await abrirRotina(outra);
    await expect(outra.getByTestId('progresso-da-rotina')).toHaveText('4 de 5');
    await expect(outra.getByTestId('feito')).toHaveCount(0);
    await expect(outra.getByTestId('desfazer-etapa')).toHaveCount(0);
    expect(await api(outra, 'POST', `/api/interno/rotinas/${rotina.id}/apuracao/ARQUIVOS/feito`)).toBe(403);
    expect(await api(outra, 'POST', `/api/interno/rotinas/${rotina.id}/apuracao/desfazer`, { etapa: 'DIFAL', motivo: 'Não pode' })).toBe(403);
    await outra.context().close();
  });

  test('progresso e filtro por etapa no Painel; "Apurações em andamento" em Minhas atividades', async ({ page }) => {
    await entrar(page, ANA);
    await page.goto('/interno/painel');
    await esperarTela(page);
    const filtro = page.getByLabel('Etapa da apuração');
    if (!(await filtro.isVisible())) await page.getByRole('button', { name: /^Filtros/ }).click();
    const opcao = (await filtro.locator('option[value="ARQUIVOS"]').innerText()).trim();
    const esperadas = Number(/\((\d+)\)$/.exec(opcao)![1]);
    expect(esperadas).toBeGreaterThan(0);
    await filtro.selectOption('ARQUIVOS');
    await expect(page).toHaveURL(/etapaApuracao=ARQUIVOS/);
    await expect(page.getByTestId('filtro-em-uso')).toHaveText(/Etapa da apuração: Verificação dos arquivos/);
    await expect(page.getByText(`${esperadas} rotina(s)`).first()).toBeVisible();
    // Com poucas empresas no resultado, a lista já vem aberta
    const progressos = page.getByTestId('progresso-apuracao').filter({ visible: true });
    if ((await progressos.count()) === 0) await page.getByTestId('abrir-todas-empresas').click();
    await expect(progressos.first()).toBeVisible();
    for (const p of await progressos.allInnerTexts()) expect(p).toContain('4 de 5');
    await print(page, '473-painel-filtro-etapa-da-apuracao');

    await page.goto('/interno/minha-carteira');
    await esperarTela(page);
    await page.getByTestId('gaveta-apuracoes').click();
    const lista = page.getByTestId('carteira-apuracoes');
    await expect(lista.getByTestId('progresso-apuracao').first()).toContainText(/\d de 5 ?· /);
    await print(page, '474-minhas-atividades-apuracoes');
    const total = Number(/\((\d+)\)/.exec(await page.getByTestId('gaveta-apuracoes').innerText())![1]);
    await page.getByRole('link', { name: 'Ver todas no Painel' }).first().click();
    await expect(page).toHaveURL(/etapaApuracao=EM_CURSO/);
    await expect(page.getByText(`${total} rotina(s)`).first()).toBeVisible();
  });

  test('celular: lista vertical e o "Feito" na barra de ações, perto do polegar', async ({ browser }) => {
    const supervisora = await apiComo(SUPERVISORA);
    const { csrfToken } = (await (await supervisora.get('/api/auth/csrf')).json()) as { csrfToken: string };
    expect((await supervisora.post(`/api/interno/rotinas/${rotina.id}/apuracao/desfazer`, { headers: { 'x-csrf-token': csrfToken }, data: { etapa: 'DIFAL', motivo: 'Roteiro 70: celular' } })).status()).toBe(200);

    const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', reducedMotion: 'reduce' });
    const page = await contexto.newPage();
    await entrar(page, ANA);
    await abrirRotina(page);
    const principal = page.getByTestId('acao-principal-rotina');
    await expect(principal).toHaveText('Feito: Verificar DIFAL');
    // Um "Feito" só: o da barra, com 48 px, dentro da tela
    await expect(page.getByTestId('feito')).toHaveCount(0);
    const caixa = (await principal.boundingBox())!;
    expect(caixa.height).toBeGreaterThanOrEqual(48);
    expect(caixa.y + caixa.height).toBeLessThanOrEqual(780);
    await semRolagemLateral(page, 'rotina 360');
    await page.getByTestId('linha-do-tempo-apuracao').scrollIntoViewIfNeeded();
    await print(page, '475-linha-do-tempo-celular');
    await principal.tap();
    await expect(page.getByTestId('progresso-da-rotina')).toHaveText('4 de 5');
    // O arquivo já conferido libera a última etapa
    await expect(principal).toHaveText('Feito: Verificar arquivos');
    await page.goto('/interno/painel');
    await esperarTela(page);
    await page.getByTestId('botao-filtros').tap();
    await expect(page.getByTestId('painel-filtros').getByLabel('Etapa da apuração')).toBeVisible();
    await page.keyboard.press('Escape');
    await semRolagemLateral(page, 'painel 360');
    await contexto.close();
  });

  test('o cliente não vê a linha do tempo', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const { empresas } = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
    const alfa = empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!;
    const painel = (await (await page.request.get(`/api/cliente/empresas/${alfa.id}/dashboard`)).json()) as { rotinas: { id: string }[] };
    for (const { id } of painel.rotinas) {
      expect(await (await page.request.get(`/api/cliente/empresas/${alfa.id}/rotinas/${id}`)).text()).not.toMatch(/etapasApuracao|BAIXAR_NOTAS|DIFAL_/);
    }
    await page.goto(`/empresas/${alfa.id}/rotinas/${painel.rotinas[0].id}`);
    await esperarTela(page);
    await expect(page.getByText('Linha do tempo da apuração')).toHaveCount(0);
    expect(await api(page, 'POST', `/api/interno/rotinas/${rotina.id}/apuracao/BAIXAR_NOTAS/feito`)).toBe(403);
  });
});
