import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';

/**
 * Bloco 9 — Jornadas completas, uma por perfil (dados SINTÉTICOS do seed): do login até sair, passando pelas
 * telas do perfil e tentando o que o perfil NÃO pode — sempre bloqueado NO SERVIDOR (a API responde 403/404).
 */

const ID_INEXISTENTE = 'cl000000000000000000000000';

async function csrf(page: Page) {
  return (await (await page.request.get('/api/auth/csrf')).json()).csrfToken as string;
}

/** Pedidos diretos à API com a sessão da página (o que alguém faria "pulando" a tela). */
async function api(page: Page, metodo: 'GET' | 'POST' | 'PUT', url: string, corpo?: object) {
  const headers = { 'X-CSRF-Token': await csrf(page) };
  const r = metodo === 'GET' ? await page.request.get(url) : await page.request.fetch(url, { method: metodo, headers, data: corpo ?? {} });
  return r.status();
}

async function empresaDoCliente(page: Page, prefixo: string) {
  const me = await (await page.request.get('/api/auth/me')).json();
  return (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith(prefixo))!.id;
}

async function rotinaDas(req: APIRequestContext, busca: string) {
  const empresas = await (await req.get(`/api/interno/empresas?busca=${encodeURIComponent(busca)}&porPagina=5`)).json();
  const cnpj = empresas.itens[0].cnpj as string;
  const painel = await (await req.get(`/api/interno/painel?competencia=2026-11&minhaCarteira=false&busca=${cnpj}&porPagina=20`)).json();
  return (painel.itens as { id: string; tipoRotina?: { codigo: string }; tipo?: { codigo: string } }[])[0].id;
}

async function sair(page: Page, loginEsperado: RegExp) {
  const menu = page.getByTestId('menu-principal');
  await (await menu.count() ? menu : page).getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(loginEsperado);
  // A sessão acabou de verdade (não é só a tela)
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);
}

