import { expect, test, type Page } from '@playwright/test';
import { SENHA_SEED, dispensarAvisosAoEntrar, entrar, print } from './apoio';

/**
 * Pedido de 16/12 — login em duas colunas (D333), dia do calendário num cartão flutuante (D334) e menu da gestora sem o
 * Painel (D335). Dados SINTÉTICOS do seed. Os prints antes e depois, nos dois temas, saem do roteiro 47.
 */
const TINTA = 'rgb(11, 17, 24)'; // #0b1118
const PAGINA = 'rgb(245, 246, 248)'; // #f5f6f8
const BRANCO = 'rgb(255, 255, 255)';
const AZUL = 'rgb(0, 119, 182)'; // #0077b6
const FOCO = 'rgb(2, 132, 199)'; // #0284c7
const INATIVO = 'rgb(225, 229, 234)'; // #e1e5ea

const usarTema = (page: Page, tema: 'claro' | 'escuro') => page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
const sobraLateral = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth');

test.describe('D333, D523 — telas públicas em duas colunas', () => {
  test('computador: formulário à esquerda e painel em tinta à direita; botão e campos nas cores do sistema', async ({ page }) => {
    await usarTema(page, 'claro');
    for (const [endereco, formulario, marca] of [['/login', 'login-cliente', 'GCF Conecta'], ['/equipe/login', 'login-equipe', 'GCF Conecta — Equipe GCF']] as const) {
      await page.goto(endereco);
      const painel = page.locator('.painel-marca');
      await expect(painel).toHaveCSS('background-color', TINTA);
      await expect(page.locator('header').getByRole('img', { name: 'Grupo Conceito Fiscal' })).toBeVisible();
      await expect(page.getByTestId('marca-tela-publica')).toHaveText(marca);
      await expect(painel.getByText('As rotinas fiscais da empresa em um só lugar.')).toBeVisible();
      await expect(painel.getByTestId('fundo-particulas')).toBeVisible();
      const p = (await painel.boundingBox())!;
      const f = (await page.getByTestId(formulario).boundingBox())!;
      expect(p.x).toBeGreaterThan(f.x + f.width);
      expect([p.y, p.height, p.x + p.width]).toEqual([12, 876, 1354]); // folga de 12 px em volta
      expect(await page.evaluate('getComputedStyle(document.body).backgroundColor')).toBe(PAGINA);
      await expect(page.locator('.tela-publica')).toHaveCSS('background-color', BRANCO);

      const entrarBotao = page.getByRole('button', { name: 'Entrar' });
      await expect(entrarBotao).toBeDisabled();
      await expect(entrarBotao).toHaveCSS('background-color', INATIVO);
      await page.getByLabel('E-mail').fill('ninguem@teste.local');
      await expect(page.getByLabel('E-mail')).toHaveCSS('border-top-color', FOCO); // em foco
      await page.getByLabel('Senha').fill('qualquer');
      await expect(entrarBotao).toBeEnabled();
      await expect(entrarBotao).toHaveCSS('background-color', AZUL);
      await expect(page.getByLabel('E-mail')).toHaveCSS('border-top-color', 'rgb(105, 113, 128)'); // #697180: contorno visível (3:1)
    }
    await print(page, '384-login-equipe-duas-colunas');
  });

  test('celular: a logo no alto e só o formulário; o mesmo padrão no cadastro, na senha e no MFA', async ({ page }) => {
    await usarTema(page, 'claro');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const endereco of ['/login', '/equipe/login', '/cadastro', '/esqueci-senha', '/redefinir-senha?token=teste']) {
      await page.goto(endereco);
      await expect(page.locator('.painel-marca'), endereco).toBeHidden();
      const faixa = page.locator('header');
      await expect(faixa.getByRole('img', { name: 'Grupo Conceito Fiscal' })).toBeVisible();
      await expect(page.getByTestId('fundo-particulas')).toBeHidden();
      const f = (await faixa.boundingBox())!;
      expect(f.y + f.height, endereco).toBeLessThan(130);
      expect(await sobraLateral(page), `${endereco}: rolagem lateral`).toBeLessThanOrEqual(0);
      const campo = (await page.locator('.campo-input').first().boundingBox())!;
      expect(campo.y, `${endereco}: o primeiro campo aparece sem rolar`).toBeLessThan(500);
    }
    await page.goto('/login');
    await print(page, '385-login-cliente-celular');

    // MFA: a sessão de quem ainda não digitou o código é simulada na resposta de /api/auth/me
    await entrar(page, 'gestor@gcf.local');
    await page.route('**/api/auth/me', async (rota) => {
      const r = await rota.fetch();
      await rota.fulfill({ response: r, json: { ...(await r.json()), mfaPendente: true } });
    });
    await page.goto('/mfa');
    await expect(page.getByRole('heading', { name: 'Verificação em duas etapas' })).toBeVisible();
    await expect(page.locator('.painel-marca')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Verificar' })).toHaveCSS('background-color', INATIVO);
    expect(await sobraLateral(page)).toBeLessThanOrEqual(0);
    await print(page, '386-mfa-celular');
  });

  test('o login continua funcionando nas duas telas', async ({ page }) => {
    await dispensarAvisosAoEntrar(page);
    await page.goto('/equipe/login');
    await page.getByLabel('E-mail').fill('gestor@gcf.local');
    await page.getByLabel('Senha').fill(SENHA_SEED);
    await page.getByLabel('Senha').press('Enter');
    await expect(page).toHaveURL(/\/interno\/gestao/);
    await page.getByRole('button', { name: 'Sair' }).click();
    await entrar(page, 'responsavel@alfa.local');
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
  });
});

