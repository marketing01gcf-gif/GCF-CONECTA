import path from 'node:path';
import { expect, test, type Page, type Response } from '@playwright/test';
import { abrirVerMais, apiComo, caixaDeBusca, entrar, print } from './apoio';

/**
 * Entrega de 14/12 — busca com sugestões (D313), calendário com o dia aberto e o ⚠ explicado (D312), grupo pelo número
 * (D314), situação das competências (D315), telefone da empresa (D316), filtro por responsável (D317) e Indicadores
 * enxutos (D318). Dados SINTÉTICOS do seed.
 */
const GESTOR = 'gestor@gcf.local';
const FISCAL = 'fiscal1@gcf.local';
const ADMIN = 'admin@gcf.local';

/** Print só da parte visível, sem rolar (a rolagem fecharia a dica aberta). */
const printVisivel = (page: Page, nome: string) => page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`) });

async function semRolagemLateral(page: Page, onde = '') {
  expect(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'), `rolagem lateral ${onde}`).toBeLessThanOrEqual(0);
}

test.describe.serial('Busca com sugestões', () => {
  test('gestor: sugere enquanto digita; setas e Enter escolhem; "G54" vira o filtro do grupo', async ({ page }) => {
    await entrar(page, GESTOR);
    await page.goto('/interno/empresas');
    const consultas: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/empresas/sugestoes')) consultas.push(r.url());
    });
    const busca = caixaDeBusca(page);
    await busca.pressSequentially('empresa al', { delay: 30 });
    const lista = page.getByTestId('sugestoes-busca');
    await expect(lista.getByRole('option').filter({ hasText: 'Empresa Alfa' })).toBeVisible();
    // O atraso entre teclas: dez letras não viram dez consultas
    expect(consultas.length).toBeLessThanOrEqual(3);
    await expect(busca).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(lista.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
    await expect(busca).toHaveAttribute('aria-activedescendant', /.+/);
    await printVisivel(page, '349-busca-sugestoes-empresas');
    await page.keyboard.press('Enter');
    await expect(lista).toHaveCount(0);
    await expect(busca).toHaveValue(/Empresa Alfa/);
    await expect(page.getByTestId('lista-empresas')).toContainText('Empresa Alfa');

    // Pelo CNPJ (com pontuação) e Esc, que fecha sem apagar o que foi digitado
    await busca.fill('12.345');
    await expect(lista.getByRole('option').filter({ hasText: 'Empresa Alfa' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(lista).toHaveCount(0);
    await expect(busca).toHaveValue('12.345');

    // Pelo número do grupo: a sugestão de grupo vem primeiro e vira o filtro "Grupo"
    await busca.fill('G54');
    const doGrupo = lista.getByRole('option').first();
    await expect(doGrupo).toContainText('G54 · Grupo Saúde Integrada');
    await printVisivel(page, '350-busca-sugestao-grupo');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/grupoId=/);
    await expect(page.getByTestId('lista-empresas')).toContainText('Clínica Bem Viver');
    await expect(page.getByTestId('lista-empresas')).not.toContainText('Empresa Alfa');
  });

  test('gestor: abrir a empresa logo depois de digitar leva à ficha, sem voltar para a lista', async ({ page }) => {
    await entrar(page, GESTOR);
    await page.goto('/interno/empresas');
    // Ficha lenta para carregar: a lista ainda está montada quando a busca iria para a URL (300 ms depois da tecla)
    await page.route('**/assets/EmpresaFicha-*.js', async (rota) => {
      await new Promise((r) => setTimeout(r, 1000));
      await rota.continue();
    });
    await expect(page.getByRole('link', { name: /^Empresa Alfa/ }).first()).toBeVisible();
    // Digita e clica no mesmo instante, dentro da página: num computador lento, os comandos separados passavam dos 300 ms,
    // a busca chegava à URL antes do clique (o que está certo, D302) e o "Voltar" caía em ?busca=Alfa
    await page.evaluate(`(() => {
      const caixa = document.querySelector('input[role="combobox"][aria-label="Buscar empresa"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(caixa, 'Alfa');
      caixa.dispatchEvent(new Event('input', { bubbles: true }));
      [...document.querySelectorAll('main a')].find((a) => a.textContent.trim().startsWith('Empresa Alfa')).click();
    })()`);
    await expect(caixaDeBusca(page)).toHaveValue('Alfa');
    await expect(page.getByTestId('cabecalho-empresa')).toContainText('CNPJ');
    await expect(page).toHaveURL(/\/interno\/empresas\/[^/?]+$/);
    // "Voltar" continua na lista, e a busca que fica parada ainda vai para a URL
    await page.goBack();
    await expect(page).toHaveURL(/\/interno\/empresas$/);
    await caixaDeBusca(page).fill('Beta');
    await expect(page).toHaveURL(/\/interno\/empresas\?busca=Beta$/);
  });

  test('fiscal: nenhuma sugestão de empresa fora da carteira, na tela e na API', async ({ page }) => {
    const gestor = await apiComo(GESTOR);
    const fiscal = await apiComo(FISCAL);
    const todas = ((await (await gestor.get('/api/interno/empresas?porPagina=100')).json()) as { itens: { id: string; razaoSocial: string }[] }).itens;
    const minhas = new Set(((await (await fiscal.get('/api/interno/empresas?porPagina=100')).json()) as { itens: { id: string }[] }).itens.map((e) => e.id));
    const deFora = todas.filter((e) => !minhas.has(e.id));
    expect(deFora.length, 'há empresas fora da carteira').toBeGreaterThan(0);
    for (const e of deFora.slice(0, 6)) {
      const r = (await (await fiscal.get(`/api/interno/empresas/sugestoes?busca=${encodeURIComponent(e.razaoSocial.slice(0, 12))}`)).json()) as { empresas: { id: string }[] };
      expect(r.empresas.every((x) => minhas.has(x.id)), `sugestão fora da carteira ao buscar ${e.razaoSocial}`).toBe(true);
    }
    // O filtro por responsável é do Gestor: o Fiscal não consulta a carteira dos colegas
    expect((await fiscal.get('/api/interno/empresas/responsaveis')).status()).toBe(403);
    await gestor.dispose();
    await fiscal.dispose();

    await entrar(page, FISCAL);
    await page.goto('/interno/empresas');
    await caixaDeBusca(page).fill(deFora[0].razaoSocial);
    await expect(page.getByTestId('sugestoes-busca')).toContainText('Nenhuma sugestão');
    await printVisivel(page, '351-busca-fiscal-fora-da-carteira');
    await expect(page.getByTestId('filtro-responsavel')).toHaveCount(0);
  });

  test('cliente do grupo: só as empresas dele, sem consultar a lista da equipe', async ({ page }) => {
    await entrar(page, 'grupo@cliente.local');
    expect((await page.request.get('/api/interno/empresas/sugestoes?busca=ribamar')).status()).toBe(403);
    const internas: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/interno/')) internas.push(r.url());
    });
    await page.goto('/empresas');
    const busca = caixaDeBusca(page);
    const lista = page.getByTestId('sugestoes-busca');
    await busca.fill('ribamar'); // empresa de outro cliente, existe no portal
    await expect(lista).toContainText('Nenhuma sugestão');
    await expect(page.getByTestId('cartao-empresa')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Auto Peças');
    await busca.fill('beta');
    await expect(lista.getByRole('option')).toHaveCount(1);
    await expect(page.getByTestId('cartao-empresa')).toHaveCount(1);
    await printVisivel(page, '352-busca-cliente-do-grupo');
    // Para o cliente o grupo continua pelo nome: o número é da equipe
    await expect(page.locator('body')).not.toContainText('G12');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/empresas\/[^/]+$/);
    await expect(page.locator('body')).toContainText('Beta');
    expect(internas).toEqual([]);
  });
});

type Evento = { data: string; concluido: boolean; alerta?: { mensagem: string } | null };

/** Abre o calendário da equipe no mês pedido e devolve os eventos pendentes da resposta que a tela usou. */
async function abrirCalendario(page: Page, endereco = '/interno/calendario') {
  const resposta: Promise<Response> = page.waitForResponse((r) => r.url().includes('/api/interno/calendario?') && r.ok());
  await page.goto(endereco);
  const eventos = ((await (await resposta).json()) as Evento[]).filter((e) => !e.concluido);
  const porDia = new Map<string, Evento[]>();
  for (const e of eventos) porDia.set(e.data.slice(0, 10), [...(porDia.get(e.data.slice(0, 10)) ?? []), e]);
  return porDia;
}

test.describe.serial('Calendário: alerta explicado e dia aberto', () => {
  test('o ⚠ explica o vencimento ao passar o mouse e pelo foco do teclado', async ({ page }) => {
    await entrar(page, GESTOR);
    let porDia = await abrirCalendario(page);
    let dia = [...porDia].find(([, evs]) => evs.some((e) => e.alerta))?.[0];
    if (!dia) {
      // Mês sem fim de semana nem feriado com vencimento pendente: procura no anterior
      const resposta = page.waitForResponse((r) => r.url().includes('/api/interno/calendario?') && r.ok());
      await page.getByRole('button', { name: 'Mês anterior' }).click();
      porDia = new Map();
      for (const e of ((await (await resposta).json()) as Evento[]).filter((x) => !x.concluido)) porDia.set(e.data.slice(0, 10), [...(porDia.get(e.data.slice(0, 10)) ?? []), e]);
      dia = [...porDia].find(([, evs]) => evs.some((e) => e.alerta))?.[0];
    }
    expect(dia, 'um dia com vencimento em fim de semana ou feriado').toBeTruthy();
    const mensagem = porDia.get(dia!)!.find((e) => e.alerta)!.alerta!.mensagem;
    const celula = page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`);
    await celula.scrollIntoViewIfNeeded();
    const alerta = celula.locator('xpath=..').getByTestId('alerta-vencimento').getByRole('button');
    const dica = page.getByTestId('dica-texto');

    await alerta.hover();
    await expect(dica).toContainText(mensagem);
    await printVisivel(page, '353-calendario-alerta-mouse');
    await page.mouse.move(5, 5);
    await expect(dica).toHaveCount(0);

    // Teclado: chegar com o Tab abre; Esc fecha só a dica
    await alerta.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(alerta).toBeFocused();
    await expect(dica).toContainText(mensagem);
    await page.keyboard.press('Escape');
    await expect(dica).toHaveCount(0);
  });

  test('clicar no dia mostra todos os itens num cartão preso a ele; clicar fora, "Fechar" ou Esc fecham', async ({ page }) => {
    await entrar(page, GESTOR);
    const porDia = await abrirCalendario(page);
    const [dia, eventos] = [...porDia].sort((a, b) => b[1].length - a[1].length)[0];
    expect(eventos.length, 'um dia com mais itens do que a célula mostra').toBeGreaterThan(4);
    const celula = page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`);
    const painel = page.getByTestId('painel-dia');
    await expect(painel).toHaveCount(0);
    await celula.click();
    await expect(painel).toBeVisible();
    await expect(painel.getByTestId('evento-do-dia')).toHaveCount(eventos.length);
    await expect(celula).toHaveAttribute('aria-expanded', 'true');
    // Nenhum item cortado
    expect(await page.evaluate(`[...document.querySelectorAll('[data-testid="evento-do-dia"]')].filter((s) => s.scrollWidth > s.clientWidth + 1).length`)).toBe(0);
    await semRolagemLateral(page);
    await print(page, '354-calendario-dia-aberto');
    await page.getByRole('heading', { name: 'Calendário interno' }).click();
    await expect(painel).toHaveCount(0);

    // Pelo teclado: Enter abre, o Tab segue para dentro do cartão e Esc fecha, devolvendo o foco ao dia
    await celula.focus();
    await page.keyboard.press('Enter');
    await expect(painel).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('fechar-dia')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(painel.getByTestId('evento-dia-completo').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(painel).toHaveCount(0);
    await expect(celula).toBeFocused();

    await celula.click();
    await page.getByTestId('fechar-dia').click();
    await expect(painel).toHaveCount(0);
  });
});

test.describe('Calendário no celular', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('o mês cabe na tela, o toque no dia abre a lista e o toque no ⚠ explica', async ({ page }) => {
    await entrar(page, GESTOR);
    const porDia = await abrirCalendario(page);
    await page.getByRole('button', { name: 'Mês', exact: true }).tap();
    await semRolagemLateral(page, 'no mês');
    const comAlerta = [...porDia].find(([, evs]) => evs.some((e) => e.alerta));
    const [dia, eventos] = comAlerta ?? [...porDia].sort((a, b) => b[1].length - a[1].length)[0];
    const celula = page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`);
    // A grade inteira fica à vista, sem arrastar para o lado
    const caixa = (await celula.boundingBox())!;
    expect(caixa.x).toBeGreaterThanOrEqual(0);
    expect(caixa.x + caixa.width).toBeLessThanOrEqual(390);
    expect(caixa.width).toBeGreaterThanOrEqual(44);
    await celula.tap();
    const painel = page.getByTestId('painel-dia');
    await expect(painel.getByTestId('evento-do-dia')).toHaveCount(eventos.length);
    await semRolagemLateral(page, 'com o dia aberto');
    if (comAlerta) {
      const alerta = painel.getByTestId('alerta-vencimento').first().getByRole('button');
      await alerta.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200); // a rolagem fecharia a dica
      await alerta.tap();
      await expect(page.getByTestId('dica-texto')).toContainText(eventos.find((e) => e.alerta)!.alerta!.mensagem.slice(0, 20));
    }
    await printVisivel(page, '355-calendario-celular-dia-aberto');
    await semRolagemLateral(page, 'com a explicação aberta');
  });
});

