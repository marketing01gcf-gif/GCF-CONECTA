import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { abrirVerMais, entrar } from './apoio';

/**
 * Antes do 8.5 — Central do Financeiro, logo <LogoGCF> e responsividade.
 *
 * A varredura passa pelas principais telas de cada perfil nas larguras de celular, tablet, notebook pequeno e
 * desktop (mais 683 px = 1366 px com zoom de 200%) e falha se:
 *  - a página tiver rolagem horizontal (scrollWidth > clientWidth);
 *  - algum elemento passar da borda direita da tela fora de uma área com rolagem própria (texto/elemento cortado);
 *  - (abaixo de 1024 px) algum alvo de toque — botão, link que não está no meio do texto, campo — tiver menos de 44x44 px;
 *  - algum contêiner tiver barra de rolagem sem necessidade (rola só 1–3 px, ou barra fixa sem nada para rolar).
 * E, à parte, a rolagem do menu lateral: com o mouse sobre o menu ele rola até o último item, sem prender a página.
 */

const LARGURAS = [360, 390, 683, 768, 1024, 1280, 1366, 1920];
const LARGURAS_TOQUE = [390, 768];
const PRINTS = [390, 768, 1366];

const pasta = (nome: string) => path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`);

/** Espera a tela assentar (rede parada e sem "Carregando..."). */
async function esperarTela(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.getByText(/^Carregando\.\.\.$|^Verificando sessão\.\.\.$/)).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined);
}

/** Espera dois quadros (o navegador refaz o layout depois de mudar a largura). */
const doisQuadros = (page: Page) => page.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');

interface Medida {
  vw: number;
  scrollWidth: number;
  fora: string[];
  pequenos: string[];
  rolagemInutil: string[];
}

/** Mede a tela atual: rolagem lateral, elementos para fora da borda e alvos de toque pequenos. */
async function medir(page: Page, alvosDeToque: boolean): Promise<Medida> {
  return (await page.evaluate(`(() => {
    const vw = document.documentElement.clientWidth;
    const descrever = (el) => {
      const cls = typeof el.className === 'string' ? el.className.split(' ').slice(0, 6).join('.') : '';
      const txt = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 40);
      return el.tagName.toLowerCase() + (cls ? '.' + cls : '') + (txt ? ' "' + txt + '"' : '');
    };
    // Fora da borda é aceitável só dentro de uma área com rolagem própria (tabela) ou de um recorte menor que a tela (ex.: texto com reticências)
    const contido = (el) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'visible') continue;
        const r = p.getBoundingClientRect();
        if (r.right > vw + 1) continue;
        if (o === 'auto' || o === 'scroll') return true;
        if (r.width < vw - 1) return true;
      }
      return false;
    };
    const fora = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.right <= vw + 1 && r.left >= -1) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (contido(el)) continue;
      fora.push(descrever(el) + ' [' + Math.round(r.left) + '→' + Math.round(r.right) + ']');
      if (fora.length >= 6) break;
    }
    const pequenos = [];
    if (${alvosDeToque}) {
      const alvos = document.querySelectorAll('button, a[href], select, summary, textarea, [role="button"], [role="tab"], input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"])');
      for (const el of alvos) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden') continue;
        if (el.tagName === 'A' && cs.display === 'inline') continue; // link no meio do texto
        if (el.closest('[aria-hidden="true"]')) continue;
        // Link que se estende por um ::after absoluto (o cartão inteiro, D338): o alvo é o bloco que o contém
        let w = r.width, h = r.height;
        const depois = getComputedStyle(el, '::after');
        if (depois.content !== 'none' && depois.position === 'absolute') {
          let bloco = el;
          while (bloco && getComputedStyle(bloco).position === 'static') bloco = bloco.parentElement;
          const b = (bloco || el).getBoundingClientRect();
          const n = (v) => parseFloat(v) || 0;
          w = Math.max(w, b.width - n(depois.left) - n(depois.right));
          h = Math.max(h, b.height - n(depois.top) - n(depois.bottom));
        }
        if (h < 43.5 || w < 43.5) pequenos.push(descrever(el) + ' (' + Math.round(w) + 'x' + Math.round(h) + ')');
      }
    }
    // Barra de rolagem sem necessidade: contêiner com rolagem própria que rola só 1–3 px (ex.: a barrinha ↑↓ ao lado
    // das abas, quando a rolagem horizontal arrasta junto a vertical) ou com barra fixa ("scroll") sem nada para rolar
    const rolagemInutil = [];
    for (const el of document.body.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const eixos = [['vertical', cs.overflowY, el.scrollHeight - el.clientHeight], ['horizontal', cs.overflowX, el.scrollWidth - el.clientWidth]];
      for (const [eixo, o, sobra] of eixos) {
        if (o !== 'auto' && o !== 'scroll') continue;
        if ((sobra > 0 && sobra <= 3) || (o === 'scroll' && sobra <= 0)) rolagemInutil.push(descrever(el) + ' (' + eixo + ', sobra ' + sobra + ' px)');
      }
      if (rolagemInutil.length >= 6) break;
    }
    return { vw, scrollWidth: document.documentElement.scrollWidth, fora, pequenos: pequenos.slice(0, 8), rolagemInutil };
  })()`)) as Medida;
}

/**
 * Abre a tela e confere todas as larguras. Os problemas viram falhas "soft": o teste segue e o relatório lista
 * todas as telas/larguras com problema de uma vez.
 */
async function varrer(page: Page, rotulo: string, url: string, prints?: string) {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(url);
  await esperarTela(page);
  for (const largura of LARGURAS) {
    await page.setViewportSize({ width: largura, height: 900 });
    await doisQuadros(page);
    const m = await medir(page, LARGURAS_TOQUE.includes(largura));
    expect.soft(m.scrollWidth, `${rotulo} @${largura}px: rolagem horizontal da página`).toBeLessThanOrEqual(m.vw);
    expect.soft(m.fora, `${rotulo} @${largura}px: elementos para fora da tela`).toEqual([]);
    expect.soft(m.pequenos, `${rotulo} @${largura}px: alvos de toque menores que 44x44 px`).toEqual([]);
    expect.soft(m.rolagemInutil, `${rotulo} @${largura}px: contêiner com barra de rolagem sem necessidade`).toEqual([]);
    if (prints && PRINTS.includes(largura)) {
      await page.evaluate('window.scrollTo(0, 0)');
      await page.screenshot({ path: pasta(`${prints}-${largura}`), fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1366, height: 900 });
}

/** Empresa Alfa e uma rotina dela (11/2026), pelo painel da equipe. */
async function alfaInterna(page: Page) {
  const r = await page.request.get('/api/interno/painel?competencia=2026-11&porPagina=5&busca=Empresa Alfa&minhaCarteira=false');
  expect(r.ok()).toBeTruthy();
  const { itens } = (await r.json()) as { itens: { id: string; empresa: { id: string } }[] };
  return { empresaId: itens[0].empresa.id, rotinaId: itens[0].id };
}

/** Empresa Alfa do cliente logado (pela sessão: vale para quem tem uma ou várias empresas) e a primeira rotina dela. */
async function empresaDoCliente(page: Page) {
  await expect(page).toHaveURL(/\/empresas/);
  const sessao = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const empresaId = (sessao.empresas.find((e) => e.razaoSocial.includes('Alfa')) ?? sessao.empresas[0]).id;
  const r = await page.request.get(`/api/cliente/empresas/${empresaId}/dashboard`);
  const corpo = (await r.json()) as { rotinas: { id: string }[] };
  return { empresaId, rotinaId: corpo.rotinas[0]?.id };
}

// Testes independentes (sem .serial): uma tela com problema não impede a varredura das outras
test.describe('Antes do 8.5 — Central do Financeiro, logo e responsividade', () => {
  test('Central por perfil: Responsável vê tudo; Financeiro só "Guias e documentos do escritório"; Administrativo só os pedidos', async ({ page }) => {
    // Responsável: as três abas (Pedidos, a padrão; Guias do escritório; Meus envios)
    await entrar(page, 'responsavel@alfa.local');
    const { empresaId } = await empresaDoCliente(page);
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Documentos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pedidos do escritório' })).toBeVisible();
    await page.getByTestId('aba-central-guias').click();
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
    await page.getByTestId('aba-central-envios').click();
    await expect(page.getByRole('heading', { name: 'Meus envios' })).toBeVisible();
    // Modal no celular: tela inteira
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Enviar outro documento' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Enviar outro documento' });
    await expect(dialogo).toBeVisible();
    const caixa = await dialogo.boundingBox();
    expect(caixa).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
    await page.screenshot({ path: pasta('143-modal-tela-cheia-390') });
    await page.keyboard.press('Escape');
    await expect(dialogo).toHaveCount(0);
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.context().clearCookies();

    // Financeiro: "Documentos" aparece no menu, só com a seção dos disponibilizados (sem abas)
    await entrar(page, 'financeiro@alfa.local');
    await page.goto('/empresas/' + empresaId);
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Documentos', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${empresaId}/documentos`));
    await expect(page.getByTestId('central-so-disponibilizados')).toBeVisible();
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
    await expect(page.getByTestId('disponibilizado').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pedidos do escritório' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Meus envios' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enviar outro documento' })).toHaveCount(0);
    // Troca de competência pelo seletor da Central
    const seletor = page.getByLabel('Competência');
    await seletor.selectOption('2026-10');
    await expect(page).toHaveURL(/competencia=2026-10/);
    await expect(page.getByTestId('disponibilizados')).toContainText('10/2026');
    await page.screenshot({ path: pasta('140-financeiro-central-so-disponibilizados'), fullPage: true });
    // Os pedidos continuam exigindo documento.visualizar
    expect((await page.request.get(`/api/cliente/empresas/${empresaId}/documentos`)).status()).toBe(403);
    await page.context().clearCookies();

    // Administrativo: pedidos, sem a aba das guias
    await entrar(page, 'administrativo@alfa.local');
    await page.goto('/empresas/' + empresaId);
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Documentos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pedidos do escritório' })).toBeVisible();
    await expect(page.getByTestId('aba-central-envios')).toBeVisible();
    await expect(page.getByTestId('aba-central-guias')).toHaveCount(0);
    await expect(page.getByTestId('disponibilizados')).toHaveCount(0);
    expect((await page.request.get(`/api/cliente/empresas/${empresaId}/documentos/disponibilizados`)).status()).toBe(403);
  });

  test('logo: um componente só, com alt, sem passar do tamanho original; favicon gerado da imagem; logo.svg removido', async ({ page }) => {
    for (const url of ['/login', '/equipe/login']) {
      await page.goto(url);
      const img = page.getByTestId('logo-gcf').getByRole('img', { name: 'Grupo Conceito Fiscal' });
      await expect(img).toBeVisible();
      const caixa = (await img.boundingBox())!;
      expect(Number(await page.evaluate('document.querySelector("[data-testid=logo-gcf] img").naturalWidth'))).toBe(150);
      expect(caixa.width).toBeLessThanOrEqual(150); // nunca maior que o arquivo original
      expect(Math.round(caixa.width)).toBe(Math.round(caixa.height)); // sem distorcer
      expect(await img.getAttribute('src')).toBe('/marca/logo-gcf.jpg');
    }
    const icones = await page.evaluate('[...document.querySelectorAll("link[rel=icon]")].map((l) => l.getAttribute("href"))');
    expect(icones).toEqual(['/favicon.ico', '/marca/favicon-32.png']);
    for (const href of icones as string[]) expect((await page.request.get(href)).ok()).toBeTruthy();
    const svg = await page.request.get('/logo.svg');
    expect(await svg.text()).not.toContain('<svg'); // não existe mais (cai no index.html do app)

    // Área logada: menu lateral (desktop) e cabeçalho (celular); página de erro
    await entrar(page, 'gestor@gcf.local');
    await expect(page.getByTestId('menu-principal').locator('..').getByTestId('logo-gcf')).toBeVisible();
    await page.goto('/interno/endereco-que-nao-existe');
    await expect(page.getByTestId('pagina-erro')).toContainText('Página não encontrada');
    await expect(page.getByTestId('pagina-erro').getByRole('img', { name: 'Grupo Conceito Fiscal' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('header').getByRole('img', { name: 'Grupo Conceito Fiscal' })).toBeVisible();
    await page.screenshot({ path: pasta('141-pagina-nao-encontrada-390') });
  });

  // No celular (até 767 px) o menu vira a barra inferior (ajustes do supervisor, item 8 — e2e/20); no tablet segue a gaveta
  test('menu em gaveta no tablet: abre pelo botão, foco preso, fecha com Esc, clique fora e ao navegar', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 844 });
    await entrar(page, 'gestor@gcf.local');
    await esperarTela(page);
    await expect(page.getByTestId('menu-principal')).toBeHidden(); // menu lateral fixo só a partir de 1024 px
    await expect(page.getByTestId('barra-inferior')).toBeHidden(); // barra inferior só no celular
    const botao = page.getByTestId('abrir-menu');
    await botao.click();
    const gaveta = page.getByTestId('gaveta');
    await expect(gaveta).toBeVisible();
    await expect(gaveta).toHaveAttribute('aria-modal', 'true');
    await page.screenshot({ path: pasta('142-menu-gaveta-aberto-900') });

    // Foco preso: Tab e Shift+Tab não saem da gaveta
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate('!!document.activeElement.closest("[data-testid=gaveta]")')).toBe(true);
    }
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await page.evaluate('!!document.activeElement.closest("[data-testid=gaveta]")')).toBe(true);
    }
    // Esc fecha e devolve o foco ao botão
    await page.keyboard.press('Escape');
    await expect(gaveta).toHaveCount(0);
    await expect(botao).toBeFocused();

    // Clique fora fecha
    await botao.click();
    await expect(gaveta).toBeVisible();
    await page.mouse.click(800, 600);
    await expect(gaveta).toHaveCount(0);

    // Navegar fecha
    await botao.click();
    await gaveta.getByRole('link', { name: 'Calendário' }).click();
    await expect(page).toHaveURL(/\/interno\/calendario/);
    await expect(gaveta).toHaveCount(0);
  });

  test('varredura — telas públicas (login do cliente e da equipe, cadastro, senha, termo)', async ({ page }) => {
    test.setTimeout(180_000);
    await varrer(page, 'login do cliente', '/login', '130-login-cliente');
    await varrer(page, 'login da equipe', '/equipe/login', '131-login-equipe');
    await varrer(page, 'cadastro', '/cadastro');
    await varrer(page, 'esqueci a senha', '/esqueci-senha');
    await varrer(page, 'termo de uso', '/termos');
  });

  test('varredura — equipe: Gestor (acompanhamento)', async ({ page }) => {
    test.setTimeout(300_000);
    await entrar(page, 'gestor@gcf.local');
    const { empresaId, rotinaId } = await alfaInterna(page);
    await varrer(page, 'gestão do escritório', '/interno/gestao');
    await varrer(page, 'painel de apuração', '/interno/painel', '132-painel-equipe');
    await varrer(page, 'tela que saiu do Gestor (sem acesso)', '/interno/divergencias'); // D321
    await varrer(page, 'empresas (tabela larga)', '/interno/empresas', '135-tabela-larga-empresas');
    await varrer(page, 'ficha da empresa', `/interno/empresas/${empresaId}`);
    await varrer(page, 'rotina (execução)', `/interno/rotinas/${rotinaId}`);
    await varrer(page, 'calendário (equipe)', '/interno/calendario');
    await varrer(page, 'indicadores', '/interno/indicadores');
    await varrer(page, 'planilha de empresas (Gestor)', '/interno/importar?aba=empresas');
    await varrer(page, 'notificações (equipe)', '/notificacoes');
    await varrer(page, 'meu perfil (equipe)', '/perfil');
    await varrer(page, 'página não encontrada', '/interno/nao-existe');
  });

  test('varredura — equipe: Administrador (operação)', async ({ page }) => {
    test.setTimeout(300_000);
    // D320: as telas de operação que eram varridas com o Gestor (a versão enxuta da gestão é a do Administrador)
    await entrar(page, 'admin@gcf.local');
    const { empresaId, rotinaId } = await alfaInterna(page);
    await varrer(page, 'divergências', '/interno/divergencias');
    await varrer(page, 'conferência — guias para publicar', '/interno/conferencia?aba=guias');
    await varrer(page, 'conferência — documentos não identificados', '/interno/conferencia?aba=documentos');
    await varrer(page, 'análise de documentos', '/interno/documentos');
    // D358: "Documentos por tributação" é um bloco recolhido da Gestão (aberto aqui, fica aberto neste navegador)
    await page.goto('/interno/gestao');
    await abrirVerMais(page, 'documentos-tributacao');
    await varrer(page, 'gestão do escritório — documentos por tributação', '/interno/gestao');
    await varrer(page, 'ficha da empresa (Administrador)', `/interno/empresas/${empresaId}`);
    await varrer(page, 'rotina (execução, com as ações)', `/interno/rotinas/${rotinaId}`);
    await varrer(page, 'importar — documentos', '/interno/importar?aba=documentos');
    await varrer(page, 'importar — demandas', '/interno/importar?aba=demandas');
    await varrer(page, 'importar — sem movimento', '/interno/importar?aba=sem-movimento');
    await varrer(page, 'parcelamentos (em breve)', '/interno/parcelamentos');
  });

  test('varredura — equipe: Administrador (cadastros e configurações) e Fiscal', async ({ page }) => {
    test.setTimeout(300_000);
    await entrar(page, 'admin@gcf.local');
    await varrer(page, 'usuários', '/interno/usuarios');
    await varrer(page, 'acessos de clientes', '/interno/vinculos');
    await varrer(page, 'auditoria', '/interno/auditoria');
    await varrer(page, 'configurações', '/interno/configuracoes');
    await varrer(page, 'configuração de rotinas', '/interno/rotinas');
    await varrer(page, 'competências', '/interno/competencias');
    await varrer(page, 'feriados', '/interno/feriados');
    await varrer(page, 'grupos', '/interno/grupos');
    const grupos = (await (await page.request.get('/api/interno/grupos')).json()) as unknown;
    const lista = (Array.isArray(grupos) ? grupos : ((grupos as { itens?: unknown[] }).itens ?? [])) as { id: string }[];
    if (lista[0]) await varrer(page, 'ficha do grupo', `/interno/grupos/${lista[0].id}`);
    await varrer(page, 'padrões de documento', '/interno/padroes-documento');
    await varrer(page, 'importar — empresas', '/interno/importar?aba=empresas');
    await varrer(page, 'monitor de consistência (em breve)', '/interno/monitor-consistencia');
    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local');
    await varrer(page, 'minha carteira (Fiscal)', '/interno/minha-carteira', '136-minha-carteira-fiscal');
    await varrer(page, 'painel do Fiscal', '/interno/painel');
  });

  test('rolagem: com o mouse sobre o menu lateral ele rola até o último item; a página rola sozinha (todos os perfis)', async ({ page }) => {
    test.setTimeout(180_000);
    const menuLateral = () => page.getByTestId('menu-lateral').getByTestId('menu-principal');
    const dentroDaTela = async (alvo: ReturnType<Page['getByTestId']>, altura: number) => {
      const caixa = await alvo.boundingBox();
      return !!caixa && caixa.y >= 0 && caixa.y + caixa.height <= altura + 0.5;
    };
    for (const [email, tela] of [
      ['admin@gcf.local', '/interno/gestao'],
      ['gestor@gcf.local', '/interno/painel'],
      ['fiscal1@gcf.local', '/interno/minha-carteira'],
      ['responsavel@alfa.local', '/'],
    ] as const) {
      await page.context().clearCookies();
      await page.setViewportSize({ width: 1366, height: 900 });
      await entrar(page, email);
      await page.goto(tela);
      await esperarTela(page);
      // Tela baixa (notebook com zoom): o menu não cabe e precisa rolar sozinho
      await page.setViewportSize({ width: 1280, height: 420 });
      await doisQuadros(page);
      const sair = page.getByTestId('menu-lateral').getByTestId('menu-sair');
      const nav = menuLateral();
      const caixa = (await nav.boundingBox())!;
      // O menu ocupa a altura da tela (fixo) e não passa dela
      expect.soft(Math.round(caixa.y + caixa.height), `${email}: menu da altura da tela`).toBeLessThanOrEqual(420);
      await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + Math.min(caixa.height / 2, 150));
      for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 400);
      await expect.poll(() => dentroDaTela(sair, 420), { message: `${email}: "Sair" (último item) visível depois de rolar o menu` }).toBe(true);
      // Rolar o menu até o fim não arrasta a página
      expect(await page.evaluate('window.scrollY'), `${email}: a página não rola junto com o menu`).toBe(0);
      if (email === 'admin@gcf.local') {
        await page.screenshot({ path: pasta('137-menu-rolado-ate-o-fim') });
        // Com o mouse na página, só a página rola; o menu fica fixo na altura da tela
        const topoDoMenu = await nav.evaluate((el) => el.scrollTop);
        await page.mouse.move(900, 300);
        for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 400);
        await expect.poll(() => page.evaluate('window.scrollY')).toBeGreaterThan(0);
        expect(await nav.evaluate((el) => el.scrollTop)).toBe(topoDoMenu);
        expect(Math.round((await page.getByTestId('menu-lateral').boundingBox())!.y)).toBe(0);
      }
    }
    // Celular: o "Menu" da barra inferior abre a folha, que também rola até o último item
    await page.setViewportSize({ width: 390, height: 520 });
    await page.getByTestId('barra-menu').click();
    const gaveta = page.getByTestId('folha-menu');
    const caixa = (await gaveta.boundingBox())!;
    await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + 200);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 400);
    await expect.poll(() => dentroDaTela(gaveta.getByTestId('menu-sair'), 520)).toBe(true);
    await page.setViewportSize({ width: 1366, height: 900 });
  });

  test('varredura — cliente: Responsável', async ({ page }) => {
    test.setTimeout(240_000);
    await entrar(page, 'responsavel@alfa.local');
    const { empresaId, rotinaId } = await empresaDoCliente(page);
    await varrer(page, 'painel do cliente', `/empresas/${empresaId}`, '133-painel-cliente');
    await varrer(page, 'rotinas (cliente)', `/empresas/${empresaId}/rotinas`);
    await varrer(page, 'guias para pagar (cliente)', `/empresas/${empresaId}/documentos?aba=guias&filtro=pagar`);
    if (rotinaId) await varrer(page, 'rotina (cliente)', `/empresas/${empresaId}/rotinas/${rotinaId}`);
    await varrer(page, 'Central de documentos', `/empresas/${empresaId}/documentos`, '134-central-documentos');
    await varrer(page, 'calendário (cliente)', `/empresas/${empresaId}/calendario`);
    await varrer(page, 'notificações (cliente)', '/notificacoes');
    await varrer(page, 'meu perfil (cliente)', '/perfil');
    await varrer(page, 'solicitar acesso', '/solicitar-acesso');
  });

  test('varredura — cliente: Financeiro, Administrativo e Grupo', async ({ page }) => {
    test.setTimeout(240_000);
    await entrar(page, 'financeiro@alfa.local');
    const { empresaId } = await empresaDoCliente(page);
    await varrer(page, 'painel do Financeiro', `/empresas/${empresaId}`);
    await varrer(page, 'Central do Financeiro', `/empresas/${empresaId}/documentos`);
    await varrer(page, 'calendário do Financeiro', `/empresas/${empresaId}/calendario`);
    await page.context().clearCookies();
    await entrar(page, 'administrativo@alfa.local');
    await varrer(page, 'painel do Administrativo', `/empresas/${empresaId}`);
    await varrer(page, 'Central do Administrativo', `/empresas/${empresaId}/documentos`);
    await page.context().clearCookies();
    await entrar(page, 'grupo@cliente.local');
    await expect(page).toHaveURL(/\/empresas$/);
    await varrer(page, 'minhas empresas (grupo)', '/empresas');
  });
});
