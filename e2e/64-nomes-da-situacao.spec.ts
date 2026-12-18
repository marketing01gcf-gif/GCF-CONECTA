import { expect, test, type Page } from '@playwright/test';
import { abrirVerMais, apiComo, entrar, print } from './apoio';

/**
 * D357 (GN7) — "Concluída" queria dizer três coisas: a guia publicada (Gestão e Indicadores), o recebimento confirmado
 * (selo do Painel) e a guia paga (cliente). Agora cada situação tem um nome, o mesmo em todas as telas: "Guia
 * disponível", "Recebimento confirmado" e "Pago". Os números da Gestão e do Painel batem. Dados SINTÉTICOS do seed,
 * escolhidos pela API, porque os roteiros anteriores mexem no banco do e2e. Prints a partir do 444.
 */
const NOMES_ANTIGOS = /conclu[ií]d[ao]s?/i;
const sobraLateral = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth');

interface Linha {
  id: string;
  status: string;
  etapa: string;
  atraso: string | null;
  divergenciasAbertas: number;
  divergenciaMaisGrave: string | null;
  empresa: { id: string; razaoSocial: string };
  rotina: { nome: string };
}
interface RotinaDoCliente {
  id: string;
  etapaCliente: { etapa: string; titulo: string };
}

/** O nome esperado no selo da equipe e no passo do cliente, pela mesma regra (sem divergência na frente). */
const nomeEsperado = (l: Linha) => (l.etapa === 'PAGO' ? 'Pago' : l.status === 'RECEBIMENTO_CONFIRMADO' ? 'Recebimento confirmado' : 'Guia disponível');

test('D357: Gestão — "Guia disponível" diz quantas o cliente já confirmou, e o Painel mostra os dois números', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, 'gestor@gcf.local');
  const { gestao } = (await (await page.request.get('/api/interno/visao-geral')).json()) as { gestao: { visaoGeral: { rotinas: number; concluidas: number; confirmadas: number } } };
  const { rotinas, concluidas, confirmadas } = gestao.visaoGeral;
  expect(confirmadas, 'o seed tem recebimento confirmado na competência mais recente').toBeGreaterThan(0);

  await page.goto('/interno/gestao');
  const cartao = page.getByTestId('indicador-concluidas');
  await expect(cartao).toContainText(/Guia disponível em \d{2}\/\d{4}/);
  await expect(cartao).toContainText(`${concluidas} de ${rotinas} rotinas · ${confirmadas} confirmada`);
  await print(page, '444-gestao-guia-disponivel');

  await cartao.click();
  await expect(page).toHaveURL(/\/interno\/painel\?competencia=/);
  await abrirVerMais(page, 'situacoes');
  const situacao = (nome: string) => page.getByTestId('cartoes-painel').getByRole('button', { name: new RegExp(`^${nome}`) }).getByTestId('valor-contador');
  await expect(situacao('Recebimento confirmado')).toHaveText(String(confirmadas));
  await expect(situacao('Guia disponível')).toHaveText(String(concluidas - confirmadas));
  await print(page, '445-painel-nomes-da-situacao');
});

