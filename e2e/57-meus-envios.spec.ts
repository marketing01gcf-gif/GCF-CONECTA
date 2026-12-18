import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';
import { CLIENTE, EQUIPE, aceitar, central, empresaDaSessao, enviarAvulso, enviosDe, pdfSintetico, pedirComplemento } from './apoioEnvios';

/**
 * Cliente — "Meus envios" por situação (D344): três grupos, sempre nesta ordem — "Precisa de atenção" (só quando há algum,
 * com o motivo e "Enviar novamente"), "Em análise" e "Aceitos" (com a data do aceite) —, a quantidade no título de cada
 * um, um cartão por envio (versões anteriores recolhidas), o filtro de competência com "Todas", os mesmos nomes das
 * situações no Início, em Documentos e na rotina, as regras de quem envia, o isolamento entre empresas e o celular.
 * Dados SINTÉTICOS (apoioEnvios.ts). Prints 416 a 421 (e2e/prints/); os antes e depois saem do roteiro 56.
 */
test.describe.configure({ mode: 'serial' });

type Grupo = 'atencao' | 'analise' | 'aceitos';
/** Data como a tela mostra (o arquivo leva a data do banco, que usa o relógio real; o aceite, a do dia dos testes). */
const dataDaTela = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Fortaleza' }).format(new Date(iso));
const grupo = (page: Page, chave: Grupo) => page.getByTestId(`grupo-envios-${chave}`);
const cartao = (page: Page, titulo: string) => page.getByTestId('meu-envio').filter({ has: page.getByRole('heading', { name: titulo, exact: true }) });

/** Envia pela tela um arquivo no cartão (a área de envio já aberta) e confirma a empresa. */
async function enviarNoCartao(page: Page, titulo: string, nome: string) {
  await cartao(page, titulo).getByTestId('area-reenvio').locator('input[type="file"]').setInputFiles({ name: nome, mimeType: 'application/pdf', buffer: pdfSintetico(nome) });
  await page.getByRole('dialog', { name: 'Confirmar envio' }).getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(page.getByText(`"${nome}" enviado. A equipe fiscal vai analisar.`)).toBeVisible();
}

