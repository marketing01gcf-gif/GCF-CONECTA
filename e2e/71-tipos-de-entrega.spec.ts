import { expect, test, type Locator, type Page } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { apiComo, entrar, print, URL_E2E } from './apoio';
import { MEDIR } from './apoioCelular';
import { ADMIN, ANA, GESTORA, SUPERVISORA, abrirAnexar, api, conferirSemAcesso, esperarTela } from './apoioPerfis';

/**
 * Documentos que a equipe envia, por tributação (D506 a D509): o cadastro "Tipos de entrega" (Administrador e Supervisor), a
 * lista oferecida ao publicar e o nome que o cliente lê. Dados SINTÉTICOS do seed e PDFs criados aqui. Prints 476 a 482.
 */
interface Linha {
  id: string;
  status: string;
  competencia: string;
  empresa: { id: string; razaoSocial: string; regime: string };
  rotina: { nome: string; codigo: string };
}

const GERAIS = ['Guia', 'Outro documento'];
const ISS_E_DIFAL = ['Guia ISS (DAM)', 'Guia DIFAL (DARE)']; // D553
const LUCRO = ['Guia ICMS', 'Guia PIS', 'Guia COFINS', 'Guia IRPJ', 'Guia CSLL', ...ISS_E_DIFAL, ...GERAIS];
const PARCELAMENTOS = ['SEFAZ', 'PGFN', 'Simplificado', 'Simples Nacional', 'ISS', 'RELP'].map((x) => `Parcelamento ${x}`).concat('Extrato do parcelamento', 'Termo do parcelamento');
const SEM_ESCOLHA = '— Escolha o tipo —';

