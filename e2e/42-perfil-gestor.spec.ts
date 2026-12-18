import { expect, test, type Page } from '@playwright/test';
import { abrirVerMais, apiComo, entrar, escolherResponsavel, print } from './apoio';

/**
 * O perfil do Gestor (D319–D325 e D601), com os dados SINTÉTICOS do seed: ele acompanha a equipe e o escritório, SÓ PARA
 * LEITURA; quem opera é o Fiscal, o Supervisor e o Administrador, e quem cadastra é o Administrador.
 * - menu curto e na ordem de uso, sem os itens que saíram (computador e celular);
 * - endereço direto de uma tela que saiu: "sem acesso" com o caminho para a Gestão, e 403 na API;
 * - a Gestão mantém as quantidades (também por responsável), sem link para as telas de operação: "Divergências críticas" e
 *   "Para conferir" abrem o Painel só para consulta, com a lista que dá o mesmo número (D339, roteiro 51);
 * - a rotina, as empresas, os grupos, os usuários e os acessos abrem para consulta, sem nenhum botão que grave (D601);
 * - 390 px sem rolagem lateral;
 * - o Administrador continua com tudo.
 */

const GESTOR = 'gestor@gcf.local';
const ADMIN = 'admin@gcf.local';

/** Telas que saíram do Gestor (operação do dia a dia, importações e configuração do sistema). */
const SAIRAM = [
  '/interno/conferencia',
  '/interno/conferencia?aba=guias',
  '/interno/conferencia?aba=documentos',
  '/interno/conferencia/guias',
  '/interno/documentos',
  '/interno/documentos?aba=tributacao',
  '/interno/divergencias',
  '/interno/divergencias?gravidade=CRITICA',
  '/interno/importar',
  '/interno/importar?aba=documentos',
  '/interno/importar?aba=demandas',
  '/interno/importar?aba=sem-movimento',
  '/interno/importar?aba=empresas',
  '/interno/empresas/importar',
  '/interno/documentos/importar',
  '/interno/demandas/importar',
  '/interno/movimento/importar',
  '/interno/padroes-documento',
  '/interno/rotinas',
  '/interno/tipos-documento',
  '/interno/competencias',
  '/interno/parcelamentos',
  '/interno/monitor-consistencia',
  '/interno/minha-carteira',
  '/interno/configuracoes',
  '/interno/feriados',
  '/saude',
];

/** Endereço que leva a uma tela que saiu (a rotina aberta continua, para consulta). */
const levaAOperacao = (href: string) => SAIRAM.some((s) => s.split('?')[0] === href.split('?')[0]);

/** D601 — botões que gravam alguma coisa: nenhum aparece para a Gestora. */
const GRAVAM = /^(Nov[ao] |Adicionar|Editar|Salvar|Remover|Excluir|Inativar|Reativar|Importar|Aprovar|Recusar|Revogar|Bloquear|Desbloquear|Convidar|Definir|Trocar o? ?respons|Redistribuir|Redefinir|Publicar|Pedir|Aceitar|Conferir|Resolver|Selecionar)/i;
async function semBotoesQueGravam(page: Page, endereco: string) {
  const botoes = await page.getByRole('main').getByRole('button').allInnerTexts();
  expect.soft(botoes.map((b) => b.trim()).filter((b) => GRAVAM.test(b)), `${endereco}: botões que gravam`).toEqual([]);
}
const linksDaPagina = (page: Page) => page.evaluate<string[]>('[...document.querySelectorAll("a[href^=\\"/\\"]")].map((a) => a.getAttribute("href"))');

async function esperarTela(page: Page) {
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.getByText(/^Carregando\.\.\.$/)).toHaveCount(0);
}

const sobraLateral = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth');

/** Abre tudo o que está recolhido na tela ("Ver mais" e seções). */
async function abrirTudo(page: Page) {
  const fechados = page.locator('[data-testid^="ver-mais-"][aria-expanded="false"]:not([aria-disabled="true"])');
  for (let i = 0; i < 20 && (await fechados.count()) > 0; i++) {
    await fechados.first().click();
    // Um bloco que carrega ao abrir pode ter outros recolhidos dentro ("Documentos por tributação", D358)
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  }
  await expect(fechados).toHaveCount(0);
  await page.waitForLoadState('networkidle').catch(() => undefined);
}

