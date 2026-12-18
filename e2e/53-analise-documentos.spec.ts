import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { abrirVerMais, apiComo, entrar, print } from './apoio';

/**
 * D340 — redesenho da Análise de documentos (Fiscal e Administrador). Só apresentação: rotas, regras e números iguais.
 * - Fila: cartão compacto (documento, "número · empresa", rotina · "enviado há…"), sem CNPJ nem tributação na lista;
 *   quem espera há mais tempo primeiro; o detalhe com a situação do DOCUMENTO e as ações sempre à vista (no computador,
 *   no alto do painel, que acompanha a rolagem; no celular, em tela cheia, embaixo).
 * - Documentos por tributação (D358: agora na Gestão do escritório): uma linha por tributação (empresas, barra empilhada
 *   e os três números, iguais aos da API); blocos fechados, menos o primeiro com pendência; aberto, rotinas em etiquetas e
 *   documentos em linhas, os completos no fim.
 * - O Fiscal só a carteira dele; a Gestora sem acesso (D319). Dados SINTÉTICOS do seed.
 */

type ItemFila = {
  id: string;
  titulo: string;
  ultimoEnvioEm: string;
  avulsa: boolean;
  obrigatorio: boolean;
  motivoComplemento: string | null;
  empresa: { id: string; numero: string | null; razaoSocial: string; regime: string };
  arquivos: { substituido: boolean; removido?: boolean }[];
};
type Fila = { total: number; itens: ItemFila[] };
type Documento = { nome: string; empresas: number; pendentes: number; emAnalise: number; recebidos: number; recebidosForaPortal: number };
type Tributacao = { regime: string; rotulo: string; empresas: number; rotinas: { nome: string; empresas: number }[]; documentos: Documento[]; totais: { pendentes: number; emAnalise: number; recebidos: number } };
type PorTributacao = { competencia: { chave: string; rotulo: string } | null; tributacoes: Tributacao[] };

const ROTULOS: Record<string, string> = { SIMPLES_NACIONAL: 'Simples Nacional', LUCRO_PRESUMIDO: 'Lucro Presumido', LUCRO_REAL: 'Lucro Real', MEI: 'MEI' };
const CNPJ = /[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}/;
const nEmpresas = (n: number) => `${n} ${n === 1 ? 'empresa' : 'empresas'}`;
const empresaComNumero = (e: ItemFila['empresa']) => (e.numero ? `${e.numero} · ${e.razaoSocial}` : e.razaoSocial);

async function fila(page: Page, extra = '') {
  const r = await page.request.get(`/api/interno/documentos/fila?porPagina=20${extra}`);
  expect(r.ok()).toBeTruthy();
  return (await r.json()) as Fila;
}

/** O elemento está inteiro dentro da tela (sem rolar). */
async function inteiroNaTela(page: Page, alvo: Locator) {
  const caixa = await alvo.boundingBox();
  const tela = page.viewportSize()!;
  expect(caixa, 'o elemento aparece').not.toBeNull();
  expect(caixa!.y, 'começa dentro da tela').toBeGreaterThanOrEqual(0);
  expect(caixa!.y + caixa!.height, 'termina dentro da tela').toBeLessThanOrEqual(tela.height);
  return caixa!;
}

async function semRolagemLateral(page: Page) {
  const largura = (await page.evaluate('document.documentElement.scrollWidth')) as number;
  expect(largura).toBeLessThanOrEqual(page.viewportSize()!.width);
}

async function celular(browser: Browser, email: string) {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', locale: 'pt-BR' });
  const page = await contexto.newPage();
  await entrar(page, email);
  return { contexto, page };
}

