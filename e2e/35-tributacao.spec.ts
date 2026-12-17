import { expect, test, type Page } from '@playwright/test';
import { abrirFiltros, apiComo, buscarEmpresa, entrar, print } from './apoio';

/**
 * Ajustes de 10/12 — item 4: filtro "Tributação" e a visão "Documentos por tributação" (dados SINTÉTICOS do seed).
 * Na tela o nome é "Tributação"; o parâmetro continua `regime` na URL e na API (links antigos valem).
 * - Painel: "Tributação" dentro de "Filtros", com "Todas as tributações" e o chip "Tributação: …".
 * - Empresas: Grupo e Tributação (na gestão, à vista: D302) e Situação em "Mais filtros"; ?regime= na URL abre já filtrado e a
 *   escolha vai para a URL; com filtro e sem resultado, "Nenhuma empresa com estes filtros" (e não "cadastre empresas").
 * - Análise de documentos: "Tributação" (?regime=; na gestão, à vista: D303) e o item da fila com "CNPJ · Tributação".
 * - Aba "Por tributação" (?aba=tributacao): o aviso (na gestão, uma frase e o resto no "i"), e por tributação as empresas, as
 *   rotinas e os documentos com as contagens (na gestão, em "Ver detalhes"); os links levam ao Painel e à fila com o mesmo recorte. O Fiscal só vê a carteira dele.
 */

type Tributacao = {
  regime: string;
  rotulo: string;
  empresas: number;
  rotinas: { nome: string; empresas: number }[];
  documentos: { nome: string; pendentes: number; emAnalise: number; recebidos: number }[];
  totais: { pendentes: number; emAnalise: number; recebidos: number };
};
type PorTributacao = { competencia: { chave: string; rotulo: string } | null; tributacoes: Tributacao[] };
type LinhaPainel = { empresa: { id: string; razaoSocial: string; regime: string } };

const ROTULOS = { SIMPLES_NACIONAL: 'Simples Nacional', LUCRO_PRESUMIDO: 'Lucro Presumido', LUCRO_REAL: 'Lucro Real', MEI: 'MEI' } as const;
type Regime = keyof typeof ROTULOS;
const REGIMES = Object.keys(ROTULOS) as Regime[];
const AVISO = 'O cadastro ainda não liga documentos à tributação. Esta visão mostra o que está configurado nas empresas de cada tributação.';

const nEmpresas = (n: number) => `${n} ${n === 1 ? 'empresa' : 'empresas'}`;
/** Cartão de uma tributação na aba "Por tributação". */
const cartao = (page: Page, regime: string) => page.locator(`[data-testid="tributacao"][data-regime="${regime}"]`);

async function porTributacao(page: Page) {
  const r = await page.request.get('/api/interno/documentos/por-tributacao');
  expect(r.ok()).toBeTruthy();
  return (await r.json()) as PorTributacao;
}

