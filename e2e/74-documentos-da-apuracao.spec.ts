import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { calcularDigitosCnpj } from '../shared/cnpj';
import { apiComo, entrar, print } from './apoio';
import { ADMIN, ANA, GESTORA, SUPERVISORA, esperarTela, rotinaNaJanela, semRolagemLateral } from './apoioPerfis';
import { empresaDaSessao } from './apoioEnvios';

/**
 * Documentos da apuração por tributação (D408 a D412): a empresa nova já nasce com as rotinas dela, a troca de tributação
 * avisa o que falta, o fiscal vê o que ainda não enviou e o cliente vê o que recebe. Dados SINTÉTICOS. Prints 489 a 495.
 */
const CELULAR = { width: 390, height: 844 };
const NOVA = 'Padaria Modelo Roteiro 74 Ltda';

interface Rotina {
  id: string;
  empresa: { id: string; razaoSocial: string };
  rotina: { codigo: string; nome: string };
}

const corpo = async <T>(ctx: APIRequestContext, url: string) => (await (await ctx.get(url)).json()) as T;
const csrf = async (ctx: APIRequestContext) => ({ 'x-csrf-token': (await corpo<{ csrfToken: string }>(ctx, '/api/auth/csrf')).csrfToken });
const linha = (page: Page, nome: string) => page.getByTestId('documentos-da-apuracao').getByTestId('documento-da-apuracao').filter({ hasText: nome });

async function abrirRotinas(page: Page, empresaId: string) {
  await page.goto(`/interno/empresas/${empresaId}`);
  await page.getByRole('tab', { name: 'Rotinas e documentos' }).click();
  await expect(page.getByText('Rotinas aplicáveis a esta empresa')).toBeVisible();
}

test.describe.serial('Rotinas da tributação', () => {
  let empresaId = '';

  test('D409: empresa nova do Lucro Presumido já nasce com as rotinas dela', async ({ page }) => {
    await entrar(page, ADMIN);
    await page.goto('/interno/empresas');
    await page.getByRole('button', { name: 'Nova empresa' }).click();
    const ficha = page.getByRole('dialog', { name: 'Nova empresa' });
    await ficha.getByLabel('Razão social').fill(NOVA);
    await ficha.getByLabel('CNPJ').fill(`737373730001${calcularDigitosCnpj('737373730001')}`);
    await ficha.getByLabel('Regime tributário').selectOption('LUCRO_PRESUMIDO');
    const escolha = ficha.getByTestId('escolha-tributacao');
    await expect(escolha).toContainText('PIS/Cofins (até 12/2026)');
    await expect(escolha).toContainText('a partir de 01/2027');
    await escolha.getByLabel('Paga ICMS').check();
    await escolha.getByLabel('PGFN').check();
    await escolha.scrollIntoViewIfNeeded();
    await print(page, '489-empresa-nova-rotinas-da-tributacao');
    await ficha.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText(/Rotinas criadas: .*Parcelamento — PGFN/)).toBeVisible();

    const admin = await apiComo(ADMIN);
    empresaId = (await corpo<{ itens: { id: string; razaoSocial: string }[] }>(admin, `/api/interno/empresas?busca=${encodeURIComponent(NOVA)}`)).itens.find((e) => e.razaoSocial === NOVA)!.id;
    await abrirRotinas(page, empresaId);
    for (const nome of ['ICMS', 'PIS/Cofins', 'IRPJ', 'CSLL', 'CBS', 'IBS', 'Parcelamento — PGFN']) await expect(page.getByRole('row').filter({ hasText: nome }).first()).toBeVisible();
    await expect(page.getByTestId('aviso-tributacao')).toHaveCount(0);
    await print(page, '490-ficha-rotinas-do-lucro-presumido');
  });

  test('D409: a empresa virou Simples: a ficha avisa, cria o DAS e desativa as rotinas antigas', async ({ page }) => {
    const admin = await apiComo(ADMIN);
    const r = await admin.patch(`/api/interno/empresas/${empresaId}`, { headers: await csrf(admin), data: { regime: 'SIMPLES_NACIONAL' } });
    expect(r.status(), await r.text()).toBe(200);
    await entrar(page, ADMIN);
    await abrirRotinas(page, empresaId);
    const aviso = page.getByTestId('aviso-tributacao');
    await expect(aviso).toContainText('Faltam: Simples Nacional / DAS.');
    await expect(aviso).toContainText(/De outra tributação: .*IRPJ/);
    await aviso.getByRole('button', { name: 'Conferir agora' }).click();
    const janela = page.getByRole('dialog', { name: 'Rotinas do Simples Nacional' });
    await expect(janela.getByLabel('PGFN')).toBeChecked();
    await expect(janela.getByLabel('PGFN')).toBeDisabled();
    // A CBS e o IBS são do Lucro Presumido: não viram "paga por fora do DAS" sozinhos
    await expect(janela.getByLabel('Paga CBS e IBS fora do DAS')).not.toBeChecked();
    await expect(janela).toContainText(/Desativar as de outra tributação: PIS\/Cofins, IRPJ, CSLL, CBS, IBS/);
    await expect(janela).toContainText('ICMS continua na lista');
    await print(page, '491-ficha-mudou-de-tributacao');
    await janela.getByRole('button', { name: 'Confirmar rotinas' }).click();
    await expect(page.getByText(/Criadas: Simples Nacional \/ DAS\. Desativadas: /)).toBeVisible();
    await expect(aviso).toHaveCount(0);
  });
});

