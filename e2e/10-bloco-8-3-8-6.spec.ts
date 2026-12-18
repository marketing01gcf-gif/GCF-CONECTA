import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { pdfDasSintetico, pdfDemo } from '../prisma/seed-util';
import { abrirVerMais, entrar, print } from './apoio';

/**
 * Roteiro de revisão dos Blocos 8.3 e 8.6:
 * - 8.3: reconciliação da competência na Visão geral (Gestão do escritório) — empresas esperadas,
 *   categorias exclusivas, soma que fecha, "Não classificadas" com a lista, e cada número abrindo o painel.
 * - 8.6: selo "Novo" no painel do cliente, na rotina e na Central de documentos (seção "Disponibilizados
 *   pelo escritório"), contador no cabeçalho e o selo sumindo depois que o cliente abre a rotina.
 * Documentos de teste SINTÉTICOS (sem dados reais).
 */

interface Reconciliacao {
  tipoRotina: { id: string; nome: string; codigo: string };
  esperadas: number;
  contagens: Record<'DIVERGENCIA' | 'AGUARDANDO_DOCUMENTO' | 'IDENTIFICADO' | 'SEM_EVIDENCIA' | 'NAO_CLASSIFICADA', number>;
  classificadas: number;
  fecha: boolean;
  naoClassificadas: { empresa: { id: string; razaoSocial: string } }[];
}
interface LinhaPainel {
  id: string;
  status: string;
  empresa: { id: string; razaoSocial: string; cnpj: string };
  rotina: { codigo: string };
  vencimentoFiscal: string | null;
}

