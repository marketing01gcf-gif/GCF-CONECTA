import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { pdfDasSintetico } from '../prisma/seed-util';
import { abrirFiltros, abrirVerMais, entrar, print } from './apoio';

/**
 * Roteiro de revisão do Bloco 4 — importação de documentos em lote (pasta), identificação pelo
 * nome/pasta, conferência pelo conteúdo do PDF (DAS SINTÉTICO, sem dados reais), entrega pronta
 * para envio, área de conferência de documentos e padrões de nome.
 */

interface LinhaPainel {
  id: string;
  empresa: { razaoSocial: string; cnpj: string };
  rotina: { codigo: string };
  responsavel: { nome: string } | null;
  evidencia: string;
  vencimentoFiscal: string | null;
}

async function rotinasSemDocumentoDaAna(page: Page) {
  const r = await page.request.get('/api/interno/painel?competencia=2026-11&documentoNaoLocalizado=true&porPagina=200');
  expect(r.ok()).toBeTruthy();
  const itens = ((await r.json()).itens as LinhaPainel[]).filter((l) => l.responsavel?.nome === 'Ana Fiscal' && l.rotina.codigo === 'SIMPLES_DAS' && !l.empresa.razaoSocial.startsWith('Empresa Alfa'));
  expect(itens.length, 'o seed deve ter ao menos 3 DAS da Ana sem documento').toBeGreaterThanOrEqual(3);
  return itens;
}

const das = (l: LinhaPainel, mes = 11) =>
  pdfDasSintetico({
    cnpj: l.empresa.cnpj,
    razaoSocial: l.empresa.razaoSocial,
    ano: 2026,
    mes,
    vencimento: new Date(l.vencimentoFiscal ?? '2026-12-21T00:00:00.000Z'),
    valorCentavos: 154321,
    numeroDocumento: '07.20.26335.1234567-8',
  });