/**
 * Uma rotina do Simples da carteira da Ana, em andamento e só com a guia pronta. O roteiro prepara a própria: na rodada completa,
 * as que já vêm assim do seed foram publicadas por outros roteiros. Alfa e Beta ficam para os roteiros do cliente.
 */
async function dasDaAna(): Promise<Rotina> {
  const ana = await apiComo(ANA);
  const { itens } = await corpo<{ itens: Rotina[] }>(ana, '/api/interno/painel?competencia=2026-11&porPagina=100');
  for (const r of itens.filter((x) => x.rotina.codigo === 'SIMPLES_DAS' && !/^Empresa (Alfa|Beta)/.test(x.empresa.razaoSocial))) {
    const d = await corpo<{ podeOperar: boolean; status: string; documentosDaApuracao: { situacao: string }[] }>(ana, `/api/interno/rotinas/${r.id}`);
    if (!d.podeOperar || d.documentosDaApuracao.length !== 4 || d.documentosDaApuracao.some((x) => x.situacao !== 'A_ENVIAR')) continue;
    const headers = await csrf(ana);
    if (d.status !== 'EM_ANDAMENTO') {
      const supervisora = await apiComo(SUPERVISORA); // voltar a situação é dela (D545)
      const s = await supervisora.post(`/api/interno/rotinas/${r.id}/status`, { headers: await csrf(supervisora), data: { para: 'EM_ANDAMENTO', justificativa: 'Preparação do roteiro 74' } });
      expect(s.status(), await s.text()).toBeLessThan(300);
    }
    const guia = await ana.post(`/api/interno/rotinas/${r.id}/entregas`, {
      headers,
      multipart: { arquivo: { name: 'das.pdf', mimeType: 'application/pdf', buffer: pdfDemo('DAS (TESTE)', ['Documento fictício do roteiro 74.']) }, tipo: 'GUIA', titulo: 'DAS 11/2026 (roteiro 74)', vencimento: '2026-12-21', valorCentavos: '12345', prontaParaEnvio: 'true' },
    });
    expect(guia.status(), await guia.text()).toBe(201);
    await ana.dispose();
    return r;
  }
  throw new Error('Nenhum DAS sem entrega na carteira da Ana');
}