/** Uma rotina publicada (a mais cheia) e uma sem responsável nem na empresa, se houver. */
async function rotinas() {
  const api = await apiComo(GESTOR);
  type Item = { id: string; status: string; responsavel: { nome: string } | null; empresa: { id: string; razaoSocial: string } };
  const painel = (await (await api.get('/api/interno/painel?porPagina=100')).json()) as { itens: Item[] };
  await api.dispose();
  return painel.itens.find((i) => i.status === 'DISPONIVEL' && i.responsavel) ?? painel.itens[0];
}

test.describe('Perfil do Gestor', () => {
  test('o menu tem só o que é do Gestor, na ordem de uso; o do Administrador continua completo', async ({ page }) => {
    await entrar(page, GESTOR);
    await expect(page).toHaveURL(/\/interno\/gestao/);
    const menu = page.getByTestId('menu-lateral').getByTestId('menu-principal');
    await expect(menu.getByTestId('menu-secao').getByRole('link')).toHaveText(['Gestão do escritório', 'Empresas', 'Calendário', 'Indicadores', 'Usuários', 'Acessos de clientes', 'Auditoria']);
    for (const saiu of ['Painel de apuração', 'Conferência', 'Análise de documentos', 'Divergências', 'Importar', 'Rotinas', 'Tipos de documento', 'Competências', 'Configurações', 'Saúde do sistema']) {
      await expect(menu.getByRole('link', { name: saiu, exact: true })).toHaveCount(0);
    }
    await expect(menu.getByTestId('menu-em-breve')).toHaveCount(0);
    await print(page, '364-perfil-gestor-menu-e-gestao');

    await page.context().clearCookies();
    await entrar(page, ADMIN);
    const doAdmin = page.getByTestId('menu-lateral').getByTestId('menu-principal');
    for (const nome of ['Painel de apuração', 'Conferência', 'Análise de documentos', 'Divergências', 'Importar', 'Rotinas', 'Tipos de documento', 'Competências', 'Indicadores', 'Configurações']) {
      await expect(doAdmin.getByRole('link', { name: nome, exact: true })).toHaveCount(1);
    }
    await expect(doAdmin.getByTestId('menu-em-breve')).toHaveText('Em breve (2)');
  });

  test('celular (390 px): a barra e a folha do "Menu" também não têm os itens que saíram', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, GESTOR);
    const barra = page.getByTestId('barra-inferior');
    for (const id of ['gestao', 'empresas', 'calendario', 'indicadores', 'menu']) await expect(barra.getByTestId(`barra-${id}`)).toBeVisible();
    await barra.getByTestId('barra-menu').click();
    const folha = page.getByTestId('folha-menu');
    // O que já está na barra de baixo não se repete na folha (D299, D335)
    await expect(folha.getByTestId('menu-secao').getByRole('link')).toHaveText(['Usuários', 'Acessos de clientes', 'Auditoria']);
    expect(await sobraLateral(page)).toBeLessThanOrEqual(0);
    await page.waitForTimeout(350); // a folha termina de subir
    await page.screenshot({ path: 'e2e/prints/365-perfil-gestor-menu-390.png' });
  });

  test('endereço direto de uma tela que saiu: "sem acesso" com o caminho para a Gestão', async ({ page }) => {
    test.setTimeout(150_000);
    const erros: string[] = [];
    page.on('pageerror', (e) => erros.push(e.message));
    await entrar(page, GESTOR);
    for (const endereco of SAIRAM) {
      await page.goto(endereco);
      const aviso = page.getByTestId('sem-acesso');
      await expect(aviso, endereco).toBeVisible();
      await expect(aviso.getByRole('heading', { name: 'Você não tem acesso a esta tela' })).toBeVisible();
      await expect(aviso.getByRole('link', { name: 'Ir para a Gestão' })).toHaveAttribute('href', '/interno/gestao');
    }
    await page.goto('/interno/conferencia');
    await print(page, '366-perfil-gestor-sem-acesso');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await sobraLateral(page)).toBeLessThanOrEqual(0);
    await print(page, '367-perfil-gestor-sem-acesso-390');
    await page.getByRole('link', { name: 'Ir para a Gestão' }).click();
    await expect(page).toHaveURL(/\/interno\/gestao$/);
    await expect(page.getByRole('heading', { name: 'Gestão do escritório' })).toBeVisible();
    expect(erros).toEqual([]);

    // A API também bloqueia; para o Administrador, as mesmas rotas continuam abertas
    const gestor = await apiComo(GESTOR);
    const admin = await apiComo(ADMIN);
    for (const rota of ['conferencia', 'guias-importadas', 'guias-importadas/contagem', 'documentos/fila', 'documentos/por-tributacao', 'divergencias', 'lotes', 'minha-carteira']) {
      expect((await gestor.get(`/api/interno/${rota}`)).status(), `Gestor: ${rota}`).toBe(403);
      expect((await admin.get(`/api/interno/${rota}`)).status(), `Administrador: ${rota}`).toBe(200);
    }
    await gestor.dispose();
    await admin.dispose();
  });

  test('Gestão: as quantidades continuam, também por responsável, sem link para as telas de operação', async ({ page }) => {
    // D339 / D355 — para a Gestora, os dois cartões contam as rotinas de todas as competências que o Painel lista com o filtro
    const api = await apiComo(GESTOR);
    const total = async (filtro: string) => ((await (await api.get(`/api/interno/painel?competencia=todas&${filtro}=true`)).json()) as { total: number }).total;
    const criticas = await total('divergenciaCritica');
    const paraConferir = await total('paraConferir');
    await api.dispose();

    await entrar(page, GESTOR);
    await page.goto('/interno/gestao');
    await esperarTela(page);
    const faixa = page.getByTestId('faixa-vencimentos');
    await expect(faixa.getByTestId('valor-contador')).toHaveCount(6);
    // O número é o total da lista do Painel que o cartão abre, só para consulta (nunca a tela que resolve)
    const divergencias = faixa.getByTestId('indicador-divergencias');
    await expect(divergencias.getByTestId('valor-contador')).toHaveText(String(criticas));
    await expect(divergencias).toHaveAttribute('href', '/interno/painel?competencia=todas&divergenciaCritica=true');
    const conferencia = faixa.getByTestId('indicador-conferencia');
    await expect(conferencia.getByTestId('valor-contador')).toHaveText(String(paraConferir));
    await expect(conferencia).toHaveAttribute('href', '/interno/painel?competencia=todas&paraConferir=true');
    await expect(faixa.getByTestId('indicador-concluidas')).toHaveAttribute('href', /\/interno\/painel/);
    await expect(page.getByRole('heading', { name: 'Pendências da equipe' })).toBeVisible();

    // Por responsável: a tabela tem a coluna, e o nome abre o Painel filtrado
    await abrirVerMais(page, 'carteiras');
    const carteiras = page.getByTestId('carga-por-fiscal');
    await expect(carteiras.getByRole('columnheader', { name: 'Divergências' })).toBeVisible();
    await expect(carteiras.getByRole('link').first()).toHaveAttribute('href', /\/interno\/painel\?.*responsavelId=/);

    // Com tudo aberto, nenhum link da tela leva à operação
    await abrirTudo(page);
    expect((await linksDaPagina(page)).filter(levaAOperacao)).toEqual([]);
    await print(page, '368-perfil-gestor-gestao-tudo-aberto');

    // O filtro "Responsável" muda as quantidades
    await escolherResponsavel(page, 'Ana Fiscal');
    await expect(page).toHaveURL(/responsavelId=/);
    await expect(faixa.getByTestId('indicador-divergencias')).toHaveAttribute('href', /\/interno\/painel\?.*divergenciaCritica=true&responsavelId=/);
    await carteiras.getByRole('link').first().click();
    await expect(page).toHaveURL(/\/interno\/painel\?.*responsavelId=/);
    await expect(page.getByTestId('filtro-responsavel')).not.toHaveValue('');
  });

  test('Painel e rotina para consulta: sem botões de operação e sem trocar o responsável', async ({ page }) => {
    const alvo = await rotinas();
    await entrar(page, GESTOR);
    await page.goto('/interno/painel');
    await esperarTela(page);
    await expect(page.getByRole('checkbox', { name: /Selecionar/ })).toHaveCount(0);
    expect((await linksDaPagina(page)).filter(levaAOperacao)).toEqual([]);

    await page.goto(`/interno/rotinas/${alvo.id}`);
    await esperarTela(page);
    await expect(page.getByTestId('rotina-consulta')).toContainText('Para consulta');
    await expect(page.getByTestId('rotina-consulta')).toContainText(`Quem trabalha nesta rotina é ${alvo.responsavel!.nome}`);
    await abrirTudo(page);
    for (const botao of [/Publicar/, /Pedir documento/, /Aceitar/, /complemento/i, 'Resolver', 'Cancelar', 'Salvar', 'Editar datas', /Iniciar apuração|Mover para/, /Conferir/, /Reabrir/]) {
      await expect(page.getByRole('main').getByRole('button', { name: botao }), String(botao)).toHaveCount(0);
    }
    expect((await linksDaPagina(page)).filter(levaAOperacao)).toEqual([]);
    // D605: distribuir as rotinas é do Administrador; aqui aparece só o nome de quem responde
    await expect(page.locator('select').filter({ has: page.locator('option', { hasText: '— Sem responsável —' }) })).toHaveCount(0);
    await semBotoesQueGravam(page, 'rotina');
    await print(page, '369-perfil-gestor-rotina-consulta');
  });

  test('Empresas, ficha e rotinas da empresa: só consulta, sem cadastro, planilha nem distribuição (D601, D605)', async ({ page }) => {
    await entrar(page, GESTOR);
    await page.goto('/interno/empresas');
    await esperarTela(page);
    await expect(page.getByRole('button', { name: 'Nova empresa' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Importar planilha' })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /^Selecionar / })).toHaveCount(0);
    await expect(page.getByTestId('filtro-responsavel').locator('option', { hasText: 'Sem responsável' })).toHaveCount(1);
    await page.getByTestId('botao-filtros').click();
    await expect(page.getByText('Somente minha carteira')).toHaveCount(0);
    expect((await linksDaPagina(page)).filter(levaAOperacao)).toEqual([]);

    await print(page, '370-perfil-gestor-empresas-so-consulta');

    // Ficha › Rotinas: o Gestor só consulta; quem configura as rotinas da empresa é o Supervisor ou o Administrador (D602)
    const alvo = await rotinas();
    await page.goto(`/interno/empresas/${alvo.empresa.id}`);
    await esperarTela(page);
    await expect(page.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Rotinas' }).click();
    await expect(page.getByTestId('rotinas-so-consulta')).toContainText('Só consulta');
    await expect(page.getByRole('button', { name: 'Adicionar rotina' })).toHaveCount(0);
    const linhaDaRotina = page.locator('table tbody tr').filter({ has: page.getByRole('button', { name: 'Documentos exigidos' }) }).first();
    await expect(linhaDaRotina).toBeVisible();
    await expect(linhaDaRotina.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
    await print(page, '426-perfil-gestor-rotinas-so-consulta');
  });

  test('390 px: nenhuma tela do Gestor tem rolagem lateral, com o "Ver mais" fechado e aberto', async ({ page }) => {
    test.setTimeout(150_000);
    const alvo = await rotinas();
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, GESTOR);
    for (const endereco of [
      '/interno/gestao',
      '/interno/painel',
      `/interno/rotinas/${alvo.id}`,
      '/interno/calendario',
      '/interno/empresas',
      `/interno/empresas/${alvo.empresa.id}`,
      '/interno/grupos',
      '/interno/indicadores',
      '/interno/usuarios',
      '/interno/vinculos',
      '/interno/auditoria',
      '/notificacoes',
    ]) {
      await page.goto(endereco);
      await esperarTela(page);
      expect.soft(await sobraLateral(page), `${endereco}: rolagem lateral`).toBeLessThanOrEqual(0);
      await abrirTudo(page);
      expect.soft(await sobraLateral(page), `${endereco}, com tudo aberto: rolagem lateral`).toBeLessThanOrEqual(0);
      expect.soft((await linksDaPagina(page)).filter(levaAOperacao), `${endereco}: links de operação`).toEqual([]);
      await semBotoesQueGravam(page, endereco);
      if (endereco === '/interno/gestao') await print(page, '371-perfil-gestor-gestao-390');
      if (endereco.includes('/rotinas/')) await print(page, '372-perfil-gestor-rotina-390');
    }
  });

  test('Administrador: na Gestão, os números continuam abrindo as telas que resolvem', async ({ page }) => {
    await entrar(page, ADMIN);
    await page.goto('/interno/gestao');
    const faixa = page.getByTestId('faixa-vencimentos');
    await expect(faixa.getByTestId('indicador-divergencias')).toHaveAttribute('href', '/interno/divergencias?gravidade=CRITICA');
    await expect(faixa.getByTestId('indicador-conferencia')).toHaveAttribute('href', '/interno/conferencia');
    await expect(page.getByRole('heading', { name: 'Para resolver' })).toBeVisible();
    await faixa.getByTestId('indicador-conferencia').click();
    await expect(page.getByTestId('aba-conferencia-guias')).toBeVisible();
    await expect(page.getByTestId('aba-conferencia-documentos')).toBeVisible();
    await page.goto('/interno/empresas');
    await page.getByTestId('botao-filtros').click();
    await expect(page.getByText('Somente minha carteira')).toBeVisible();
  });
});
