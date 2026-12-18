import path from 'node:path';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';

/**
 * Fiscal no celular (D341 a D343, docs/CELULAR_GESTOR.md, seção 4): as telas do Fiscal em 360, 390, 414 e 740 px (deitado),
 * com as mesmas regras da gestora (roteiro 50) — topo fixo com o título, barra de baixo, tabelas em cartões, abas em
 * "Seção" ou botões, filtros numa folha de baixo, toques de 44 px, campos com letra de 16 px e esqueleto ao carregar — e as
 * ações da rotina perto do polegar. No computador e no tablet nada muda; a carteira do Fiscal continua só dele.
 * Dados SINTÉTICOS do seed. Prints 409 a 415 (e2e/prints/); os antes e depois de cada tela saem do roteiro 54.
 */
const FISCAL = 'fiscal1@gcf.local';
const TELAS_DE_PE = [
  { largura: 360, altura: 780 },
  { largura: 390, altura: 844 },
  { largura: 414, altura: 896 },
] as const;
const DEITADO = { largura: 740, altura: 360 } as const;

async function abrirNoCelular(browser: Browser, largura: number, altura: number, email = FISCAL) {
  const contexto = await browser.newContext({ viewport: { width: largura, height: altura }, isMobile: largura < 768, hasTouch: largura < 768, baseURL: 'http://localhost:3100', locale: 'pt-BR', timezoneId: 'America/Fortaleza', reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await page.addInitScript(`try { localStorage.setItem('gcf:tema', 'claro') } catch (e) {}`);
  await entrar(page, email);
  return page;
}

/** Print só do que cabe na tela, como a pessoa vê no aparelho (o print() do apoio é da página inteira). */
async function printDaTela(page: Page, nome: string) {
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`), animations: 'disabled' });
}

type ItemPainel = { id: string; status: string; empresa: { id: string; razaoSocial: string } };

const csrf = async (api: APIRequestContext) => ({ 'x-csrf-token': ((await (await api.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken });

/**
 * Rotinas da carteira do Fiscal: uma "Em andamento" (publicar), uma que ainda pode avançar (iniciar a apuração) e uma com
 * documento do cliente para analisar. Na rodada completa, os roteiros anteriores já publicaram guias e analisaram
 * documentos: o que faltar é preparado aqui (a Ana inicia uma apuração; o cliente da Alfa, que é dela, envia um documento).
 */
async function escolher() {
  const api = await apiComo(FISCAL);
  const listar = async () => ((await (await api.get('/api/interno/painel?porPagina=100')).json()) as { itens: ItemPainel[] }).itens;
  const filaDoFiscal = async () => ((await (await api.get('/api/interno/documentos/fila?porPagina=50')).json()) as { itens: { rotina: { id: string } }[] }).itens;
  let itens = await listar();
  if (!itens.some((i) => i.status === 'EM_ANDAMENTO')) {
    // A segunda que ainda pode avançar (a primeira fica para "Iniciar apuração"); de "Aguardando cliente", com justificativa
    const podemAvancar = itens.filter((i) => ['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE', 'AGUARDANDO_CLIENTE'].includes(i.status));
    const alvo = podemAvancar[1] ?? podemAvancar[0];
    const r = await api.post(`/api/interno/rotinas/${alvo.id}/status`, { headers: await csrf(api), data: { para: 'EM_ANDAMENTO', justificativa: 'Roteiro 55: apuração iniciada para o teste' } });
    expect(r.status(), await r.text()).toBe(200);
    itens = await listar();
  }
  let fila = await filaDoFiscal();
  if (fila.length === 0) {
    const cliente = await apiComo('responsavel@alfa.local');
    const me = (await (await cliente.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
    const alfa = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!;
    const central = (await (await cliente.get(`/api/cliente/empresas/${alfa.id}/documentos`)).json()) as { rotinas: { id: string }[] };
    const pdf = Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n%roteiro-55-${Date.now()}`);
    const r = await cliente.post(`/api/cliente/empresas/${alfa.id}/documentos/avulso`, {
      headers: await csrf(cliente),
      multipart: { rotinaCompetenciaId: central.rotinas[0].id, descricao: 'Documento para o roteiro 55', arquivo: { name: 'documento-sintetico.pdf', mimeType: 'application/pdf', buffer: pdf } },
    });
    expect(r.status(), await r.text()).toBe(201);
    await cliente.dispose();
    fila = await filaDoFiscal();
  }
  await api.dispose();
  const emAndamento = itens.find((i) => i.status === 'EM_ANDAMENTO')!;
  const paraAvancar = itens.find((i) => ['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE', 'AGUARDANDO_CLIENTE'].includes(i.status))!;
  return { emAndamento: emAndamento.id, paraAvancar: paraAvancar.id, comDocumento: fila[0].rotina.id, empresaId: emAndamento.empresa.id };
}

