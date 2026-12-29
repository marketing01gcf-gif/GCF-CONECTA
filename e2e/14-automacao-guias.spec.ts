import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { pdfDasSintetico } from '../prisma/seed-util';
import { calcularDigitosCnpj } from '../shared/cnpj';
import { entrar, print } from './apoio';

/**
 * 8.8 — Guias da automação de coleta (DAS SINTÉTICOS, sem dados reais), na mesma estrutura de pastas
 * que a automação grava: "<RAZÃO SOCIAL> - MM.AAAA/SN_DAS_<CNPJ>_<AAAA-MM>.pdf" + "_relatorios/".
 * Toda guia importada fica "Aguardando conferência" (o cliente não vê nem é avisado) até o
 * "Conferir e publicar"; reimportar não duplica ("Já importado"); empresa inexistente vai para o relatório.
 */

interface Vinculo {
  perfil: string;
  usuario: { email: string };
  empresa: { id: string; razaoSocial: string; cnpj: string };
}
interface LinhaPainel {
  id: string;
  status: string;
  entregas: number;
  empresa: { id: string; razaoSocial: string; cnpj: string };
  rotina: { codigo: string };
  vencimentoFiscal: string | null;
}
interface Alvo {
  rotinaId: string;
  empresa: LinhaPainel['empresa'];
  cliente: string;
  valor: number;
  rotulo: string;
}

const CNPJ_FORA = '99887766' + '0001' + calcularDigitosCnpj('998877660001');

async function escolherAlvos(page: Page): Promise<Alvo[]> {
  const v = await page.request.get('/api/interno/vinculos?status=APROVADO&busca=cliente.local&porPagina=100');
  expect(v.ok()).toBeTruthy();
  const clientes = new Map<string, string>();
  for (const x of (await v.json()).itens as Vinculo[]) if (x.perfil === 'RESPONSAVEL' && /^cliente\d+@cliente\.local$/.test(x.usuario.email)) clientes.set(x.empresa.id, x.usuario.email);
  const p = await page.request.get('/api/interno/painel?competencia=2026-11&minhaCarteira=false&porPagina=200');
  expect(p.ok()).toBeTruthy();
  const livres = ((await p.json()).itens as LinhaPainel[]).filter((l) => l.rotina.codigo === 'SIMPLES_DAS' && l.entregas === 0 && ['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'].includes(l.status));
  // A primeira guia é de uma empresa com cliente (para conferir o que o cliente vê); a segunda, de qualquer outra
  const comCliente = livres.find((l) => clientes.has(l.empresa.id));
  expect(comCliente, 'o seed deve ter um DAS 11/2026 sem guia de empresa com cliente').toBeTruthy();
  // A segunda empresa é criada aqui (sintética), para não depender do que os outros roteiros já publicaram
  const outra = await criarEmpresaComDas(page);
  return [comCliente!, outra].map((l, i) => ({ rotinaId: l.id, empresa: l.empresa, cliente: clientes.get(l.empresa.id) ?? '', valor: [777777, 888888][i], rotulo: ['R$ 7.777,77', 'R$ 8.888,88'][i] }));
}

const CNPJ_NOVA = '77665544' + '0001' + calcularDigitosCnpj('776655440001');