test.describe.serial('Bloco 4 — importação de documentos em lote e conferência', () => {
  let identificada: LinhaPainel;
  let incompativel: LinhaPainel;
  let semPadrao: LinhaPainel;

  test('administrador: envia a pasta; o portal identifica, confere o conteúdo e separa o que precisa de conferência', async ({ page }, info) => {
    await entrar(page, 'admin@gcf.local');
    [identificada, incompativel, semPadrao] = await rotinasSemDocumentoDaAna(page);

    // Estrutura de pastas do escritório (DAS SINTÉTICOS, sem valor fiscal)
    const raiz = info.outputPath('Fiscal');
    const pasta = (l: LinhaPainel) => path.join(raiz, 'Simples Nacional', '2026', '11', l.empresa.cnpj);
    for (const l of [identificada, incompativel]) fs.mkdirSync(pasta(l), { recursive: true });
    fs.writeFileSync(path.join(pasta(identificada), `SN_DAS_${identificada.empresa.cnpj}_2026-11.pdf`), das(identificada));
    fs.writeFileSync(path.join(pasta(incompativel), `SN_DAS_${incompativel.empresa.cnpj}_2026-11.pdf`), das(incompativel, 10));
    fs.mkdirSync(path.join(raiz, 'Digitalizados'), { recursive: true });
    fs.writeFileSync(path.join(raiz, 'Digitalizados', 'guia recebida por email.pdf'), das(semPadrao));
    fs.writeFileSync(path.join(raiz, 'Simples Nacional', 'Thumbs.db'), 'cache');

    await page.goto('/interno/importar?aba=documentos');
    await expect(page.getByRole('heading', { name: 'Importar documentos' })).toBeVisible();
    await page.getByLabel('Pasta de documentos').setInputFiles(raiz);
    await expect(page.getByText(/4 arquivo\(s\) da pasta "Fiscal"/)).toBeVisible();
    await print(page, '40-admin-pasta-selecionada');
    await page.getByRole('button', { name: '2. Enviar e identificar' }).click();
    await expect(page.getByText('Lote concluído')).toBeVisible({ timeout: 30_000 });

    const linha = (texto: string) => page.getByRole('row').filter({ hasText: texto });
    await expect(linha(`SN_DAS_${identificada.empresa.cnpj}_2026-11.pdf`)).toContainText('Identificado');
    await expect(linha(`SN_DAS_${identificada.empresa.cnpj}_2026-11.pdf`)).toContainText('conferido pelo conteúdo');
    await expect(linha(`SN_DAS_${identificada.empresa.cnpj}_2026-11.pdf`)).toContainText(`Fiscal/Simples Nacional/2026/11/${identificada.empresa.cnpj}/`);
    await expect(linha(`SN_DAS_${incompativel.empresa.cnpj}_2026-11.pdf`)).toContainText('Incompatível');
    await expect(linha(`SN_DAS_${incompativel.empresa.cnpj}_2026-11.pdf`)).toContainText('O documento é do período 10/2026');
    await expect(linha('guia recebida por email.pdf')).toContainText('Conferência');
    await expect(linha('Thumbs.db')).toContainText('Ignorado (sistema/relatório)');
    await expect(linha(`SN_DAS_${identificada.empresa.cnpj}_2026-11.pdf`)).toContainText('aguardando conferência');
    await print(page, '41-admin-resultado-do-lote');
  });

  test('fiscal1: a guia identificada fica aguardando o Supervisor (D529); para a Supervisora, "Conferir guia" leva à Conferência, mostra os valores lidos do PDF e publica', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    // 8.8: guia importada não entra em "Pronto para envio" — fica aguardando conferência
    await page.goto(`/interno/rotinas/${identificada.id}?aba=documentos`);
    const janelaDaEmpresa = page.getByTestId('janela-empresa');
    await expect(janelaDaEmpresa.getByTestId('documento-anexado').filter({ hasText: 'DAS 11/2026' }).getByTestId('rastro-do-cliente')).toHaveText('Aguarda a conferência: o cliente ainda não vê');
    await expect(janelaDaEmpresa).toContainText('Guia importada: o Supervisor confere e publica.');
    await expect(page.locator('a[href*="/interno/conferencia"]')).toHaveCount(0);
    await print(page, '42-fiscal1-entrega-aguardando-conferencia');

    // Se a rotina ainda aguarda o cliente, o fiscal inicia a apuração pelo passo (D540, com justificativa) antes de publicar
    await expect(page.getByRole('button', { name: 'Iniciar apuração' })).toHaveCount(0);
    await janelaDaEmpresa.getByTestId('aba-etapas').click();
    await janelaDaEmpresa.getByTestId('passo-BAIXAR_NOTAS').getByTestId('feito-passo').click();
    const motivo = page.getByRole('dialog', { name: /Baixar/ });
    await expect(motivo.or(janelaDaEmpresa.locator('[data-testid="passo-BAIXAR_NOTAS"][data-situacao="FEITA"]'))).toBeVisible();
    if (await motivo.count()) {
      await motivo.getByLabel('Justificativa').fill('Guia já apurada no gestor anterior; documentos do cliente chegaram por e-mail.');
      await motivo.getByRole('button', { name: 'Marcar como feito' }).click();
      await expect(motivo).toHaveCount(0);
    }
    // Só depois de gravado: a janela fecha no clique, antes da resposta do servidor
    await expect(janelaDaEmpresa.getByTestId('passo-BAIXAR_NOTAS')).toHaveAttribute('data-situacao', 'FEITA');
    await page.context().clearCookies();
    await entrar(page, 'supervisor@gcf.local');
    await page.goto(`/interno/rotinas/${identificada.id}`);
    const entrega = page.locator('li').filter({ hasText: 'DAS 11/2026' }).first();
    await expect(entrega).toContainText('Aguardando conferência (não visível ao cliente)');
    await expect(entrega).toContainText('Conferido pelo conteúdo');
    await expect(entrega).toContainText('Valor/vencimento sugeridos — confirmar');
    await expect(entrega).toContainText('Lido do documento — confirmado: CNPJ, período de apuração');
    await expect(entrega).toContainText('nº 07.20.26335.1234567-8');
    await expect(entrega.getByRole('button', { name: 'Publicar para o cliente' })).toHaveCount(0);
    await expect(page.getByText('Documento: Identificado')).toBeVisible();
    await entrega.getByRole('button', { name: 'Conferir guia' }).click();
    await expect(page).toHaveURL(/\/interno\/conferencia\?aba=guias/);
    await expect(page.getByRole('heading', { name: 'Conferir guias importadas' })).toBeVisible();
    const detalhe = page.getByTestId('detalhe-guia');
    await expect(detalhe).toContainText(identificada.empresa.razaoSocial);
    await expect(detalhe.getByTestId('valor-guia')).toHaveText('R$ 1.543,21');
    await expect(detalhe.getByTestId('cnpj-guia')).toHaveText(/^\d{2}\.\*\*\*\.\*\*\*\/\*\*\*\*-\d{2}$/);
    await expect(detalhe).toContainText('CNPJ confere');
    await print(page, '43-supervisora-conferir-guia-importada');
    await detalhe.getByTestId('conferir-uma').click();
    await expect(page.getByRole('dialog')).toContainText('o cliente é avisado');
    await page.getByTestId('confirmar-publicacao').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Nenhuma guia aguardando conferência')).toBeVisible();

    await page.goto(`/interno/rotinas/${identificada.id}`);
    await expect(entrega).toContainText('Disponível ao cliente');
    await expect(entrega).toContainText('Conferida por Sílvia Supervisora');
    await print(page, '44-supervisora-guia-conferida-e-publicada');
  });

  test('Supervisora: na conferência de documentos, vê o arquivo, vincula o sem padrão e descarta o incompatível', async ({ page }) => {
    await entrar(page, 'supervisor@gcf.local');
    await page.goto('/interno/conferencia?aba=documentos&origem=DOCUMENTO');
    const itemIncompativel = page.getByRole('row').filter({ hasText: `SN_DAS_${incompativel.empresa.cnpj}_2026-11.pdf` });
    await expect(itemIncompativel).toContainText('Incompatível');
    const itemSemPadrao = page.getByRole('row').filter({ hasText: 'guia recebida por email.pdf' });
    await expect(itemSemPadrao).toContainText(`Empresa (pelo conteúdo do PDF): ${semPadrao.empresa.razaoSocial}`);
    await expect(itemSemPadrao).toContainText('Lido do PDF: CNPJ');
    // O arquivo guardado pode ser aberto pela equipe
    const href = await itemSemPadrao.getByRole('link', { name: 'Ver arquivo' }).getAttribute('href');
    const arquivo = await page.request.get(href!);
    expect(arquivo.headers()['content-type']).toContain('application/pdf');
    await print(page, '46-supervisora-conferencia-documentos');

    await itemSemPadrao.getByRole('button', { name: 'Vincular' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText(semPadrao.empresa.razaoSocial);
    // D507: os tipos seguem a rotina escolhida, e a guia dela já vem marcada
    await expect(modal.getByLabel('Tipo do documento')).toBeDisabled();
    await modal.getByLabel('Rotina').selectOption({ label: 'Simples Nacional / DAS · 11/2026' });
    await expect(modal.getByLabel('Tipo do documento').locator('option:checked')).toHaveText('Guia DAS');
    await modal.getByLabel('Título da entrega (opcional)').fill('DAS 11/2026 (recebido por e-mail)');
    await print(page, '47-supervisora-vincular-documento');
    await modal.getByRole('button', { name: 'Vincular' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(itemSemPadrao).toHaveCount(0);

    await itemIncompativel.getByRole('button', { name: 'Descartar' }).click();
    await page.getByRole('dialog').getByLabel('Motivo do descarte').fill('Guia de outubro salva na pasta de novembro; a de novembro será gerada de novo');
    await page.getByRole('dialog').getByRole('button', { name: 'Descartar' }).click();
    await expect(itemIncompativel).toHaveCount(0);

    await page.getByRole('tab', { name: 'Resolvidos' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'guia recebida por email.pdf' })).toContainText('criada como aguardando conferência');
    await print(page, '48-supervisora-conferencia-documentos-resolvidos');
  });

  test('admin: o painel filtra "documento não localizado"', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/painel'); // D515: estes filtros ficam no Painel da gestora e do administrador
    await abrirFiltros(page); // D266: o painel de filtros começa escondido
    await expect(page.getByRole('checkbox', { name: /Documento não localizado \(\d+\)/ })).toBeVisible(); // painel carregado
    await page.getByRole('checkbox', { name: /Documento não localizado/ }).click();
    await expect(page.getByRole('checkbox', { name: /Documento não localizado/ })).toBeChecked();
    await expect(page.getByRole('row').filter({ hasText: incompativel.empresa.razaoSocial }).first()).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: identificada.empresa.razaoSocial })).toHaveCount(0);
    await print(page, '49-fiscal1-painel-documento-nao-localizado');
    await page.getByRole('checkbox', { name: /Documento não localizado/ }).click();
    await expect(page.getByRole('checkbox', { name: /Documento não localizado/ })).not.toBeChecked();
  });

  test('admin: padrões de nome editáveis; o lote de demonstração aparece no histórico', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/configuracoes');
    await page.getByRole('link', { name: 'Padrões de nome de documentos' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'SN_DAS_' }).first()).toContainText('Guia DAS'); // D509
    await page.getByRole('button', { name: 'Novo padrão' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Prefixo').fill('sn_defis');
    await modal.getByLabel('Rotina').selectOption({ label: 'Simples Nacional / DAS' });
    await modal.getByLabel('Tipo de documento').selectOption({ label: 'Extrato' });
    await modal.getByLabel('Título da entrega').fill('DEFIS {competencia}');
    await modal.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'SN_DEFIS_' })).toContainText('DEFIS {competencia}');
    await print(page, '51-admin-padroes-de-nome');

    await page.goto('/interno/importar?aba=documentos');
    await abrirVerMais(page, 'lotes'); // D304: "Lotes recentes" recolhido
    await expect(page.getByRole('row').filter({ hasText: 'Fiscal (demonstração)' })).toContainText('Bruno Fiscal');
    await print(page, '52-admin-lotes-recentes');
  });
});