test.describe('D334 — o dia do calendário abre num cartão preso a ele', () => {
  type Evento = { rotinaId: string; tipo: string; data: string; concluido: boolean; titulo: string; empresa?: { razaoSocial: string } };
  const ORDEM = ['Vencimentos', 'Prazos internos', 'Datas recomendadas'];
  const celulaDe = (page: Page, dia: string) => page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`);

  /** Abre o calendário da equipe no mês e devolve os eventos pendentes por dia, do dia mais cheio para o mais vazio. */
  async function abrirCalendario(page: Page) {
    const resposta = page.waitForResponse((r) => r.url().includes('/api/interno/calendario?'));
    await page.goto('/interno/calendario');
    const eventos = ((await (await resposta).json()) as Evento[]).filter((e) => !e.concluido);
    await page.getByRole('button', { name: 'Mês', exact: true }).click();
    const porDia = new Map<string, Evento[]>();
    for (const e of eventos) porDia.set(e.data.slice(0, 10), [...(porDia.get(e.data.slice(0, 10)) ?? []), e]);
    return [...porDia].filter(([dia]) => dia.startsWith('2026-12')).sort((a, b) => b[1].length - a[1].length);
  }

  test('abre no clique, preso ao dia, por cima da grade, com os eventos por tipo e o nome inteiro; fecha no X, com Esc e no clique fora', async ({ page }) => {
    await usarTema(page, 'claro');
    await entrar(page, 'gestor@gcf.local');
    const dias = await abrirCalendario(page);
    const [dia, eventos] = dias[0];
    const celula = celulaDe(page, dia);
    const cartao = page.getByTestId('painel-dia');
    const grade = async () => (await page.locator('.dia-semana').first().locator('..').boundingBox())!;
    const antes = await grade();

    await celula.click();
    await expect(cartao).toBeVisible();
    await expect(cartao).toHaveAttribute('role', 'dialog');
    await page.waitForTimeout(200); // fim da animação de abertura
    const c = (await cartao.boundingBox())!;
    const d = (await celula.boundingBox())!;
    expect(c.width).toBe(360);
    expect(c.height).toBeLessThanOrEqual(440);
    expect(c.y + c.height).toBeLessThanOrEqual(900);
    // Preso ao dia: alinhado a um dos lados dele e encostado em cima ou embaixo
    expect(Math.min(Math.abs(c.x - d.x), Math.abs(c.x + c.width - d.x - d.width)), 'alinhado ao dia').toBeLessThanOrEqual(13);
    expect(Math.min(Math.abs(c.y - d.y), Math.abs(c.y + c.height - d.y - d.height)), 'encostado no dia').toBeLessThanOrEqual(2);
    expect(await grade(), 'a grade não se mexe').toEqual(antes);

    // Agrupado por tipo, na ordem pedida, com uma linha por evento e sem etiquetas
    const titulos = await cartao.getByTestId('grupo-do-dia').locator('p').allInnerTexts();
    expect(titulos.map((t) => t.replace(/ \(\d+\)$/, ''))).toEqual(ORDEM.filter((t) => titulos.some((x) => x.startsWith(t))));
    await expect(cartao.getByTestId('evento-do-dia')).toHaveCount(eventos.length);
    await expect(cartao.locator('[class*="rounded-full"][class*="-fundo"]'), 'nenhuma etiqueta nas linhas').toHaveCount(0);
    const nomes = await cartao.getByTestId('evento-dia-completo').allInnerTexts();
    expect([...nomes].sort()).toEqual(eventos.map((e) => `${e.empresa!.razaoSocial} — ${e.titulo}`).sort());
    // Rola por dentro: a página não
    expect(await page.evaluate<boolean>(`(() => { const l = document.querySelector('[data-testid="eventos-do-dia"]'); return l.scrollHeight > l.clientHeight; })()`)).toBe(true);
    await page.screenshot({ path: 'e2e/prints/387-calendario-cartao-do-dia.png' });

    await page.getByTestId('fechar-dia').click();
    await expect(cartao).toHaveCount(0);
    await expect(celula, 'o foco volta ao dia').toBeFocused();

    await celula.click();
    await expect(cartao).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cartao).toHaveCount(0);
    await expect(celula).toBeFocused();

    await celula.click();
    await expect(cartao).toBeVisible();
    await page.getByRole('heading', { name: 'Calendário interno' }).click();
    await expect(cartao).toHaveCount(0);

    // Clicar em outro dia troca o cartão de lugar; o duplo clique no dia só abre
    await celula.click();
    // Um dia que o cartão aberto não cobre: ele muda de lugar conforme o dia mais cheio do mês
    await page.waitForTimeout(200); // fim da animação de abertura
    const aberto = (await cartao.boundingBox())!;
    let outro = '';
    for (const [k] of dias.slice(1)) {
      const b = (await celulaDe(page, k).boundingBox())!;
      if (b.x >= aberto.x + aberto.width || b.x + b.width <= aberto.x || b.y >= aberto.y + aberto.height || b.y + b.height <= aberto.y) {
        outro = k;
        break;
      }
    }
    expect(outro, 'há outro dia com eventos à vista').not.toBe('');
    await celulaDe(page, outro).click();
    await expect(cartao).toHaveCount(1);
    await expect(cartao.getByRole('heading')).toContainText(`${Number(outro.slice(8))} de dezembro`);
    await page.keyboard.press('Escape');
    await celula.dblclick();
    await expect(cartao).toBeVisible();
    await expect(page).toHaveURL(/\/interno\/calendario/);
  });

  test('clicar no evento abre a rotina dele', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    const [[dia, eventos]] = await abrirCalendario(page);
    await celulaDe(page, dia).click();
    const linha = page.getByTestId('evento-do-dia').first();
    const destino = (await linha.getByRole('link').getAttribute('href'))!;
    expect(eventos.map((e) => `/interno/rotinas/${e.rotinaId}`)).toContain(destino.split('?')[0]); // o vencimento abre na aba Documentos (D549)
    await linha.click({ position: { x: 4, y: 12 } }); // a linha inteira é o alvo, não só o nome
    await expect(page).toHaveURL((url) => url.pathname + url.search === destino);
    await expect(page.getByTestId('janela-empresa')).toBeVisible();
  });

  test('cabe na tela em qualquer dia, no tablet e no computador, sem rolagem lateral', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    for (const [largura, altura] of [[768, 1024], [1024, 768], [1366, 700], [1920, 1080]]) {
      await page.setViewportSize({ width: largura, height: altura });
      const dias = await abrirCalendario(page);
      for (const [dia] of dias) {
        await celulaDe(page, dia).click({ position: { x: 8, y: 8 } });
        const cartao = page.getByTestId('painel-dia');
        await expect(cartao).toBeVisible();
        const c = (await cartao.boundingBox())!;
        const onde = `${dia} em ${largura}x${altura}`;
        expect(c.x, onde).toBeGreaterThanOrEqual(0);
        expect(c.x + c.width, onde).toBeLessThanOrEqual(largura);
        expect(c.y, onde).toBeGreaterThanOrEqual(56);
        expect(c.y + c.height, onde).toBeLessThanOrEqual(altura);
        expect(await sobraLateral(page), onde).toBeLessThanOrEqual(0);
        await page.keyboard.press('Escape');
      }
    }
  });

  test('tema claro: dias do mês em branco, fins de semana e outros meses em cinza claro, hoje com círculo azul e borda', async ({ page }) => {
    await usarTema(page, 'claro');
    await entrar(page, 'gestor@gcf.local');
    await abrirCalendario(page);
    await expect(page.locator('.dia-semana').first()).toHaveCSS('background-color', 'rgb(247, 248, 250)'); // #f7f8fa
    const cores = await page.evaluate<string[]>(`[...document.querySelector('.dia-semana').parentElement.children].slice(7).map((c) => getComputedStyle(c).backgroundColor)`);
    // Dezembro de 2026 começa numa terça: domingo 29/11 e segunda 30/11 são de outro mês
    cores.forEach((cor, i) => {
      const apagado = i % 7 === 0 || i % 7 === 6 || i < 2 || i >= 2 + 31;
      expect(cor, `célula ${i}`).toBe(apagado ? 'rgb(247, 248, 250)' : BRANCO); // #f7f8fa
    });
    await expect(page.locator('.numero-hoje')).toHaveText('10');
    await expect(page.locator('.numero-hoje')).toHaveCSS('background-color', AZUL);
    await expect(page.locator('.dia-hoje')).toHaveCSS('box-shadow', /rgb\(2, 132, 199\).*inset/);
    await page.screenshot({ path: 'e2e/prints/388-calendario-cores-do-mes.png' });
  });

  test.describe('no celular', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

    test('o dia abre numa folha que sobe de baixo, com a mesma lista; fecha no X, com Esc e no toque fora; o evento abre a rotina', async ({ page }) => {
      await entrar(page, 'gestor@gcf.local');
      const [[dia, eventos]] = await abrirCalendario(page);
      const celula = celulaDe(page, dia);
      const folha = page.getByTestId('painel-dia');
      await celula.tap();
      await expect(folha.getByTestId('evento-do-dia')).toHaveCount(eventos.length);
      await page.waitForTimeout(250);
      const f = (await folha.boundingBox())!;
      expect([f.x, f.width, Math.round(f.y + f.height)]).toEqual([0, 390, 844]);
      expect(f.y).toBeGreaterThan(60); // dá para ver (e tocar) a tela atrás
      for (const linha of await folha.getByTestId('evento-do-dia').all()) expect((await linha.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await sobraLateral(page)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: 'e2e/prints/389-calendario-folha-do-dia-celular.png' });

      await page.getByTestId('fechar-dia').tap();
      await expect(folha).toHaveCount(0);
      await celula.tap();
      await expect(folha).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(folha).toHaveCount(0);
      await celula.tap();
      await expect(folha).toBeVisible();
      await page.touchscreen.tap(195, 30);
      await expect(folha).toHaveCount(0);

      await celula.tap();
      await folha.getByTestId('evento-do-dia').first().tap();
      await expect(page).toHaveURL(/\/interno\/rotinas\//);
    });
  });
});

test.describe('D335 — o menu da gestora sem o Painel, que abre por dentro da Gestão', () => {
  const menuDela = (page: Page) => page.getByTestId('menu-lateral').getByTestId('menu-principal');
  const marcado = (page: Page) => menuDela(page).locator('a.item-menu.ativo');

  test('computador: sem "Painel" no menu; "Abrir todas no Painel" leva ao Painel com os filtros, e a Gestão continua marcada', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/gestao');
    await expect(menuDela(page).locator('a.item-menu')).toHaveText(['Gestão do escritório', 'Empresas', 'Calendário', 'Indicadores', 'Usuários', 'Acessos de clientes', 'Auditoria']);

    // Expandir aqui mesmo continua existindo, com outro nome
    const expandir = page.getByTestId('abrir-todas-empresas');
    await expect(expandir).toHaveText('Expandir todas');
    await expandir.click();
    await expect(page.getByTestId('linha-rotina').first()).toBeVisible();
    await expect(expandir).toHaveText('Recolher todas');

    // Com um responsável e uma faixa escolhidos, o Painel abre com os mesmos filtros
    const equipe = (await (await page.request.get('/api/interno/painel?porPagina=100&atrasadas=TODAS')).json()) as { itens: { responsavel: { id: string; nome: string } | null }[] };
    const responsavel = equipe.itens.find((i) => i.responsavel)!.responsavel!;
    await page.goto(`/interno/gestao?responsavelId=${responsavel.id}&faixa=ATRASADAS`);
    await page.getByRole('link', { name: 'Abrir todas no Painel' }).click();
    await expect(page).toHaveURL(/\/interno\/painel\?/);
    const filtros = new URL(page.url()).searchParams;
    expect([filtros.get('responsavelId'), filtros.get('atrasadas')]).toEqual([responsavel.id, 'TODAS']);
    await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
    await expect(page.getByTestId('filtros-em-uso')).toContainText(`Responsável: ${responsavel.nome}`);
    await expect(page.getByTestId('filtros-em-uso')).toContainText('Atrasadas');
    await expect(marcado(page)).toHaveText('Gestão do escritório');
    await print(page, '390-gestora-painel-pela-gestao');

    // O caminho de volta é a Gestão, com o mesmo responsável; a rotina abre por cima dela (D549)
    await page.getByTestId('voltar-gestao').click();
    await expect(page).toHaveURL(new RegExp(`/interno/gestao\\?responsavelId=${responsavel.id}$`));
    await page.getByTestId('abrir-todas-empresas').or(page.getByTestId('nada-vencendo')).first().waitFor();
    const rotina = (await (await page.request.get('/api/interno/painel?porPagina=1')).json()) as { itens: { id: string }[] };
    await page.goto(`/interno/rotinas/${rotina.itens[0].id}`);
    await expect(marcado(page)).toHaveText('Gestão do escritório');
    await page.getByTestId('janela-empresa').getByRole('button', { name: 'Fechar' }).click();
    await expect(page.getByTestId('janela-empresa')).toHaveCount(0);
    await expect(page).toHaveURL(/\/interno\/gestao/);
  });

  test('o nome do responsável e o número de concluídas continuam levando ao Painel filtrado', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/gestao');
    await page.getByTestId('indicador-concluidas').click();
    await expect(page).toHaveURL(/\/interno\/painel\?competencia=/);
    await page.goto('/interno/gestao');
    await page.getByRole('button', { name: /Carteiras dos fiscais/ }).click();
    await page.getByTestId('carga-por-fiscal').getByRole('link').first().click();
    await expect(page).toHaveURL(/\/interno\/painel\?competencia=[^&]+&responsavelId=/);
    await expect(page.getByTestId('filtros-em-uso')).toContainText('Responsável:');
  });

  test('celular: a barra e o "Menu" dela, com o item atual marcado; o administrador não muda', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, 'gestor@gcf.local');
    const barra = page.getByTestId('barra-inferior');
    const atual = barra.locator('[aria-current="page"]');
    await expect(barra.locator('[data-testid^="barra-"]')).toHaveText(['Gestão', 'Empresas', 'Calendário', 'Indicadores', 'Menu']);
    for (const [endereco, item] of [['gestao', 'Gestão'], ['painel', 'Gestão'], ['empresas', 'Empresas'], ['grupos', 'Empresas'], ['calendario', 'Calendário'], ['indicadores', 'Indicadores'], ['usuarios', 'Menu'], ['vinculos', 'Menu'], ['auditoria', 'Menu']]) {
      await page.goto(`/interno/${endereco}`);
      await expect(atual, endereco).toHaveText(item);
    }
    await barra.getByTestId('barra-menu').click();
    await expect(page.getByTestId('folha-menu').getByTestId('menu-secao').getByRole('link')).toHaveText(['Usuários', 'Acessos de clientes', 'Auditoria']);
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'e2e/prints/391-gestora-menu-celular.png' });

    await page.context().clearCookies();
    await entrar(page, 'admin@gcf.local');
    // D523: cinco itens, com Documentos no meio; o contador da fila pode vir junto do nome
    await expect(barra.locator('[data-testid^="barra-"]')).toHaveText(['Gestão', /^(\d+\+?)?Painel$/, /^(\d+\+?)?Documentos$/, 'Empresas', 'Menu']);
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/interno/gestao');
    await expect(menuDela(page).getByRole('link', { name: 'Painel de apuração' })).toBeVisible();
    await expect(page.getByTestId('abrir-todas-no-painel')).toHaveCount(0);
    await expect(page.getByTestId('abrir-todas-empresas')).toHaveText('Abrir todas');
  });
});