test.describe.serial('Documentos que a equipe envia, por tributação', () => {
  const rotinas: Record<'das' | 'dasJaEntregue' | 'icms' | 'iss' | 'pgfn' | 'receita', Linha> = {} as never;

  test.beforeAll(async () => {
    const ana = await apiComo(ANA);
    const { itens } = (await (await ana.get('/api/interno/painel?competencia=todas&porPagina=100')).json()) as { itens: Linha[] };
    const achar = (empresa: string, codigo: string, competencia = '11/2026') => itens.find((l) => l.empresa.razaoSocial.startsWith(empresa) && l.rotina.codigo === codigo && l.competencia === competencia)!;
    rotinas.das = achar('Empresa Alfa', 'SIMPLES_DAS');
    rotinas.dasJaEntregue = achar('Empresa Alfa', 'SIMPLES_DAS', '10/2026');
    rotinas.icms = achar('Clínica Bem Viver', 'ICMS');
    rotinas.iss = achar('Clínica Bem Viver', 'ISS');
    rotinas.pgfn = achar('Empresa Alfa', 'PARCELAMENTO');
    rotinas.receita = achar('Padaria Pão da Ilha', 'PARCELAMENTO');
    for (const [nome, r] of Object.entries(rotinas)) expect(r, `rotina ${nome} do seed`).toBeTruthy();
    await ana.dispose();
  });

  const tipo = (janela: Locator) => janela.getByLabel('Tipo', { exact: true });
  const opcoes = async (janela: Locator) => (await tipo(janela).locator('option').allInnerTexts()).map((t) => t.trim());
  const abrirPublicar = async (page: Page, r: Linha) => {
    const janela = await abrirAnexar(page, r.id);
    // O arquivo não diz que documento é: vale a sugestão pela rotina, e "Alterar" abre os campos (D521)
    await janela.locator('input[type=file]').setInputFiles({ name: 'documento.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Documento sintético', ['Roteiro 71']) });
    await janela.getByRole('button', { name: 'Alterar' }).click();
    await expect(tipo(janela)).toBeEnabled(); // a lista carregou
    return janela;
  };

  test('Administrador: a lista por tributação, um tipo novo e o nome repetido recusado', async ({ page }) => {
    await entrar(page, ADMIN);
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Tipos de entrega' }).click();
    await esperarTela(page);
    const linhas = page.getByTestId('tipo-entrega');
    // D560 — o cadastro tem 24 tipos; a "DAS-MEI", que é só do MEI, fica guardada e fora da tela
    await expect(linhas).toHaveCount(23);
    await expect(linhas.filter({ hasText: 'DAS-MEI' })).toHaveCount(0);
    await print(page, '476-tipos-de-entrega');
    const filtro = page.getByLabel('Tributação', { exact: true });
    await expect(filtro.locator('option')).toHaveText(['Todas', 'Simples Nacional', 'Lucro Presumido', 'Lucro Real', 'Parcelamento']);
    await filtro.selectOption('PARCELAMENTO');
    await expect(linhas).toHaveCount(PARCELAMENTOS.length);
    await filtro.selectOption('LUCRO_PRESUMIDO');
    const noCadastro = LUCRO.length + 2; // o cadastro mostra também a "Guia CBS" e a "Guia IBS", que só valem de 01/2027 em diante (roteiro 92)
    await expect(linhas).toHaveCount(noCadastro);

    await page.getByTestId('novo-tipo-entrega').click();
    const janela = page.getByRole('dialog', { name: 'Novo tipo de entrega' });
    await expect(janela.getByLabel('Lucro Presumido')).toBeChecked(); // vem do filtro da tela
    await expect(janela.getByRole('checkbox', { name: 'MEI', exact: true })).toHaveCount(0); // D560
    await janela.getByLabel('Nome').fill('guia icms');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(janela.getByRole('alert')).toContainText('Já existe um tipo de entrega com este nome.');
    await janela.getByLabel('Nome').fill('Guia INSS');
    await print(page, '477-tipo-de-entrega-novo');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(janela).toBeHidden();
    await expect(linhas.filter({ hasText: 'Guia INSS' })).toContainText('Lucro Presumido');
    await expect(linhas).toHaveCount(noCadastro + 1);
  });

  test('inativar um tipo; o Supervisor (D533), o Fiscal e a Gestora não têm a tela, e a API recusa', async ({ page, browser }) => {
    await entrar(page, ADMIN);
    await page.getByTestId('menu-lateral').getByRole('link', { name: 'Tipos de entrega' }).click();
    await esperarTela(page);
    const linha = page.getByTestId('tipo-entrega').filter({ hasText: 'Guia INSS' });
    await linha.getByRole('button', { name: 'Editar Guia INSS' }).click();
    const janela = page.getByRole('dialog', { name: 'Editar tipo de entrega' });
    await janela.getByLabel(/^Ativo/).uncheck();
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(linha).toContainText('Inativo');

    const { id } = ((await (await page.request.get('/api/interno/tipos-entrega')).json()) as { id: string; nome: string }[]).find((t) => t.nome === 'Guia INSS')!;
    for (const [email, volta] of [[ANA, 'Ir para Minhas atividades'], [SUPERVISORA, 'Ir para a Gestão'], [GESTORA, 'Ir para a Gestão']]) {
      const outra = await (await browser.newContext()).newPage();
      await entrar(outra, email);
      await expect(outra.getByTestId('menu-principal')).toBeVisible();
      await expect(outra.getByTestId('menu-principal').getByRole('link', { name: 'Tipos de entrega' })).toHaveCount(0);
      await conferirSemAcesso(outra, ['/interno/tipos-entrega'], volta);
      expect(await api(outra, 'POST', '/api/interno/tipos-entrega', { nome: 'Guia indevida', natureza: 'GUIA', tributacoes: ['MEI'] }), email).toBe(403);
      expect(await api(outra, 'PATCH', `/api/interno/tipos-entrega/${id}`, { ativo: true }), email).toBe(403);
      await outra.context().close();
    }
  });

  test('D560: salvar "Guia" pela tela não tira o MEI que já estava gravado, e a "DAS-MEI" continua no cadastro', async ({ page }) => {
    await entrar(page, ADMIN);
    await page.goto('/interno/tipos-entrega');
    await esperarTela(page);
    type Tipo = { nome: string; tributacoes: string[] };
    const noCadastro = async (nome: string) => ((await (await page.request.get('/api/interno/tipos-entrega')).json()) as Tipo[]).find((t) => t.nome === nome);
    const todas = ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL', 'MEI'];
    expect((await noCadastro('Guia'))!.tributacoes).toEqual(todas);

    const linha = page.getByTestId('tipo-entrega').filter({ has: page.getByRole('button', { name: 'Editar Guia', exact: true }) });
    await expect(linha).toContainText('Todas as tributações');
    await linha.getByRole('button', { name: 'Editar Guia', exact: true }).click();
    const janela = page.getByRole('dialog', { name: 'Editar tipo de entrega' });
    for (const nome of ['Simples Nacional', 'Lucro Presumido', 'Lucro Real']) await expect(janela.getByRole('checkbox', { name: nome, exact: true })).toBeChecked();
    await expect(janela.getByRole('checkbox', { name: 'Parcelamento', exact: true })).not.toBeChecked();
    await expect(janela.getByRole('checkbox', { name: 'MEI', exact: true })).toHaveCount(0);
    // Desmarcar e marcar de novo uma tributação: o que a tela não mostra continua na lista que vai ser gravada
    await janela.getByRole('checkbox', { name: 'Lucro Real', exact: true }).uncheck();
    await janela.getByRole('checkbox', { name: 'Lucro Real', exact: true }).check();
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(janela).toBeHidden();
    await expect(linha).toContainText('Todas as tributações');
    expect((await noCadastro('Guia'))!.tributacoes).toEqual(todas);
    // Nada foi apagado: o tipo só do MEI continua no cadastro, para o dia em que houver empresa MEI
    expect((await noCadastro('DAS-MEI'))!.tributacoes).toEqual(['MEI']);
  });

  test('Fiscal: ao publicar, só os tipos da tributação, com o da rotina já escolhido', async ({ page }) => {
    test.setTimeout(90_000);
    await entrar(page, ANA);
    const casos = [
      { rotina: rotinas.das, escolhido: 'Guia DAS', lista: ['Guia DAS', 'Recibo', 'Comprovante de declaração', 'Extrato', ...ISS_E_DIFAL, ...GERAIS], imagem: '478-publicar-simples-nacional' },
      { rotina: rotinas.icms, escolhido: 'Guia ICMS', lista: LUCRO, imagem: '479-publicar-lucro-presumido' },
      { rotina: rotinas.iss, escolhido: 'Guia ISS (DAM)', lista: LUCRO },
      { rotina: rotinas.pgfn, escolhido: 'Parcelamento PGFN', lista: PARCELAMENTOS },
      { rotina: rotinas.receita, escolhido: SEM_ESCOLHA, lista: [SEM_ESCOLHA, ...PARCELAMENTOS] },
    ];
    for (const { rotina, escolhido, lista, imagem } of casos) {
      const janela = await abrirPublicar(page, rotina);
      expect(await opcoes(janela), rotina.rotina.nome).toEqual(lista); // "Guia INSS", inativado, não aparece
      await expect(tipo(janela).locator('option:checked'), rotina.rotina.nome).toHaveText(escolhido);
      if (imagem) await print(page, imagem);
    }
    // Parcelamento sem pista de qual é: com o arquivo anexado, ainda falta escolher o tipo
    const janela = page.getByRole('dialog', { name: 'Anexar documento' });
    const enviar = janela.getByRole('button', { name: /Publicar para o cliente|Guardar até a guia sair/ });
    await expect(enviar).toBeDisabled();
    await print(page, '480-publicar-parcelamento-escolher');
    await tipo(janela).selectOption({ label: 'Parcelamento Simplificado' });
    await expect(enviar).toBeEnabled();
  });

  test('o cliente lê o nome do tipo; a entrega antiga continua com o dela', async ({ page, browser }) => {
    const { id, empresa } = rotinas.dasJaEntregue;
    await entrar(page, ANA);
    const janela = await abrirPublicar(page, rotinas.dasJaEntregue);
    const vencimento = janela.getByLabel('Vencimento');
    // "Guia DAS" de 10/2026: a data da rotina já passou, então a tela pede a da guia (D527)
    await expect(vencimento).toHaveValue('');
    await expect(vencimento).toHaveAttribute('required', '');
    await tipo(janela).selectOption({ label: 'Extrato' });
    await expect(vencimento).not.toHaveAttribute('required'); // extrato não vence
    await expect(janela.getByText(/Substituir a guia anterior/)).toHaveCount(0); // só uma guia substitui outra
    await janela.getByLabel('Título').fill('Extrato do Simples (roteiro 71)');
    await janela.getByRole('button', { name: 'Publicar para o cliente' }).click();
    await expect(janela).toBeHidden();
    await expect(page.getByRole('listitem').filter({ hasText: 'Extrato do Simples (roteiro 71)' }).first()).toContainText('(Extrato)');

    const cliente = await (await browser.newContext()).newPage();
    await entrar(cliente, 'responsavel@alfa.local');
    await cliente.goto(`/empresas/${empresa.id}/rotinas/${id}`);
    const entregas = cliente.getByTestId('entrega-cliente');
    await expect(entregas.filter({ hasText: 'Extrato do Simples (roteiro 71)' })).toContainText('Extrato · publicado em');
    await expect(entregas.filter({ hasText: 'Extrato do Simples (roteiro 71)' })).not.toContainText('Vencimento');
    // Pelo nome, e não "a primeira": na rodada completa, outro roteiro publica um recibo nesta mesma rotina
    await expect(entregas.filter({ hasText: 'Simples Nacional / DAS 10/2026' }).first()).toContainText(/Guia · publicado em/);
    await print(cliente, '481-cliente-ve-o-tipo');
    // A lista de documentos do cliente usa o mesmo nome
    await cliente.goto(`/empresas/${empresa.id}/documentos?competencia=2026-10`);
    await cliente.getByTestId('guias-da-competencia').click(); // D524: "Enviados pela equipe"
    await expect(cliente.locator('main')).toContainText('Extrato · Simples Nacional / DAS 10/2026');
    await cliente.context().close();
  });

  for (const [quem, email, abrir] of [
    ['Administrador: cadastro e janela de edição', ADMIN, 'cadastro'],
    ['Fiscal: janela de anexar', ANA, 'anexar'],
  ] as const) {
    test(`celular, ${quem}: sem rolagem lateral, toques de 44 px e campos de 16 px`, async ({ browser }) => {
      test.setTimeout(120_000);
      const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, baseURL: URL_E2E, locale: 'pt-BR', timezoneId: 'America/Fortaleza', reducedMotion: 'reduce' });
      const page = await contexto.newPage();
      await page.addInitScript(`try { localStorage.setItem('gcf:tema', 'claro') } catch (e) {}`);
      await entrar(page, email);
      await page.goto(abrir === 'cadastro' ? '/interno/tipos-entrega' : `/interno/rotinas/${rotinas.das.id}?aba=documentos`);
      await expect(abrir === 'cadastro' ? page.getByRole('heading', { level: 1 }).first() : page.getByTestId('rotina-da-empresa').first()).toBeVisible();
      for (const largura of [360, 390, 414]) {
        await page.setViewportSize({ width: largura, height: 780 });
        const janela = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Cancelar', exact: true }) });
        const medidas = async (onde: string) => {
          await page.waitForLoadState('networkidle').catch(() => undefined);
          const m = (await page.evaluate(MEDIR)) as Record<string, unknown>;
          expect.soft({ rolagem: m.rolagemDaPagina, interna: m.rolagemInterna, alvos: m.alvosPequenos, campos: m.camposPequenos, tabelas: m.tabelasForaDosCartoes }, `${onde} a ${largura} px`).toEqual({ rolagem: 0, interna: [], alvos: [], campos: [], tabelas: 0 });
        };
        if (abrir === 'cadastro') {
          await medidas('lista');
          if (largura === 360) await print(page, '482-tipos-de-entrega-360');
          await page.getByTestId('tipo-entrega').first().getByRole('button', { name: /^Editar/ }).click();
        } else {
          await page.getByTestId('rotina-da-empresa').first().getByRole('button', { name: /^Anexar (outro )?documento$/ }).click();
        }
        await expect(janela).toBeVisible();
        await medidas('janela');
        await janela.getByRole('button', { name: 'Cancelar', exact: true }).click();
        await expect(janela).toBeHidden();
      }
      await contexto.close();
    });
  }
});