const reconciliacao = async (page: Page) => {
  const r = await page.request.get('/api/interno/visao-geral/reconciliacao?competencia=2026-11');
  expect(r.ok()).toBeTruthy();
  return (await r.json()) as Reconciliacao;
};
const painelApi = async (page: Page, q: string, competencia = '2026-11') => {
  const r = await page.request.get(`/api/interno/painel?competencia=${competencia}&porPagina=100&${q}`);
  expect(r.ok()).toBeTruthy();
  return (await r.json()) as { total: number; itens: LinhaPainel[] };
};
/** Cabeçalho CSRF para chamar a API como a tela faz. */
const csrf = async (page: Page) => ({ 'x-csrf-token': ((await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken });
/** Print só do bloco (para a revisão de perto). */
const printBloco = (alvo: Locator, nome: string) => alvo.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`) });
const blocoReconciliacao = (page: Page) => page.locator('section').filter({ has: page.getByTestId('reconciliacao') }).last();
const CATEGORIAS = ['IDENTIFICADO', 'AGUARDANDO_DOCUMENTO', 'SEM_EVIDENCIA', 'DIVERGENCIA'] as const;

test.describe.serial('Blocos 8.3 + 8.6 — reconciliação da competência e documentos novos', () => {
  let tipoDas = '';

  test('gestor: reconciliação na Gestão do escritório — a soma fecha e cada número abre o painel com a mesma regra', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    const r = await reconciliacao(page);
    expect(r.tipoRotina.codigo).toBe('SIMPLES_DAS');
    tipoDas = r.tipoRotina.id;
    expect(r.esperadas).toBeGreaterThan(0);
    expect(r.fecha).toBe(true);

    await page.goto('/interno/gestao?competencia=2026-11');
    await abrirVerMais(page, 'reconciliacao'); // D298: seção recolhida de "Ver mais"
    const bloco = page.getByTestId('reconciliacao');
    await expect(bloco).toBeVisible();
    await expect(page.getByLabel('Rotina da reconciliação')).toHaveValue(tipoDas);
    // A competência é uma só para os quadros da competência (escolhida no topo de "Ver mais")
    await expect(page.getByTestId('visao-gestao').getByRole('combobox', { name: 'Competência', exact: true })).toHaveValue('2026-11');
    // D310: cartão de indicador (o rótulo em cima, o número embaixo)
    await expect(bloco.getByTestId('reconciliacao-ESPERADAS')).toContainText('Empresas esperadas');
    await expect(bloco.getByTestId('reconciliacao-ESPERADAS').getByTestId('valor-contador')).toHaveText(String(r.esperadas));
    for (const c of CATEGORIAS) await expect(bloco.getByTestId(`reconciliacao-${c}`).getByTestId('valor-contador')).toHaveText(String(r.contagens[c]));
    const soma = CATEGORIAS.map((c) => r.contagens[c]).reduce((a, b) => a + b, 0);
    expect(soma).toBe(r.esperadas);
    await expect(page.getByTestId('reconciliacao-soma')).toContainText(`= ${soma} de ${r.esperadas} esperadas · a soma fecha.`);
    await expect(bloco.getByTestId('reconciliacao-NAO_CLASSIFICADA')).toHaveCount(0);
    // É a primeira seção de "Ver mais"
    await expect(page.getByTestId('visao-gestao').locator('section').first()).toContainText('Reconciliação da competência');
    await print(page, '120-gestor-visao-geral-reconciliacao');
    await blocoReconciliacao(page).scrollIntoViewIfNeeded();
    await printBloco(blocoReconciliacao(page), '120b-gestor-reconciliacao-detalhe');

    // Divergências → painel com o mesmo filtro (mesmas empresas)
    await bloco.getByTestId('reconciliacao-DIVERGENCIA').click();
    await expect(page).toHaveURL(/\/interno\/painel\?/);
    await expect(page).toHaveURL(/reconciliacao=DIVERGENCIA/);
    await expect(page).toHaveURL(new RegExp(`tipoRotinaId=${tipoDas}`));
    const chip = page.getByTestId('filtro-reconciliacao');
    await expect(chip).toContainText('Reconciliação da competência: Divergências · Simples Nacional / DAS');
    const filtrado = await painelApi(page, `tipoRotinaId=${tipoDas}&reconciliacao=DIVERGENCIA&minhaCarteira=false`);
    expect(new Set(filtrado.itens.map((i) => i.empresa.id)).size).toBe(r.contagens.DIVERGENCIA);
    await expect(chip).toContainText(`${filtrado.total} rotina(s)`);
    // Painel agrupado: uma linha por empresa (o nome abre as rotinas dela)
    for (const i of filtrado.itens.slice(0, 5)) await expect(page.getByTestId('abrir-empresa').filter({ hasText: i.empresa.razaoSocial }).first()).toBeVisible();
    await print(page, '121-gestor-painel-filtrado-pela-reconciliacao');

    // Aguardando documento: idem
    await page.goto(`/interno/painel?competencia=2026-11&tipoRotinaId=${tipoDas}&reconciliacao=AGUARDANDO_DOCUMENTO&minhaCarteira=false`);
    const aguardando = await painelApi(page, `tipoRotinaId=${tipoDas}&reconciliacao=AGUARDANDO_DOCUMENTO&minhaCarteira=false`);
    expect(new Set(aguardando.itens.map((i) => i.empresa.id)).size).toBe(r.contagens.AGUARDANDO_DOCUMENTO);
    await expect(chip).toContainText(`Aguardando documento · Simples Nacional / DAS · ${aguardando.total} rotina(s)`);

    // O filtro é visível e removível
    await chip.getByRole('button', { name: 'Limpar filtro' }).click();
    await expect(chip).toHaveCount(0);
    await expect(page).not.toHaveURL(/reconciliacao=/);
  });

  test('administrador: o que não fecha aparece como "Não classificadas", com a lista das empresas', async ({ page }) => {
    // D320: subir o lote e resolver a divergência são operação — o Gestor só vê a reconciliação (teste anterior)
    await entrar(page, 'admin@gcf.local');
    const cabecalho = await csrf(page);
    const semEvidencia = await painelApi(page, `tipoRotinaId=${tipoDas}&reconciliacao=SEM_EVIDENCIA&minhaCarteira=false`);
    expect(semEvidencia.itens.length, 'o seed deve ter ao menos uma empresa sem evidência no Simples 11/2026').toBeGreaterThan(0);
    const alvo = semEvidencia.itens[0];

    // Chega pelo lote um DAS de OUTRO período com o nome de 11/2026: documento incompatível, divergência aberta
    const lote = await page.request.post('/api/interno/lotes', { headers: cabecalho, data: { nome: 'Reconciliação — teste e2e' } });
    expect(lote.ok()).toBeTruthy();
    const loteId = ((await lote.json()) as { id: string }).id;
    const nome = `SN_DAS_${alvo.empresa.cnpj}_2026-11.pdf`;
    const pdf = pdfDasSintetico({ cnpj: alvo.empresa.cnpj, razaoSocial: alvo.empresa.razaoSocial, ano: 2026, mes: 10, vencimento: new Date(alvo.vencimentoFiscal ?? '2026-12-21T00:00:00.000Z'), valorCentavos: 98765, numeroDocumento: '07.20.26340.7654321-0' });
    const envio = await page.request.post(`/api/interno/lotes/${loteId}/arquivos`, {
      headers: cabecalho,
      multipart: { arquivo: { name: nome, mimeType: 'application/pdf', buffer: pdf }, caminhos: JSON.stringify([`Fiscal/Simples Nacional/2026/11/${alvo.empresa.cnpj}/${nome}`]) },
    });
    expect(envio.ok()).toBeTruthy();
    expect((await page.request.post(`/api/interno/lotes/${loteId}/concluir`, { headers: cabecalho })).ok()).toBeTruthy();
    const comDivergencia = await reconciliacao(page);
    expect(comDivergencia.fecha).toBe(true); // ainda fecha: a empresa passou para "Divergências"

    // A divergência é encerrada manualmente, mas o documento incompatível continua na conferência
    const divs = await page.request.get(`/api/interno/divergencias?empresaId=${alvo.empresa.id}&tipo=DOCUMENTO_INCOMPATIVEL&minhaCarteira=false`);
    const div = ((await divs.json()) as { itens: { id: string }[] }).itens[0];
    expect(div, 'divergência de documento incompatível aberta').toBeTruthy();
    const resolver = await page.request.post(`/api/interno/divergencias/${div.id}/resolver`, { headers: cabecalho, data: { conclusao: 'Conferido com o cliente; o documento segue na área de conferência.' } });
    expect(resolver.ok()).toBeTruthy();

    const r = await reconciliacao(page);
    expect(r.fecha).toBe(false);
    expect(r.contagens.NAO_CLASSIFICADA).toBe(1);
    expect(r.naoClassificadas.map((e) => e.empresa.id)).toEqual([alvo.empresa.id]);

    await page.goto('/interno/gestao?competencia=2026-11');
    await abrirVerMais(page, 'reconciliacao'); // D298: seção recolhida de "Ver mais"
    const bloco = page.getByTestId('reconciliacao');
    await expect(bloco.getByTestId('reconciliacao-NAO_CLASSIFICADA')).toContainText('Não classificadas');
    await expect(bloco.getByTestId('reconciliacao-NAO_CLASSIFICADA').getByTestId('valor-contador')).toHaveText('1');
    await expect(page.getByTestId('reconciliacao-soma')).toContainText(`de ${r.esperadas} esperadas · a soma não fecha: 1 empresa(s) não classificada(s).`);
    const item = page.getByTestId('nao-classificada');
    await expect(item).toHaveCount(1);
    await expect(item).toContainText(alvo.empresa.razaoSocial);
    await expect(item).toContainText('Documento divergente sem divergência aberta: confira a área de conferência.');
    await blocoReconciliacao(page).scrollIntoViewIfNeeded();
    await printBloco(blocoReconciliacao(page), '122-admin-reconciliacao-nao-classificadas');

    // O número também abre o painel com a mesma regra
    await bloco.getByTestId('reconciliacao-NAO_CLASSIFICADA').click();
    await expect(page.getByTestId('filtro-reconciliacao')).toContainText('Não classificadas · Simples Nacional / DAS · 1 rotina(s)');
    // Painel agrupado: a empresa numa linha, já aberta (uma só), com a rotina dentro
    await expect(page.getByTestId('abrir-empresa').filter({ hasText: alvo.empresa.razaoSocial })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('linha-rotina').getByRole('link', { name: 'Simples Nacional / DAS' })).toBeVisible();
    await print(page, '123-admin-painel-nao-classificadas');
  });

  test('cliente: selo "Novo" e contador no painel, "Disponibilizados pelo escritório" na Central; abrir a rotina tira o selo na próxima visita', async ({ page }) => {
    // A equipe (Ana) disponibiliza documentos novos para a Empresa Alfa: dois em 11/2026 e um em 10/2026
    await entrar(page, 'fiscal1@gcf.local');
    const cabecalho = await csrf(page);
    const permite = ['EM_ANDAMENTO', 'DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'];
    const daAlfa = async (competencia: string) => (await painelApi(page, 'busca=Empresa Alfa&minhaCarteira=true', competencia)).itens.filter((i) => permite.includes(i.status));
    const rotina11 = (await daAlfa('2026-11'))[0];
    const rotina10 = (await daAlfa('2026-10'))[0];
    expect(rotina11 && rotina10, 'a Alfa precisa de rotinas que aceitem publicação em 10 e 11/2026').toBeTruthy();
    const empresaId = rotina11.empresa.id;
    const publicar = async (rotinaId: string, titulo: string, tipo: string) => {
      const r = await page.request.post(`/api/interno/rotinas/${rotinaId}/entregas`, {
        headers: cabecalho,
        multipart: { arquivo: { name: `${titulo.replace(/[^A-Za-z0-9]+/g, '-').replace(/-+$/, '')}.pdf`, mimeType: 'application/pdf', buffer: pdfDemo(`${titulo} (TESTE)`, ['Documento fictício gerado pelo teste de ponta a ponta.']) }, tipo, titulo },
      });
      expect(r.status(), await r.text()).toBe(201);
    };
    const novos11 = ['Demonstrativo 11/2026 (teste)', 'Recibo de envio 11/2026 (teste)'];
    await publicar(rotina11.id, novos11[0], 'RELATORIO');
    await publicar(rotina11.id, novos11[1], 'RECIBO');
    await publicar(rotina10.id, 'Recibo 10/2026 (teste)', 'RECIBO');
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/equipe\/login$/);

    // Cliente: contador no cabeçalho e selo nos documentos recentes e na rotina
    await entrar(page, 'responsavel@alfa.local');
    await page.goto(`/empresas/${empresaId}?competencia=2026-11`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    const dash = await (await page.request.get(`/api/cliente/empresas/${empresaId}/dashboard?competencia=2026-11`)).json();
    const total = dash.resumo.documentosNovos as number;
    expect(total).toBeGreaterThanOrEqual(3);
    const contador = page.getByTestId('contador-documentos-novos');
    await expect(contador).toHaveText(`${total} documentos novos`);
    const recentes = page.getByTestId('documentos-recentes');
    for (const t of novos11) await expect(recentes.getByRole('listitem').filter({ hasText: t }).getByTestId('selo-novo')).toBeVisible();
    const cartao = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: dash.rotinas.find((r: { id: string }) => r.id === rotina11.id).nome, exact: true }) }).last();
    for (const t of novos11) await expect(cartao.getByRole('listitem').filter({ hasText: t }).getByTestId('selo-novo')).toBeVisible();
    await print(page, '124-cliente-painel-documentos-novos');

    // Documentos → aba "Guias do escritório" (os documentos novos aparecem no rótulo da aba)
    await page.getByRole('navigation', { name: 'Menu principal' }).getByRole('link', { name: 'Documentos', exact: true }).click();
    // A tela anterior (que também tem "Competência") fica à mostra enquanto a Central carrega: espera a Central
    await expect(page.getByRole('heading', { name: 'Central de Documentos' })).toBeVisible();
    await page.getByLabel('Competência').selectOption('2026-11');
    await expect(page.getByTestId('aba-central-guias')).toContainText(/\(\d+ novos?\)/);
    await page.getByTestId('aba-central-guias').click();
    await expect(page).toHaveURL(/aba=guias/);
    await expect(page).toHaveURL(/competencia=2026-11/);
    const secao = page.getByTestId('disponibilizados');
    await expect(secao).toBeVisible();
    for (const t of novos11) await expect(secao.getByTestId('disponibilizado').filter({ hasText: t }).getByTestId('selo-novo')).toBeVisible();
    await expect(page.getByTestId('novos-outras-competencias')).toContainText('10/2026');
    await secao.scrollIntoViewIfNeeded();
    await print(page, '125-cliente-central-disponibilizados');

    // Abrir a rotina: o selo aparece nesta visita...
    await secao.getByTestId('disponibilizado').filter({ hasText: novos11[0] }).getByRole('link', { name: 'Ver rotina' }).click();
    const entregas = page.getByTestId('entrega-cliente');
    for (const t of novos11) await expect(entregas.filter({ hasText: t }).getByTestId('selo-novo')).toBeVisible();
    await print(page, '126-cliente-rotina-selo-nesta-visita');
    // ... e some na próxima
    await page.reload();
    await expect(entregas.filter({ hasText: novos11[0] })).toBeVisible();
    await expect(entregas.getByTestId('selo-novo')).toHaveCount(0);

    // De volta ao painel: o contador diminuiu e os documentos abertos perderam o selo
    await page.getByRole('link', { name: 'Meu acompanhamento' }).first().click();
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    const restantes = total - 2;
    if (restantes > 0) await expect(page.getByTestId('contador-documentos-novos')).toHaveText(restantes === 1 ? '1 documento novo' : `${restantes} documentos novos`);
    else await expect(page.getByTestId('contador-documentos-novos')).toHaveCount(0);
    for (const t of novos11) await expect(page.getByTestId('documentos-recentes').getByRole('listitem').filter({ hasText: t }).getByTestId('selo-novo')).toHaveCount(0);
    await expect(page.getByTestId('documentos-recentes').getByRole('listitem').filter({ hasText: 'Recibo 10/2026 (teste)' }).getByTestId('selo-novo')).toBeVisible();
    await print(page, '127-cliente-painel-depois-de-abrir');
  });

  test('perfil Administrativo da Alfa: sem entregas, sem contador e sem a seção "Disponibilizados pelo escritório"', async ({ page }) => {
    await entrar(page, 'administrativo@alfa.local');
    const me = await (await page.request.get('/api/auth/me')).json();
    const empresaId = (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    await page.goto(`/empresas/${empresaId}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await expect(page.getByTestId('contador-documentos-novos')).toHaveCount(0);
    await page.goto(`/empresas/${empresaId}/documentos`);
    await expect(page.getByRole('heading', { name: 'Central de Documentos' })).toBeVisible();
    await expect(page.getByTestId('disponibilizados')).toHaveCount(0);
    expect((await page.request.get(`/api/cliente/empresas/${empresaId}/documentos/disponibilizados`)).status()).toBe(403);
  });
});
