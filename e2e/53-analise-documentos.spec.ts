import { expect, test, type Browser, type Page } from '@playwright/test';
import { abrirEmpresasDaFila, abrirVerMais, apiComo, entrar, print } from './apoio';

/**
 * D340 — redesenho da Análise de documentos (Fiscal e Administrador). Só apresentação: rotas, regras e números iguais.
 * - Fila (D530): um bloco por empresa, que abre e fecha (o primeiro já aberto), na ordem de quem espera há mais tempo; o
 *   documento abre ali mesmo, com os dados, Abrir documento, Baixar, Aceitar e Pedir complemento.
 * - Documentos por tributação (D358: agora na Gestão do escritório): uma linha por tributação (empresas, barra empilhada
 *   e os três números, iguais aos da API); blocos fechados, menos o primeiro com pendência; aberto, rotinas em etiquetas e
 *   documentos em linhas, os completos no fim.
 * - O Fiscal só a carteira dele; a Gestora sem acesso (D319). Dados SINTÉTICOS do seed.
 */

type ItemFila = {
  id: string;
  titulo: string;
  tipoDocumento: string | null;
  ultimoEnvioEm: string;
  avulsa: boolean;
  obrigatorio: boolean;
  motivoComplemento: string | null;
  empresa: { id: string; numero: string | null; razaoSocial: string; regime: string; grupo: { numero: number | null; nome: string } | null };
  arquivos: { nome: string; substituido: boolean; removido?: boolean }[];
};
type Fila = { total: number; totalEmpresas: number; itens: ItemFila[] };
type Documento = { nome: string; empresas: number; pendentes: number; emAnalise: number; recebidos: number; recebidosForaPortal: number };
type Tributacao = { regime: string; rotulo: string; empresas: number; rotinas: { nome: string; empresas: number }[]; documentos: Documento[]; totais: { pendentes: number; emAnalise: number; recebidos: number } };
type PorTributacao = { competencia: { chave: string; rotulo: string } | null; tributacoes: Tributacao[] };

const CNPJ = /[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}/;
const nEmpresas = (n: number) => `${n} ${n === 1 ? 'empresa' : 'empresas'}`;
const empresaComNumero = (e: ItemFila['empresa']) => (e.numero ? `${e.numero} · ${e.razaoSocial}` : e.razaoSocial);