test.describe.serial('Grupo pelo número, competências, telefone e responsável', () => {
  test('G54 no lugar do nome em listas, filtros e calendário; o nome ao passar o mouse e na ficha', async ({ page }) => {
    await entrar(page, GESTOR);
    await page.goto('/interno/grupos');
    const sigla = page.getByTestId('sigla-grupo').filter({ hasText: 'G54' }).first();
    await expect(sigla).toHaveAttribute('title', 'Grupo Saúde Integrada');
    await print(page, '356-grupos-pelo-numero');
    await sigla.click();
    await expect(page.getByRole('heading', { name: 'G54 · Grupo Saúde Integrada' })).toBeVisible();

    await page.goto('/interno/empresas');
    const filtro = page.getByRole('combobox', { name: 'Grupo', exact: true });
    await expect(filtro.locator('option', { hasText: /^G54/ })).toHaveCount(1);
    await expect(filtro.locator('option', { hasText: 'Saúde' })).toHaveCount(0);

    await page.goto('/interno/painel?busca=G54');
    await expect(page.getByTestId('marca-grupo').first()).toBeVisible();
    await expect(page.getByTestId('marca-grupo').first()).toHaveAttribute('title', 'Grupo Saúde Integrada');

    await page.goto('/interno/calendario');
    await page.getByRole('button', { name: 'Lista' }).click();
    await abrirVerMais(page, 'calendario').catch(() => undefined);
    await expect(page.getByTestId('marca-grupo').first()).toHaveText(/^G\d+/);
  });

  test('competências: cada situação com cor, ícone e texto próprios, e a legenda', async ({ page }) => {
    await entrar(page, ADMIN); // D320: abrir e fechar competências saiu do Gestor
    await page.goto('/interno/competencias');
    const legenda = page.getByTestId('legenda-competencias');
    for (const s of ['Aberta', 'Em andamento', 'Atrasada', 'Fechada']) await expect(legenda.getByText(s, { exact: true })).toBeVisible();
    const cores = await page.evaluate<string[]>(`[...document.querySelectorAll('[data-testid="legenda-competencias"] [data-testid="situacao-competencia"]')].map((s) => getComputedStyle(s.parentElement).color)`);
    expect(new Set(cores).size, 'quatro cores diferentes').toBe(4);
    const linhas = page.getByTestId('linha-competencia');
    const n = await linhas.count();
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) await expect(linhas.nth(i).getByTestId('situacao-competencia')).toHaveText(/^(Aberta|Em andamento|Atrasada|Fechada)$/);
    await print(page, '357-competencias-situacao');
    // Nos seletores, a situação vai escrita (no Painel, a primeira opção é "Todas as competências": D355)
    await page.goto('/interno/painel');
    const opcoes = page.getByRole('combobox', { name: 'Competência' }).locator('option');
    await expect(opcoes.first()).toHaveText('Todas as competências');
    await expect(opcoes.nth(1)).toHaveText(/^\d{2}\/\d{4} · (Aberta|Em andamento|Atrasada|Fechada)$/);
    await expect(opcoes.filter({ hasNotText: /^(Todas as competências|\d{2}\/\d{4} · (Aberta|Em andamento|Atrasada|Fechada))$/ })).toHaveCount(0);
  });

  test('telefone: máscara, validação e a ficha da empresa', async ({ page }) => {
    await entrar(page, 'admin@gcf.local'); // D605: o cadastro é do Administrador
    await page.goto('/interno/empresas?busca=Pet Shop');
    await page.getByRole('link', { name: 'Pet Shop Amigo Fiel' }).first().click();
    await page.getByRole('button', { name: 'Editar' }).first().click();
    const campo = page.getByTestId('campo-telefone-empresa');
    await campo.pressSequentially('9832210000');
    await expect(campo).toHaveValue('(98) 3221-0000');
    await campo.fill('');
    await campo.pressSequentially('1098888');
    await campo.blur();
    await expect(page.getByText(/telefone.*DDD/i).first()).toBeVisible();
    await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', '358-empresa-telefone-invalido.png') });
    await campo.fill('');
    await campo.pressSequentially('98988880000');
    await expect(campo).toHaveValue('(98) 98888-0000');
    await page.getByRole('button', { name: 'Salvar' }).last().click();
    await expect(page.getByTestId('ficha-telefone')).toContainText('(98) 98888-0000');
    await expect(page.getByTestId('ficha-telefone')).toHaveAttribute('href', 'tel:+5598988880000');
    await print(page, '359-empresa-ficha-telefone');
  });

  test('filtro "Responsável": a contagem de cada um, na URL, em Empresas, Painel e Gestão', async ({ page }) => {
    const api = await apiComo(GESTOR);
    const { responsaveis } = (await (await api.get('/api/interno/empresas/responsaveis?ativa=true')).json()) as { responsaveis: { id: string; nome: string; empresas: number }[] };
    await api.dispose();
    const ana = responsaveis.find((r) => r.nome === 'Ana Fiscal')!;
    await entrar(page, GESTOR);
    await page.goto('/interno/empresas');
    const filtro = page.getByTestId('filtro-responsavel');
    await expect(filtro.locator('option', { hasText: 'Ana Fiscal' })).toHaveText(`Ana Fiscal (${ana.empresas} empresas)`);
    await filtro.selectOption(ana.id);
    await expect(page).toHaveURL(new RegExp(`responsavelId=${ana.id}`));
    await expect(page.locator('body')).toContainText(`${ana.empresas} empresa`);
    await page.reload();
    await expect(filtro).toHaveValue(ana.id);
    await print(page, '360-empresas-por-responsavel');

    await page.goto(`/interno/painel?responsavelId=${ana.id}`);
    await expect(page.getByTestId('filtro-responsavel')).toHaveValue(ana.id);

    await page.goto('/interno/gestao');
    const antes = await page.getByTestId('contador-ATRASADAS').getByTestId('valor-contador').innerText();
    await page.getByTestId('filtro-responsavel').selectOption(ana.id);
    await expect(page).toHaveURL(new RegExp(`responsavelId=${ana.id}`));
    await expect(page.getByTestId('carregando')).toHaveCount(0);
    expect(Number(await page.getByTestId('contador-ATRASADAS').getByTestId('valor-contador').innerText())).toBeLessThanOrEqual(Number(antes));
    await print(page, '361-gestao-por-responsavel');
    // Para o Administrador, o indicador leva o mesmo filtro para a tela que ele abre (para o Gestor é só a quantidade: D322)
    await page.context().clearCookies();
    await entrar(page, ADMIN);
    await page.goto(`/interno/gestao?responsavelId=${ana.id}`);
    await expect(page.getByTestId('indicador-conferencia')).toHaveAttribute('href', new RegExp(`responsavelId=${ana.id}`));
    await page.getByTestId('indicador-conferencia').click();
    await expect(page.getByTestId('filtro-responsavel')).toHaveValue(ana.id);
  });

  test('indicadores: 4 números e 2 gráficos, sem legenda; a medida é escolhida no gráfico e o resto fica em "Ver mais"', async ({ page }) => {
    await entrar(page, GESTOR);
    await page.goto('/interno/indicadores');
    await expect(page.getByTestId('indicadores-principais').locator('> *')).toHaveCount(4);
    await expect(page.getByTestId('indicadores-graficos').locator('> *')).toHaveCount(2);
    await expect(page.locator('.recharts-line')).toHaveCount(1);
    await expect(page.locator('.recharts-legend-wrapper')).toHaveCount(0);
    await print(page, '362-indicadores-enxutos');
    await page.getByTestId('medida-evolucao').selectOption('publicacao');
    await expect(page).toHaveURL(/evolucao=publicacao/);
    // A dica ao passar o mouse diz o valor e a unidade
    await page.locator('.recharts-surface').first().hover();
    await expect(page.locator('.recharts-tooltip-wrapper')).toContainText('Documentos até a publicação');
    await abrirVerMais(page, 'indicadores-evolucao');
    await expect(page.getByTestId('tabela-evolucao').locator('tbody tr')).toHaveCount(11);
    await print(page, '363-indicadores-ver-mais');
  });
});