async function esperarCarregar(page: Page) {
  await expect(page.getByTestId('titulo-do-topo').getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

/** As mesmas medidas do roteiro 50 (gestora): rolagem lateral, toques de 44 px, campos de 16 px, título, barra e cartões. */
const MEDIR = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden="true"]'); };
  const nome = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('data-testid') || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 40);
  const doc = document.documentElement;
  const rolagemInterna = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || !['auto', 'scroll'].includes(getComputedStyle(el).overflowX)) continue;
    if (el.scrollWidth > el.clientWidth + 3) rolagemInterna.push((el.getAttribute('data-testid') || el.className || el.tagName).toString().slice(0, 50));
  }
  const alvosPequenos = [];
  for (const el of document.querySelectorAll('button, a[href], select, summary, [role=button], [role=tab], input:not([type=hidden]), textarea')) {
    if (!vis(el)) continue;
    const alvo = el.matches('input[type=checkbox], input[type=radio]') ? el.closest('label') || el : el;
    const r = alvo.getBoundingClientRect();
    let w = r.width, h = r.height;
    const depois = getComputedStyle(alvo, '::after');
    if (depois.content !== 'none' && depois.position === 'absolute') {
      let bloco = alvo;
      while (bloco && getComputedStyle(bloco).position === 'static') bloco = bloco.parentElement;
      const b = (bloco || alvo).getBoundingClientRect();
      const n = (v) => parseFloat(v) || 0;
      w = Math.max(w, b.width - n(depois.left) - n(depois.right));
      h = Math.max(h, b.height - n(depois.top) - n(depois.bottom));
    }
    if (h < 43.5 || (!el.matches('input, select, textarea') && w < 43.5)) alvosPequenos.push(nome(el) + ' ' + Math.round(w) + 'x' + Math.round(h));
  }
  const camposPequenos = [];
  for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')) {
    if (vis(el) && parseFloat(getComputedStyle(el).fontSize) < 16) camposPequenos.push(nome(el));
  }
  const barra = document.querySelector('.barra-inferior');
  return {
    rolagemDaPagina: doc.scrollWidth - doc.clientWidth,
    rolagemInterna,
    alvosPequenos: [...new Set(alvosPequenos)],
    camposPequenos: [...new Set(camposPequenos)],
    tituloNoTopo: !!document.querySelector('[data-testid="titulo-do-topo"] h1'),
    barraDeBaixo: !!barra && vis(barra),
    tabelasForaDosCartoes: [...document.querySelectorAll('table.tabela')].filter((t) => vis(t) && !t.closest('.cartoes-celular')).length,
  };
})()`;
const TUDO_CERTO = { rolagemDaPagina: 0, rolagemInterna: [], alvosPequenos: [], camposPequenos: [], tituloNoTopo: true, barraDeBaixo: true, tabelasForaDosCartoes: 0 };

test.describe('Fiscal no celular — as regras em todas as telas', () => {
  for (const { largura, altura } of [...TELAS_DE_PE, DEITADO])
    test(`${largura} px${largura === DEITADO.largura ? ' (deitado)' : ''}: sem rolagem lateral, título no topo, toques de 44 px, campos de 16 px e tabelas em cartões`, async ({ browser }) => {
      test.setTimeout(240_000);
      const { emAndamento, empresaId } = await escolher();
      const page = await abrirNoCelular(browser, largura, altura);
      const telas: [string, string][] = [
        ['Minhas atividades', '/interno/minha-carteira'],
        ['Painel', '/interno/painel'],
        ['Rotina', `/interno/rotinas/${emAndamento}`],
        ['Análise de documentos', '/interno/documentos'],
        ['Conferência', '/interno/conferencia'],
        ['Conferência — documentos', '/interno/conferencia?aba=documentos'],
        ['Divergências', '/interno/divergencias'],
        ['Empresas', '/interno/empresas'],
        ['Ficha da empresa', `/interno/empresas/${empresaId}`],
        ['Calendário', '/interno/calendario'],
        ['Notificações', '/notificacoes'],
        ['Meu perfil', '/perfil'],
      ];
      for (const [tela, endereco] of telas) {
        await page.goto(endereco);
        await esperarCarregar(page);
        expect.soft(await page.evaluate(MEDIR), `${tela} a ${largura} px`).toEqual(TUDO_CERTO);
      }
      if (largura === DEITADO.largura) {
        // Deitado: topo e barra de baixo com 48 px, para sobrar tela; a barra de ações da rotina fica no fim da página
        await page.goto(`/interno/rotinas/${emAndamento}`);
        await esperarCarregar(page);
        expect((await page.locator('.topo-celular').boundingBox())!.height).toBeLessThanOrEqual(49);
        expect((await page.locator('.barra-inferior').boundingBox())!.height).toBeLessThanOrEqual(49);
        await expect(page.getByTestId('acoes-rotina')).toHaveCSS('position', 'static');
        await printDaTela(page, '413-fiscal-celular-deitado-740');
      }
      await page.context().close();
    });
});

test.describe('Fiscal no celular — como um aplicativo', () => {
  test('topo fixo com voltar, título e iniciais; abas em botões ou em "Seção"; tabelas em cartões', async ({ browser }) => {
    const { empresaId } = await escolher();
    const page = await abrirNoCelular(browser, 390, 844);
    await page.goto('/interno/minha-carteira');
    await esperarCarregar(page);
    const topo = page.locator('.topo-celular');
    await expect(topo.getByRole('heading', { level: 1 })).toHaveText('Minhas atividades');
    await expect(topo.getByTestId('cabecalho-usuario')).toHaveText('AF');
    await page.evaluate('window.scrollTo(0, 1200)');
    await expect.poll(async () => (await topo.boundingBox())!.y).toBe(0);
    const barra = (await page.locator('.barra-inferior').boundingBox())!;
    expect(Math.round(barra.y + barra.height)).toBe(844);

    // Ficha da empresa: a seta de voltar no topo (44x44) e as 5 abas no campo "Seção"
    await page.goto(`/interno/empresas/${empresaId}`);
    await esperarCarregar(page);
    const voltar = topo.locator('.voltar-no-topo a');
    const caixa = (await voltar.boundingBox())!;
    expect(caixa.width).toBeGreaterThanOrEqual(44);
    expect(caixa.height).toBeGreaterThanOrEqual(44);
    const secao = page.getByTestId('abas-no-celular');
    await expect(secao.locator('option')).toHaveCount(5);
    const terceira = (await secao.locator('option').nth(2).getAttribute('value'))!;
    await secao.selectOption(terceira);
    await expect(secao).toHaveValue(terceira);

    // Conferência: as duas abas em botões que dividem a largura, sem rolar para o lado
    await page.goto('/interno/conferencia');
    await esperarCarregar(page);
    const abas = page.getByRole('tablist', { name: 'O que conferir' }).getByRole('tab');
    await expect(abas).toHaveCount(2);
    const [a, b] = [(await abas.nth(0).boundingBox())!, (await abas.nth(1).boundingBox())!];
    expect(Math.abs(a.width - b.width)).toBeLessThan(2);
    expect(b.x + b.width).toBeLessThanOrEqual(390);

    // Divergências: cada uma é um cartão, com a gravidade em cima e o "Resolver" embaixo
    await page.goto('/interno/divergencias');
    await esperarCarregar(page);
    await expect(page.locator('.cartoes-celular table.tabela')).toHaveCount(1);
    const cartao = page.getByTestId('divergencia-linha').first();
    await expect(cartao.locator('td[data-titulo]')).toHaveText(/Crítica|Atenção|Informativa/);
    await expect(cartao.getByRole('button', { name: 'Resolver' })).toBeVisible();
    await print(page, '409-fiscal-celular-divergencias-em-cartoes');

    // Menu: sem o que já está na barra de baixo; o tema antes do "Sair"
    await page.getByTestId('barra-menu').tap();
    const folha = page.getByTestId('folha-menu');
    await expect(folha).toBeVisible();
    for (const naBarra of ['Minhas atividades', 'Painel de apuração', 'Importar']) await expect(folha.getByRole('link', { name: naBarra, exact: true })).toHaveCount(0);
    await expect(folha.getByRole('link', { name: 'Divergências', exact: true })).toBeVisible();
    const tema = (await folha.getByTestId('opcoes-tema').boundingBox())!;
    const sair = (await folha.getByRole('button', { name: 'Sair' }).boundingBox())!;
    expect(sair.y).toBeGreaterThan(tema.y);
    await page.context().close();
  });

  test('filtros numa folha de baixo: a escolha só vale no "Aplicar", aparece como etiqueta e sai com um toque', async ({ browser }) => {
    const page = await abrirNoCelular(browser, 390, 844);
    // Em cada tela, o botão "Filtros" abre a folha que sobe de baixo, na largura toda
    for (const endereco of ['/interno/painel', '/interno/empresas', '/interno/documentos', '/interno/conferencia?aba=documentos', '/interno/divergencias']) {
      await page.goto(endereco);
      await esperarCarregar(page);
      await page.getByTestId('botao-filtros').tap();
      const folha = page.locator('[role="dialog"][data-testid="painel-filtros"]');
      await expect(folha, endereco).toBeVisible();
      const caixa = (await folha.boundingBox())!;
      expect([Math.round(caixa.x), Math.round(caixa.width), Math.round(caixa.y + caixa.height)], endereco).toEqual([0, 390, 844]);
      await page.keyboard.press('Escape');
      await expect(folha).toBeHidden();
    }

    // Divergências: escolher o tipo e fechar sem aplicar não muda nada; "Aplicar" filtra e mostra a etiqueta
    const antes = await page.getByTestId('divergencia-linha').count();
    const botao = page.getByTestId('botao-filtros');
    await botao.tap();
    const folha = page.getByTestId('painel-filtros');
    const tipo = folha.getByLabel('Tipo');
    const opcao = tipo.locator('option').nth(1);
    const valor = (await opcao.getAttribute('value'))!;
    await tipo.selectOption(valor);
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/tipo=/);
    await botao.tap();
    await expect(tipo).toHaveValue('');
    await tipo.selectOption(valor);
    await printDaTela(page, '412-fiscal-celular-folha-de-filtros-das-divergencias');
    await folha.getByTestId('aplicar-filtros').tap();
    await expect(page).toHaveURL(new RegExp(`tipo=${valor}`));
    await expect(botao).toHaveText('Filtros (1)');
    const etiqueta = page.getByTestId('filtro-em-uso');
    await expect(etiqueta).toHaveCount(1);
    await expect(etiqueta).toHaveText(/^Tipo: /);
    expect(await page.getByTestId('divergencia-linha').count()).toBeLessThanOrEqual(antes);
    // A etiqueta inteira é o alvo do toque (44 px com a área estendida)
    await etiqueta.tap();
    await expect(page).not.toHaveURL(/tipo=/);
    await expect(botao).toHaveText('Filtros');

    // Análise de documentos: a tributação na folha; "Limpar" volta a folha ao padrão
    await page.goto('/interno/documentos');
    await esperarCarregar(page);
    await page.getByTestId('botao-filtros').tap();
    const tributacao = page.getByTestId('painel-filtros').getByLabel('Tributação');
    await tributacao.selectOption('SIMPLES_NACIONAL');
    await page.getByTestId('aplicar-filtros').tap();
    await expect(page).toHaveURL(/regime=SIMPLES_NACIONAL/);
    await expect(page.getByTestId('filtro-em-uso')).toHaveText(/Tributação: Simples Nacional/);
    await page.getByTestId('botao-filtros').tap();
    await page.getByTestId('limpar-folha').tap();
    await expect(tributacao).toHaveValue('');
    await page.getByTestId('aplicar-filtros').tap();
    await expect(page).not.toHaveURL(/regime=/);
    await page.context().close();
  });

  test('rotina: as ações perto do polegar, em botões grandes, e as janelas em tela cheia', async ({ browser }) => {
    const { emAndamento, paraAvancar, comDocumento } = await escolher();
    const page = await abrirNoCelular(browser, 390, 844);

    // Em andamento: o "Feito" da etapa atual (D505) e "Ações" presos embaixo, logo acima da barra de navegação, mesmo com a
    // página rolada. Na verificação dos arquivos, sem arquivo conferido, a ação principal é "Publicar entrega"
    await page.goto(`/interno/rotinas/${emAndamento}`);
    await esperarCarregar(page);
    await expect(page.getByRole('heading', { name: 'Andamento' })).toHaveCount(0);
    const acoes = page.getByTestId('acoes-rotina');
    const principal = page.getByTestId('acao-principal-rotina');
    await expect(principal).toHaveText(/^(Feito: .+|Publicar entrega)$/);
    for (const y of [0, 600]) {
      await page.evaluate(`window.scrollTo(0, ${y})`);
      const caixaAcoes = (await acoes.boundingBox())!;
      const caixaBarra = (await page.locator('.barra-inferior').boundingBox())!;
      expect(Math.abs(caixaAcoes.y + caixaAcoes.height - caixaBarra.y)).toBeLessThan(2);
      for (const b of [principal, page.getByTestId('abrir-acoes-rotina')]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    }
    await printDaTela(page, '410-fiscal-celular-rotina-acoes-perto-do-polegar');

    // A janela de publicar ocupa a tela inteira
    await page.getByTestId('abrir-acoes-rotina').tap();
    await page.getByTestId('folha-acoes-rotina').getByRole('button', { name: 'Publicar entrega', exact: true }).tap();
    const janela = page.getByRole('dialog', { name: 'Publicar entrega' });
    await expect(janela).toBeVisible();
    const caixaJanela = (await janela.boundingBox())!;
    expect([Math.round(caixaJanela.width), Math.round(caixaJanela.height)]).toEqual([390, 844]);
    await janela.getByRole('button', { name: 'Fechar' }).tap();
    await expect(janela).toBeHidden();

    // "Ações": a folha com tudo em botões grandes — publicar, pedir documento, editar datas e reabrir/retroceder
    await page.getByTestId('abrir-acoes-rotina').tap();
    const folha = page.getByTestId('folha-acoes-rotina');
    await expect(folha).toBeVisible();
    for (const nome of ['Publicar entrega', 'Pedir documento', 'Editar datas']) {
      const b = folha.getByRole('button', { name: nome, exact: true });
      await expect(b).toBeVisible();
      const caixaBotao = (await b.boundingBox())!;
      expect(caixaBotao.height).toBeGreaterThanOrEqual(48);
      expect(caixaBotao.width).toBeGreaterThan(340);
    }
    await expect(folha.getByTestId('folha-retroceder').getByRole('button').first()).toBeVisible();
    await printDaTela(page, '411-fiscal-celular-rotina-folha-de-acoes');
    // Pedir documento: a folha fecha e a janela abre em tela cheia
    await folha.getByRole('button', { name: 'Pedir documento', exact: true }).tap();
    await expect(folha).toBeHidden();
    const pedir = page.getByRole('dialog', { name: 'Pedir documento ao cliente' });
    await expect(pedir).toBeVisible();
    expect(Math.round((await pedir.boundingBox())!.width)).toBe(390);
    await pedir.getByRole('button', { name: 'Cancelar' }).tap();
    await expect(pedir).toBeHidden();
    // Mudar a etapa (voltar, com justificativa): a janela também em tela cheia; cancelar não muda nada
    await page.getByTestId('abrir-acoes-rotina').tap();
    await folha.getByTestId('folha-retroceder').getByRole('button').first().tap();
    const transicao = page.getByRole('dialog');
    await expect(transicao).toBeVisible();
    expect(Math.round((await transicao.boundingBox())!.height)).toBe(844);
    await transicao.getByRole('button', { name: 'Fechar' }).tap();
    await expect(transicao).toBeHidden();

    // Rotina que ainda pode avançar: a ação principal é mudar a etapa ("Iniciar apuração")
    await page.goto(`/interno/rotinas/${paraAvancar}`);
    await esperarCarregar(page);
    await expect(page.getByTestId('acao-principal-rotina')).toHaveText(/Iniciar apuração|Mover para/);

    // Documento enviado pelo cliente: "Aceitar" e "Pedir complemento" grandes, dividindo a largura do cartão
    await page.goto(`/interno/rotinas/${comDocumento}`);
    await esperarCarregar(page);
    const aceitar = page.getByTestId('acoes-pedido').getByRole('button', { name: 'Aceitar' }).first();
    await expect(aceitar).toBeVisible();
    const caixaAceitar = (await aceitar.boundingBox())!;
    expect(caixaAceitar.height).toBeGreaterThanOrEqual(44);
    expect(caixaAceitar.width).toBeGreaterThan(120);
    await page.context().close();
  });

  test('esqueleto ao carregar: o título já no topo e o desenho da tela no lugar, sem pulo quando os dados chegam', async ({ browser }) => {
    const page = await abrirNoCelular(browser, 390, 844);
    await page.addInitScript('window.__pulos = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__pulos += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch (e) {}');
    await page.route('**/api/interno/**', async (rota) => {
      await new Promise((r) => setTimeout(r, 1200));
      await rota.continue();
    });
    for (const [endereco, conteudo] of [
      ['/interno/minha-carteira', 'minha-carteira'],
      ['/interno/painel', 'cartoes-painel'],
      ['/interno/empresas', 'botao-filtros'],
      ['/interno/calendario', 'evento-calendario'],
    ] as const) {
      await page.goto(endereco);
      await expect(page.getByTestId('carregando').first(), endereco).toBeVisible();
      await expect(page.getByTestId('titulo-do-topo').getByRole('heading', { level: 1 }), endereco).toBeVisible();
      if (endereco === '/interno/minha-carteira') await printDaTela(page, '414-fiscal-celular-esqueleto-de-minhas-atividades');
      await expect(page.getByTestId(conteudo).or(page.getByTestId('dia-calendario')).first(), endereco).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('[aria-busy="true"]'), endereco).toHaveCount(0, { timeout: 15_000 });
      await page.waitForTimeout(500);
      expect(await page.evaluate<number>('window.__pulos'), endereco).toBeLessThan(0.1);
    }
    await page.context().close();
  });

  test('a carteira continua só do Fiscal: o celular mostra o mesmo que a API dele, e nada de outra carteira', async ({ browser }) => {
    const api = await apiComo(FISCAL);
    const minhas = (await (await api.get('/api/interno/empresas?porPagina=100')).json()) as { total: number; itens: { id: string }[] };
    await api.dispose();
    const outra = await apiComo('fiscal2@gcf.local');
    const deOutro = (await (await outra.get('/api/interno/painel?porPagina=100')).json()) as { itens: ItemPainel[] };
    await outra.dispose();
    const ids = new Set(minhas.itens.map((e) => e.id));
    const alheia = deOutro.itens.find((i) => !ids.has(i.empresa.id));

    const page = await abrirNoCelular(browser, 390, 844);
    await page.goto('/interno/empresas');
    await esperarCarregar(page);
    await expect(page.getByTestId('titulo-do-topo')).toBeVisible();
    await expect(page.getByText(`${minhas.total} empresa(s)`, { exact: true })).toBeVisible();
    if (alheia) {
      // Rotina de uma empresa fora da carteira: não abre (o servidor responde 404)
      await page.goto(`/interno/rotinas/${alheia.id}`);
      await expect(page.getByTestId('acoes-rotina')).toHaveCount(0);
      await expect(page.getByText(alheia.empresa.razaoSocial)).toHaveCount(0);
    }
    await page.context().close();
  });
});

test.describe('Fiscal no celular — o resto não muda', () => {
  test('tablet e computador: sem o topo novo, sem cartões, sem folha de filtros e com o cartão "Andamento" na rotina', async ({ browser }) => {
    test.setTimeout(120_000);
    const { emAndamento } = await escolher();
    for (const [largura, altura] of [
      [768, 1024],
      [1366, 900],
    ] as const) {
      const page = await abrirNoCelular(browser, largura, altura);
      for (const endereco of ['/interno/painel', '/interno/divergencias', '/interno/documentos', '/interno/conferencia']) {
        await page.goto(endereco);
        await expect(page.getByRole('heading', { level: 1 }).first(), endereco).toBeVisible();
        await expect(page.getByTestId('titulo-do-topo'), endereco).toHaveCount(0);
        await expect(page.locator('.cartoes-celular'), endereco).toHaveCount(0);
        await expect(page.getByTestId('abas-no-celular'), endereco).toHaveCount(0);
        await expect(page.locator('[role="dialog"][data-testid="painel-filtros"]'), endereco).toHaveCount(0);
      }
      await page.goto(`/interno/rotinas/${emAndamento}`);
      await expect(page.getByRole('heading', { name: 'Andamento' })).toBeVisible();
      await expect(page.getByTestId('acoes-rotina')).toHaveCount(0);
      if (largura === 768) await print(page, '415-fiscal-tablet-rotina-sem-mudanca');
      await page.context().close();
    }
  });
});