test.describe.serial('Tributação: filtro no Painel, em Empresas e na Análise de documentos; documentos por tributação', () => {
  test('Painel: o filtro "Tributação" fica dentro de "Filtros" e vira o chip "Tributação: …"; ?regime= de link antigo vale', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11');
    await abrirFiltros(page);
    const painel = page.getByTestId('painel-filtros');
    const tributacao = painel.getByLabel('Tributação', { exact: true });
    await expect(tributacao.locator('option')).toHaveText(['Todas as tributações', ...REGIMES.map((r) => ROTULOS[r])]);
    await expect(painel.getByLabel('Regime', { exact: true })).toHaveCount(0);
    await tributacao.selectOption('LUCRO_PRESUMIDO');
    await expect(page).toHaveURL(/regime=LUCRO_PRESUMIDO/);
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Tributação: Lucro Presumido']);
    // O servidor filtra: só empresas do Lucro Presumido na lista
    const regimes = page.getByTestId('regime-empresa-painel');
    await expect(regimes.first()).toContainText('Lucro Presumido');
    await expect(regimes.filter({ hasNotText: 'Lucro Presumido' })).toHaveCount(0);
    await print(page, '330-painel-filtro-tributacao');

    // Link antigo com ?regime=: continua valendo, com o texto novo
    await page.goto('/interno/painel?competencia=2026-11&regime=MEI');
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Tributação: MEI']);
    await expect(page.getByTestId('painel-filtros').getByLabel('Tributação', { exact: true })).toHaveValue('MEI');
    await expect(regimes.first()).toContainText('MEI');
    await expect(regimes.filter({ hasNotText: 'MEI' })).toHaveCount(0);
  });

  test('Empresas: Grupo e Tributação à vista e Situação em "Mais filtros"; ?regime= na URL abre já filtrado e a escolha vai para a URL', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    const real = (await (await page.request.get('/api/interno/empresas?regime=LUCRO_REAL&ativa=true&porPagina=100')).json()) as { total: number; itens: { razaoSocial: string }[] };
    expect(real.total, 'o seed tem empresas do Lucro Real').toBeGreaterThan(0);

    await page.goto('/interno/empresas?regime=LUCRO_REAL');
    // D302: busca, Grupo, Tributação e "Agrupar por grupo" à mostra; "Mais filtros" começa escondido e sem contagem
    await expect(page.getByLabel('Buscar empresa')).toBeVisible();
    await expect(page.getByTestId('agrupar-por-grupo')).toBeVisible();
    await expect(page.getByLabel('Tributação', { exact: true })).toHaveValue('LUCRO_REAL');
    await expect(page.getByLabel('Grupo', { exact: true })).toBeVisible();
    await expect(page.getByTestId('painel-filtros')).toBeHidden();
    await expect(page.getByTestId('filtros-em-uso-contagem')).toHaveCount(0);
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Tributação: Lucro Real']);
    await expect(page.getByText(`${real.total} empresa(s)`, { exact: true })).toBeVisible();
    for (const e of real.itens) await expect(page.getByRole('link', { name: e.razaoSocial, exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Empresa Alfa Comércio Ltda' })).toHaveCount(0);

    await abrirFiltros(page);
    const painel = page.getByTestId('painel-filtros');
    await expect(painel.getByLabel('Situação', { exact: true })).toHaveValue('true');
    await expect(painel.getByLabel('Somente minha carteira')).toHaveCount(0); // D324: o Gestor não responde por carteira
    await expect(page.getByLabel('Regime', { exact: true })).toHaveCount(0);
    await print(page, '331-empresas-filtro-tributacao-na-url');

    // A escolha vai para a URL (recarregar mantém o filtro); a Situação "Ativas" é o padrão e não conta como filtro
    const mei = (await (await page.request.get('/api/interno/empresas?regime=MEI&ativa=true&porPagina=100')).json()) as { itens: { razaoSocial: string }[] };
    await page.getByLabel('Tributação', { exact: true }).selectOption('MEI');
    await expect(page).toHaveURL(/regime=MEI/);
    await page.reload();
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Tributação: MEI']);
    for (const e of mei.itens) await expect(page.getByRole('link', { name: e.razaoSocial, exact: true })).toBeVisible();
    // Tirar o filtro pelo ✕: volta a lista toda (só as ativas, o padrão), sem o parâmetro
    const ativas = (await (await page.request.get('/api/interno/empresas?ativa=true&porPagina=1')).json()) as { total: number };
    await page.getByRole('button', { name: 'Remover filtro: Tributação: MEI' }).click();
    await expect(page).not.toHaveURL(/regime=/);
    await expect(page.getByTestId('filtros-em-uso')).toHaveCount(0);
    await expect(page.getByText(`${ativas.total} empresa(s)`, { exact: true })).toBeVisible();
  });

  test('Análise de documentos: "Tributação" à vista (?regime=) e o item da fila com "CNPJ · Tributação"', async ({ page }) => {
    await entrar(page, 'admin@gcf.local'); // D320: a análise saiu do Gestor
    const fila = async (extra: string) => ((await (await page.request.get(`/api/interno/documentos/fila?porPagina=1${extra}`)).json()) as { total: number }).total;
    // A tributação com mais documentos em análise (pela API), para a lista filtrada não ficar vazia
    let escolhida: Regime = 'SIMPLES_NACIONAL';
    let maior = -1;
    for (const r of REGIMES) {
      const n = await fila(`&regime=${r}`);
      if (n > maior) [escolhida, maior] = [r, n];
    }
    const total = await fila('');

    await page.goto('/interno/documentos');
    await expect(page.getByRole('heading', { name: 'Análise de documentos' })).toBeVisible();
    const abaFila = page.getByTestId('aba-documentos-fila');
    await expect(abaFila).toHaveAttribute('aria-selected', 'true');
    await expect(abaFila).toHaveText(`Aguardando análise (${total})`);
    await expect(page.getByLabel('Buscar empresa')).toBeVisible();
    await expect(page.getByTestId('painel-filtros')).toBeHidden();

    const tributacao = page.getByLabel('Tributação', { exact: true });
    await expect(tributacao.locator('option').first()).toHaveText('Todas as tributações');
    await tributacao.selectOption(escolhida);
    await expect(page).toHaveURL(new RegExp(`regime=${escolhida}`));
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText([`Tributação: ${ROTULOS[escolhida]}`]);
    await expect(abaFila).toHaveText(`Aguardando análise (${maior})`);
    // D340 — CNPJ e tributação saíram da lista: ficam na linha discreta do detalhe ("número · empresa · CNPJ · tributação")
    const dados = page.getByTestId('dado-empresa-detalhe');
    if (maior > 0) {
      // "… · 00.000.000/0000-00 · Tributação" (o CNPJ pode ter letras), com a classe dos dados da empresa (D282)
      await expect(dados).toHaveText(new RegExp(` · [0-9A-Z]{2}\\.[0-9A-Z]{3}\\.[0-9A-Z]{3}/[0-9A-Z]{4}-\\d{2} · ${ROTULOS[escolhida]}$`));
      await expect(dados).toHaveClass(/dado-empresa/);
      // O servidor filtra: todos os documentos da lista são de empresas dessa tributação
      const filtrada = (await (await page.request.get(`/api/interno/documentos/fila?porPagina=20&regime=${escolhida}`)).json()) as { itens: { empresa: { regime: string } }[] };
      expect(filtrada.itens.every((i) => i.empresa.regime === escolhida)).toBe(true);
      await expect(page.getByTestId('item-fila')).toHaveCount(filtrada.itens.length);
    } else {
      await expect(page.getByText('Nenhum documento com estes filtros')).toBeVisible();
    }
    await print(page, '332-analise-documentos-filtro-tributacao');

    // Busca sem resultado: estado vazio próprio (não "nenhum documento aguardando")
    await buscarEmpresa(page, 'Empresa inexistente XYZ');
    await expect(page.getByText('Nenhum documento com estes filtros')).toBeVisible();
    await expect(page.getByText('Nenhum documento aguardando análise')).toHaveCount(0);
    await page.getByTestId('limpar-filtros').click();
    await expect(page.getByTestId('filtros-em-uso')).toHaveCount(0);
    await expect(abaFila).toHaveText(`Aguardando análise (${total})`);
  });

  test('aba "Por tributação": o aviso e, por tributação, empresas, rotinas e documentos com as contagens; links com o mesmo recorte', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    const api = await porTributacao(page);
    expect(api.competencia, 'há competência aberta').not.toBeNull();
    expect(api.tributacoes.length).toBeGreaterThan(0);
    expect(api.tributacoes.some((t) => t.documentos.length > 0 && t.totais.pendentes + t.totais.emAnalise + t.totais.recebidos > 0), 'alguma tributação com documentos contados').toBe(true);

    await page.goto('/interno/documentos');
    await page.getByTestId('aba-documentos-tributacao').click();
    await expect(page).toHaveURL(/aba=tributacao/);
    await expect(page.getByTestId('aba-documentos-tributacao')).toHaveAttribute('aria-selected', 'true');
    // D303 — na gestão: uma frase, com a explicação completa no "i"
    await expect(page.getByTestId('aviso-tributacao')).toContainText('O que está configurado em cada tributação.');
    // Sem item novo no menu: a visão é uma aba da Análise de documentos
    await expect(page.getByTestId('menu-principal').getByRole('link', { name: /tributa/i })).toHaveCount(0);
    await expect(page.getByLabel('Competência')).toHaveValue(api.competencia!.chave);

    // Na ordem das tributações, com os números da API
    const cartoes = page.getByTestId('tributacao');
    await expect(cartoes).toHaveCount(api.tributacoes.length);
    for (const [i, t] of api.tributacoes.entries()) {
      const c = cartoes.nth(i);
      await expect(c).toHaveAttribute('data-regime', t.regime);
      await expect(c.getByRole('heading', { level: 2 })).toHaveText(t.rotulo);
      // D340 — "9 empresas" na linha; "com rotina em 11/2026" ao passar o mouse
      await expect(c.getByTestId('empresas-tributacao')).toHaveText(nEmpresas(t.empresas));
      await expect(c.getByTestId('empresas-tributacao')).toHaveAttribute('title', `${nEmpresas(t.empresas)} com rotina em ${api.competencia!.rotulo}`);
      await expect(c.getByTestId('totais-tributacao')).toContainText(`${t.totais.emAnalise} em análise`);
      // D340 — bloco recolhível (aberto só o primeiro com pendência): rotinas e documentos aparecem ao abrir
      if ((await c.getAttribute('data-aberto')) !== 'true') {
        await expect(c.getByTestId('rotinas-tributacao')).toHaveCount(0);
        await c.getByTestId('ver-mais-tributacao').click();
      }
      await expect(c.getByTestId('rotinas-tributacao').getByRole('listitem')).toHaveCount(t.rotinas.length);
      await expect(c.getByTestId('documento-tributacao')).toHaveCount(t.documentos.length);
    }
    const comDocumentos = api.tributacoes.find((t) => t.documentos.length > 0)!;
    await expect(cartao(page, comDocumentos.regime).getByTestId('documento-tributacao').filter({ hasText: comDocumentos.documentos[0].nome })).toHaveCount(1);
    await print(page, '333-documentos-por-tributacao');

    // "Ver na fila": a fila com a mesma tributação e competência mostra o mesmo número "em análise"
    const comFila = api.tributacoes.find((t) => t.totais.emAnalise > 0);
    if (comFila) {
      await cartao(page, comFila.regime).getByTestId('ver-na-fila').click();
      await expect(page).toHaveURL(new RegExp(`regime=${comFila.regime}`));
      await expect(page.getByTestId('aba-documentos-fila')).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText([`Tributação: ${comFila.rotulo}`, `Competência: ${api.competencia!.rotulo}`]);
      await expect(page.getByTestId('aba-documentos-fila')).toHaveText(`Aguardando análise (${comFila.totais.emAnalise})`);
    }

    // "Ver no Painel": o Painel com a mesma competência e tributação tem o mesmo número de empresas
    await page.goto('/interno/documentos?aba=tributacao');
    const primeira = api.tributacoes[0];
    await cartao(page, primeira.regime).getByTestId('ver-no-painel').click();
    await expect(page).toHaveURL(new RegExp(`/interno/painel\\?.*regime=${primeira.regime}`));
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText([`Tributação: ${primeira.rotulo}`]);
    await expect(page.getByText(new RegExp(`^${primeira.empresas} empresa\\(s\\) · `))).toBeVisible();

    // Outra competência pelo seletor da aba (fica na URL)
    await page.goto('/interno/documentos?aba=tributacao');
    await page.getByLabel('Competência').selectOption('2026-10');
    await expect(page).toHaveURL(/competencia=2026-10/);
    await expect(page.getByTestId('empresas-tributacao').first()).toHaveAttribute('title', /com rotina em 10\/2026$/);
  });

  test('Fiscal: a aba "Por tributação" só conta a carteira dela — empresa de outra carteira não entra', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    const dela = await porTributacao(page);
    const admin = await apiComo('admin@gcf.local');
    const todas = (await (await admin.get('/api/interno/documentos/por-tributacao')).json()) as PorTributacao;
    const linhasDoEscritorio = ((await (await admin.get(`/api/interno/painel?competencia=${todas.competencia!.chave}&porPagina=200`)).json()) as { itens: LinhaPainel[] }).itens;
    await admin.dispose();
    const linhasDela = ((await (await page.request.get(`/api/interno/painel?competencia=${dela.competencia!.chave}&porPagina=200`)).json()) as { itens: LinhaPainel[] }).itens;
    expect(dela.competencia).toEqual(todas.competencia);

    // Uma empresa de outra carteira (tem rotina na competência, mas nenhuma da Fiscal): a tributação dela tem menos
    // empresas para a Fiscal do que para o escritório todo
    const idsDela = new Set(linhasDela.map((l) => l.empresa.id));
    const deOutro = linhasDoEscritorio.find((l) => !idsDela.has(l.empresa.id));
    expect(deOutro, 'há empresa de outra carteira na competência').toBeTruthy();
    const regimeDeOutro = deOutro!.empresa.regime;
    const doEscritorio = todas.tributacoes.find((t) => t.regime === regimeDeOutro)!;
    const daFiscal = dela.tributacoes.find((t) => t.regime === regimeDeOutro);
    expect(daFiscal?.empresas ?? 0).toBeLessThan(doEscritorio.empresas);
    // Em cada tributação, o número de empresas é o do Painel dela com ?regime= (mesma carteira) e nunca passa do escritório
    for (const t of dela.tributacoes) {
      const painel = (await (await page.request.get(`/api/interno/painel?competencia=${dela.competencia!.chave}&regime=${t.regime}&porPagina=1`)).json()) as { resumo: { empresas: number } };
      expect(painel.resumo.empresas, t.regime).toBe(t.empresas);
      expect(t.empresas, t.regime).toBeLessThanOrEqual(todas.tributacoes.find((x) => x.regime === t.regime)!.empresas);
    }

    // Na tela: as tributações dela com os números dela; a que só existe em outra carteira não aparece
    await page.goto('/interno/documentos?aba=tributacao');
    // D340 — o Fiscal também vê a frase curta; o aviso completo abre no "i"
    await expect(page.getByTestId('aviso-tributacao')).toContainText('O que está configurado em cada tributação.');
    await page.getByRole('button', { name: 'Como ler estes números' }).click();
    await expect(page.getByText(AVISO)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tributacao')).toHaveCount(dela.tributacoes.length);
    for (const t of dela.tributacoes) await expect(cartao(page, t.regime).getByTestId('empresas-tributacao')).toHaveText(nEmpresas(t.empresas));
    for (const t of todas.tributacoes.filter((x) => !dela.tributacoes.some((d) => d.regime === x.regime))) await expect(cartao(page, t.regime)).toHaveCount(0);
    await print(page, '334-fiscal-documentos-por-tributacao-so-carteira');
  });

  test('Fiscal: Empresas com uma tributação sem empresa na carteira mostra "Nenhuma empresa com estes filtros"', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    // Uma tributação sem empresa ativa na carteira dela (no seed, o Lucro Real é só do Bruno)
    let vazia: Regime | null = null;
    for (const r of ['LUCRO_REAL', ...REGIMES] as Regime[]) {
      const { total } = (await (await page.request.get(`/api/interno/empresas?regime=${r}&ativa=true&porPagina=1`)).json()) as { total: number };
      if (total === 0) {
        vazia = r;
        break;
      }
    }
    if (vazia) {
      await page.goto(`/interno/empresas?regime=${vazia}`);
      await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText([`Tributação: ${ROTULOS[vazia]}`]);
    } else {
      // Sem tributação vazia na carteira: a busca sem resultado também é filtro
      await page.goto('/interno/empresas');
      await buscarEmpresa(page, 'Empresa inexistente XYZ');
    }
    await expect(page.getByText('Nenhuma empresa com estes filtros')).toBeVisible();
    await expect(page.getByText(/tire um filtro em "Filtros em uso"/)).toBeVisible();
    await expect(page.getByText(/Cadastre empresas/)).toHaveCount(0);
    // O Fiscal não tem "Somente minha carteira" (já vê só a carteira dele)
    await abrirFiltros(page);
    await expect(page.getByTestId('painel-filtros').getByLabel('Tributação', { exact: true })).toBeVisible();
    await expect(page.getByTestId('painel-filtros').getByLabel('Somente minha carteira')).toHaveCount(0);
    await print(page, '335-fiscal-empresas-tributacao-sem-resultado');
  });
});