test.describe.serial('Análise de documentos — redesenho (D340)', () => {
  test('fila: cartões compactos na ordem de quem espera há mais tempo; CNPJ e tributação só no detalhe; a situação é a do documento', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await entrar(page, 'admin@gcf.local');
    const api = await fila(page);
    expect(api.itens.length, 'o seed tem documentos aguardando análise').toBeGreaterThan(1);
    // A API manda o mais antigo primeiro, e a tela mostra nessa ordem
    const datas = api.itens.map((i) => new Date(i.ultimoEnvioEm).getTime());
    expect(datas).toEqual([...datas].sort((a, b) => a - b));

    await page.goto('/interno/documentos');
    const itens = page.getByTestId('item-fila');
    await expect(itens).toHaveCount(api.itens.length);
    await expect(page.getByTestId('total-fila')).toHaveText(`Aguardando análise (${api.total})`);
    await expect(page.getByTestId('ordem-fila')).toHaveText('Quem espera há mais tempo primeiro');
    for (const [n, i] of api.itens.entries()) {
      const cartao = itens.nth(n);
      await expect(cartao).toHaveAttribute('data-id', i.id);
      await expect(cartao.getByTestId('titulo-item-fila')).toHaveText(i.titulo);
      await expect(cartao.getByTestId('empresa-item-fila')).toHaveText(empresaComNumero(i.empresa));
      await expect(cartao.getByTestId('envio-item-fila')).toHaveText(/^enviado (hoje|ontem|há \d+ (dias|mês|meses|ano|anos))$/);
      await expect(cartao.getByTestId('envio-item-fila')).toHaveAttribute('title', /^Enviado em \d{2}\/\d{2}\/\d{4}/);
      // Etiquetas só quando houver
      if (i.avulsa) await expect(cartao).toContainText('avulso');
      else await expect(cartao.getByText('avulso', { exact: true })).toHaveCount(0);
      if (i.motivoComplemento) await expect(cartao).toContainText('complemento');
    }
    // Sem CNPJ nem tributação na lista (a classe antiga saiu)
    await expect(page.getByTestId('lista-fila')).not.toContainText(CNPJ);
    await expect(page.getByTestId('dado-empresa-fila')).toHaveCount(0);

    // O primeiro está escolhido: fundo de seleção e a barrinha; o detalhe tem o documento como título e a empresa embaixo
    await expect(itens.first()).toHaveAttribute('aria-current', 'true');
    const primeiro = api.itens[0];
    const detalhe = page.getByTestId('detalhe-documento');
    await expect(detalhe.getByRole('heading', { level: 2 })).toHaveText(primeiro.titulo);
    await expect(detalhe.getByTestId('dado-empresa-detalhe')).toContainText(`${empresaComNumero(primeiro.empresa)} · `);
    await expect(detalhe.getByTestId('dado-empresa-detalhe')).toContainText(CNPJ);
    await expect(detalhe.getByTestId('dado-empresa-detalhe')).toContainText(` · ${ROTULOS[primeiro.empresa.regime]}`);
    const novaVersao = primeiro.arquivos.some((a) => a.substituido);
    await expect(detalhe.getByTestId('situacao-documento')).toHaveText(novaVersao ? 'Nova versão' : 'Em análise');
    // A situação da ROTINA não aparece mais no topo do detalhe
    await expect(detalhe.getByText('Documentos em análise', { exact: true })).toHaveCount(0);

    // "Detalhes" recolhido: rotina, responsável, prazo interno e instruções abrem numa linha
    await expect(detalhe.getByTestId('detalhes-documento-conteudo')).toHaveCount(0);
    await detalhe.getByTestId('detalhes-documento').click();
    await expect(detalhe.getByTestId('detalhes-documento')).toHaveAttribute('aria-expanded', 'true');
    await expect(detalhe.getByTestId('detalhes-documento-conteudo')).toContainText('Rotina:');
    await expect(detalhe.getByTestId('detalhes-documento-conteudo')).toContainText('Responsável:');
    await expect(detalhe.getByTestId('detalhes-documento-conteudo')).toContainText('Prazo interno:');
    // Pré-visualização numa moldura clara (fundo do cartão, não o cinza-escuro)
    const fundo = (await page.evaluate(`getComputedStyle(document.querySelector('[data-testid="previa-documento"]')).backgroundColor`)) as string;
    expect(fundo).toBe('rgb(255, 255, 255)');
    await print(page, '405-analise-documentos-fila');
  });

  test('computador: as ações (Aceitar, Pedir complemento, Baixar) ficam à vista sem rolar e continuam à vista ao rolar a página', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await entrar(page, 'admin@gcf.local');
    const api = await fila(page);
    await page.goto('/interno/documentos');
    const acoes = page.getByTestId('acoes-documento');
    const aceitar = acoes.getByRole('button', { name: 'Aceitar' });
    const complemento = acoes.getByRole('button', { name: 'Pedir complemento' });
    const baixar = acoes.getByText('Baixar', { exact: true });
    for (const alvo of [aceitar, complemento, baixar]) await inteiroNaTela(page, alvo);
    // "Aceitar" é a ação principal (o botão em azul-aço), antes das outras
    await expect(aceitar).toHaveClass(/bg-destaque/);
    await expect(complemento).not.toHaveClass(/bg-destaque/);

    // Rolar a página até o fim (a lista é mais alta que a tela): o painel acompanha e as ações continuam à vista
    await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
    await page.waitForTimeout(150);
    for (const alvo of [aceitar, complemento, baixar]) await inteiroNaTela(page, alvo);
    // Escolher outro documento (o último da página): o detalhe troca e as ações seguem à vista
    const ultimo = api.itens[api.itens.length - 1];
    await page.getByTestId('item-fila').last().click();
    await expect(page.getByTestId('item-fila').last()).toHaveAttribute('aria-current', 'true');
    await expect(page.getByTestId('detalhe-documento').getByRole('heading', { level: 2 })).toHaveText(ultimo.titulo);
    for (const alvo of [aceitar, complemento, baixar]) await inteiroNaTela(page, alvo);

    // "Pedir complemento" abre a janela de sempre (só mudou o nome do botão)
    await complemento.click();
    await expect(page.getByRole('dialog', { name: `Pedir complemento — ${ultimo.titulo}` })).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('celular (390 px): a lista é a tela principal; o documento abre em tela cheia com as ações embaixo; o voltar do aparelho fecha', async ({ browser }) => {
    for (const email of ['admin@gcf.local', 'fiscal1@gcf.local']) {
      const { contexto, page } = await celular(browser, email);
      const api = await fila(page);
      expect(api.itens.length, `${email}: há documentos na fila`).toBeGreaterThan(0);
      await page.goto('/interno/documentos');
      await expect(page.getByTestId('item-fila').first()).toBeVisible();
      // Sem documento aberto, nenhum detalhe na tela (nem item marcado)
      await expect(page.getByTestId('detalhe-documento')).toHaveCount(0);
      await expect(page.getByTestId('item-fila').first()).not.toHaveAttribute('aria-current', 'true');
      await semRolagemLateral(page);
      for (const cartao of await page.getByTestId('item-fila').all()) expect((await cartao.boundingBox())!.height).toBeGreaterThanOrEqual(44);

      await page.getByTestId('item-fila').first().tap();
      await expect(page).toHaveURL(new RegExp(`doc=${api.itens[0].id}`));
      const detalhe = page.getByRole('dialog', { name: api.itens[0].titulo });
      await expect(detalhe).toBeVisible();
      // Tela cheia: do topo ao pé da tela, por cima da barra de baixo
      const caixa = (await detalhe.boundingBox())!;
      expect(caixa.x).toBe(0);
      expect(caixa.y).toBe(0);
      expect(Math.round(caixa.width)).toBe(390);
      expect(Math.round(caixa.height)).toBe(844);
      // As ações ficam embaixo, perto do polegar, com 44 px; "Aceitar" é a última linha (a mais perto do polegar)
      const acoes = detalhe.getByTestId('acoes-documento');
      const caixaAcoes = await inteiroNaTela(page, acoes);
      expect(caixaAcoes.y, 'ações na parte de baixo da tela').toBeGreaterThan(844 - 200);
      const aceitar = await inteiroNaTela(page, acoes.getByRole('button', { name: 'Aceitar' }));
      const complemento = await inteiroNaTela(page, acoes.getByRole('button', { name: 'Pedir complemento' }));
      const baixar = await inteiroNaTela(page, acoes.getByText('Baixar', { exact: true }));
      for (const b of [aceitar, complemento, baixar]) expect(b.height).toBeGreaterThanOrEqual(44);
      expect(aceitar.y).toBeGreaterThan(complemento.y);
      await semRolagemLateral(page);
      if (email.startsWith('admin')) await print(page, '406-analise-documentos-celular-detalhe');

      // O "voltar" do aparelho fecha o detalhe e volta para a lista
      await page.goBack();
      await expect(page.getByTestId('detalhe-documento')).toHaveCount(0);
      await expect(page).not.toHaveURL(/doc=/);
      await expect(page.getByTestId('item-fila').first()).toBeVisible();
      // "Voltar à fila" também
      await page.getByTestId('item-fila').first().tap();
      await page.getByTestId('voltar-fila').tap();
      await expect(page.getByTestId('detalhe-documento')).toHaveCount(0);
      await expect(page).not.toHaveURL(/doc=/);
      await contexto.close();
    }
  });

  test('celular: "Aceitar" tira o documento da fila e volta para a lista', async ({ browser }) => {
    const { contexto, page } = await celular(browser, 'admin@gcf.local');
    const antes = await fila(page);
    await page.goto('/interno/documentos');
    await expect(page.getByTestId('total-fila')).toHaveText(`Aguardando análise (${antes.total})`);
    await page.getByTestId('item-fila').first().tap();
    await page.getByTestId('acoes-documento').getByRole('button', { name: 'Aceitar' }).tap();
    await expect(page.getByText(`"${antes.itens[0].titulo}" aceito.`)).toBeVisible();
    await expect(page.getByTestId('detalhe-documento')).toHaveCount(0);
    await expect(page.getByTestId('total-fila')).toHaveText(`Aguardando análise (${antes.total - 1})`);
    await expect(page.locator(`[data-testid="item-fila"][data-id="${antes.itens[0].id}"]`)).toHaveCount(0);
    await contexto.close();
  });

  test('Por tributação (na Gestão): uma linha por tributação com os números da API; só o primeiro bloco com pendência aberto; abrir e fechar', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/gestao');
    await abrirVerMais(page, 'documentos-tributacao');
    const competencia = await page.getByTestId('visao-gestao').getByLabel('Competência').inputValue();
    const api = (await (await page.request.get(`/api/interno/visao-geral/documentos-por-tributacao?competencia=${competencia}`)).json()) as PorTributacao;
    // Os mesmos números de antes da mudança de tela (o cálculo do servidor é um só)
    expect(api).toEqual(await (await page.request.get(`/api/interno/documentos/por-tributacao?competencia=${competencia}`)).json());
    expect(api.tributacoes.length).toBeGreaterThan(1);
    const primeiroComPendencia = api.tributacoes.find((t) => t.totais.pendentes > 0)?.regime;

    const blocos = page.getByTestId('tributacao');
    await expect(blocos).toHaveCount(api.tributacoes.length);
    // Nada de tabela: os documentos são linhas simples
    await expect(page.getByTestId('documentos-por-tributacao').locator('table')).toHaveCount(0);
    for (const [n, t] of api.tributacoes.entries()) {
      const b = blocos.nth(n);
      await expect(b).toHaveAttribute('data-regime', t.regime);
      await expect(b.getByRole('heading', { level: 4 })).toHaveText(t.rotulo);
      await expect(b.getByTestId('empresas-tributacao')).toHaveText(nEmpresas(t.empresas));
      // Os três números da API, iguais aos de antes, ao lado da barra empilhada
      const totais = b.getByTestId('totais-tributacao');
      await expect(totais).toContainText(`${t.totais.recebidos} ${t.totais.recebidos === 1 ? 'recebido' : 'recebidos'}`);
      await expect(totais).toContainText(`${t.totais.emAnalise} em análise`);
      await expect(totais).toContainText(`${t.totais.pendentes} ${t.totais.pendentes === 1 ? 'pendente' : 'pendentes'}`);
      await expect(b.getByTestId('barra-empilhada').first()).toHaveAttribute('aria-label', new RegExp(`${t.totais.emAnalise} em análise`));
      // Só consulta: o único link é "Ver no Painel"
      await expect(b.getByTestId('ver-no-painel')).toBeVisible();
      await expect(b.getByRole('link')).toHaveCount(1);
      // Fechado por padrão, menos o primeiro com pendência
      const aberto = t.regime === primeiroComPendencia;
      await expect(b).toHaveAttribute('data-aberto', aberto ? 'true' : 'false');
      await expect(b.getByTestId('ver-mais-tributacao')).toHaveAttribute('aria-expanded', aberto ? 'true' : 'false');
      await expect(b.getByTestId('rotinas-tributacao')).toHaveCount(aberto ? 1 : 0);
    }

    // Abrir um bloco fechado: rotinas em etiquetas ("DAS · 9") e documentos em linhas, os completos no fim
    const fechado = api.tributacoes.find((t) => t.regime !== primeiroComPendencia && t.documentos.length > 0) ?? api.tributacoes.find((t) => t.regime !== primeiroComPendencia)!;
    const b = page.locator(`[data-testid="tributacao"][data-regime="${fechado.regime}"]`);
    await b.getByTestId('ver-mais-tributacao').click();
    await expect(b).toHaveAttribute('data-aberto', 'true');
    await expect(b.getByTestId('rotinas-tributacao').getByRole('listitem')).toHaveText(fechado.rotinas.map((r) => `${r.nome} · ${r.empresas}`));
    const linhas = b.getByTestId('documento-tributacao');
    await expect(linhas).toHaveCount(fechado.documentos.length);
    const completo = (d: Documento) => d.pendentes === 0 && d.emAnalise === 0;
    const naOrdem = [...fechado.documentos.filter((d) => !completo(d)), ...fechado.documentos.filter(completo)];
    for (const [n, d] of naOrdem.entries()) {
      const linha = linhas.nth(n);
      await expect(linha.getByTestId('nome-documento-tributacao')).toHaveText(d.nome);
      await expect(linha).toHaveAttribute('data-completo', completo(d) ? 'true' : 'false');
      if (completo(d)) await expect(linha.getByTestId('pendentes-documento-tributacao')).toHaveText('Tudo recebido');
      else if (d.pendentes === 0) await expect(linha.getByTestId('pendentes-documento-tributacao')).toHaveText(/^(Nenhuma empresa pendente|Nenhum pedido pendente)$/);
      else await expect(linha.getByTestId('pendentes-documento-tributacao')).toHaveText(new RegExp(`^${d.pendentes} de ${d.pendentes + d.emAnalise + d.recebidos === d.empresas ? `${d.empresas} empresas? pendentes?$` : `${d.pendentes + d.emAnalise + d.recebidos} pedidos pendentes`}`));
      await expect(linha.getByTestId('apoio-documento-tributacao')).toContainText(`${d.emAnalise} em análise`);
      if (d.recebidosForaPortal > 0) await expect(linha.getByTestId('apoio-documento-tributacao')).toContainText(`${d.recebidosForaPortal} fora do portal`);
    }
    // Por bloco, a soma das linhas dá o total da linha de resumo (os números de hoje)
    expect(fechado.documentos.reduce((s, d) => s + d.pendentes, 0)).toBe(fechado.totais.pendentes);
    await print(page, '407-gestao-documentos-por-tributacao');
    // Fechar de novo
    await b.getByTestId('ver-mais-tributacao').click();
    await expect(b).toHaveAttribute('data-aberto', 'false');
    await expect(b.getByTestId('documento-tributacao')).toHaveCount(0);
  });

  test('Por tributação no celular (Gestão, 390 px): blocos empilhados, barra na largura toda, sem tabela e sem rolagem lateral', async ({ browser }) => {
    const { contexto, page } = await celular(browser, 'gestor@gcf.local');
    await page.goto('/interno/gestao');
    await abrirVerMais(page, 'documentos-tributacao');
    const blocos = page.getByTestId('tributacao');
    await expect(blocos.first()).toBeVisible();
    await semRolagemLateral(page);
    await expect(page.getByTestId('documentos-por-tributacao').locator('table')).toHaveCount(0);
    for (const b of await blocos.all()) {
      const bloco = (await b.boundingBox())!;
      const barra = (await b.getByTestId('cabecalho-tributacao').getByTestId('barra-empilhada').boundingBox())!;
      expect(barra.width, 'a barra ocupa a largura do bloco').toBeGreaterThan(bloco.width - 40);
      for (const botao of await b.getByTestId('cabecalho-tributacao').locator('a, button').all()) expect((await botao.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await print(page, '408-gestao-documentos-por-tributacao-celular');
    await contexto.close();
  });

  test('Fiscal só vê a carteira dele na fila; a Gestora continua sem acesso', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    const dela = await fila(page);
    const admin = await apiComo('admin@gcf.local');
    const todas = (await (await admin.get('/api/interno/documentos/fila?porPagina=100')).json()) as Fila;
    await admin.dispose();
    expect(dela.total).toBeLessThan(todas.total);
    await page.goto('/interno/documentos');
    await expect(page.getByTestId('total-fila')).toHaveText(`Aguardando análise (${dela.total})`);
    const ids = new Set(dela.itens.map((i) => i.id));
    const deOutro = todas.itens.find((i) => !ids.has(i.id))!;
    await expect(page.locator(`[data-testid="item-fila"][data-id="${deOutro.id}"]`)).toHaveCount(0);

    const gestora = await apiComo('gestor@gcf.local');
    expect((await gestora.get('/api/interno/documentos/fila')).status()).toBe(403);
    expect((await gestora.get('/api/interno/documentos/por-tributacao')).status()).toBe(403);
    await gestora.dispose();
  });
});