async function criarEmpresaComDas(page: Page): Promise<LinhaPainel> {
  const nova = await page.request.post('/api/interno/empresas', {
    data: { razaoSocial: 'Automação Exemplo Serviços Ltda', cnpj: CNPJ_NOVA, regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís' },
    headers: await csrf(page),
  });
  expect(nova.status(), await nova.text()).toBe(201);
  const empresa = await nova.json();
  const tipos = (await (await page.request.get('/api/interno/tipos-rotina')).json()) as { id: string; codigo: string }[];
  const das = tipos.find((t) => t.codigo === 'SIMPLES_DAS')!;
  expect((await page.request.post(`/api/interno/empresas/${empresa.id}/rotinas`, { data: { tipoRotinaId: das.id }, headers: await csrf(page) })).ok()).toBeTruthy();
  expect((await page.request.post('/api/interno/competencias/abrir', { data: { competencia: '2026-11', empresaIds: [empresa.id] }, headers: await csrf(page) })).ok()).toBeTruthy();
  const p = await page.request.get(`/api/interno/painel?competencia=2026-11&minhaCarteira=false&busca=${CNPJ_NOVA}`);
  const linha = ((await p.json()).itens as LinhaPainel[]).find((l) => l.rotina.codigo === 'SIMPLES_DAS');
  expect(linha, 'rotina DAS 11/2026 da empresa nova').toBeTruthy();
  return linha!;
}

/** Cabeçalho CSRF para chamadas de API feitas pelo navegador logado. */
async function csrf(page: Page) {
  return { 'x-csrf-token': ((await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken };
}

function montarPastaDaAutomacao(raiz: string, alvos: Alvo[]) {
  const das = (cnpj: string, razaoSocial: string, valorCentavos: number) =>
    pdfDasSintetico({ cnpj, razaoSocial, ano: 2026, mes: 11, vencimento: new Date('2026-12-21T00:00:00.000Z'), valorCentavos, numeroDocumento: '07.20.26335.7654321-0' });
  const subpasta = (razao: string) => path.join(raiz, `${razao.toUpperCase()} - 11.2026`);
  for (const a of alvos) {
    fs.mkdirSync(subpasta(a.empresa.razaoSocial), { recursive: true });
    fs.writeFileSync(path.join(subpasta(a.empresa.razaoSocial), `SN_DAS_${a.empresa.cnpj}_2026-11.pdf`), das(a.empresa.cnpj, a.empresa.razaoSocial, a.valor));
  }
  fs.mkdirSync(subpasta('Empresa Fora do Portal Ltda'), { recursive: true });
  fs.writeFileSync(path.join(subpasta('Empresa Fora do Portal Ltda'), `SN_DAS_${CNPJ_FORA}_2026-11.pdf`), das(CNPJ_FORA, 'Empresa Fora do Portal Ltda', 99999));
  fs.mkdirSync(path.join(raiz, '_relatorios'), { recursive: true });
  fs.writeFileSync(path.join(raiz, '_relatorios', 'coleta.csv'), 'arquivo;situacao\n');
}

async function enviarPasta(page: Page, raiz: string) {
  await page.goto('/interno/importar?aba=documentos');
  await page.getByLabel('Pasta de documentos').setInputFiles(raiz);
  await expect(page.getByText(/4 arquivo\(s\) da pasta "guias-coletadas"/)).toBeVisible();
  await page.getByRole('button', { name: '2. Enviar e identificar' }).click();
  await expect(page.getByText('Lote concluído')).toBeVisible({ timeout: 30_000 });
}

test.describe.serial('8.8 — guias da automação: aguardando conferência, "Já importado" e "Conferir e publicar"', () => {
  let alvos: Alvo[] = [];
  let raiz = '';

  test('admin: importa a pasta da automação — identificadas aguardam conferência; empresa inexistente vai para o relatório', async ({ page }, info) => {
    await entrar(page, 'admin@gcf.local');
    alvos = await escolherAlvos(page);
    raiz = info.outputPath('guias-coletadas');
    montarPastaDaAutomacao(raiz, alvos);
    await enviarPasta(page, raiz);
    const resumo = page.getByTestId('resumo-lote');
    await expect(resumo).toContainText('2 identificado(s) aguardando conferência');
    await expect(resumo).toContainText('0 já importado(s)');
    await expect(resumo).toContainText('1 sem empresa cadastrada');
    await expect(page.getByTestId('quem-confere')).toHaveText('Quem confere e publica é o Supervisor, em Conferência.'); // D607
    await expect(page.getByText('Relatório da importação: empresas não cadastradas')).toBeVisible();
    const linha = (texto: string) => page.getByRole('row').filter({ hasText: texto });
    await expect(linha(`SN_DAS_${alvos[0].empresa.cnpj}_2026-11.pdf`)).toContainText('Identificado — aguardando conferência');
    await expect(linha(`SN_DAS_${CNPJ_FORA}_2026-11.pdf`)).toContainText('Empresa não cadastrada');
    await expect(linha(`SN_DAS_${CNPJ_FORA}_2026-11.pdf`)).toContainText('99.***.***/****-');
    await expect(linha('coleta.csv')).toContainText('Relatório da automação');
    await print(page, '170-admin-importa-pasta-da-automacao');
  });

  test('admin: importar a mesma pasta de novo não duplica — "Já importado"', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await enviarPasta(page, raiz);
    const resumo = page.getByTestId('resumo-lote');
    await expect(resumo).toContainText('0 identificado(s)');
    await expect(resumo).toContainText('2 já importado(s)');
    await expect(page.getByRole('row').filter({ hasText: `SN_DAS_${alvos[0].empresa.cnpj}_2026-11.pdf` })).toContainText('Já importado');
    await print(page, '171-admin-reimportacao-ja-importado');
  });

  test('cliente: antes da conferência não vê a guia nem recebe aviso', async ({ page }) => {
    await entrar(page, alvos[0].cliente);
    const disp = await page.request.get(`/api/cliente/empresas/${alvos[0].empresa.id}/documentos/disponibilizados?competencia=2026-11`);
    expect(disp.ok()).toBeTruthy();
    expect(((await disp.json()).entregas as { valorCentavos: number | null }[]).some((e) => e.valorCentavos === alvos[0].valor)).toBe(false);
    const notif = await page.request.get('/api/notificacoes?porPagina=50');
    expect(JSON.stringify(await notif.json())).not.toContain('DAS 11/2026');
    // Documentos, aba "Guias do escritório"
    await page.goto(`/empresas/${alvos[0].empresa.id}/documentos?competencia=2026-11&aba=guias`);
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
    await expect(page.getByText(alvos[0].rotulo)).toHaveCount(0);
    await print(page, '172-cliente-nao-ve-guia-aguardando-conferencia');
  });

  test('admin: Conferência › "Guias para publicar" mostra empresa, CNPJ mascarado, competência, vencimento, valor e o PDF; publica as marcadas', async ({ page }) => {
    test.setTimeout(180_000);
    await entrar(page, 'admin@gcf.local');
    // "Conferência" é uma tela só, com as abas "Guias para publicar" e "Documentos não identificados"
    await page.goto('/interno/conferencia'); // D607: fora do menu do Administrador
    await page.getByTestId('aba-conferencia-guias').click();
    await expect(page).toHaveURL(/aba=guias/);
    await expect(page.getByRole('heading', { name: 'Conferir guias importadas' })).toBeVisible();
    const lista = page.getByTestId('guia-aguardando');
    for (const a of alvos) await expect(lista.filter({ hasText: a.empresa.razaoSocial })).toHaveCount(1);
    await lista.filter({ hasText: alvos[0].empresa.razaoSocial }).getByRole('button').click();
    const detalhe = page.getByTestId('detalhe-guia');
    await expect(detalhe).toContainText(alvos[0].empresa.razaoSocial);
    await expect(detalhe.getByTestId('valor-guia')).toHaveText(alvos[0].rotulo);
    await expect(detalhe.getByTestId('cnpj-guia')).toHaveText(new RegExp(`^${alvos[0].empresa.cnpj.slice(0, 2)}\\.\\*\\*\\*\\.\\*\\*\\*/\\*\\*\\*\\*-${alvos[0].empresa.cnpj.slice(-2)}$`));
    await expect(detalhe).toContainText('CNPJ confere');
    await expect(detalhe).toContainText('11/2026');
    await expect(detalhe).toContainText('21/12/2026');
    await expect(detalhe.locator('iframe')).toHaveAttribute('src', /\/api\/interno\/arquivos\/.+\?inline=1/);
    await expect(page.getByText(alvos[0].empresa.cnpj)).toHaveCount(0);
    await print(page, '173-admin-conferir-guias-lado-a-lado');

    for (const a of alvos) await page.getByLabel(`Marcar ${a.empresa.razaoSocial} — DAS 11/2026`).check();
    await page.getByTestId('conferir-marcadas').click();
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText('as 2 guias abaixo');
    for (const a of alvos) await expect(modal).toContainText(a.rotulo);
    await print(page, '174-admin-confirmar-publicacao-das-marcadas');
    await page.getByTestId('confirmar-publicacao').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // A empresa nova ainda aguarda documentos do cliente: essa guia não sai, e a tela diz por quê
    await expect(page.getByText('1 guia(s) conferida(s) e publicada(s) ao cliente.')).toBeVisible();
    const naoPublicadas = page.getByTestId('resultado-nao-publicadas');
    await expect(naoPublicadas).toContainText(alvos[1].empresa.razaoSocial);
    await expect(naoPublicadas).toContainText('aguarda documentos do cliente');
    await expect(lista.filter({ hasText: alvos[0].empresa.razaoSocial })).toHaveCount(0);
    await expect(lista.filter({ hasText: alvos[1].empresa.razaoSocial })).toHaveCount(1);
    await print(page, '175-admin-uma-publicada-outra-aguardando-cliente');

    // Inicia a apuração (com justificativa) e confere a que faltava
    const st = await page.request.post(`/api/interno/rotinas/${alvos[1].rotinaId}/status`, {
      data: { para: 'EM_ANDAMENTO', justificativa: 'Guia coletada pela automação; apuração feita no gestor atual.' },
      headers: await csrf(page),
    });
    expect(st.ok(), await st.text()).toBeTruthy();
    await page.reload();
    await lista.filter({ hasText: alvos[1].empresa.razaoSocial }).getByRole('button').click();
    await page.getByTestId('detalhe-guia').getByTestId('conferir-uma').click();
    await page.getByTestId('confirmar-publicacao').click();
    await expect(page.getByText('1 guia(s) conferida(s) e publicada(s) ao cliente.')).toBeVisible();
    for (const a of alvos) await expect(lista.filter({ hasText: a.empresa.razaoSocial })).toHaveCount(0);
    await print(page, '176-admin-guias-conferidas-e-publicadas');

    await page.goto(`/interno/rotinas/${alvos[0].rotinaId}?aba=documentos`);
    const entrega = page.getByTestId('documento-anexado').filter({ hasText: 'DAS 11/2026' }).first();
    await expect(entrega.getByTestId('rastro-do-cliente')).toContainText('Conferida por Administrador GCF');
    await expect(entrega.getByTestId('rastro-do-cliente')).toContainText('O cliente ainda não viu');
    await expect(page.getByTestId('documento-da-apuracao').filter({ hasText: /Guia DAS|DAS-MEI/ }).first()).toContainText('Disponível ao cliente');
  });

  test('cliente: depois da conferência vê a guia e recebe o aviso', async ({ page }) => {
    await entrar(page, alvos[0].cliente);
    const disp = await page.request.get(`/api/cliente/empresas/${alvos[0].empresa.id}/documentos/disponibilizados?competencia=2026-11`);
    expect(((await disp.json()).entregas as { valorCentavos: number | null }[]).some((e) => e.valorCentavos === alvos[0].valor)).toBe(true);
    await page.goto('/notificacoes');
    await expect(page.getByText(/(Guia DAS|DAS-MEI) disponível — Simples Nacional \/ DAS 11\/2026/).first()).toBeVisible();
    // Documentos, aba "Guias do escritório"
    await page.goto(`/empresas/${alvos[0].empresa.id}/documentos?competencia=2026-11&aba=guias`);
    await expect(page.getByText(alvos[0].rotulo).first()).toBeVisible();
    await print(page, '177-cliente-ve-guia-publicada');
  });
});
