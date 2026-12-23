import { expect, test, type APIRequestContext } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';

/**
 * Ajustes de 10/12 — item 2 (D257): as notificações não lidas do CLIENTE ao entrar não podem ser fechadas.
 * Sem X, Esc, clique fora e "Marcar como lidas". Desde a confirmação de leitura, clicar numa notificação abre uma
 * JANELA FLUTUANTE com o título, a data e o texto completo; só "Li e estou ciente" marca como lida (sem navegar).
 * Com link, depois de confirmar aparece "Ir para …" (opcional). A janela volta na próxima tela enquanto houver não
 * lidas dentre as mostradas. "Sair" fica dentro da janela. A janela da EQUIPE não mudou (roteiro 20). Dados SINTÉTICOS.
 */

async function csrf(ctx: APIRequestContext) {
  return { 'X-CSRF-Token': ((await (await ctx.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken };
}

/** Empresa Alfa do cliente e todas as notificações dela marcadas como lidas (ponto de partida conhecido). */
async function zerarAvisosDaAlfa() {
  const cli = await apiComo('responsavel@alfa.local');
  const me = (await (await cli.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const alfaId = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
  expect((await cli.post(`/api/notificacoes/ler-todas?empresaId=${alfaId}`, { headers: await csrf(cli) })).status()).toBe(200);
  await cli.dispose();
  return alfaId;
}

/** A Fiscal da Alfa pede documentos ao cliente: cada pedido gera uma notificação para ele. */
async function pedirDocumentos(titulos: string[]) {
  const ana = await apiComo('fiscal1@gcf.local');
  const painel = (await (await ana.get('/api/interno/painel?competencia=2026-11&busca=Empresa%20Alfa&porPagina=50')).json()) as { itens: { id: string }[] };
  const tipos = (await (await ana.get('/api/interno/tipos-documento')).json()) as { id: string; nome: string; ativo: boolean }[];
  const tipo = tipos.find((t) => t.ativo && t.nome !== 'Outro documento')!;
  for (const titulo of titulos) {
    const r = await ana.post(`/api/interno/rotinas/${painel.itens[0].id}/solicitacoes`, { headers: await csrf(ana), data: { tipoDocumentoId: tipo.id, titulo } });
    expect(r.status(), await r.text()).toBe(201);
  }
  await ana.dispose();
}

async function naoLidasDaAlfa(ctx: APIRequestContext, alfaId: string) {
  return ((await (await ctx.get(`/api/notificacoes?naoLidas=true&empresaId=${alfaId}&porPagina=20`)).json()) as { total: number }).total;
}

test.describe.serial('Cliente: notificações ao entrar não podem ser fechadas', () => {
  test('com 2 não lidas, Esc e clique fora não fecham; só confirmando a leitura das duas o cliente segue', async ({ page }) => {
    const alfaId = await zerarAvisosDaAlfa();
    await pedirDocumentos(['Extrato bancário de novembro (teste e2e)', 'Notas de serviço de novembro (teste e2e)']);

    const pedidoAvisos = page.waitForRequest((r) => /\/api\/notificacoes\?/.test(r.url()) && r.url().includes('naoLidas=true'));
    await entrar(page, 'responsavel@alfa.local', { avisosAoEntrar: true });
    // Escopo da empresa aberta (?empresaId= da Alfa), o mesmo do sino
    expect(new URL((await pedidoAvisos).url()).searchParams.get('empresaId')).toBe(alfaId);
    const janela = page.getByTestId('avisos-obrigatorios');
    await expect(janela).toBeVisible();
    await expect(janela).toContainText('Você tem 2 notificações não lidas');
    await expect(janela.getByTestId('aviso-obrigatorio')).toHaveCount(2);
    await expect(janela.getByTestId('aviso-abrir')).toHaveCount(2);
    // Sem "Fechar", sem X e sem "Marcar como lidas"; o "Sair" continua ali
    await expect(janela.getByRole('button', { name: 'Fechar' })).toHaveCount(0);
    await expect(janela.getByRole('button', { name: /Marcar como lidas/ })).toHaveCount(0);
    await expect(janela.getByRole('link', { name: 'Ver todas' })).toHaveCount(0);
    await expect(janela.getByTestId('avisos-sair')).toBeVisible();
    await print(page, '292-cliente-avisos-nao-fecham');

    // Esc e clique fora não fecham
    await page.keyboard.press('Escape');
    await expect(janela).toBeVisible();
    await page.getByTestId('avisos-obrigatorios-fundo').click({ position: { x: 5, y: 5 } });
    await expect(janela).toBeVisible();
    // Ir para outra tela pelo endereço: a janela volta
    await page.goto(`/empresas/${alfaId}/calendario`);
    await expect(page.getByTestId('avisos-obrigatorios')).toBeVisible();
    await expect(page.getByTestId('aviso-obrigatorio')).toHaveCount(2);

    // Abrir a primeira: janela flutuante com o texto completo, SEM navegar e SEM marcar como lida
    const enderecoAntes = page.url();
    await page.getByTestId('aviso-abrir').first().click();
    const flutuante = page.getByTestId('aviso-janela');
    await expect(flutuante).toBeVisible();
    await expect(flutuante.getByRole('heading')).toContainText(/Novo documento solicitado — (Extrato bancário|Notas de serviço) de novembro \(teste e2e\)/);
    await expect(flutuante.getByTestId('aviso-data')).toBeVisible();
    await expect(flutuante.getByTestId('aviso-texto-completo')).toContainText('A equipe fiscal solicitou "');
    await expect(flutuante.getByTestId('aviso-ir-para')).toHaveCount(0);
    expect(page.url()).toBe(enderecoAntes);
    // A janela flutuante também não fecha por Esc nem por clique fora
    await page.keyboard.press('Escape');
    await page.getByTestId('aviso-janela-fundo').click({ position: { x: 5, y: 5 } });
    await expect(flutuante).toBeVisible();
    expect(await naoLidasDaAlfa(page.request, alfaId)).toBe(2);

    // "Li e estou ciente": lida e confirmada; com link, aparece "Ir para …" (opcional)
    await flutuante.getByTestId('aviso-confirmar').click();
    await expect(flutuante).toContainText('Leitura confirmada.');
    await expect(flutuante.getByTestId('aviso-ir-para')).toHaveText('Ver o que foi pedido');
    await expect(flutuante.getByTestId('aviso-voltar')).toHaveText('Voltar à lista');
    expect(await naoLidasDaAlfa(page.request, alfaId)).toBe(1);
    // "Ir para …" leva ao link; como ainda há uma não lida, a lista volta na tela seguinte, só com ela
    await flutuante.getByTestId('aviso-ir-para').click();
    // D524 — o link antigo de Documentos leva ao Início, na lista dos documentos pedidos
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}#documentos-pedidos$`));
    await expect(page.getByTestId('avisos-obrigatorios')).toBeVisible();
    await expect(page.getByTestId('aviso-obrigatorio')).toHaveCount(1);
    await expect(page.getByTestId('avisos-obrigatorios')).toContainText('Você tem 1 notificação não lida');
    await print(page, '293-cliente-avisos-volta-com-a-restante');

    // A segunda: abrir, confirmar e "Continuar" (não sobrou nenhuma): a janela some de vez
    await page.getByTestId('aviso-abrir').click();
    await page.getByTestId('aviso-confirmar').click();
    await expect(page.getByTestId('aviso-voltar')).toHaveText('Continuar');
    await page.getByTestId('aviso-voltar').click();
    await expect(page.getByTestId('aviso-janela')).toHaveCount(0);
    await expect(page.getByTestId('avisos-obrigatorios')).toHaveCount(0);
    expect(await naoLidasDaAlfa(page.request, alfaId)).toBe(0);
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await expect(page.getByTestId('avisos-obrigatorios')).toHaveCount(0);
    await print(page, '294-cliente-segue-depois-de-abrir');
  });

  test('sem link: a janela flutuante mostra o texto completo e, confirmada, volta direto à lista; "Sair" funciona', async ({ page }) => {
    const alfaId = await zerarAvisosDaAlfa();
    await pedirDocumentos(['Folha de pagamento de novembro (teste e2e)', 'Relatório de vendas de novembro (teste e2e)']);
    // Simula avisos SEM link (ex.: comunicado geral): a resposta da lista vem sem o campo "link"
    await page.route(/\/api\/notificacoes\?/, async (route) => {
      const resposta = await route.fetch();
      const corpo = (await resposta.json()) as { itens?: { link: string | null }[] };
      for (const n of corpo.itens ?? []) n.link = null;
      await route.fulfill({ response: resposta, json: corpo });
    });

    await entrar(page, 'responsavel@alfa.local', { avisosAoEntrar: true });
    const janela = page.getByTestId('avisos-obrigatorios');
    await expect(janela.getByTestId('aviso-obrigatorio')).toHaveCount(2);
    await janela.getByTestId('aviso-abrir').first().click();
    const flutuante = page.getByTestId('aviso-janela');
    await expect(flutuante.getByTestId('aviso-texto-completo')).toContainText('A equipe fiscal solicitou "');
    await expect(flutuante.getByTestId('aviso-confirmar')).toHaveText('Li e estou ciente');
    await print(page, '295-cliente-aviso-sem-link-texto-completo');
    // Sem link: confirmada, a janela flutuante fecha e a lista segue com a próxima (sem "Ir para …")
    await flutuante.getByTestId('aviso-confirmar').click();
    await expect(flutuante).toHaveCount(0);
    await expect(janela.getByTestId('aviso-obrigatorio')).toHaveCount(1);
    await expect(janela).toContainText('Você tem 1 notificação não lida');
    expect(await naoLidasDaAlfa(page.request, alfaId)).toBe(1);

    // O cliente nunca fica preso: "Sair" dentro da janela
    await janela.getByTestId('avisos-sair').click();
    await expect(page).toHaveURL(/\/login/);

    // Entrando de novo, só a que falta; confirmada, a janela some de vez
    await entrar(page, 'responsavel@alfa.local', { avisosAoEntrar: true });
    await expect(janela.getByTestId('aviso-obrigatorio')).toHaveCount(1);
    await janela.getByTestId('aviso-abrir').click();
    await flutuante.getByTestId('aviso-confirmar').click();
    await expect(flutuante).toHaveCount(0);
    await expect(janela).toHaveCount(0);
    expect(await naoLidasDaAlfa(page.request, alfaId)).toBe(0);
  });
});