test.describe('Bloco 9 — jornadas por perfil', () => {
  test('Responsável (cliente): painel, documentos, calendário e notificações; área da equipe bloqueada', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const alfa = await empresaDoCliente(page, 'Empresa Alfa');
    await page.goto(`/empresas/${alfa}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await print(page, '210-jornada-responsavel-painel');
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Documentos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Central de Documentos' })).toBeVisible();
    await expect(page.getByText('Pedidos do escritório').first()).toBeVisible();
    await page.getByTestId('aba-central-guias').click();
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
    await print(page, '211-jornada-responsavel-documentos');
    await page.goto(`/empresas/${alfa}/calendario`);
    await expect(page.getByRole('heading', { name: 'Calendário e vencimentos' })).toBeVisible();
    await page.goto('/notificacoes');
    await expect(page.getByRole('heading', { name: 'Notificações' })).toBeVisible();

    // O que o Responsável NÃO pode: área da equipe (tela e API) e empresa sem vínculo
    await page.goto('/interno');
    await expect(page).not.toHaveURL(/\/interno/);
    expect(await api(page, 'GET', '/api/interno/painel')).toBe(403);
    expect(await api(page, 'GET', '/api/interno/sistema/saude')).toBe(403);
    expect(await api(page, 'GET', `/api/cliente/empresas/${ID_INEXISTENTE}/dashboard`)).toBe(404);
    await sair(page, /\/login/);
  });

  test('Financeiro (cliente): guias e disponibilizados; não envia documentos pedidos', async ({ page }) => {
    await entrar(page, 'financeiro@alfa.local');
    const alfa = await empresaDoCliente(page, 'Empresa Alfa');
    await page.goto(`/empresas/${alfa}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await expect(page.getByTestId('documentos-recentes')).toBeVisible();
    await page.goto(`/empresas/${alfa}/documentos`);
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
    await expect(page.getByText('Pedidos do escritório')).toHaveCount(0);
    await print(page, '212-jornada-financeiro-documentos');

    // Bloqueado no servidor: ver/enviar documentos pedidos e qualquer rota da equipe
    expect(await api(page, 'GET', `/api/cliente/empresas/${alfa}/documentos`)).toBe(403);
    const t = await csrf(page);
    const envio = await page.request.post(`/api/cliente/empresas/${alfa}/documentos/avulso`, {
      headers: { 'X-CSRF-Token': t },
      multipart: { descricao: 'Tentativa', rotinaCompetenciaId: ID_INEXISTENTE, arquivo: { name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 sintetico') } },
    });
    expect(envio.status()).toBe(403);
    expect(await api(page, 'GET', '/api/interno/empresas')).toBe(403);
    await sair(page, /\/login/);
  });

  test('Administrativo (cliente): documentos pedidos; não vê guias nem informa pagamento', async ({ page }) => {
    await entrar(page, 'administrativo@alfa.local');
    const alfa = await empresaDoCliente(page, 'Empresa Alfa');
    await page.goto(`/empresas/${alfa}/documentos`);
    await expect(page.getByRole('heading', { name: 'Central de Documentos' })).toBeVisible();
    await expect(page.getByText('Pedidos do escritório').first()).toBeVisible();
    await expect(page.getByTestId('disponibilizados')).toHaveCount(0);
    await page.goto(`/empresas/${alfa}`);
    await expect(page.getByRole('button', { name: 'Informar pagamento' })).toHaveCount(0);
    await print(page, '213-jornada-administrativo-painel');

    expect(await api(page, 'GET', `/api/cliente/empresas/${alfa}/documentos/disponibilizados`)).toBe(403);
    expect(await api(page, 'POST', `/api/cliente/empresas/${alfa}/entregas/${ID_INEXISTENTE}/pagamento`, { dataPagamento: '2026-11-10' })).toBe(403);
    expect(await api(page, 'POST', `/api/cliente/empresas/${alfa}/entregas/${ID_INEXISTENTE}/nova-guia`, {})).toBe(403);
    await sair(page, /\/login/);
  });

  test('Fiscal: minha carteira, painel e rotina da carteira; fora da carteira não existe (404); telas de gestão bloqueadas', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible();
    const menu = page.getByTestId('menu-principal');
    // Menu do Fiscal: sem Administração (Usuários, Acessos de clientes, Configurações, Saúde) e sem a Gestão do escritório
    for (const item of ['Gestão do escritório', 'Usuários', 'Acessos de clientes', 'Auditoria', 'Configurações', 'Saúde do sistema', 'Rotinas', 'Competências'])
      await expect(menu.getByRole('link', { name: item, exact: true })).toHaveCount(0);
    for (const item of ['Minhas atividades', 'Painel de apuração', 'Conferência', 'Análise de documentos', 'Divergências', 'Calendário', 'Empresas', 'Importar'])
      await expect(menu.getByRole('link', { name: item, exact: true })).toBeVisible();
    await expect(menu.getByText('Administração', { exact: true })).toHaveCount(0);
    await print(page, '214-jornada-fiscal-minha-carteira');
    // Importar: só a aba de documentos (planilhas de demandas, sem movimento e empresas são da gestão)
    await menu.getByRole('link', { name: 'Importar', exact: true }).click();
    await expect(page.getByTestId('aba-importar-documentos')).toBeVisible();
    for (const aba of ['demandas', 'sem-movimento', 'empresas']) await expect(page.getByTestId(`aba-importar-${aba}`)).toHaveCount(0);
    // Acessos de clientes e Usuários: bloqueados também no servidor (o Fiscal vê quem acessa só na ficha da empresa)
    expect(await api(page, 'GET', '/api/interno/vinculos')).toBe(403);
    expect(await api(page, 'GET', '/api/interno/usuarios')).toBe(403);
    for (const tela of ['/interno/vinculos', '/interno/usuarios']) {
      await page.goto(tela);
      await expect(page.getByTestId('sem-acesso'), tela).toBeVisible(); // D604
    }

    // D252: uma rotina da carteira da Ana, pela API dela (os roteiros anteriores mudam o seed: o 13 leva a Alfa para o Bruno)
    const daCarteira = ((await (await page.request.get('/api/interno/painel?competencia=2026-11&porPagina=5')).json()).itens as { id: string }[])[0].id;
    await page.goto(`/interno/rotinas/${daCarteira}`);
    await expect(page.getByTestId('movimento-rotina')).toBeVisible();
    await print(page, '215-jornada-fiscal-rotina');

    // D252: Gama é da carteira do Bruno — para a Ana ela "não existe" (404), nem para olhar.
    // O ID vem de uma sessão do Gestor (a Ana não acha a Gama em nenhuma lista).
    const gestor = await apiComo('gestor@gcf.local');
    const foraDaCarteira = await rotinaDas(gestor, 'Gama');
    await gestor.dispose();
    expect((await (await page.request.get('/api/interno/empresas?busca=Gama&porPagina=5')).json()).itens).toHaveLength(0);
    expect(await api(page, 'GET', `/api/interno/rotinas/${foraDaCarteira}`)).toBe(404);
    expect(await api(page, 'POST', `/api/interno/rotinas/${foraDaCarteira}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Tentativa fora da carteira' })).toBe(404);
    expect(await api(page, 'POST', `/api/interno/rotinas/${foraDaCarteira}/movimento`, { semMovimento: true, motivo: 'Tentativa fora da carteira' })).toBe(404);
    // Gestão: cadastro, configurações, importações e saúde do sistema
    expect(await api(page, 'POST', '/api/interno/empresas', { razaoSocial: 'Tentativa Ltda' })).toBe(403);
    expect(await api(page, 'PUT', '/api/interno/configuracoes/alertas.semMovimento.meses', { valor: 2 })).toBe(403);
    expect(await api(page, 'GET', '/api/interno/movimento/importacao/modelo')).toBe(403);
    expect(await api(page, 'GET', '/api/interno/sistema/saude')).toBe(403);
    await page.goto('/saude');
    await expect(page.getByTestId('sem-acesso')).toBeVisible(); // D604
    await expect(page.getByTestId('saude-banco')).toHaveCount(0);
    await sair(page, /\/equipe\/login/);
  });

  test('Gestor: gestão do escritório, empresas, usuários e acessos de clientes; operação, criar usuário, configurações e saúde bloqueados', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await expect(page.getByRole('heading', { name: 'Gestão do escritório', exact: true })).toBeVisible();
    await print(page, '216-jornada-gestor-gestao-do-escritorio');
    await page.goto('/interno/empresas');
    await expect(page.getByRole('heading', { name: 'Empresas', exact: true })).toBeVisible();
    const menu = page.getByTestId('menu-principal');
    // D601: só leitura. Nada de importar (nem a planilha de empresas) nem de cadastrar
    await expect(menu.getByRole('link', { name: 'Importar', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Importar planilha' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Nova empresa' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: 'Usuários', exact: true })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Acessos de clientes', exact: true })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Configurações' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: 'Saúde do sistema' })).toHaveCount(0);
    await expect(page.getByTestId('aviso-envio-emails')).toHaveCount(0);

    expect(await api(page, 'GET', '/api/interno/movimento/importacao/modelo')).toBe(403);
    expect(await api(page, 'GET', '/api/interno/conferencia')).toBe(403);
    expect(await api(page, 'GET', '/api/interno/divergencias')).toBe(403);
    expect(await api(page, 'GET', '/api/interno/sistema/saude')).toBe(403);
    expect(await api(page, 'GET', '/api/interno/sistema/envio-emails')).toBe(403);
    expect(await api(page, 'PUT', '/api/interno/configuracoes/alertas.semMovimento.meses', { valor: 2 })).toBe(403);
    expect(await api(page, 'POST', '/api/interno/usuarios', { nome: 'Tentativa', email: 'tentativa@gcf.local', perfilInterno: 'ADMIN' })).toBe(403);
    expect(await api(page, 'POST', '/api/interno/empresas', { razaoSocial: 'Tentativa Ltda' })).toBe(403);
    expect(await api(page, 'GET', '/api/cliente/empresas')).toBe(403);
    await sair(page, /\/equipe\/login/);
  });

  test('Administrador: aviso do envio de e-mails, saúde do sistema, configurações e usuários; área do cliente bloqueada', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await expect(page.getByTestId('aviso-envio-emails')).toContainText('Envio de e-mails: DESLIGADO');
    await print(page, '217-jornada-admin-aviso-emails');
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Saúde do sistema' }).click();
    await expect(page).toHaveURL(/\/saude$/);
    await expect(page.getByTestId('saude-banco')).toContainText('Respondendo');
    await expect(page.getByTestId('saude-disco')).toContainText('Livre');
    await expect(page.getByTestId('saude-email')).toContainText('DESLIGADO');
    await expect(page.getByTestId('saude-backup')).toBeVisible();
    await expect(page.getByTestId('saude-erros')).toBeVisible();
    await print(page, '218-jornada-admin-saude');
    await page.goto('/interno/configuracoes');
    await expect(page.getByRole('heading', { name: 'Configurações' })).toBeVisible();
    await page.goto('/interno/usuarios');
    await expect(page.getByRole('heading', { name: 'Usuários' })).toBeVisible();

    expect(await api(page, 'GET', '/api/cliente/empresas')).toBe(403);
    expect(await api(page, 'POST', '/api/cliente/vinculos/solicitar', { cnpj: '12345678000195', perfil: 'RESPONSAVEL' })).toBe(403);
    await sair(page, /\/equipe\/login/);
  });
});
