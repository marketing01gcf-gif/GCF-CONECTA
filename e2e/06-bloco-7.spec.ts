import { expect, test, type Page } from '@playwright/test';
import { abrirVerMais, entrar, print } from './apoio';

/**
 * Roteiro de revisão do Bloco 7 — painéis e indicadores:
 * "Minhas atividades" do Fiscal (só a carteira, botão direto em cada item), "Gestão do escritório" do Gestor/Administrador, indicadores do processo
 * e o Início do cliente por perfil (Responsável, Administrativo e Financeiro): os cartões, o "Depende de você" e onde
 * ficam prazos, pedidos de nova guia e envios avulsos (D400).
 */

async function visaoApi(page: Page, q = '') {
  const r = await page.request.get(`/api/interno/visao-geral${q}`);
  expect(r.ok()).toBeTruthy();
  return r.json();
}

const cartao = (page: Page, rotulo: string) => page.getByTestId('cartao-numero').filter({ hasText: rotulo });

test.describe.serial('Bloco 7 — painéis e indicadores', () => {
  test('fiscal1: entra em "Minhas atividades": só a carteira dela, cada item com botão direto', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await expect(page).toHaveURL(/\/interno\/minha-carteira$/);
    await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible();
    // Cabeçalho deixa claro de quem é a tela
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Ana');
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Fiscal');

    const r = await page.request.get('/api/interno/minha-carteira');
    expect(r.ok()).toBeTruthy();
    const api = await r.json();
    // Sem números do escritório inteiro: a Gama é da carteira do Bruno
    expect(JSON.stringify(api)).not.toContain('Empresa Gama');
    // Os prazos (atrasados, hoje e próximos dias) estão na faixa de vencimento do topo (roteiro 20)
    await expect(page.getByTestId('faixa-vencimentos')).toBeVisible();
    // D521: as listas do fim da tela saíram; cada fila fica só na tela dela
    await expect(page.getByTestId('linha-empresa').first()).toBeVisible();
    await expect(page.locator('[data-testid^="gaveta-"]')).toHaveCount(0);
    await expect(page.getByTestId('visao-gestao')).toHaveCount(0);
    await print(page, '90-fiscal1-minha-carteira');

    // A tela do escritório não é do Fiscal: o endereço antigo e o novo voltam para a carteira
    await page.goto('/interno/visao-geral');
    await expect(page).toHaveURL(/\/interno\/minha-carteira$/);
    await page.goto('/interno/gestao');
    await expect(page).toHaveURL(/\/interno\/minha-carteira$/);
  });

  test('gestor: entra na "Gestão do escritório" (indicadores no topo; reconciliação, carteiras, situação, atrasos e grupos em "Ver mais")', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await expect(page).toHaveURL(/\/interno\/gestao$/);
    await expect(page.getByRole('heading', { name: 'Gestão do escritório', exact: true })).toBeVisible();
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Gabriela');
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Gestor(a)');
    // A tela é sempre do escritório: "Somente minha carteira" fica no Painel de apuração
    await expect(page.getByLabel('Somente minha carteira')).toHaveCount(0);
    const api = await visaoApi(page);
    expect(api.gestao).not.toBeNull();

    // D298: os quadros de acompanhamento ficam em "Ver mais", recolhidos
    const gestao = page.getByTestId('visao-gestao');
    await expect(gestao.getByTestId('reconciliacao')).toHaveCount(0);
    for (const secao of ['reconciliacao', 'situacao', 'carteiras', 'grupos']) await abrirVerMais(page, secao);
    if (api.gestao.inadimplencia.guias > 0) await abrirVerMais(page, 'vencidas');
    await expect(gestao.getByTestId('reconciliacao')).toBeVisible();
    await expect(gestao.getByTestId('empresas-por-situacao')).toContainText('Com atraso');
    await expect(gestao.getByRole('heading', { name: /^Carteiras dos fiscais/ })).toBeVisible();
    const carga = gestao.getByTestId('carga-por-fiscal');
    await expect(carga.getByRole('link', { name: 'Ana Fiscal' })).toBeVisible();
    await expect(carga.getByRole('link', { name: 'Bruno Fiscal' })).toBeVisible();
    if (api.gestao.inadimplencia.guias > 0) await expect(gestao.getByTestId('inadimplencia-empresa').first()).toBeVisible();
    await expect(gestao.getByTestId('grupo-dividido').first()).toBeVisible();
    // Os números da apuração não se repetem aqui: ficam no Painel ("Guia disponível em ..." leva para lá)
    await expect(page.getByTestId('visao-operacao').getByRole('heading', { name: 'Pendências da equipe' })).toBeVisible();
    await expect(page.getByTestId('indicador-concluidas')).toHaveAttribute('href', /^\/interno\/painel/);
    await expect(cartao(page, 'Apurações pendentes')).toHaveCount(0);
    await print(page, '92-gestor-gestao-do-escritorio');

    // Endereço antigo (favoritos, avisos já enviados) continua abrindo a tela
    await page.goto('/interno/visao-geral?competencia=2026-11');
    await expect(page).toHaveURL(/\/interno\/gestao\?competencia=2026-11$/);

    // A carteira de um fiscal abre o painel já filtrado
    await carga.getByRole('link', { name: 'Bruno Fiscal' }).click();
    await expect(page).toHaveURL(/\/interno\/painel\?.*responsavelId=/);
    await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
  });

  test('administrador: indicadores do processo (evidência, disponibilização, visualização, pagamento e data recomendada)', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/indicadores');
    await abrirVerMais(page, 'indicadores-processo'); // D307: fora dos indicadores principais, em seção recolhida
    const secao = page.getByTestId('indicadores-processo');
    for (const rotulo of ['Evidência identificada', 'Identificação → disponibilização', 'Visualização pelo cliente', 'Pagamentos informados até o vencimento', 'Data recomendada atendida'])
      await expect(secao.getByText(rotulo, { exact: true }).first()).toBeVisible(); // a legenda do gráfico repete alguns nomes
    await print(page, '93-admin-indicadores-processo');

    // Fiscal não acessa os indicadores nem vê o item no menu (troca de usuário: sai da sessão atual)
    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local');
    await expect(page.getByRole('link', { name: 'Indicadores' })).toHaveCount(0);
    expect((await page.request.get('/api/interno/indicadores')).status()).toBe(403);
  });

  test('responsável da Alfa: Início com os cartões e os documentos pedidos; prazos e envios nas telas próprias', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const me = await (await page.request.get('/api/auth/me')).json();
    const alfaId = (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    const dash = await (await page.request.get(`/api/cliente/empresas/${alfaId}/dashboard`)).json();
    await expect(page.getByTestId('documentos-pedidos')).toBeVisible();
    for (const cartao of ['guias', 'prazos', 'em-dia']) await expect(page.getByTestId(`inicio-cartao-${cartao}`)).toBeVisible();
    expect(JSON.stringify(dash.painel)).not.toMatch(/dataRecomendada|prazoInterno|preferencia/);
    await print(page, '94-cliente-responsavel-painel');

    await page.goto(`/empresas/${alfaId}/calendario`);
    await expect(page.getByTestId('proximos-prazos')).toBeVisible();
    await page.goto(`/empresas/${alfaId}/documentos?aba=envios&competencia=todas`);
    await expect(page.getByTestId('meu-envio').filter({ hasText: 'Extrato da maquininha de cartão' })).toBeVisible();
    await page.goto(`/empresas/${alfaId}/documentos?aba=guias`);
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
    await page.getByTestId('guias-so-para-pagar').click();
    await expect(page.getByTestId('pedido-nova-guia')).toHaveCount(dash.painel.solicitacoes.pedidos.length);
  });

  test('administrativo da Alfa: sem guias nem pedidos de nova guia; financeiro: guias, sem os documentos pedidos', async ({ page }) => {
    await entrar(page, 'administrativo@alfa.local');
    const me = await (await page.request.get('/api/auth/me')).json();
    const alfaId = (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByTestId('inicio-cartao-prazos')).toBeVisible();
    await expect(page.getByTestId('inicio-cartao-guias')).toHaveCount(0);
    await print(page, '95-cliente-administrativo-painel');
    // Link de guias repassado: cai nos pedidos, que é o que ele vê
    await page.goto(`/empresas/${alfaId}/documentos?aba=guias&filtro=pagar`);
    await expect(page.getByTestId('documentos-pedidos')).toBeVisible();
    await expect(page.getByTestId('guias-para-pagar')).toHaveCount(0);
    await expect(page.getByTestId('pedidos-nova-guia')).toHaveCount(0);

    await page.context().clearCookies();
    await entrar(page, 'financeiro@alfa.local');
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByTestId('inicio-cartao-guias')).toBeVisible();
    await expect(page.getByTestId('documentos-pedidos')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Anexar/ })).toHaveCount(0);
    await print(page, '96-cliente-financeiro-painel');
  });
});
