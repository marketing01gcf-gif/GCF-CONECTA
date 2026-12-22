import { expect, test } from '@playwright/test';
import { abrirFichaEmpresa, abrirVerMais, apiComo, entrar, print } from './apoio';

/**
 * 8.5 — Grupo dividido: as três saídas do alerta de conflito de responsabilidade.
 * Dados do seed (fictícios): "Grupo Exemplo Participações", responsável Ana Fiscal; depois do
 * roteiro 01, Beta, Gama e Delta estão com Bruno Fiscal como exceção autorizada.
 * (A terceira saída — "continuar mesmo assim" — já é exercitada no roteiro 01, prints 04 e 05.)
 */
const GRUPO = 'Grupo Exemplo Participações';

test.describe.serial('8.5 — Grupo dividido: manter, reorganizar ou continuar mesmo assim', () => {
  // D605: distribuir as carteiras é do Administrador (antes, a Gestora também distribuía)
  test('admin: manter o grupo com o fiscal atual cancela a troca e fica no histórico', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await abrirFichaEmpresa(page, 'Alfa', 'Empresa Alfa Comércio Ltda');
    await page.getByRole('button', { name: 'Editar' }).click();
    await page.getByLabel('Responsável fiscal').selectOption({ label: 'Bruno Fiscal' });
    await page.getByRole('button', { name: 'Salvar' }).click();

    const modal = page.getByRole('dialog');
    await expect(modal.getByText('O que deseja fazer?')).toBeVisible();
    await expect(modal.getByTestId('saida-manter')).toContainText(`O ${GRUPO} continua com Ana Fiscal.`);
    await expect(modal.getByTestId('saida-reorganizar')).toContainText(`Todo o ${GRUPO} passa para Bruno Fiscal`);
    await expect(modal.getByRole('radio', { name: /Continuar mesmo assim/ })).toBeEnabled();
    await expect(modal.getByRole('button', { name: 'Escolha uma opção' })).toBeDisabled();
    await print(page, '160-grupo-dividido-tres-saidas-na-empresa');

    await modal.getByRole('radio', { name: /Manter o grupo com o fiscal atual/ }).check();
    await expect(modal.getByLabel(/Motivo/)).toHaveCount(0);
    await modal.getByRole('button', { name: 'Manter e cancelar a troca' }).click();
    await expect(page.getByText('A troca foi cancelada: o grupo continua com o fiscal atual.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await abrirVerMais(page, 'ficha-responsabilidade'); // D306: histórico recolhido na ficha
    const linha = page.getByRole('row', { name: /Grupo mantido/ });
    await expect(linha).toContainText(`Troca para Bruno Fiscal cancelada: o ${GRUPO} continua com Ana Fiscal.`);
    await expect(linha).toContainText('Administrador GCF');
    await print(page, '161-grupo-dividido-manter-historico');
  });

  test('admin: reorganizar o grupo leva o grupo inteiro para o novo fiscal e desfaz as exceções', async ({ page }) => {
    const motivo = 'Bruno passa a responder por todo o grupo a partir de dezembro (teste)';
    await entrar(page, 'admin@gcf.local');
    await abrirFichaEmpresa(page, 'Alfa', 'Empresa Alfa Comércio Ltda');
    await page.getByRole('button', { name: 'Editar' }).click();
    await page.getByLabel('Responsável fiscal').selectOption({ label: 'Bruno Fiscal' });
    await page.getByRole('button', { name: 'Salvar' }).click();

    const modal = page.getByRole('dialog');
    await modal.getByRole('radio', { name: /Reorganizar o grupo/ }).check();
    await expect(modal.getByTestId('saida-reorganizar')).toContainText('o responsável do grupo e as 4 empresas');
    await expect(modal.getByTestId('saida-reorganizar')).toContainText('As 3 exceções autorizadas deixam de existir.');
    const botao = modal.getByRole('button', { name: 'Reorganizar o grupo' });
    await expect(botao).toBeDisabled();
    await modal.getByLabel('Motivo da reorganização').fill(motivo);
    await expect(botao).toBeEnabled();
    await print(page, '162-grupo-dividido-reorganizar-com-motivo');
    await botao.click();
    await expect(page.getByText('O grupo inteiro passou para o novo fiscal.')).toBeVisible();

    // Ficha do grupo: responsável único, todas as empresas seguem o grupo; histórico com o motivo
    await page.goto('/interno/grupos');
    await page.getByRole('row', { name: new RegExp(GRUPO) }).getByRole('link', { name: GRUPO }).click();
    // Espera a ficha abrir: a lista de grupos também tem selos "Responsável único" (o seed tem mais de um grupo)
    await expect(page.getByRole('heading', { level: 1, name: GRUPO })).toBeVisible();
    await expect(page.getByText('Responsável único')).toBeVisible();
    await expect(page.getByText('Responsável do grupo: Bruno Fiscal')).toBeVisible();
    await expect(page.getByText('Exceção autorizada')).toHaveCount(0);
    await expect(page.getByText('Segue o grupo')).toHaveCount(4);
    const reorganizadas = page.getByRole('row', { name: /Grupo reorganizado/ });
    await expect(reorganizadas.first()).toContainText(motivo);
    expect(await reorganizadas.count()).toBeGreaterThanOrEqual(5); // o grupo + as 4 empresas
    await print(page, '163-grupo-dividido-reorganizado-ficha-do-grupo');
  });

  test('admin: as três saídas disponíveis; manter na definição do responsável do grupo', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/grupos');
    await page.getByRole('row', { name: new RegExp(GRUPO) }).getByRole('link', { name: GRUPO }).click();
    await page.getByRole('button', { name: 'Definir responsável do grupo' }).click();
    await page.getByLabel('Fiscal responsável pelo grupo').selectOption({ label: 'Ana Fiscal' });
    await page.getByLabel('Aplicar a todas as empresas do grupo (recomendado)').uncheck();
    await page.getByRole('button', { name: 'Salvar' }).click();

    const modal = page.getByRole('dialog');
    await expect(modal).toContainText(`${GRUPO} passará a ser atribuído ao fiscal Ana Fiscal`);
    for (const nome of [/Manter o grupo com o fiscal atual/, /Reorganizar o grupo/, /Continuar mesmo assim/]) {
      await expect(modal.getByRole('radio', { name: nome })).toBeEnabled();
    }
    await expect(modal.getByTestId('saida-manter')).toContainText(`O ${GRUPO} continua com Bruno Fiscal.`);
    await modal.getByRole('radio', { name: /Continuar mesmo assim/ }).check();
    await expect(modal.getByLabel('Motivo da divisão')).toBeVisible();
    await print(page, '164-grupo-dividido-tres-saidas-admin');

    await modal.getByRole('radio', { name: /Manter o grupo com o fiscal atual/ }).check();
    await modal.getByRole('button', { name: 'Manter e cancelar a troca' }).click();
    await expect(page.getByText('Troca cancelada: o grupo continua com o fiscal atual.')).toBeVisible();
    await expect(page.getByText('Responsável do grupo: Bruno Fiscal')).toBeVisible();
    await expect(page.getByRole('row', { name: /Grupo mantido/ }).first()).toContainText('Troca do responsável do grupo para Ana Fiscal cancelada');
    await print(page, '165-grupo-dividido-manter-responsavel-do-grupo');

    // Auditoria: as três saídas registradas (mantido, reorganizado e a divisão autorizada do roteiro 01)
    await page.goto('/interno/auditoria');
    await page.getByLabel('Ação (prefixo)').fill('responsabilidade.');
    await page.getByRole('button', { name: 'Filtrar' }).click();
    for (const acao of ['responsabilidade.grupo_mantido', 'responsabilidade.grupo_reorganizado', 'responsabilidade.divisao_autorizada']) {
      await expect(page.getByText(acao, { exact: true }).first()).toBeVisible();
    }
    await print(page, '166-grupo-dividido-auditoria');
  });

  // D606: trocar o fiscal da empresa leva as rotinas abertas. Os roteiros seguintes contam com a Ana trabalhando as rotinas do
  // Alfa (antes, elas ficavam com ela mesmo depois da troca); por isso a Alfa volta para ela, com as rotinas
  test('a Alfa volta para a Ana, com as rotinas abertas', async () => {
    const admin = await apiComo('admin@gcf.local');
    const { csrfToken } = (await (await admin.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const usuarios = (await (await admin.get('/api/interno/usuarios?porPagina=100')).json()) as { itens?: { id: string; email: string }[] } | { id: string; email: string }[];
    const lista = Array.isArray(usuarios) ? usuarios : (usuarios.itens ?? []);
    const ana = lista.find((u) => u.email === 'fiscal1@gcf.local')!;
    const alfa = ((await (await admin.get('/api/interno/empresas?busca=Alfa&porPagina=5')).json()) as { itens: { id: string; razaoSocial: string }[] }).itens.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!;
    const r = await admin.post('/api/interno/carteira/redistribuir', { headers: { 'X-CSRF-Token': csrfToken }, data: { empresaIds: [alfa.id], responsavelId: ana.id, confirmarDivisao: true, motivoDivisao: 'Roteiro 13: volta para a Ana' } });
    expect(r.ok(), await r.text()).toBe(true);
    await admin.dispose();
  });
});
