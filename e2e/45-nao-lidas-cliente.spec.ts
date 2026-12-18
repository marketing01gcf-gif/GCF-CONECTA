import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { abrirFiltros, apiComo, entrar, print } from './apoio';

/**
 * D331 — filtro "Não lidas pelo cliente" no Painel (dados SINTÉTICOS do seed): rotinas com aviso que ninguém da empresa
 * confirmou ("Li e estou ciente") ou com guia publicada que o cliente ainda não abriu ou não confirmou.
 * Fiscal só com a carteira dele; Gestor e Administrador com o escritório; o filtro fica na URL.
 */
const GESTOR = 'gestor@gcf.local';
const ADMIN = 'admin@gcf.local';
const FISCAL = 'fiscal1@gcf.local';
const CLIENTE = 'responsavel@alfa.local';

const PAINEL = '/interno/painel?competencia=2026-11';
const TITULO = 'Extrato de teste do filtro (e2e)';

interface Linha {
  id: string;
  status: string;
  responsavel: { nome: string } | null;
  empresa: { razaoSocial: string; responsavelFiscal: { nome: string } | null };
}
interface Resposta {
  total: number;
  resumo: { naoLidasCliente: number };
  itens: Linha[];
}

async function painelApi(ctx: APIRequestContext, extra = ''): Promise<Resposta> {
  const r = await ctx.get(`/api/interno/painel?competencia=2026-11&porPagina=200${extra}`);
  expect(r.status(), await r.text()).toBe(200);
  return (await r.json()) as Resposta;
}
const csrf = async (ctx: APIRequestContext) => ({ 'X-CSRF-Token': ((await (await ctx.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken });
const caixa = (page: Page) => page.getByTestId('filtro-nao-lidas-cliente').getByRole('checkbox');
const ids = (r: Resposta) => r.itens.map((l) => l.id);

test.describe.serial('Painel: filtro "Não lidas pelo cliente" (D331)', () => {
  let rotinaId = '';

  test('fiscal: a caixa filtra só a carteira dele, o número confere com a lista e o filtro fica na URL', async ({ page }) => {
    // Quem diz o que é da carteira é a visão do Gestor (D252: responde pela rotina ou pela empresa)
    const api = await apiComo(GESTOR);
    const escritorio = await painelApi(api, '&naoLidasCliente=true');
    await api.dispose();
    const daCarteira = escritorio.itens.filter((l) => [l.responsavel?.nome, l.empresa.responsavelFiscal?.nome].includes('Ana Fiscal'));
    expect(daCarteira.length, 'há rotinas na carteira e fora dela, para o teste valer').toBeGreaterThan(0);
    expect(daCarteira.length).toBeLessThan(escritorio.total);

    await entrar(page, FISCAL);
    await page.goto(PAINEL);
    await abrirFiltros(page);
    await expect(page.getByTestId('filtro-nao-lidas-cliente')).toContainText(`Não lidas pelo cliente (${daCarteira.length})`);
    await caixa(page).click(); // a caixa marca quando o endereço muda
    await expect(page).toHaveURL(/naoLidasCliente=true/);
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Não lidas pelo cliente']);
    await expect(page.getByText(`${daCarteira.length} rotina(s)`)).toBeVisible();
    const empresas = new Set(daCarteira.map((l) => l.empresa.razaoSocial));
    for (const nome of await page.getByTestId('nome-empresa').allInnerTexts()) expect(empresas.has(nome), `${nome} é da carteira`).toBe(true);
    expect((await painelApi(page.request, '&naoLidasCliente=true')).itens.map((l) => l.id).sort()).toEqual(daCarteira.map((l) => l.id).sort());
    await print(page, '380-fiscal-nao-lidas-pelo-cliente');

    // Na URL: recarregar mantém; o ✕ tira
    await page.reload();
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Não lidas pelo cliente']);
    await expect(caixa(page)).toBeChecked();
    await page.getByRole('button', { name: 'Remover filtro: Não lidas pelo cliente' }).click();
    await expect(page).not.toHaveURL(/naoLidasCliente/);
    await expect(page.getByTestId('filtros-em-uso')).toHaveCount(0);
  });

  test('um aviso novo põe a rotina no filtro; "Li e estou ciente" do cliente tira', async ({ page }) => {
    // Ponto de partida conhecido: todos os avisos da Alfa confirmados pelo responsável dela
    const cli = await apiComo(CLIENTE);
    const me = (await (await cli.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
    const alfaId = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    const avisos = (await (await cli.get(`/api/notificacoes?empresaId=${alfaId}&porPagina=200`)).json()) as { itens: { id: string; leituraConfirmadaEm: string | null }[] };
    const cabecalho = await csrf(cli);
    for (const n of avisos.itens.filter((x) => !x.leituraConfirmadaEm)) expect((await cli.post(`/api/cliente/empresas/${alfaId}/notificacoes/${n.id}/confirmar-leitura`, { headers: cabecalho })).status()).toBe(200);
    // O cliente não usa o Painel
    expect((await cli.get('/api/interno/painel?naoLidasCliente=true')).status()).toBe(403);
    await cli.dispose();

    const admin = await apiComo(ADMIN);
    const fora = new Set(ids(await painelApi(admin, '&naoLidasCliente=true')));
    const livre = (await painelApi(admin, '&busca=Empresa%20Alfa')).itens.find((l) => l.empresa.razaoSocial.startsWith('Empresa Alfa') && !fora.has(l.id) && !['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'].includes(l.status));
    expect(livre, 'a Alfa tem uma rotina em aberto com tudo lido').toBeTruthy();
    rotinaId = livre!.id;

    const tipos = (await (await admin.get('/api/interno/tipos-documento')).json()) as { id: string; nome: string; ativo: boolean }[];
    const r = await admin.post(`/api/interno/rotinas/${rotinaId}/solicitacoes`, { headers: await csrf(admin), data: { tipoDocumentoId: tipos.find((t) => t.ativo && t.nome !== 'Outro documento')!.id, titulo: TITULO } });
    expect(r.status(), await r.text()).toBe(201);
    expect(ids(await painelApi(admin, '&naoLidasCliente=true'))).toContain(rotinaId);

    // O cliente entra, abre o aviso e confirma
    await entrar(page, CLIENTE, { avisosAoEntrar: true });
    await page.getByTestId('aviso-obrigatorio').filter({ hasText: TITULO }).getByTestId('aviso-abrir').click();
    await page.getByTestId('aviso-janela').getByTestId('aviso-confirmar').click();
    await expect(page.getByTestId('aviso-janela')).toContainText('Leitura confirmada.');
    expect(ids(await painelApi(admin, '&naoLidasCliente=true'))).not.toContain(rotinaId);
    await admin.dispose();
  });

  test('gestor: o filtro está em "Mais filtros", vale para o escritório todo e é só consulta; o Administrador vê o mesmo número', async ({ page }) => {
    const admin = await apiComo(ADMIN);
    const doAdmin = await painelApi(admin, '&naoLidasCliente=true');
    await admin.dispose();
    expect(doAdmin.resumo.naoLidasCliente).toBe(doAdmin.total);

    await entrar(page, GESTOR);
    await page.goto(`${PAINEL}&naoLidasCliente=true`);
    await expect(page.getByTestId('filtros-em-uso-contagem')).toHaveText('1');
    await abrirFiltros(page);
    await expect(caixa(page)).toBeChecked();
    await expect(page.getByTestId('filtro-nao-lidas-cliente')).toContainText(`Não lidas pelo cliente (${doAdmin.total})`);
    // Só consulta: nada para selecionar nem publicar
    await page.getByTestId('abrir-empresa').first().click();
    const detalhe = page.getByTestId('detalhe-empresa');
    await expect(detalhe).toHaveCount(1);
    await expect(detalhe.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Publicar/ })).toHaveCount(0);
    await print(page, '381-gestor-nao-lidas-pelo-cliente');

    // Um cartão de situação troca o filtro, como já acontece com os outros
    await page.getByTestId('cartoes-painel').getByRole('button', { name: /^Guia disponível/ }).click();
    await expect(page).toHaveURL(/status=DISPONIVEL/);
    await expect(page).not.toHaveURL(/naoLidasCliente/);
  });

  test('celular (390 px): a caixa tem 44 px de toque e a tela não rola para o lado, nos dois temas', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, FISCAL);
    for (const tema of ['claro', 'escuro']) {
      await page.evaluate(`localStorage.setItem('gcf:tema', '${tema}')`);
      await page.goto(`${PAINEL}&naoLidasCliente=true`);
      await abrirFiltros(page);
      const rotulo = page.getByTestId('filtro-nao-lidas-cliente').locator('label');
      await expect(rotulo).toBeVisible();
      expect((await rotulo.boundingBox())!.height, tema).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), `${tema}: rolagem lateral`).toBeLessThanOrEqual(0);
      await print(page, `${tema === 'claro' ? 382 : 383}-celular-nao-lidas-${tema}`);
    }
  });
});
