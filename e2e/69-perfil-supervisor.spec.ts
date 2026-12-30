import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { calcularDigitosCnpj } from '../shared/cnpj';
import { apiComo, entrar, print } from './apoio';
import { SUPERVISORA, api, conferirSemAcesso, esperarTela, rotinasDoPainel, semRolagemLateral, type Metodo } from './apoioPerfis';

/**
 * Perfil do Supervisor do fiscal (D600, D602, D603): o trabalho do Fiscal em TODAS as carteiras, as rotinas das empresas,
 * a Gestão do escritório, a distribuição das empresas (D533) e usuários novos só do perfil Fiscal. Não cadastra empresas nem grupos. Prints 463 a 468 e 610.
 */
const db = new PrismaClient({ datasources: { db: { url: 'file:./e2e.db' } } });
test.afterAll(() => db.$disconnect());

test.describe.serial('Perfil do Supervisor do fiscal', () => {
  test('entra na Gestão; o menu tem o trabalho do Fiscal e a Gestão; dos cadastros, só a distribuição', async ({ page }) => {
    await entrar(page, SUPERVISORA);
    await expect(page).toHaveURL(/\/interno\/gestao/);
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Sílvia');
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Supervisor(a)');
    const menu = page.getByTestId('menu-lateral').getByTestId('menu-principal');
    for (const item of ['Gestão do escritório', 'Minhas atividades', 'Conferência', 'Análise de documentos', 'Calendário', 'Empresas', 'Distribuição', 'Indicadores', 'Usuários'])
      await expect(menu.getByRole('link', { name: item, exact: true }), item).toBeVisible();
    for (const item of ['Painel de apuração', 'Acessos de clientes', 'Auditoria', 'Configurações', 'Saúde do sistema', 'Rotinas', 'Competências', 'Tipos de documento', 'Tipos de entrega', 'Importar'])
      await expect(menu.getByRole('link', { name: item, exact: true }), item).toHaveCount(0);
    await print(page, '463-perfil-supervisor-gestao');
  });

  test('"Minhas atividades" junta todas as carteiras, e as rotinas da Ana e do Bruno abrem para trabalhar', async ({ page }) => {
    await entrar(page, SUPERVISORA);
    await page.goto('/interno/minha-carteira');
    await esperarTela(page);
    await expect(page.getByText('De todas as carteiras')).toBeVisible();
    await print(page, '464-perfil-supervisor-minhas-atividades');
    const linhas = await rotinasDoPainel(page);
    for (const fiscal of ['Ana Fiscal', 'Bruno Fiscal']) {
      const r = linhas.find((l) => l.responsavel?.nome === fiscal)!;
      await page.goto(`/interno/rotinas/${r.id}`);
      await esperarTela(page);
      await expect(page.getByTestId('janela-empresa').getByTestId('checklist-empresa'), fiscal).toBeVisible();
      expect(((await (await page.request.get(`/api/interno/rotinas/${r.id}`)).json()) as { podeOperar: boolean }).podeOperar, fiscal).toBe(true);
    }
  });

  test('configura as rotinas de uma empresa pela ficha, sem poder editar o cadastro dela', async ({ page }) => {
    await entrar(page, SUPERVISORA);
    const { empresa } = (await rotinasDoPainel(page)).find((l) => l.responsavel?.nome === 'Bruno Fiscal')!;
    await page.goto(`/interno/empresas/${empresa.id}`);
    await esperarTela(page);
    await expect(page.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Rotinas' }).click();
    await expect(page.getByRole('button', { name: 'Adicionar rotina' })).toBeVisible();
    await expect(page.getByTestId('rotinas-so-consulta')).toHaveCount(0);
    await page.locator('table tbody tr').first().getByRole('button', { name: 'Editar', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Editar rotina da empresa' });
    await modal.getByLabel('Dia do prazo interno').fill('11');
    await print(page, '465-perfil-supervisor-rotina-da-empresa');
    const gravou = page.waitForResponse((r) => r.url().includes('/api/interno/rotinas-empresa/') && r.request().method() === 'PATCH');
    await modal.getByRole('button', { name: 'Salvar' }).click();
    expect((await gravou).status()).toBe(200);
    await expect(modal).toHaveCount(0);
  });

  test('usuários: adiciona só Fiscal, sem escolher o perfil; do Fiscal, só cuida do acesso (D613)', async ({ page }) => {
    await entrar(page, SUPERVISORA);
    await page.goto('/interno/usuarios');
    await esperarTela(page);
    await page.getByRole('button', { name: 'Novo fiscal' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByTestId('perfil-fixo')).toContainText('Perfil: Fiscal');
    await expect(modal.getByRole('combobox')).toHaveCount(0);
    await modal.getByLabel('Nome').fill('Fiscal de Roteiro');
    await modal.getByLabel('E-mail').fill('fiscal.roteiro@gcf.local');
    await print(page, '466-perfil-supervisor-novo-fiscal');
    const criou = page.waitForResponse((r) => r.url().endsWith('/api/interno/usuarios') && r.request().method() === 'POST');
    await modal.getByRole('button', { name: /Criar|Salvar|Convidar/ }).click();
    expect((await criou).status()).toBe(201);
    await page.keyboard.press('Escape');

    // Na API: nenhum outro perfil, e nada de mudar o próprio perfil ou o de outra pessoa
    for (const perfilInterno of ['ADMIN', 'SUPERVISOR', 'GESTOR']) expect(await api(page, 'POST', '/api/interno/usuarios', { nome: 'Tentativa', email: `tentativa.${perfilInterno.toLowerCase()}@gcf.local`, perfilInterno }), perfilInterno).toBe(403);
    const eu = ((await (await page.request.get('/api/auth/me')).json()) as { usuario: { id: string } }).usuario.id;
    expect(await api(page, 'PATCH', `/api/interno/usuarios/${eu}`, { perfilInterno: 'ADMIN' })).toBe(403);
    await page.goto('/interno/usuarios');
    // D613 — do Fiscal, o Supervisor cuida só do acesso: bloquear, desbloquear e senha temporária; nada de perfil nem de revogar
    await page.getByRole('row').filter({ hasText: 'fiscal1@gcf.local' }).click();
    const ficha = page.getByRole('dialog');
    await expect(ficha).toContainText('Ana Fiscal');
    await expect(ficha.getByRole('combobox')).toHaveCount(0);
    await expect(ficha.getByRole('button', { name: /Revogar/ })).toHaveCount(0);
    await expect(ficha.getByTestId('acoes-do-fiscal').getByRole('button', { name: 'Bloquear' })).toBeVisible();
    await expect(ficha.getByRole('button', { name: 'Redefinir senha' })).toBeVisible();
    await page.keyboard.press('Escape');
    // De quem não é Fiscal, nada
    await page.getByRole('row').filter({ hasText: 'gestor@gcf.local' }).click();
    await expect(page.getByRole('dialog')).toContainText('Gabriela Gestora');
    await expect(page.getByRole('dialog').getByRole('button', { name: /Bloquear|Revogar|Redefinir/ })).toHaveCount(0);
  });

  test('cadastro de empresas e grupos e configurações: sem botão, "sem acesso" e 403', async ({ page }) => {
    await entrar(page, SUPERVISORA);
    const { empresa } = (await rotinasDoPainel(page)).find((r) => r.empresa.grupo)!;
    await page.goto('/interno/empresas');
    await esperarTela(page);
    await expect(page.getByRole('button', { name: 'Nova empresa' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Importar planilha' })).toHaveCount(0);
    await page.goto(`/interno/grupos/${empresa.grupo!.id}`);
    await esperarTela(page);
    for (const nome of ['Editar', 'Definir responsável do grupo']) await expect(page.getByRole('button', { name: nome, exact: true })).toHaveCount(0);
    await conferirSemAcesso(page, ['/interno/configuracoes', '/interno/rotinas', '/interno/tipos-documento', '/interno/tipos-entrega', '/interno/importar', '/interno/competencias', '/interno/vinculos', '/interno/auditoria', '/saude'], 'Ir para a Gestão');
    const proibidas: [Metodo, string, object][] = [
      ['POST', '/api/interno/empresas', { razaoSocial: 'Tentativa Ltda' }],
      ['PATCH', `/api/interno/empresas/${empresa.id}`, { municipio: 'Outro' }],
      ['POST', '/api/interno/grupos', { nome: 'Tentativa' }],
      ['PATCH', `/api/interno/grupos/${empresa.grupo!.id}`, { nome: 'Outro nome' }],
      ['POST', '/api/interno/lotes', { nome: 'Tentativa' }],
      ['POST', '/api/interno/tipos-entrega', { nome: 'Tentativa', natureza: 'GUIA', tributacoes: ['MEI'] }],
    ];
    for (const [metodo, caminho, corpo] of proibidas) expect(await api(page, metodo, caminho, corpo), `${metodo} ${caminho}`).toBe(403);
  });

  test('D556 — empresa sem fiscal: o que o cliente envia aparece no sininho do Supervisor, e o aviso leva à Análise', async ({ page }) => {
    // Uma empresa só deste cenário, sem fiscal, com o cliente da Alfa (removida no fim, com o que foi enviado)
    const base = '990000030001';
    const razaoSocial = 'Sem Fiscal do Roteiro 69';
    const cliente = await db.usuario.findUniqueOrThrow({ where: { email: 'responsavel@alfa.local' } });
    const competencia = await db.competencia.findFirstOrThrow({ where: { ano: 2026, mes: 11 } });
    const das = await db.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    const cnpj = base + calcularDigitosCnpj(base);
    const empresa = await db.empresa.create({ data: { razaoSocial, cnpj, regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', busca: razaoSocial.toLowerCase() } });
    try {
      await db.vinculoUsuarioEmpresa.create({ data: { usuarioId: cliente.id, empresaId: empresa.id, cnpj, perfil: 'RESPONSAVEL', status: 'APROVADO', origem: 'ESCRITORIO' } });
      const re = await db.rotinaEmpresa.create({ data: { empresaId: empresa.id, tipoRotinaId: das.id } });
      const rc = await db.rotinaCompetencia.create({ data: { rotinaEmpresaId: re.id, empresaId: empresa.id, tipoRotinaId: das.id, competenciaId: competencia.id, status: 'EM_ANDAMENTO' } });
      const doCliente = await apiComo('responsavel@alfa.local');
      const { csrfToken } = (await (await doCliente.get('/api/auth/csrf')).json()) as { csrfToken: string };
      const envio = await doCliente.post(`/api/cliente/empresas/${empresa.id}/documentos/avulso`, {
        headers: { 'x-csrf-token': csrfToken },
        multipart: { descricao: 'Contrato novo', rotinaCompetenciaId: rc.id, arquivo: { name: 'contrato.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 sintetico do roteiro 69') } },
      });
      expect(envio.status(), await envio.text()).toBe(201);

      await entrar(page, SUPERVISORA);
      await page.getByTestId('sino-notificacoes').click();
      const aviso = page.getByRole('listitem').filter({ hasText: `Documento avulso — ${razaoSocial}` });
      await expect(aviso).toContainText('Esta empresa está sem fiscal. Para escolher um, abra "Distribuição".');
      await print(page, '610-aviso-empresa-sem-fiscal');
      await aviso.getByText('Documento avulso').click();
      await expect(page).toHaveURL(/\/interno\/documentos/);
      await expect(page.getByText(razaoSocial).first()).toBeVisible();
    } finally {
      await db.notificacao.deleteMany({ where: { empresaId: empresa.id } });
      await db.empresa.delete({ where: { id: empresa.id } });
    }
  });

  test('390 px: barra de baixo própria e nenhuma tela com rolagem lateral', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, SUPERVISORA);
    const { empresa, id } = (await rotinasDoPainel(page))[0];
    const barra = page.getByTestId('barra-inferior');
    for (const item of ['hoje', 'gestao', 'analise', 'calendario', 'menu']) {
      const caixa = (await barra.getByTestId(`barra-${item}`).boundingBox())!;
      expect(Math.min(caixa.width, caixa.height), `toque de ${item}`).toBeGreaterThanOrEqual(44);
    }
    for (const tela of ['/interno/gestao', '/interno/minha-carteira', '/interno/painel', `/interno/rotinas/${id}`, '/interno/empresas', `/interno/empresas/${empresa.id}`, '/interno/grupos', '/interno/distribuicao', '/interno/documentos', '/interno/conferencia', '/interno/calendario', '/interno/indicadores', '/interno/usuarios', '/notificacoes', '/perfil']) {
      await page.goto(tela);
      await esperarTela(page);
      await semRolagemLateral(page, tela);
      if (tela === '/interno/minha-carteira') await print(page, '467-perfil-supervisor-atividades-390');
    }
    await page.goto('/interno/gestao');
    await barra.getByTestId('barra-menu').click();
    await expect(page.getByTestId('folha-menu')).toBeVisible();
    await page.waitForTimeout(350); // a folha termina de subir
    await page.screenshot({ path: 'e2e/prints/468-perfil-supervisor-menu-390.png' });
  });
});