/** Os grupos da tela conferem com a API: quantidade no título, cartões, a ordem e "Precisa de atenção" só quando há algum. */
async function conferirGrupos(page: Page, empresaId: string, competencia?: string) {
  const envios = enviosDe(await central(page.request, empresaId, competencia));
  const n: Record<Grupo, number> = {
    atencao: envios.filter((s) => s.status === 'COMPLEMENTO_SOLICITADO').length,
    analise: envios.filter((s) => s.status === 'EM_ANALISE').length,
    aceitos: envios.filter((s) => s.status === 'ACEITO').length,
  };
  await expect(page.getByTestId('aba-central-envios')).toHaveText(`Meus envios (${envios.length})`);
  await expect(grupo(page, 'analise').getByRole('heading', { level: 3 })).toHaveText(`Em análise (${n.analise})`);
  await expect(grupo(page, 'aceitos').getByRole('heading', { level: 3 })).toHaveText(`Aceitos (${n.aceitos})`);
  if (n.atencao > 0) await expect(grupo(page, 'atencao').getByRole('heading', { level: 3 })).toHaveText(`Precisa de atenção (${n.atencao})`);
  else await expect(grupo(page, 'atencao')).toHaveCount(0);
  for (const chave of ['atencao', 'analise', 'aceitos'] as const) await expect(grupo(page, chave).getByTestId('meu-envio')).toHaveCount(n[chave]);
  const ordem = await page.locator('[data-testid^="grupo-envios-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  expect(ordem).toEqual([...(n.atencao > 0 ? ['grupo-envios-atencao'] : []), 'grupo-envios-analise', 'grupo-envios-aceitos']);
  return n;
}

test.describe('Cliente — Meus envios por situação', () => {
  test('um envio vai de "Em análise" para "Aceitos" e, com complemento pedido, para "Precisa de atenção"; "Enviar novamente" o leva de volta à análise', async ({ page }) => {
    test.setTimeout(180_000);
    await entrar(page, CLIENTE);
    const alfa = await empresaDaSessao(page.request, 'Empresa Alfa');
    const equipe = await apiComo(EQUIPE);
    const titulo = 'Balancete de novembro (roteiro 57)';

    // O cliente envia pela tela: "Enviar outro documento", na aba "Meus envios"
    await page.goto(`/empresas/${alfa.id}/documentos?aba=envios`);
    await page.getByRole('button', { name: 'Enviar outro documento' }).click();
    const modal = page.getByRole('dialog', { name: 'Enviar outro documento' });
    await modal.getByLabel('Do que se trata?').fill(titulo);
    await modal.locator('input[type="file"]').setInputFiles({ name: 'balancete-novembro.pdf', mimeType: 'application/pdf', buffer: pdfSintetico('balancete') });
    await modal.getByRole('button', { name: 'Enviar', exact: true }).click();
    await page.getByRole('dialog', { name: 'Confirmar envio' }).getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByText('Documento enviado. A equipe fiscal vai analisar.')).toBeVisible();

    // Em análise: o cartão com o nome, a rotina e a competência, a data do envio e o arquivo para abrir ou baixar
    await expect(grupo(page, 'analise').getByRole('heading', { name: titulo })).toBeVisible();
    const emAnalise = cartao(page, titulo);
    await expect(emAnalise.getByTestId('situacao-envio')).toHaveText('Em análise');
    await expect(emAnalise.getByTestId('rotina-do-envio')).toHaveText(/^.+ · \d{2}\/\d{4}$/);
    const enviado = (await central(page.request, alfa.id)).solicitacoes.find((s) => s.titulo === titulo)!;
    await expect(emAnalise.getByTestId('data-do-envio')).toHaveText(dataDaTela(enviado.arquivos[0].criadoEm));
    await expect(emAnalise.getByTestId('arquivo-do-envio')).toHaveCount(1);
    await expect(emAnalise.getByTestId('arquivo-do-envio')).toContainText('balancete-novembro.pdf');
    await expect(emAnalise.getByRole('link', { name: 'Ver' })).toHaveAttribute('href', /\/arquivos\/.+\?inline=1$/);
    await expect(emAnalise.getByRole('link', { name: 'Baixar' })).toHaveAttribute('download', '');
    await expect(emAnalise.getByTestId('data-do-aceite')).toHaveCount(0);
    await conferirGrupos(page, alfa.id);

    // A equipe aceita: "Aceitos", com a data do aceite e sem nada para enviar
    const envio = (await central(page.request, alfa.id)).solicitacoes.find((s) => s.titulo === titulo)!;
    await aceitar(equipe, envio.id);
    await page.reload();
    await expect(grupo(page, 'aceitos').getByRole('heading', { name: titulo })).toBeVisible();
    const aceito = cartao(page, titulo);
    await expect(aceito.getByTestId('situacao-envio')).toHaveText('Aceito');
    const depoisDoAceite = (await central(page.request, alfa.id)).solicitacoes.find((s) => s.titulo === titulo)!;
    await expect(aceito.getByTestId('data-do-aceite')).toHaveText(dataDaTela(depoisDoAceite.aceitoEm!));
    await expect(aceito.getByRole('button')).toHaveCount(0);
    await conferirGrupos(page, alfa.id);

    // A equipe pede complemento: "Precisa de atenção" (o primeiro grupo), com o motivo e "Enviar novamente"
    const motivo = 'Faltou a última página do balancete. Envie o arquivo completo.';
    await pedirComplemento(equipe, envio.id, motivo);
    await page.reload();
    await expect(grupo(page, 'atencao').getByRole('heading', { name: titulo })).toBeVisible();
    const atencao = cartao(page, titulo);
    await expect(atencao.getByTestId('situacao-envio')).toHaveText('Complemento pedido');
    await expect(atencao.getByTestId('motivo-complemento')).toHaveText(motivo);
    await expect(atencao.getByTestId('data-do-aceite')).toHaveCount(0);
    await expect(atencao.getByTestId('enviar-novamente')).toBeVisible();
    await conferirGrupos(page, alfa.id);
    await print(page, '416-cliente-meus-envios-tres-grupos');

    // "Enviar novamente" abre a área de envio no próprio cartão; o arquivo novo leva o envio de volta à análise
    await atencao.getByTestId('enviar-novamente').click();
    await expect(atencao.getByTestId('area-reenvio')).toBeVisible();
    await print(page, '417-cliente-meus-envios-enviar-novamente');
    await enviarNoCartao(page, titulo, 'balancete-novembro-completo.pdf');
    await expect(grupo(page, 'analise').getByRole('heading', { name: titulo })).toBeVisible();
    await expect(grupo(page, 'atencao').getByRole('heading', { name: titulo })).toHaveCount(0);
    const devolta = cartao(page, titulo);
    await expect(devolta.getByTestId('situacao-envio')).toHaveText('Em análise');
    await expect(devolta.getByTestId('arquivo-do-envio')).toHaveCount(2);

    // Substituir um arquivo: a versão nova fica à vista e a antiga vai para "Versões anteriores"
    await devolta.getByTestId('arquivo-do-envio').filter({ hasText: 'balancete-novembro.pdf' }).getByRole('button', { name: 'Substituir' }).click();
    await enviarNoCartao(page, titulo, 'balancete-novembro-v2.pdf');
    await expect(devolta.getByTestId('versoes-anteriores')).toContainText('Versões anteriores (1)');
    await expect(devolta.getByTestId('arquivo-do-envio')).toHaveCount(2);
    await expect(devolta.getByTestId('arquivo-do-envio').filter({ hasText: 'balancete-novembro-v2.pdf' })).toHaveCount(1);
    await expect(devolta.getByTestId('versao-anterior')).toBeHidden();
    await devolta.getByTestId('versoes-anteriores').locator('summary').click();
    await expect(devolta.getByTestId('versao-anterior')).toContainText('balancete-novembro.pdf');
    await devolta.scrollIntoViewIfNeeded();
    await print(page, '418-cliente-meus-envios-versoes-anteriores');
    await conferirGrupos(page, alfa.id);
    await equipe.dispose();
  });

  test('competência: abre na atual; "Todas" junta as competências e só existe em "Meus envios"', async ({ page }) => {
    test.setTimeout(120_000);
    await entrar(page, CLIENTE);
    const alfa = await empresaDaSessao(page.request, 'Empresa Alfa');
    const padrao = await central(page.request, alfa.id);
    const atual = padrao.competencia!;

    await page.goto(`/empresas/${alfa.id}/documentos?aba=envios`);
    const seletor = page.getByLabel('Competência');
    await expect(seletor).toHaveValue(atual.chave);
    await expect(seletor.locator('option').first()).toHaveText('Todas');
    await expect(page.getByTestId('resumo-meus-envios')).toContainText(`Competência ${atual.rotulo}`);
    await conferirGrupos(page, alfa.id);

    // "Todas": os envios de todas as competências, cada cartão com a sua
    let total = 0;
    const comEnvios = new Set<string>();
    let semAtencao: string | null = null;
    for (const c of padrao.competencias) {
      const envios = enviosDe(await central(page.request, alfa.id, c.chave));
      total += envios.length;
      if (envios.length > 0) comEnvios.add(c.rotulo);
      if (envios.length > 0 && !envios.some((s) => s.status === 'COMPLEMENTO_SOLICITADO')) semAtencao ??= c.chave;
    }
    await seletor.selectOption('todas');
    await expect(page).toHaveURL(/competencia=todas/);
    await expect(page.getByTestId('resumo-meus-envios')).toContainText('Todas as competências');
    await expect(page.getByTestId('meu-envio')).toHaveCount(total);
    await expect(page.getByTestId('aba-central-envios')).toHaveText(`Meus envios (${total})`);
    const competenciasNosCartoes = (await page.getByTestId('rotina-do-envio').allInnerTexts()).map((t) => t.split(' · ').pop()!.trim());
    expect(new Set(competenciasNosCartoes)).toEqual(comEnvios);
    await print(page, '419-cliente-meus-envios-todas');

    // Pedidos: sem "Todas", na competência atual; de volta a "Meus envios", "Todas" continua
    await page.getByTestId('aba-central-pedidos').click();
    await expect(page.getByTestId('secao-pedidos-escritorio')).toBeVisible();
    await expect(seletor.locator(`option[value="todas"]`)).toHaveCount(0);
    await expect(seletor).toHaveValue(atual.chave);
    await page.getByTestId('aba-central-envios').click();
    await expect(seletor).toHaveValue('todas');
    await expect(page.getByTestId('meu-envio')).toHaveCount(total);

    // Uma competência sem complemento pedido: "Precisa de atenção" não aparece
    expect(semAtencao, 'alguma competência com envios e sem complemento pedido').not.toBeNull();
    await seletor.selectOption(semAtencao!);
    await expect(page).toHaveURL(new RegExp(`competencia=${semAtencao}`));
    await expect(grupo(page, 'atencao')).toHaveCount(0);
    await conferirGrupos(page, alfa.id, semAtencao!);
  });

  test('as situações têm os mesmos nomes no Início, em Documentos e na rotina: Em análise, Aceito e Complemento pedido', async ({ page }) => {
    test.setTimeout(120_000);
    await entrar(page, CLIENTE);
    const alfa = await empresaDaSessao(page.request, 'Empresa Alfa');
    const equipe = await apiComo(EQUIPE);
    const complemento = await enviarAvulso(page.request, alfa.id, 'Recibo de aluguel (roteiro 57)');
    await pedirComplemento(equipe, complemento.id, 'O recibo está sem a assinatura. Envie o recibo assinado.');
    const aceito = await enviarAvulso(page.request, alfa.id, 'Contrato de prestação de serviço (roteiro 57)');
    await aceitar(equipe, aceito.id);
    await equipe.dispose();
    const NOMES_ANTIGOS = /Recebido|Recusado|Complemento solicitado|complemento\(s\) solicitado/;

    // Início: "Pendências e solicitações"
    await page.goto(`/empresas/${alfa.id}`);
    const pendencias = page.getByTestId('pendencias-solicitacoes');
    await expect(pendencias).toContainText('complemento(s) pedido(s)');
    await expect(pendencias.getByTestId('envio-avulso').filter({ hasText: 'Recibo de aluguel (roteiro 57)' })).toContainText('Complemento pedido');
    await expect(pendencias.getByTestId('envio-avulso').filter({ hasText: 'Contrato de prestação de serviço (roteiro 57)' })).toContainText('Aceito');
    expect(await pendencias.innerText()).not.toMatch(NOMES_ANTIGOS);

    // Documentos: Pedidos e Meus envios
    await page.goto(`/empresas/${alfa.id}/documentos?aba=pedidos`);
    await expect(page.getByTestId('pedido-escritorio').filter({ hasText: 'Recibo de aluguel (roteiro 57)' })).toContainText('Complemento pedido');
    expect(await page.getByTestId('secao-pedidos-escritorio').innerText()).not.toMatch(NOMES_ANTIGOS);
    await page.getByTestId('aba-central-envios').click();
    await expect(cartao(page, 'Recibo de aluguel (roteiro 57)').getByTestId('situacao-envio')).toHaveText('Complemento pedido');
    await expect(cartao(page, 'Contrato de prestação de serviço (roteiro 57)').getByTestId('situacao-envio')).toHaveText('Aceito');
    for (const s of await page.getByTestId('situacao-envio').allInnerTexts()) expect(['Em análise', 'Aceito', 'Complemento pedido']).toContain(s.trim());
    expect(await page.getByTestId('secao-meus-envios').innerText()).not.toMatch(NOMES_ANTIGOS);

    // Rotina: "Documentos solicitados"
    await page.goto(`/empresas/${alfa.id}/rotinas/${complemento.rotina.id}`);
    // O cartão mais de dentro com o título (a página tem seções em volta dele)
    const documentos = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Documentos solicitados' }) }).last();
    await expect(documentos.locator('li').filter({ hasText: 'Recibo de aluguel (roteiro 57)' })).toContainText('Complemento pedido');
    await expect(documentos.locator('li').filter({ hasText: 'Contrato de prestação de serviço (roteiro 57)' })).toContainText('Aceito');
    expect(await documentos.innerText()).not.toMatch(NOMES_ANTIGOS);
    await print(page, '421-cliente-rotina-mesmos-nomes');
  });

  test('continua igual: Financeiro não vê nem envia; empresa sem pedidos pelo portal mostra os envios, sem "Enviar documento"', async ({ page }) => {
    // Financeiro: sem documento.visualizar — só as guias, sem a aba "Meus envios"
    await entrar(page, 'financeiro@alfa.local');
    const alfa = await empresaDaSessao(page.request, 'Empresa Alfa');
    await page.goto(`/empresas/${alfa.id}/documentos?aba=envios&competencia=todas`);
    await expect(page.getByTestId('central-so-disponibilizados')).toBeVisible();
    await expect(page.getByTestId('aba-central-envios')).toHaveCount(0);
    await expect(page.getByTestId('secao-meus-envios')).toHaveCount(0);
    await expect(page.getByLabel('Competência').locator('option[value="todas"]')).toHaveCount(0);
    expect((await page.request.get(`/api/cliente/empresas/${alfa.id}/documentos`)).status()).toBe(403);
    await page.context().clearCookies();

    // D263 — Construtora Lençóis (pedidos pelo portal desligados): a aba lista os envios, sem o "Enviar documento" do topo
    await entrar(page, 'cliente4@cliente.local');
    const lencois = await empresaDaSessao(page.request, 'Construtora Lençóis');
    await page.goto(`/empresas/${lencois.id}/documentos?aba=envios`);
    await expect(page.getByTestId('secao-meus-envios')).toBeVisible();
    await expect(page.getByTestId('botao-enviar-documento')).toHaveCount(0);
    await conferirGrupos(page, lencois.id);
  });

  test('isolamento: o cliente vê só os envios da empresa dele, também em "Todas"', async ({ page }) => {
    test.setTimeout(120_000);
    const beta = await apiComo('responsavel@beta.local');
    const empresaBeta = await empresaDaSessao(beta, 'Empresa Beta');
    const tituloBeta = 'Envio da Beta (roteiro 57)';
    await enviarAvulso(beta, empresaBeta.id, tituloBeta);
    const competenciasBeta = (await central(beta, empresaBeta.id)).competencias;
    expect(enviosDe(await central(beta, empresaBeta.id)).some((s) => s.titulo === tituloBeta)).toBe(true);
    await beta.dispose();

    await entrar(page, CLIENTE);
    const alfa = await empresaDaSessao(page.request, 'Empresa Alfa');
    // A API da Beta responde 404 em todas as competências (não revela que existe)
    expect((await page.request.get(`/api/cliente/empresas/${empresaBeta.id}/documentos`)).status()).toBe(404);
    for (const c of competenciasBeta) expect((await page.request.get(`/api/cliente/empresas/${empresaBeta.id}/documentos?competencia=${c.chave}`)).status()).toBe(404);

    // Pela tela, o endereço da Beta não mostra envio nenhum
    await page.goto(`/empresas/${empresaBeta.id}/documentos?aba=envios&competencia=todas`);
    await expect(page.getByText(/Seu acesso não inclui|Empresa não encontrada/).first()).toBeVisible();
    await expect(page.getByTestId('meu-envio')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(tituloBeta);

    // Na Alfa, com "Todas": exatamente os envios da Alfa
    let total = 0;
    for (const c of (await central(page.request, alfa.id)).competencias) total += enviosDe(await central(page.request, alfa.id, c.chave)).length;
    await page.goto(`/empresas/${alfa.id}/documentos?aba=envios&competencia=todas`);
    await expect(page.getByTestId('resumo-meus-envios')).toContainText('Todas as competências');
    await expect(page.getByTestId('meu-envio')).toHaveCount(total);
    await expect(page.locator('main')).not.toContainText(tituloBeta);
  });

  for (const largura of [360, 390])
    test(`${largura} px: cartões empilhados, sem rolagem lateral e toques de 44 px`, async ({ browser }) => {
      test.setTimeout(120_000);
      const contexto = await browser.newContext({ viewport: { width: largura, height: 844 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', locale: 'pt-BR', timezoneId: 'America/Fortaleza', reducedMotion: 'reduce' });
      const page = await contexto.newPage();
      await entrar(page, CLIENTE);
      const alfa = await empresaDaSessao(page.request, 'Empresa Alfa');
      const medir = async (onde: string) => {
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        expect(await page.evaluate(MEDIR), onde).toEqual({ rolagemDaPagina: 0, alvosPequenos: [], cartoesForaDaLargura: [] });
      };

      for (const endereco of ['?aba=envios', '?aba=envios&competencia=todas']) {
        await page.goto(`/empresas/${alfa.id}/documentos${endereco}`);
        await expect(page.getByTestId('meu-envio').first()).toBeVisible();
        // Abre as versões anteriores e a área de envio de um cartão, para medir também o que fica recolhido
        await page.evaluate(`document.querySelectorAll('[data-testid="versoes-anteriores"]').forEach((d) => { d.open = true })`);
        await medir(`Meus envios ${endereco}`);
      }
      // O cartão pelo título: depois do toque, o "Enviar novamente" dá lugar à área de envio
      const titulo = await page.getByTestId('meu-envio').filter({ has: page.getByTestId('enviar-novamente') }).first().getByRole('heading', { level: 4 }).innerText();
      const comEnvio = cartao(page, titulo);
      await comEnvio.getByTestId('enviar-novamente').click();
      await expect(comEnvio.getByTestId('area-reenvio')).toBeVisible();
      await medir('Enviar novamente aberto');
      if (largura === 390) {
        await page.goto(`/empresas/${alfa.id}/documentos?aba=envios`);
        await expect(page.getByTestId('meu-envio').first()).toBeVisible();
        await print(page, '420-cliente-meus-envios-celular-390');
      }
      await contexto.close();
    });
});

/**
 * Medidas no celular, dentro do conteúdo da página: rolagem lateral, alvos de toque menores que 44 px e cartão que não
 * ocupa a largura da lista (lado a lado em vez de empilhado).
 */
const MEDIR = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const nome = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('data-testid') || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 40);
  const doc = document.documentElement;
  const alvosPequenos = [];
  for (const el of document.querySelectorAll('main button, main a[href], main select, main summary, main [role=tab]')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 43.5 || (!el.matches('select') && r.width < 43.5)) alvosPequenos.push(nome(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  const cartoesForaDaLargura = [];
  for (const c of document.querySelectorAll('[data-testid="meu-envio"]')) {
    if (!vis(c)) continue;
    const lista = c.parentElement.getBoundingClientRect();
    if (Math.abs(c.getBoundingClientRect().width - lista.width) > 1) cartoesForaDaLargura.push(nome(c));
  }
  return { rolagemDaPagina: doc.scrollWidth - doc.clientWidth, alvosPequenos: [...new Set(alvosPequenos)], cartoesForaDaLargura };
})()`;
