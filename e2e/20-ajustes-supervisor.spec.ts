import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { entrar, print } from './apoio';

/** Print só da tela visível: no de página inteira, o que é fixo (barra inferior, folha) sai no meio da imagem. */
async function printTela(page: Page, nome: string) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`) });
}

/**
 * Ajustes pedidos pelo supervisor depois da apresentação (dados SINTÉTICOS do seed).
 *  1. Empresas: IE/IM em colunas e "Agrupar por grupo" (ligado por padrão).
 *  2/3. Painel agrupado por empresa, status principal e faixa de vencimento.
 *  4. Cliente: "Confirmar recebimento" só depois de abrir a guia; quem confirmou aparece para a equipe.
 *  5. Cliente: "Próximos prazos" e calendário só com o que a equipe pediu ou publicou.
 *  6. Tipos de documento cadastráveis; Central do cliente em três seções.
 *  7. Notificações não lidas ao entrar.
 *  8. Celular: barra de navegação embaixo.
 *  9. Tema claro, escuro e automático.
 */

/** Cabeçalho CSRF para chamadas de API feitas pelo navegador logado. */
async function csrf(page: Page) {
  return { 'x-csrf-token': ((await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken };
}

type LinhaApi = { id: string; status: string; entregas: number; empresa: { id: string; razaoSocial: string }; rotina: { codigo: string } };
const PDF_SINTETICO = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

test.describe.serial('Ajustes do supervisor', () => {
  test('Empresas: "Agrupar por grupo" ligado por padrão, com cabeçalho do grupo e "Sem grupo" no fim; busca continua valendo', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/empresas');
    await expect(page.getByTestId('agrupar-por-grupo')).toBeChecked();
    const cabecalhos = page.getByTestId('cabecalho-grupo');
    await expect(cabecalhos.first()).toBeVisible();
    // Grupos do seed: "Grupo Exemplo Participações" (4 empresas) e "Grupo Saúde Integrada" (2); as demais em "Sem grupo"
    await expect(cabecalhos.filter({ hasText: 'Grupo Exemplo Participações' })).toContainText('4 empresas');
    await expect(cabecalhos.filter({ hasText: 'Grupo Saúde Integrada' })).toContainText('2 empresas');
    await expect(cabecalhos.first()).toContainText('Grupo Exemplo Participações');
    await expect(cabecalhos.last()).toContainText('Sem grupo');
    // Com o agrupamento, a coluna "Grupo" sai (o cabeçalho já diz o grupo)
    await expect(page.getByRole('columnheader', { name: 'Grupo', exact: true })).toHaveCount(0);
    await print(page, '260-empresas-agrupadas');

    // Busca: só as empresas encontradas, com o total do grupo seguindo o filtro
    await page.getByPlaceholder('Razão social, fantasia ou CNPJ').fill('Clínica');
    await expect(cabecalhos).toHaveCount(1);
    await expect(cabecalhos.first()).toContainText('Grupo Saúde Integrada');
    await expect(cabecalhos.first()).toContainText('1 empresa');
    await page.getByPlaceholder('Razão social, fantasia ou CNPJ').fill('');

    // Desligar: volta a lista simples, com a coluna "Grupo"; a escolha fica salva no navegador
    await page.getByTestId('agrupar-por-grupo').uncheck();
    await expect(cabecalhos).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'Grupo', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('agrupar-por-grupo')).not.toBeChecked();
    await page.getByTestId('agrupar-por-grupo').check();
    await expect(cabecalhos.first()).toBeVisible();

    // Celular: cabeçalho do grupo e IE/IM embaixo da razão social, sem rolagem lateral
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(cabecalhos.first()).toBeVisible();
    await expect(page.getByTestId('inscricoes-empresa-celular').first()).toBeVisible();
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);
    await print(page, '260b-empresas-agrupadas-celular');
  });

  test('Painel agrupado por empresa: alerta resumido na empresa, um status por rotina (o resto em "Detalhes"); Fiscal sem a coluna Responsável', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11&minhaCarteira=false');
    await expect(page.getByTestId('agrupar-por-empresa')).toBeChecked();
    const empresas = page.getByTestId('linha-empresa');
    await expect(empresas.first()).toBeVisible();
    // Muitas empresas na página: começam fechadas, cada uma com o alerta resumido ("N rotinas · ...")
    await expect(page.getByTestId('linha-rotina')).toHaveCount(0);
    await expect(page.getByTestId('resumo-empresa').first()).toContainText(/\d+ rotinas? ·|\d+ rotinas?$/);
    await expect(page.getByRole('columnheader', { name: 'Responsável' })).toBeVisible();
    await print(page, '261-painel-agrupado-fechado');

    // Abrir uma empresa: as rotinas dela, cada uma com UM status
    const alfa = page.getByTestId('abrir-empresa').filter({ hasText: 'Empresa Alfa Comércio Ltda' });
    await alfa.click();
    await expect(alfa).toHaveAttribute('aria-expanded', 'true');
    const rotinas = page.getByTestId('linha-rotina');
    await expect(rotinas.first()).toBeVisible();
    const n = await rotinas.count();
    for (let i = 0; i < n; i++) await expect(rotinas.nth(i).getByTestId('status-principal')).toHaveCount(1);
    // O que saiu da linha continua nos detalhes
    await rotinas.first().getByRole('button', { name: /^Detalhes de/ }).click();
    await expect(page.getByTestId('detalhes-rotina')).toContainText('Status:');
    await expect(page.getByTestId('detalhes-rotina')).toContainText('Etapa:');
    await print(page, '262-painel-empresa-aberta-detalhes');
    await page.keyboard.press('Escape');

    // "Abrir todas" e lista simples (sem agrupar), também com um status só
    await page.getByTestId('abrir-todas-empresas').click();
    await expect(rotinas.nth(n)).toBeVisible();
    await page.getByTestId('agrupar-por-empresa').uncheck();
    await expect(empresas).toHaveCount(0);
    await expect(rotinas.first().getByTestId('status-principal')).toHaveCount(1);
    await page.getByTestId('agrupar-por-empresa').check();

    // Fiscal: sem a coluna "Responsável" (no agrupado e na lista simples)
    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11');
    await expect(page.getByTestId('linha-empresa').first()).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Responsável' })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'Empresa / rotina' })).toBeVisible();
    await print(page, '263-painel-fiscal-sem-responsavel');
  });

  test('Aviso de vencimento: "Atrasadas", "Vencem hoje" e "Vencem nos próximos 3 dias" filtram a lista (Fiscal na carteira, Gestora no escritório todo)', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    const faixa = page.getByTestId('faixa-vencimentos');
    await expect(faixa).toBeVisible();
    for (const k of ['ATRASADAS', 'HOJE', 'PROXIMOS_3']) await expect(faixa.getByTestId(`contador-${k}`)).toBeVisible();
    const valor = async (k: string) => Number(await faixa.getByTestId(`contador-${k}`).getByTestId('valor-contador').innerText());
    const daCarteira = { atrasadas: await valor('ATRASADAS'), hoje: await valor('HOJE'), proximos: await valor('PROXIMOS_3') };
    expect(daCarteira.atrasadas).toBeGreaterThan(0); // o seed tem rotinas atrasadas na carteira da Ana
    await print(page, '264-minha-carteira-faixa-vencimento');

    // Tocar em "Atrasadas": a lista mostra só as atrasadas (por empresa, todas com o status "Atrasada")
    await faixa.getByTestId('contador-ATRASADAS').click();
    await expect(faixa.getByTestId('contador-ATRASADAS')).toHaveAttribute('aria-pressed', 'true');
    await expect(faixa.getByTestId('titulo-lista-vencimentos')).toContainText(`Atrasadas (${daCarteira.atrasadas})`);
    // Até 3 empresas já vêm abertas; com mais, "Abrir todas"
    const abrirTodas = faixa.getByTestId('abrir-todas-empresas');
    if ((await abrirTodas.innerText()).includes('Abrir')) await abrirTodas.click();
    const status = faixa.getByTestId('linha-rotina').getByTestId('status-principal');
    await expect(status.first()).toBeVisible();
    expect(new Set(await status.allInnerTexts())).toEqual(new Set(['Atrasada']));
    await print(page, '265-minha-carteira-atrasadas');
    // Tocar de novo tira o filtro
    await faixa.getByTestId('contador-ATRASADAS').click();
    await expect(faixa.getByTestId('contador-ATRASADAS')).toHaveAttribute('aria-pressed', 'false');
    await expect(faixa.getByTestId('titulo-lista-vencimentos')).toContainText(`(${daCarteira.atrasadas + daCarteira.hoje + daCarteira.proximos})`);

    // Gestora: a mesma faixa na Gestão do escritório, olhando o escritório todo (nunca menos que a carteira da Ana)
    await page.context().clearCookies();
    await entrar(page, 'gestor@gcf.local');
    const faixaGestao = page.getByTestId('faixa-vencimentos');
    await expect(faixaGestao).toBeVisible();
    expect(Number(await faixaGestao.getByTestId('contador-ATRASADAS').getByTestId('valor-contador').innerText())).toBeGreaterThanOrEqual(daCarteira.atrasadas);
    await expect(page.getByRole('columnheader', { name: 'Responsável' }).first()).toBeVisible();
    await print(page, '266-gestao-faixa-vencimento');
  });
  test('Cliente: abrir a guia não confirma; o botão aparece depois de abrir; a equipe vê quem confirmou; guia de outra empresa → 404', async ({ page }) => {
    // Preparação pela API (Fiscal): uma guia nova no Parcelamento 11/2026 da Alfa (o seed já publicou outra nessa rotina)
    await entrar(page, 'fiscal1@gcf.local');
    const linhas = async (busca: string) =>
      ((await (await page.request.get(`/api/interno/painel?competencia=2026-11&minhaCarteira=false&porPagina=200&busca=${encodeURIComponent(busca)}`)).json()).itens as LinhaApi[]);
    const parcAlfa = (await linhas('Empresa Alfa')).find((l) => l.rotina.codigo === 'PARCELAMENTO');
    expect(parcAlfa, 'Parcelamento 11/2026 da Alfa no seed').toBeTruthy();
    const titulo = 'Guia complementar (teste e2e)';
    const vencimento = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
    const pub = await page.request.post(`/api/interno/rotinas/${parcAlfa!.id}/entregas`, {
      headers: await csrf(page),
      multipart: { arquivo: { name: 'guia-complementar.pdf', mimeType: 'application/pdf', buffer: PDF_SINTETICO }, tipo: 'GUIA', titulo, vencimento, valorCentavos: '4321' },
    });
    expect(pub.status(), await pub.text()).toBe(201);
    const entregaId = ((await pub.json()) as { id: string }).id;
    const alfaId = parcAlfa!.empresa.id;
    // Uma guia de OUTRA empresa, para a tentativa de confirmação cruzada
    const deOutra = (await linhas('')).find((l) => l.empresa.id !== alfaId && l.entregas > 0);
    expect(deOutra, 'rotina de outra empresa com guia publicada no seed').toBeTruthy();
    const entregaOutra = ((await (await page.request.get(`/api/interno/rotinas/${deOutra!.id}`)).json()).entregas as { id: string }[])[0].id;

    // Cliente da Alfa: a guia nova aparece sem o botão, com a dica de abrir antes
    await page.context().clearCookies();
    await entrar(page, 'responsavel@alfa.local');
    await page.goto(`/empresas/${alfaId}/rotinas/${parcAlfa!.id}`);
    const item = page.getByTestId('entrega-cliente').filter({ hasText: titulo });
    await expect(item).toBeVisible();
    await expect(item.getByTestId('abrir-para-confirmar')).toHaveText('Abra ou baixe o documento para confirmar o recebimento.');
    await expect(item.getByTestId('confirmar-recebimento-entrega')).toHaveCount(0);
    // A API também recusa confirmar antes de abrir
    const cedo = await page.request.post(`/api/cliente/empresas/${alfaId}/entregas/${entregaId}/confirmar`, { headers: await csrf(page) });
    expect(cedo.status()).toBe(422);
    await print(page, '267-cliente-guia-ainda-nao-aberta');

    // Baixar a guia NÃO confirma: aparece o botão
    const [download] = await Promise.all([page.waitForEvent('download'), item.getByTitle(/^Baixar /).first().click()]);
    await download.path();
    const botao = item.getByTestId('confirmar-recebimento-entrega');
    await expect(botao).toBeVisible();
    await expect(item.getByTestId('recebimento-confirmado')).toHaveCount(0);
    await print(page, '268-cliente-botao-confirmar-depois-de-abrir');

    // Tentativa com a guia de OUTRA empresa pela rota da Alfa: 404 (não revela que existe)
    const cruzada = await page.request.post(`/api/cliente/empresas/${alfaId}/entregas/${entregaOutra}/confirmar`, { headers: await csrf(page) });
    expect(cruzada.status()).toBe(404);

    await botao.click();
    await expect(item.getByTestId('recebimento-confirmado')).toContainText('Recebimento confirmado por Renata Responsável (Alfa)');
    await expect(item.getByTestId('confirmar-recebimento-entrega')).toHaveCount(0);
    await print(page, '269-cliente-recebimento-confirmado');

    // Equipe: "Recebimento confirmado por <nome> · <data>"
    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto(`/interno/rotinas/${parcAlfa!.id}`);
    const confirmado = page.getByTestId('recebimento-confirmado-equipe').filter({ hasText: 'Renata Responsável (Alfa)' });
    await expect(confirmado.first()).toBeVisible();
    await expect(confirmado.first()).toContainText(/Recebimento confirmado por Renata Responsável \(Alfa\) · \d{2}\/\d{2}\/\d{4}/);
    await print(page, '270-equipe-recebimento-confirmado-por');
  });

  test('Cliente: "Próximos prazos" e calendário só com o que a equipe pediu ou publicou; sem nada, "Nenhum prazo pendente com o escritório"', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const me = await (await page.request.get('/api/auth/me')).json();
    const alfaId = (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    await page.goto(`/empresas/${alfaId}`);
    const card = page.getByTestId('proximos-prazos');
    await expect(card).toBeVisible();
    // O pedido que a equipe criou (seed), com o prazo dela; nenhum prazo automático das rotinas
    await expect(card.getByTestId('prazo-cliente').filter({ hasText: 'Notas de compra de mercadorias (novembro)' })).toBeVisible();
    await expect(card).toContainText('Documento pedido pelo escritório');
    await expect(card).not.toContainText('Enviar documentos —');
    await expect(card).not.toContainText('Vencimento —');
    await expect(card).not.toContainText('Vencimento fiscal');
    const api = (await (await page.request.get(`/api/cliente/empresas/${alfaId}/dashboard`)).json()).painel.prazos as { tipo: string }[];
    expect(api.every((p) => p.tipo === 'PRAZO_DOCUMENTOS' || p.tipo === 'GUIA_VENCE')).toBe(true);
    await print(page, '271-cliente-proximos-prazos-so-do-escritorio');

    // Calendário do cliente: o mesmo filtro
    await page.goto(`/empresas/${alfaId}/calendario`);
    await page.getByRole('button', { name: 'Lista' }).click();
    await expect(page.getByTestId('evento-calendario').first()).toBeVisible();
    await expect(page.getByTestId('evento-calendario').filter({ hasText: 'Vencimento fiscal' })).toHaveCount(0);
    await print(page, '272-cliente-calendario-so-do-escritorio');

    // Um cliente sem pedido da equipe nem guia a vencer: a frase de vazio
    let achou = false;
    for (let i = 1; i <= 12 && !achou; i++) {
      await page.context().clearCookies();
      await entrar(page, `cliente${i}@cliente.local`);
      const eu = await (await page.request.get('/api/auth/me')).json();
      const empresa = (eu.empresas as { id: string }[])[0];
      if (!empresa) continue;
      const prazos = (await (await page.request.get(`/api/cliente/empresas/${empresa.id}/dashboard`)).json()).painel.prazos as unknown[];
      if (prazos.length > 0) continue;
      achou = true;
      await page.goto(`/empresas/${empresa.id}`);
      await expect(page.getByTestId('proximos-prazos').getByTestId('sem-prazos')).toHaveText('Nenhum prazo pendente com o escritório');
      await print(page, '273-cliente-sem-prazos-com-o-escritorio');
    }
    expect(achou, 'o seed deve ter um cliente sem prazos com o escritório').toBe(true);
  });

  test('Tipos de documento: lista cadastrável em Cadastros (Gestora); a equipe pede com prazo; a Central do cliente separa pedidos, envios e guias', async ({ page }) => {
    // Gestora: Cadastros → Tipos de documento
    await entrar(page, 'gestor@gcf.local');
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Tipos de documento' }).click();
    await expect(page).toHaveURL(/\/interno\/tipos-documento$/);
    await expect(page.getByRole('heading', { name: 'Tipos de documento', exact: true }).first()).toBeVisible();
    await expect(page.getByTestId('tipo-documento').first()).toBeVisible();
    await page.getByTestId('novo-tipo-documento').click();
    const modal = page.getByRole('dialog', { name: 'Novo tipo de documento' });
    await modal.getByLabel('Nome').fill('Contrato social atualizado');
    await modal.getByLabel('Descrição / orientação padrão ao cliente').fill('Última alteração contratual registrada.');
    await modal.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByTestId('tipo-documento').filter({ hasText: 'Contrato social atualizado' })).toBeVisible();
    await print(page, '274-gestora-tipos-de-documento');
    // "Outro documento" não pode ser renomeado nem inativado
    await page.getByTestId('tipo-documento').filter({ hasText: 'Outro documento' }).getByRole('button', { name: 'Editar' }).click();
    const editar = page.getByRole('dialog', { name: 'Editar tipo de documento' });
    await expect(editar.getByLabel('Nome')).toBeDisabled();
    await editar.getByRole('button', { name: 'Cancelar' }).click();

    // Fiscal: pede o documento novo ao cliente, com prazo, na tela da rotina (DAS 11/2026 da Alfa)
    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local');
    const das = ((await (await page.request.get('/api/interno/painel?competencia=2026-11&minhaCarteira=false&porPagina=200&busca=Empresa%20Alfa')).json()).itens as LinhaApi[]).find(
      (l) => l.rotina.codigo === 'SIMPLES_DAS',
    )!;
    await page.goto(`/interno/rotinas/${das.id}`);
    await page.getByRole('button', { name: 'Pedir documento' }).click();
    const pedir = page.getByRole('dialog', { name: 'Pedir documento ao cliente' });
    await pedir.getByLabel('Tipo de documento').selectOption({ label: 'Contrato social atualizado' });
    const prazo = new Date(Date.now() + 9 * 864e5).toLocaleDateString('sv-SE');
    await pedir.getByTestId('prazo-novo-pedido').fill(prazo);
    await pedir.getByRole('button', { name: 'Pedir ao cliente' }).click();
    await expect(pedir).toHaveCount(0);
    const [a, m, d] = prazo.split('-');
    await expect(page.getByTestId('prazo-pedido').filter({ hasText: `${d}/${m}/${a}` })).toBeVisible();

    // Cliente: Central em três seções
    await page.context().clearCookies();
    await entrar(page, 'responsavel@alfa.local');
    await page.goto(`/empresas/${das.empresa.id}/documentos?competencia=2026-11`);
    await expect(page.getByTestId('secoes-central')).toBeVisible();
    const pedidos = page.getByTestId('secao-pedidos-escritorio');
    const envios = page.getByTestId('secao-meus-envios');
    const guias = page.getByTestId('secao-guias-escritorio');
    await expect(pedidos.getByRole('heading', { name: 'Pedidos do escritório' })).toBeVisible();
    await expect(envios.getByRole('heading', { name: 'Meus envios' })).toBeVisible();
    await expect(guias.getByRole('heading', { name: /Guias e documentos do escritório/ })).toBeVisible();
    const pedido = pedidos.getByTestId('pedido-escritorio').filter({ hasText: 'Contrato social atualizado' });
    await expect(pedido).toBeVisible();
    await expect(pedido.getByTestId('prazo-pedido-cliente')).toHaveText(`Enviar até ${d}/${m}/${a}`);
    // Meus envios: o que o cliente mandou, com a situação (o seed tem um envio avulso em análise)
    await expect(envios.getByTestId('situacao-envio').first()).toBeVisible();
    for (const s of await envios.getByTestId('situacao-envio').allInnerTexts()) expect(['Em análise', 'Aceito', 'Recusado']).toContain(s.trim());
    await print(page, '275-cliente-central-tres-secoes');
    // E o pedido com prazo entra nos "Próximos prazos"
    await page.goto(`/empresas/${das.empresa.id}`);
    await expect(page.getByTestId('proximos-prazos').getByTestId('prazo-cliente').filter({ hasText: 'Contrato social atualizado' })).toBeVisible();
  });

  test('Notificações ao entrar: janela com até 5 não lidas, "Ver todas" e "Marcar como lidas", uma vez por sessão; cliente só da empresa aberta', async ({ page }) => {
    // Cliente da Alfa (os roteiros acima publicaram uma guia e pediram um documento: há avisos não lidos da Alfa)
    const pedidoAvisos = page.waitForRequest((r) => /\/api\/notificacoes\?/.test(r.url()) && r.url().includes('naoLidas=true'));
    await entrar(page, 'responsavel@alfa.local', { avisosAoEntrar: true });
    const url = new URL((await pedidoAvisos).url());
    const alfaId = url.searchParams.get('empresaId');
    expect(alfaId, 'o cliente consulta os avisos da empresa aberta (?empresaId=)').toBeTruthy();
    const janela = page.getByRole('dialog').filter({ has: page.getByTestId('avisos-ao-entrar') });
    await expect(janela).toBeVisible();
    await expect(janela).toContainText(/notificaç(ão|ões) não lidas?/);
    const itens = janela.getByTestId('aviso-ao-entrar');
    const n = await itens.count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(5);
    // Os mesmos avisos que a API dá para a empresa aberta (escopo da Alfa, nunca de outra empresa)
    const api = (await (await page.request.get(`/api/notificacoes?pagina=1&porPagina=5&naoLidas=true&empresaId=${alfaId}`)).json()) as { itens: { titulo: string; empresa?: { id: string } | null }[] };
    expect(await itens.locator('span.font-medium').allInnerTexts()).toEqual(api.itens.map((i) => i.titulo));
    expect(api.itens.every((i) => !i.empresa || i.empresa.id === alfaId)).toBe(true);
    await expect(janela.getByTestId('avisos-ver-todas')).toHaveAttribute('href', '/notificacoes');
    await print(page, '276-cliente-notificacoes-ao-entrar');

    // "Ver todas" leva às notificações; voltar ao início não abre a janela de novo (mesma sessão)
    await janela.getByTestId('avisos-ver-todas').click();
    await expect(page).toHaveURL(/\/notificacoes$/);
    await expect(page.getByTestId('avisos-ao-entrar')).toHaveCount(0);
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await expect(page.getByTestId('avisos-ao-entrar')).toHaveCount(0);

    // Equipe: "Marcar como lidas" marca os avisos mostrados
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local', { avisosAoEntrar: true });
    const antes = ((await (await page.request.get('/api/notificacoes/contagem')).json()) as { naoLidas: number }).naoLidas;
    expect(antes, 'a Fiscal tem avisos não lidos (seed e roteiros acima)').toBeGreaterThan(0);
    const janelaEquipe = page.getByRole('dialog').filter({ has: page.getByTestId('avisos-ao-entrar') });
    await expect(janelaEquipe).toBeVisible();
    const mostrados = await janelaEquipe.getByTestId('aviso-ao-entrar').count();
    expect(mostrados).toBe(Math.min(5, antes));
    if (antes > 5) await expect(janelaEquipe).toContainText(`E mais ${antes - 5}.`);
    await print(page, '277-equipe-notificacoes-ao-entrar');
    await janelaEquipe.getByTestId('avisos-marcar-lidas').click();
    await expect(janelaEquipe).toHaveCount(0);
    await expect.poll(async () => ((await (await page.request.get('/api/notificacoes/contagem')).json()) as { naoLidas: number }).naoLidas).toBe(antes - mostrados);
    await page.reload();
    await expect(page.getByTestId('menu-principal')).toBeVisible();
    await expect(page.getByTestId('avisos-ao-entrar')).toHaveCount(0);
  });

  test('Celular (390x844): barra inferior com os itens de cada perfil, item atual destacado, "Menu" numa folha; nada atrás da barra; no desktop nada muda', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const barra = page.getByTestId('barra-inferior');
    const itens = () => barra.locator('[data-testid^="barra-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    const atual = () => barra.locator('[aria-current="page"]').getAttribute('data-testid');
    const logo = page.locator('header').getByRole('img', { name: 'Grupo Conceito Fiscal' });
    // O fim da página (rodapé) fica acima da barra, nunca escondido atrás dela
    const nadaAtrasDaBarra = async () => {
      await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
      const rodape = (await page.locator('footer').boundingBox())!;
      const caixaBarra = (await barra.boundingBox())!;
      expect(Math.round(rodape.y + rodape.height)).toBeLessThanOrEqual(Math.round(caixaBarra.y));
      expect(Math.round(caixaBarra.y + caixaBarra.height)).toBe(844); // presa no rodapé da tela
      await page.evaluate('window.scrollTo(0, 0)');
    };

    // Cliente: Início · Documentos · Enviar (destaque) · Guias · Menu
    await entrar(page, 'responsavel@alfa.local');
    const sessao = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
    const alfaId = (sessao.empresas.find((e) => e.razaoSocial.includes('Alfa')) ?? sessao.empresas[0]).id;
    await page.goto(`/empresas/${alfaId}`);
    await expect(barra).toBeVisible();
    await expect.poll(itens).toEqual(['barra-inicio', 'barra-documentos', 'barra-enviar', 'barra-guias', 'barra-menu']);
    await expect(barra.getByTestId('barra-enviar')).toContainText('Enviar');
    await expect.poll(atual).toBe('barra-inicio');
    await expect(logo).toBeVisible();
    await expect(page.getByTestId('abrir-menu')).toBeHidden(); // no celular o menu fica só no "Menu" da barra
    await nadaAtrasDaBarra();
    await printTela(page, '278-celular-barra-inferior-cliente');

    // Guias: abre a Central já na seção das guias
    await barra.getByTestId('barra-guias').click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos#guias-escritorio$`));
    await expect(page.getByTestId('secao-guias-escritorio')).toBeInViewport();
    await expect.poll(atual).toBe('barra-guias');
    // Enviar: com pedido pendente, abre nos pedidos; sem nenhum, abre o envio de outro documento
    const central = (await (await page.request.get(`/api/cliente/empresas/${alfaId}/documentos`)).json()) as { solicitacoes: { status: string }[] };
    const pendentes = central.solicitacoes.filter((s) => ['PENDENTE', 'COMPLEMENTO_SOLICITADO'].includes(s.status)).length;
    await barra.getByTestId('barra-enviar').click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos#pedidos-escritorio$`)); // o ?enviar=1 sai do endereço
    if (pendentes > 0) await expect(page.getByTestId('secao-pedidos-escritorio')).toBeInViewport();
    else await expect(page.getByRole('dialog', { name: 'Enviar outro documento' })).toBeVisible();
    await expect.poll(atual).toBe('barra-enviar');
    await barra.getByTestId('barra-documentos').click();
    await expect.poll(atual).toBe('barra-documentos');

    // Menu: o restante das opções numa folha que sobe de baixo; Esc fecha e devolve o foco
    await barra.getByTestId('barra-menu').click();
    const folha = page.getByTestId('folha-menu');
    await expect(folha).toBeVisible();
    await expect(folha).toHaveAttribute('aria-modal', 'true');
    await expect(folha.getByTestId('menu-sair')).toBeVisible();
    const caixaFolha = (await folha.boundingBox())!;
    expect(Math.round(caixaFolha.y + caixaFolha.height)).toBe(844);
    await printTela(page, '279-celular-menu-em-folha');
    await page.keyboard.press('Escape');
    await expect(folha).toHaveCount(0);
    await expect(barra.getByTestId('barra-menu')).toBeFocused();
    // Navegar pela folha fecha a folha
    await barra.getByTestId('barra-menu').click();
    await folha.getByRole('link', { name: 'Calendário' }).click();
    await expect(page).toHaveURL(/\/calendario/);
    await expect(folha).toHaveCount(0);
    await page.context().clearCookies();

    // Fiscal: Hoje · Carteira · Importar (destaque) · Notificações · Menu
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/minha-carteira');
    await expect.poll(itens).toEqual(['barra-hoje', 'barra-carteira', 'barra-importar', 'barra-notificacoes', 'barra-menu']);
    await expect.poll(atual).toBe('barra-hoje');
    await nadaAtrasDaBarra();
    await printTela(page, '280-celular-barra-inferior-fiscal');
    await barra.getByTestId('barra-carteira').click();
    await expect(page).toHaveURL(/\/interno\/painel/);
    await expect.poll(atual).toBe('barra-carteira');
    await page.context().clearCookies();

    // Gestora: Gestão · Painel · Empresas · Notificações · Menu
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/gestao');
    await expect.poll(itens).toEqual(['barra-gestao', 'barra-painel', 'barra-empresas', 'barra-notificacoes', 'barra-menu']);
    await expect.poll(atual).toBe('barra-gestao');
    await nadaAtrasDaBarra();
    await barra.getByTestId('barra-empresas').click();
    await expect(page).toHaveURL(/\/interno\/empresas/);
    await expect.poll(atual).toBe('barra-empresas');
    await printTela(page, '281-celular-barra-inferior-gestora');

    // Tablet: sem barra, menu em gaveta; desktop: menu lateral, nada muda
    await page.setViewportSize({ width: 900, height: 844 });
    await expect(barra).toBeHidden();
    await expect(page.getByTestId('abrir-menu')).toBeVisible();
    await page.setViewportSize({ width: 1366, height: 900 });
    await expect(barra).toBeHidden();
    await expect(page.getByTestId('menu-principal')).toBeVisible();
    await expect(page.getByTestId('abrir-menu')).toBeHidden();
  });

  test('Tema: Claro, Escuro e Automático no cabeçalho e no "Menu" do celular; salvo no navegador; gráficos e logo acompanham; theme-color não muda', async ({ page }) => {
    const tema = () => page.evaluate<string | null>('document.documentElement.getAttribute("data-tema")');
    const fundoDaPagina = () => page.evaluate<string>('getComputedStyle(document.body).backgroundColor');
    const salvo = () => page.evaluate<string | null>('localStorage.getItem("gcf:tema")');
    const ESCURO = 'rgb(11, 18, 32)';
    const CLARO = 'rgb(243, 246, 250)';

    // Quem nunca escolheu continua no escuro de sempre
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/indicadores');
    await expect.poll(tema).toBe('escuro');
    expect(await fundoDaPagina()).toBe(ESCURO);
    const seletor = page.getByTestId('seletor-tema');
    await expect(seletor).toHaveAttribute('aria-label', /Tema: Escuro/);

    // Cabeçalho: menu com as três opções; "Claro" troca na hora, sem recarregar
    await seletor.click();
    const opcoes = page.getByRole('menuitemradio');
    await expect(opcoes).toHaveText(['Claro', 'Escuro', 'Automático']);
    await expect(page.getByTestId('tema-escuro')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('tema-claro').click();
    await expect.poll(tema).toBe('claro');
    await expect.poll(fundoDaPagina).toBe(CLARO);
    expect(await salvo()).toBe('claro');
    await expect(seletor).toHaveAttribute('aria-label', /Tema: Claro/);
    // Logo legível: o selo branco ganha contorno no tema claro
    await expect(page.getByTestId('menu-principal').locator('..').getByTestId('logo-gcf')).toBeVisible();
    // Gráficos seguem o tema (série 1 no degrau do claro) e o theme-color do PWA não muda
    const linha = page.locator('.recharts-line-curve').first();
    await expect(linha).toBeVisible();
    await expect.poll(() => page.evaluate<string>('getComputedStyle(document.querySelector(".recharts-line-curve")).stroke')).toBe('rgb(31, 111, 208)');
    expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#0b1220');
    await print(page, '282-tema-claro-indicadores');

    // Salvo no navegador: recarregar mantém o claro (aplicado antes da primeira pintura, por /tema-inicial.js)
    await page.reload();
    expect(await tema()).toBe('claro');
    await page.goto('/interno/painel');
    await expect(page.getByTestId('menu-principal')).toBeVisible();
    await print(page, '283-tema-claro-painel');

    // Automático: segue o sistema e acompanha a troca com a tela aberta
    await page.emulateMedia({ colorScheme: 'dark' });
    await seletor.click();
    await page.getByTestId('tema-automatico').click();
    await expect.poll(tema).toBe('escuro');
    expect(await salvo()).toBe('automatico');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(tema).toBe('claro');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(tema).toBe('escuro');
    // Escuro: volta exatamente ao tema de antes
    await seletor.click();
    await page.getByTestId('tema-escuro').click();
    await expect.poll(fundoDaPagina).toBe(ESCURO);
    expect(await salvo()).toBe('escuro');

    // Celular: no "Menu" da barra inferior (o cabeçalho não tem o botão)
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(seletor).toBeHidden();
    await page.getByTestId('barra-menu').click();
    const folha = page.getByTestId('folha-menu');
    const claroNoMenu = folha.getByTestId('opcao-tema-claro');
    await claroNoMenu.scrollIntoViewIfNeeded();
    await expect(folha.getByRole('radiogroup', { name: 'Tema' }).getByRole('radio')).toHaveText(['Claro', 'Escuro', 'Automático']);
    await claroNoMenu.click();
    await expect.poll(tema).toBe('claro');
    await expect(claroNoMenu).toHaveAttribute('aria-checked', 'true');
    await printTela(page, '284-tema-claro-menu-celular');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1366, height: 900 });

    // A escolha vale também nas telas de entrada e para o cliente (mesmo navegador)
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect.poll(fundoDaPagina).toBe(CLARO);
    await expect(page.getByTestId('logo-gcf').getByRole('img', { name: 'Grupo Conceito Fiscal' })).toBeVisible();
    await print(page, '285-tema-claro-login');
    await page.context().clearCookies();
    await entrar(page, 'responsavel@alfa.local');
    expect(await tema()).toBe('claro');
    await print(page, '286-tema-claro-cliente');
  });
});