test.describe('Sem rolagem lateral a 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  const varrer = async (page: Page, enderecos: string[]) => {
    test.setTimeout(180_000);
    for (const e of enderecos) {
      await page.goto(e);
      await expect(page.getByRole('heading').first()).toBeVisible();
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await semRolagemLateral(page, `em ${e}`);
    }
  };

  test('gestor', async ({ page }) => {
    const api = await apiComo(GESTOR);
    const painel = (await (await api.get('/api/interno/painel?porPagina=5')).json()) as { itens: { id: string; empresa: { id: string } }[] };
    const grupos = (await (await api.get('/api/interno/grupos')).json()) as { id: string }[];
    await api.dispose();
    await entrar(page, GESTOR);
    await varrer(page, [
      ...['gestao', 'painel', 'empresas', 'calendario', 'indicadores', 'grupos', 'importar?aba=empresas', 'usuarios', 'vinculos', 'auditoria'].map((t) => `/interno/${t}`),
      `/interno/grupos/${grupos[0].id}`,
      `/interno/empresas/${painel.itens[0].empresa.id}`,
      `/interno/rotinas/${painel.itens[0].id}`,
      '/notificacoes',
      '/perfil',
    ]);
  });

  test('fiscal', async ({ page }) => {
    await entrar(page, FISCAL);
    await varrer(page, ['minha-carteira', 'painel', 'empresas', 'documentos', 'conferencia', 'divergencias', 'calendario', 'grupos'].map((t) => `/interno/${t}`));
  });

  test('administrador', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await varrer(page, ['gestao', 'documentos', 'conferencia', 'conferencia?aba=documentos', 'divergencias', 'competencias', 'rotinas', 'importar?aba=documentos', 'usuarios', 'vinculos', 'auditoria', 'configuracoes', 'indicadores'].map((t) => `/interno/${t}`));
  });

  test('cliente', async ({ page }) => {
    await entrar(page, 'grupo@cliente.local');
    const eu = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string }[] };
    const base = `/empresas/${eu.empresas[0].id}`;
    await varrer(page, ['/empresas', base, `${base}/documentos`, `${base}/documentos?aba=guias`, `${base}/calendario`, '/notificacoes', '/perfil']);
  });
});