test('D412: o fiscal vê o que falta enviar, publica pela lista e marca o que não há no mês', async ({ page }) => {
  const rotina = await dasDaAna();
  await entrar(page, ANA);
  const das = await rotinaNaJanela(page, rotina.id);
  const doFiscal = (nome: string) => das.getByTestId('documento-da-apuracao').filter({ hasText: nome });
  await expect(das.getByTestId('documento-da-apuracao')).toHaveCount(4);

  await das.getByRole('button', { name: 'Não há neste mês: Recibo' }).click();
  await expect(doFiscal('Recibo')).toContainText('Não há neste mês');
  await das.getByRole('button', { name: 'Desfazer: Recibo' }).click();
  await expect(doFiscal('Recibo')).toContainText('Falta enviar');

  await das.getByRole('button', { name: 'Anexar: Extrato' }).click();
  const janela = page.getByRole('dialog', { name: 'Anexar: Extrato' });
  await janela.locator('input[type=file]').setInputFiles({ name: 'extrato.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Extrato do Simples Nacional (TESTE)', ['Documento fictício do roteiro 74.']) });
  // O nome vem da linha da lista, e o extrato não tem valor nem vencimento (D521)
  await expect(janela.getByTestId('dados-do-documento')).toContainText('Extrato 11/2026');
  await expect(janela.getByLabel(/Tipo|Título|Valor|Vencimento/)).toHaveCount(0);
  // A guia ainda não saiu: o extrato fica guardado, para os dois irem juntos
  await expect(janela.getByTestId('antes-da-guia')).toContainText('vai para o cliente junto com ela');
  await janela.getByRole('button', { name: 'Guardar até a guia sair' }).click();
  await expect(janela).toBeHidden();
  await expect(doFiscal('Extrato')).toContainText('Guardado, sai com a guia');
  await expect(doFiscal('Guia DAS')).toContainText('Pronto, falta publicar');
  await expect(page.getByTestId('publicar-prontas')).toBeVisible();
  await print(page, '492-fiscal-documentos-da-apuracao');
  await page.getByTestId('publicar-prontas').click();
  const juntos = page.getByRole('dialog', { name: 'Publicar para o cliente' });
  await expect(juntos).toContainText('um aviso só');
  await juntos.getByRole('button', { name: /^Publicar \d+ documentos$/ }).click();
  await juntos.getByRole('button', { name: 'Fechar' }).last().click();
  for (const nome of ['Guia DAS', 'Extrato']) await expect(doFiscal(nome)).toContainText('Disponível ao cliente');

  await page.setViewportSize(CELULAR);
  await rotinaNaJanela(page, rotina.id);
  await semRolagemLateral(page, 'rotina do fiscal no celular');
  for (const b of await das.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await print(page, '493-fiscal-documentos-da-apuracao-celular');
});

test('D412: a Gestora vê a lista da rotina, sem botões', async ({ page }) => {
  await entrar(page, GESTORA);
  const { itens } = await corpo<{ itens: Rotina[] }>(page.request, '/api/interno/painel?competencia=2026-11&porPagina=100');
  const rotina = itens.find((x) => x.rotina.codigo === 'SIMPLES_DAS')!;
  await page.goto(`/interno/rotinas/${rotina.id}`);
  await esperarTela(page);
  await expect(page.getByTestId('documentos-da-apuracao')).toBeVisible();
  await expect(page.getByTestId('documentos-da-apuracao').getByRole('button')).toHaveCount(0);
});

test('D408: o cliente vê o que recebe na apuração e o que ainda vai chegar', async ({ page }) => {
  await entrar(page, 'responsavel@alfa.local');
  const alfa = (await empresaDaSessao(page.request, 'Empresa Alfa')).id;
  const { rotinas } = await corpo<{ rotinas: { id: string; nome: string }[] }>(page.request, `/api/cliente/empresas/${alfa}/dashboard?competencia=2026-11`);
  const das = rotinas.find((r) => r.nome.startsWith('Simples Nacional'))!;
  await page.goto(`/empresas/${alfa}/rotinas/${das.id}`);
  const lista = page.getByTestId('documentos-da-apuracao');
  await expect(lista.getByTestId('documento-da-apuracao')).toHaveCount(4);
  for (const nome of ['Guia DAS', 'Extrato', 'Recibo', 'Comprovante de declaração']) await expect(linha(page, nome)).toBeVisible();
  // Nada de palavra interna para o cliente
  await expect(lista).not.toContainText(/Pronto|falta publicar|Falta enviar/);
  await print(page, '494-cliente-documentos-da-apuracao');

  await page.setViewportSize(CELULAR);
  await page.goto(`/empresas/${alfa}/documentos?aba=guias&competencia=2026-11`);
  await expect(page.getByTestId('documentos-a-receber')).toContainText('Termo do parcelamento');
  await semRolagemLateral(page, 'Guias do cliente no celular');
  await print(page, '495-cliente-o-que-ainda-vai-chegar-celular');
});

test('D408: o Administrativo, que não vê guias, não recebe a lista', async ({ page }) => {
  await entrar(page, 'administrativo@alfa.local');
  const alfa = (await empresaDaSessao(page.request, 'Empresa Alfa')).id;
  const { rotinas } = await corpo<{ rotinas: { id: string }[] }>(page.request, `/api/cliente/empresas/${alfa}/dashboard?competencia=2026-11`);
  await page.goto(`/empresas/${alfa}/rotinas/${rotinas[0].id}`);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.getByTestId('documentos-da-apuracao')).toHaveCount(0);
});