async function fila(page: Page, extra = '') {
  const r = await page.request.get(`/api/interno/documentos/fila?porEmpresa=true&porPagina=20${extra}`);
  expect(r.ok()).toBeTruthy();
  return (await r.json()) as Fila;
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
  test('fila: um bloco por empresa, na ordem de quem espera há mais tempo, com número, grupo, CNPJ e quantidade; só o primeiro aberto', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await entrar(page, 'admin@gcf.local');
    const api = await fila(page);
    const porEmpresa = [...new Set(api.itens.map((i) => i.empresa.id))].map((id) => api.itens.filter((i) => i.empresa.id === id));
    expect(porEmpresa.length, 'o seed tem mais de uma empresa na fila').toBeGreaterThan(1);
    await page.goto('/interno/documentos');
    await expect(page.getByTestId('total-fila')).toHaveText(`Aguardando análise (${api.total})`);
    await expect(page.getByTestId('ordem-fila')).toHaveText('Quem espera há mais tempo primeiro');

    const blocos = page.getByTestId('empresa-fila');
    await expect(blocos).toHaveCount(porEmpresa.length);
    for (const [n, docs] of porEmpresa.entries()) {
      const { empresa } = docs[0];
      const bloco = blocos.nth(n);
      await expect(bloco.getByTestId('nome-empresa-fila')).toHaveText(empresaComNumero(empresa));
      await expect(bloco.getByTestId('abrir-empresa-fila')).toContainText(CNPJ);
      await expect(bloco.getByTestId('quantos-empresa-fila')).toHaveText(`${docs.length} ${docs.length === 1 ? 'documento' : 'documentos'}`);
      if (empresa.grupo?.numero) await expect(bloco.getByTestId('grupo-empresa-fila')).toHaveText(`G${empresa.grupo.numero}`);
      if (!empresa.grupo) await expect(bloco.getByTestId('grupo-empresa-fila')).toHaveCount(0);
      await expect(bloco.getByTestId('abrir-empresa-fila')).toHaveAttribute('aria-expanded', String(n === 0));
      await expect(bloco.getByTestId('item-fila')).toHaveCount(n === 0 ? docs.length : 0);
    }
    // Abrir a segunda não fecha a primeira; tocar de novo fecha
    await blocos.nth(1).getByTestId('abrir-empresa-fila').click();
    await expect(blocos.nth(1).getByTestId('item-fila')).toHaveCount(porEmpresa[1].length);
    await expect(blocos.nth(0).getByTestId('item-fila')).toHaveCount(porEmpresa[0].length);
    await blocos.nth(0).getByTestId('abrir-empresa-fila').click();
    await expect(blocos.nth(0).getByTestId('item-fila')).toHaveCount(0);
    // Cada empresa com os documentos dela, e nenhum a mais
    await abrirEmpresasDaFila(page);
    for (const [n, docs] of porEmpresa.entries()) expect(await blocos.nth(n).getByTestId('item-fila').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')))).toEqual(docs.map((d) => d.id));
    await print(page, '405-analise-documentos-fila');
  });

  test('computador: o documento abre no lugar, com tipo, empresa, grupo, CNPJ e data; abre e baixa o arquivo certo; "Pedir complemento" abre a janela', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await entrar(page, 'admin@gcf.local');
    const api = await fila(page);
    const alvo = api.itens.find((i) => i.empresa.grupo) ?? api.itens[0];
    await page.goto('/interno/documentos');
    await abrirEmpresasDaFila(page);
    await expect(page.getByTestId('detalhe-documento')).toHaveCount(0);
    const item = page.locator(`[data-testid="item-fila"][data-id="${alvo.id}"]`);
    await item.click();
    await expect(item).toHaveAttribute('aria-expanded', 'true');
    const detalhe = page.getByTestId('detalhe-documento');
    const dados = detalhe.getByTestId('dados-documento');
    const dado = (rotulo: string) => dados.locator('div').filter({ has: page.getByText(rotulo, { exact: true }) }).locator('dd');
    await expect(dado('Tipo do documento')).toHaveText(alvo.tipoDocumento ?? alvo.titulo);
    await expect(dado('Empresa')).toHaveText(empresaComNumero(alvo.empresa));
    await expect(dado('Grupo')).toContainText(alvo.empresa.grupo?.nome ?? 'Sem grupo');
    await expect(dado('CNPJ')).toHaveText(CNPJ);
    await expect(dado('Enviado em')).toHaveText(/^\d{2}\/\d{2}\/\d{4}/);

    const atual = alvo.arquivos.filter((a) => !a.substituido && !a.removido);
    await expect(detalhe.getByTestId('baixar-documento')).toHaveCount(atual.length);
    const baixado = page.waitForEvent('download');
    await detalhe.getByTestId('baixar-documento').first().click();
    expect((await baixado).suggestedFilename()).toBe(atual[0].nome);
    const abrir = detalhe.getByTestId('abrir-documento').first();
    await expect(abrir).toHaveAttribute('target', '_blank');
    const aberto = await page.request.get((await abrir.getAttribute('href'))!);
    expect(aberto.status()).toBe(200);
    expect(aberto.headers()['content-disposition']).toContain('inline');
    await detalhe.scrollIntoViewIfNeeded();
    await print(page, '563-analise-documento-aberto-na-empresa');

    const acoes = detalhe.getByTestId('acoes-documento');
    await expect(acoes.getByRole('button', { name: 'Aceitar' })).toHaveClass(/bg-destaque/);
    await acoes.getByRole('button', { name: 'Pedir complemento' }).click();
    await expect(page.getByRole('dialog', { name: `Pedir complemento — ${alvo.titulo}` })).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await item.click();
    await expect(detalhe).toHaveCount(0);
  });

  test('celular (360 e 390 px): blocos empilhados, toques de 44 px e sem rolagem lateral, com o documento aberto', async ({ browser }) => {
    for (const email of ['fiscal1@gcf.local', 'admin@gcf.local']) {
      const { contexto, page } = await celular(browser, email);
      for (const largura of [360, 390]) {
        await page.setViewportSize({ width: largura, height: 844 });
        await page.goto('/interno/documentos');
        await abrirEmpresasDaFila(page);
        await page.getByTestId('item-fila').first().tap();
        const detalhe = page.getByTestId('detalhe-documento');
        await expect(detalhe).toBeVisible();
        for (const alvo of [...(await page.getByTestId('abrir-empresa-fila').all()), ...(await page.getByTestId('item-fila').all()), ...(await detalhe.getByTestId('acoes-documento').getByRole('button').all()), ...(await detalhe.getByTestId('arquivos-documento').getByRole('link').all())]) {
          const caixa = (await alvo.boundingBox())!;
          expect(caixa.height).toBeGreaterThanOrEqual(44);
          expect(caixa.x + caixa.width).toBeLessThanOrEqual(largura);
        }
        await semRolagemLateral(page);
      }
      if (email.startsWith('fiscal')) await print(page, '564-analise-por-empresa-celular');
      await contexto.close();
    }
  });

  test('celular: "Aceitar" tira o documento da fila', async ({ browser }) => {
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