test('D357: a mesma rotina tem o mesmo nome no selo da equipe e no passo do cliente', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const admin = await apiComo('admin@gcf.local');
  const { itens } = (await (await admin.get('/api/interno/painel?competencia=todas&minhaCarteira=false&porPagina=200&busca=Empresa%20Alfa')).json()) as { itens: Linha[] };
  await admin.dispose();
  // O selo mostra a situação da entrega quando não há atraso nem divergência que conte
  const entregues = itens.filter((l) => ['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'].includes(l.status) && !l.atraso && (l.divergenciasAbertas === 0 || l.divergenciaMaisGrave === 'INFORMATIVA'));
  const paga = entregues.find((l) => l.etapa === 'PAGO');
  expect(paga, 'o seed tem rotina da Alfa com o pagamento informado').toBeTruthy();

  // Equipe: o selo de cada rotina entregue da Alfa
  await entrar(page, 'admin@gcf.local');
  await page.goto('/interno/painel?competencia=todas&minhaCarteira=false&busca=Empresa%20Alfa');
  const empresa = page.getByTestId('linha-empresa').first();
  await expect(empresa).toBeVisible();
  if ((await empresa.getByTestId('abrir-empresa').getAttribute('aria-expanded')) !== 'true') await empresa.getByTestId('abrir-empresa').click();
  for (const l of entregues) {
    const linha = page.getByTestId('linha-rotina').filter({ has: page.locator(`a[href="/interno/rotinas/${l.id}"]`) }).first();
    await expect(linha.getByTestId('status-principal'), l.rotina.nome).toHaveText(nomeEsperado(l));
  }
  await print(page, '446-painel-selos-da-alfa');

  // Cliente: o mesmo nome no passo (a guia recebida e ainda sem pagamento continua pedindo ação dele: "Guia disponível")
  await page.context().clearCookies();
  await entrar(page, 'responsavel@alfa.local');
  const passos = new Set<string>();
  for (const l of entregues) {
    const r = (await (await page.request.get(`/api/cliente/empresas/${l.empresa.id}/rotinas/${l.id}`)).json()) as RotinaDoCliente;
    if (r.etapaCliente.etapa === 'CONCLUIDO') expect(r.etapaCliente.titulo, l.rotina.nome).toBe(nomeEsperado(l));
    else expect(r.etapaCliente.titulo).toMatch(/^(Guia|Documento) disponível$/);
    passos.add(r.etapaCliente.titulo);
  }
  expect([...passos]).toContain('Pago');
  await page.goto(`/empresas/${paga!.empresa.id}/rotinas/${paga!.id}`);
  const passo = page.getByTestId('passo-do-cliente');
  await expect(passo.getByRole('heading', { name: 'Pago', exact: true })).toBeVisible();
  await expect(passo).toContainText('Tudo certo nesta competência.');
  await print(page, '447-cliente-passo-pago');
});

test('D357: "concluída" não aparece como situação em nenhuma tela da equipe', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, 'admin@gcf.local');
  const { itens } = (await (await page.request.get('/api/interno/painel?minhaCarteira=false&porPagina=1&busca=Empresa%20Alfa')).json()) as { itens: Linha[] };
  for (const tela of ['gestao', 'painel?minhaCarteira=false', 'indicadores', 'competencias', 'calendario', `empresas/${itens[0].empresa.id}`]) {
    await page.goto(`/interno/${tela}`);
    await page.waitForLoadState('networkidle');
    if (tela === 'gestao') await abrirVerMais(page, 'situacao');
    if (tela.startsWith('empresas/')) {
      await page.getByRole('tab', { name: 'Histórico por competência' }).click();
      await expect(page.getByRole('columnheader', { name: 'Recebimento confirmado em' })).toBeVisible();
    }
    await expect(page.locator('main'), tela).not.toContainText(NOMES_ANTIGOS);
  }
  await page.goto('/interno/indicadores');
  await expect(page.getByTestId('indicadores-principais')).toContainText('Guia disponível');
  await expect(page.getByRole('heading', { name: 'Guia disponível por responsável' })).toBeVisible();
  await print(page, '448-indicadores-guia-disponivel');
});

test('D357: celular — o cliente vê "Pago ou confirmado" nas Rotinas, e as telas cabem de 360 a 414 px', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 'responsavel@alfa.local');
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const alfa = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
  for (const tela of [`/empresas/${alfa}`, `/empresas/${alfa}?competencia=2026-10`, `/empresas/${alfa}/rotinas`, `/empresas/${alfa}/documentos`, `/empresas/${alfa}/calendario`]) {
    for (const largura of [360, 390, 414]) {
      await page.setViewportSize({ width: largura, height: 844 });
      await page.goto(tela);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('main'), tela).not.toContainText(NOMES_ANTIGOS);
      expect(await sobraLateral(page), `${tela} em ${largura} px`).toBeLessThanOrEqual(0);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/empresas/${alfa}/rotinas`);
  await expect(page.getByTestId('filtro-rotinas-celular')).toContainText('Pago ou confirmado');
  await print(page, '449-cliente-inicio-pago-ou-confirmado-390');

  await page.context().clearCookies();
  await entrar(page, 'gestor@gcf.local');
  for (const largura of [360, 390, 414]) {
    await page.setViewportSize({ width: largura, height: 844 });
    for (const tela of ['/interno/gestao', '/interno/painel', '/interno/indicadores']) {
      await page.goto(tela);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('main'), tela).not.toContainText(NOMES_ANTIGOS);
      expect(await sobraLateral(page), `${tela} em ${largura} px`).toBeLessThanOrEqual(0);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/interno/gestao');
  await expect(page.getByTestId('indicador-concluidas')).toContainText('Guia disponível em');
  await print(page, '450-gestao-guia-disponivel-390');
});
