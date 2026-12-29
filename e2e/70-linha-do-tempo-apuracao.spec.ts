import { expect, test, type Page } from '@playwright/test';
import { progressoDaApuracao } from '../shared/apuracao';
import type { RespostaChecklistEmpresas } from '../shared/checklistEmpresa';
import { pdfDasSintetico } from '../prisma/seed-util';
import { apiComo, entrar, print } from './apoio';
import { ANA, GESTORA, SUPERVISORA, api, esperarTela, linhaDoTempo, marcarPasso, semRolagemLateral, zerarLinhaDoTempo } from './apoioPerfis';

/**
 * Linha do tempo única (D544), na janela da rotina (D549). Os arquivos só com o CNPJ e o mês conferidos; desfazer,
 * só o último passo e com motivo, pela Supervisora; a Gestora só vê, e o cliente não vê. Para o Fiscal, na janela: roteiro 96.
 * Dados SINTÉTICOS do seed e PDFs criados aqui. Prints 469 a 475.
 */
interface Linha {
  id: string;
  status: string;
  etapasApuracao: number;
  empresa: { id: string; razaoSocial: string; cnpj: string };
}

test.describe.serial('Linha do tempo na página da rotina', () => {
  let rotina: Linha;

  /** Uma rotina em andamento, a única da empresa no mês, do zero: a Supervisora desfaz os passos e cancela os arquivos do seed. */
  test.beforeAll(async () => {
    const supervisora = await apiComo(SUPERVISORA);
    const ana = await apiComo(ANA);
    const { itens: empresas } = (await (await ana.get('/api/interno/checklist-empresas?competencia=2026-11')).json()) as RespostaChecklistEmpresas;
    const comUma = new Set(empresas.filter((e) => e.rotinas.length === 1 && e.documentos.faltamDeOutroResponsavel === 0).map((e) => e.id));
    const { itens } = (await (await ana.get('/api/interno/painel?competencia=2026-11&status=EM_ANDAMENTO&porPagina=100')).json()) as { itens: Linha[] };
    rotina = itens.find((r) => comUma.has(r.empresa.id))!;
    expect(rotina, 'uma rotina em andamento, a única da empresa').toBeTruthy();
    const { csrfToken } = (await (await supervisora.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const { entregas } = (await (await supervisora.get(`/api/interno/rotinas/${rotina.id}`)).json()) as { entregas: { id: string; status: string }[] };
    for (const e of entregas.filter((e) => e.status !== 'CANCELADA')) {
      const r = await supervisora.post(`/api/interno/entregas/${e.id}/cancelar`, { headers: { 'x-csrf-token': csrfToken }, data: { motivo: 'Roteiro 70: começar do zero' } });
      expect(r.status(), await r.text()).toBe(200);
    }
    await zerarLinhaDoTempo(supervisora, rotina.empresa.id);
    await Promise.all([supervisora.dispose(), ana.dispose()]);
  });

  const das = (mes: number) => pdfDasSintetico({ cnpj: rotina.empresa.cnpj, razaoSocial: rotina.empresa.razaoSocial, ano: 2026, mes, vencimento: new Date('2026-12-21T00:00:00Z'), valorCentavos: 70000 + mes, numeroDocumento: '07.20.26314.5873691-2' });
  const abrirRotina = async (page: Page) => {
    await page.goto(`/interno/rotinas/${rotina.id}`);
    await esperarTela(page);
    await expect(page.getByTestId('checklist-empresa')).toBeVisible();
  };

  /** Guia pronta, sem publicar: pela API, como chega da importação (a tela não guarda guia, D542). */
  async function prepararArquivo(page: Page, nome: string, mes: number) {
    const { csrfToken } = (await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const r = await page.request.post(`/api/interno/rotinas/${rotina.id}/entregas`, {
      headers: { 'x-csrf-token': csrfToken },
      multipart: { tipo: 'GUIA', titulo: nome, vencimento: '2026-12-21', prontaParaEnvio: 'true', arquivo: { name: `${nome}.pdf`, mimeType: 'application/pdf', buffer: das(mes) } },
    });
    expect(r.status(), await r.text()).toBe(201);
    await abrirRotina(page);
  }

  test('a Supervisora marca um passo na página da rotina, e só o último feito tem "Desfazer"', async ({ page }) => {
    await entrar(page, SUPERVISORA);
    await abrirRotina(page);
    await expect(page.getByTestId('desfazer-passo')).toHaveCount(0);
    // Uma linha do tempo só: a das 5 etapas saiu
    await expect(page.getByTestId('linha-do-tempo-apuracao')).toHaveCount(0);
    await print(page, '469-linha-do-tempo-comeco');
    for (const etapa of ['BAIXAR_NOTAS', 'IMPORTAR_NOTAS']) {
      const passo = page.getByTestId(`passo-${etapa}`);
      await passo.getByTestId('feito-passo').click();
      await expect(passo).toHaveAttribute('data-situacao', 'FEITA');
      await expect(passo.getByTestId('desfazer-passo')).toBeVisible();
      await expect(page.getByTestId('desfazer-passo')).toHaveCount(1);
    }
    // A situação da rotina continua a mesma, e as etapas dela andam junto, para os filtros do Painel
    expect(((await (await page.request.get(`/api/interno/rotinas/${rotina.id}`)).json()) as Linha).status).toBe('EM_ANDAMENTO');
  });

  test('passo dos arquivos: sem arquivo não conclui; com o mês errado mostra o motivo; com o certo, conclui', async ({ page }) => {
    await entrar(page, SUPERVISORA);
    for (const e of (await linhaDoTempo(page.request, rotina.empresa.id)).etapas.filter((x) => x.situacao === 'A_FAZER' && x.etapa !== 'ENVIAR_ARQUIVOS')) expect(await marcarPasso(page.request, rotina.empresa.id, e.etapa), e.etapa).toMatchObject({ status: 200 });
    await abrirRotina(page);
    const passo = page.getByTestId('passo-ENVIAR_ARQUIVOS');
    await expect(passo).toContainText('Falta anexar os arquivos');
    await expect(passo.getByTestId('feito-passo')).toBeDisabled();

    await prepararArquivo(page, 'Guia do mes errado', 9);
    await expect(passo.getByTestId('arquivo-conferido')).toHaveAttribute('data-situacao', 'NAO_CONFERE');
    await expect(passo).toContainText('é de 09/2026, e a rotina é de 11/2026');
    await expect(passo.getByTestId('feito-passo')).toBeDisabled();
    await expect(page.getByTestId('concluir-com-justificativa')).toHaveCount(0);
    await print(page, '470-linha-do-tempo-arquivo-de-outro-mes');
    // A API também recusa, até com justificativa
    expect((await marcarPasso(page.request, rotina.empresa.id, 'ENVIAR_ARQUIVOS', { justificativa: 'Não pode passar' })).status).toBe(422);

    await page.getByTestId('aba-documentos').click();
    await page.getByRole('button', { name: 'Cancelar: Guia do mes errado' }).click();
    const cancelar = page.getByRole('dialog', { name: 'Cancelar entrega' });
    await cancelar.getByLabel('Motivo').fill('Guia do mês errado');
    await cancelar.getByRole('button', { name: 'Cancelar entrega' }).click();
    await expect(cancelar).toBeHidden();
    await page.getByTestId('aba-etapas').click();

    await prepararArquivo(page, 'Guia do mes certo', 11);
    await expect(passo).toContainText('O CNPJ e o mês dos arquivos conferem');
    await passo.getByTestId('feito-passo').click();
    await expect(passo).toHaveAttribute('data-situacao', 'FEITA');
    // Todos os passos feitos, mas a guia ainda não foi publicada: não está finalizado
    await expect(page.getByTestId('passo-FINALIZADO')).toHaveAttribute('data-situacao', 'A_FAZER');
    await print(page, '471-linha-do-tempo-concluida');
  });

  test('a Supervisora desfaz o último, com motivo; a Gestora só vê', async ({ page, browser }) => {
    await entrar(page, SUPERVISORA);
    await abrirRotina(page);
    const passo = page.getByTestId('passo-ENVIAR_ARQUIVOS');
    await passo.getByTestId('desfazer-passo').click();
    const janela = page.getByRole('dialog', { name: 'Desfazer o último passo' });
    await expect(janela.getByRole('button', { name: 'Desfazer o passo' })).toBeDisabled();
    await janela.getByLabel('Motivo').fill('Falta a guia complementar');
    await print(page, '472-linha-do-tempo-desfazer');
    await janela.getByRole('button', { name: 'Desfazer o passo' }).click();
    await expect(janela).toBeHidden();
    await expect(passo).toHaveAttribute('data-situacao', 'A_FAZER');

    const outra = await (await browser.newContext()).newPage();
    await entrar(outra, GESTORA);
    await abrirRotina(outra);
    for (const botao of ['feito-passo', 'desfazer-passo', 'concluir-com-justificativa']) await expect(outra.getByTestId(botao)).toHaveCount(0);
    // D549: sem ação, ela lê onde foi apurado; o campo para escolher não aparece
    await expect(outra.getByTestId('apurado-em')).toHaveCount(0);
    await expect(outra.getByTestId('checklist-empresa')).toContainText('Apurado em: ');
    expect((await marcarPasso(outra.request, rotina.empresa.id, 'ENVIAR_ARQUIVOS')).status).toBe(403);
    expect(await api(outra, 'POST', `/api/interno/checklist-empresas/${rotina.empresa.id}/APURAR/desfazer`, { competencia: '2026-11', motivo: 'Não pode' })).toBe(403);
    await outra.context().close();
  });

  test('progresso e filtro por etapa na lista; "Apurações em andamento" em Minhas atividades', async ({ page }) => {
    await entrar(page, ANA);
    // D515: em Minhas atividades, o filtro por etapa vem do link e aparece em "Filtros em uso"
    const { total: esperadas, itens } = (await (await page.request.get('/api/interno/painel?competencia=todas&etapaApuracao=ARQUIVOS&porPagina=100')).json()) as { total: number; itens: { rotina: { codigo: string }; etapasApuracao: number }[] };
    expect(esperadas).toBeGreaterThan(0);
    for (const r of itens) expect(progressoDaApuracao({ codigo: r.rotina.codigo, feitas: r.etapasApuracao }).atual).toBe('ARQUIVOS'); // D555
    await page.goto('/interno/painel?competencia=todas&etapaApuracao=ARQUIVOS');
    await esperarTela(page);
    await expect(page).toHaveURL(/etapaApuracao=ARQUIVOS/);
    await expect(page.getByTestId('filtro-em-uso')).toContainText([/Etapa da apuração: Verificação dos arquivos/]);
    await expect(page.getByText(`${esperadas} rotina(s)`).first()).toBeVisible();
    await print(page, '473-painel-filtro-etapa-da-apuracao');
  });

  test('celular da Supervisora: a mesma lista, com botões de 44 px e sem rolagem lateral', async ({ browser }) => {
    const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', reducedMotion: 'reduce' });
    const page = await contexto.newPage();
    await entrar(page, SUPERVISORA);
    await abrirRotina(page);
    for (const b of await page.getByTestId('checklist-empresa').locator('button:visible').all()) expect.soft((await b.boundingBox())!.height, await b.innerText()).toBeGreaterThanOrEqual(44);
    await semRolagemLateral(page, 'rotina 360');
    await page.getByTestId('passo-ENVIAR_ARQUIVOS').scrollIntoViewIfNeeded();
    await print(page, '475-linha-do-tempo-celular');
    await page.goto('/interno/painel');
    await esperarTela(page);
    await page.getByTestId('botao-filtros').tap();
    await expect(page.getByTestId('painel-filtros').getByLabel('Situação')).toBeVisible();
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
    await expect(page.getByText('Linha do tempo da empresa')).toHaveCount(0);
    expect((await marcarPasso(page.request, alfa.id, 'BAIXAR_NOTAS')).status).toBe(403);
    expect((await page.request.get(`/api/interno/checklist-empresas/${alfa.id}?competencia=2026-11`)).status()).toBe(403);
  });
});
