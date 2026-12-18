import { expect, test } from '@playwright/test';
import { abrirVerMais, entrar, print } from './apoio';
import { GESTORA, api, conferirSemAcesso, esperarTela, rotinasDoPainel, semBotoesQueGravam, semRolagemLateral, type Metodo } from './apoioPerfis';

/**
 * Perfil da Gestora (D601): SÓ LEITURA em tudo. Nenhum botão que grave em nenhuma tela, aba ou janela dela, e 403 na API
 * em toda escrita. O menu, a Gestão e os números dela estão no roteiro 42. Prints 459 e 460.
 */
test.describe('Perfil da Gestora — só leitura', () => {
  test('telas, abas e janelas: nenhum botão que grave', async ({ page }) => {
    test.setTimeout(120_000);
    await entrar(page, GESTORA);
    const rotina = (await rotinasDoPainel(page)).find((r) => r.status === 'DISPONIVEL' && r.empresa.grupo)!;
    for (const tela of ['/interno/gestao', '/interno/painel', '/interno/empresas', '/interno/grupos', `/interno/grupos/${rotina.empresa.grupo!.id}`, `/interno/rotinas/${rotina.id}`, '/interno/calendario', '/interno/indicadores', '/interno/auditoria']) {
      await page.goto(tela);
      await esperarTela(page);
      await semBotoesQueGravam(page, tela);
    }

    // Ficha da empresa, em todas as abas: cadastro, rotinas, documentos exigidos e quem acessa
    await page.goto(`/interno/empresas/${rotina.empresa.id}`);
    await esperarTela(page);
    for (const aba of await page.getByRole('tab').all()) {
      await aba.click();
      await esperarTela(page);
      await semBotoesQueGravam(page, `ficha › ${await aba.innerText()}`);
    }
    await page.getByRole('tab', { name: 'Rotinas' }).click();
    await page.getByRole('button', { name: 'Documentos exigidos' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await semBotoesQueGravam(page, 'documentos exigidos', 'dialog');
    await expect(page.getByRole('dialog').locator('select, input:not([disabled])')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Acessos de clientes: a lista, sem a coluna de ações; Usuários: a pessoa aberta, sem perfil nem senha para mudar
    await page.goto('/interno/vinculos');
    for (const aba of ['Solicitações pendentes', 'Acessos ativos', 'Todos']) {
      await page.getByRole('tab', { name: aba }).click();
      await esperarTela(page);
      await semBotoesQueGravam(page, `acessos › ${aba}`);
      await expect(page.getByRole('columnheader', { name: 'Ações' })).toHaveCount(0);
    }
    await print(page, '459-perfil-gestora-acessos-so-consulta');
    await page.goto('/interno/usuarios');
    await esperarTela(page);
    await semBotoesQueGravam(page, 'usuários');
    await page.getByRole('row').filter({ hasText: 'fiscal1@gcf.local' }).click();
    await expect(page.getByRole('dialog')).toContainText('Ana Fiscal');
    await semBotoesQueGravam(page, 'usuário aberto', 'dialog');
    await expect(page.getByRole('dialog').getByRole('combobox')).toHaveCount(0);
    await print(page, '460-perfil-gestora-usuario-so-consulta');
  });

  test('rotina aberta, com o histórico: nada para operar', async ({ page }) => {
    await entrar(page, GESTORA);
    const rotina = (await rotinasDoPainel(page)).find((r) => r.status !== 'DISPONIVEL')!;
    await page.goto(`/interno/rotinas/${rotina.id}`);
    await esperarTela(page);
    await expect(page.getByTestId('rotina-consulta')).toContainText('Para consulta');
    await abrirVerMais(page, 'rotina-historico');
    await semBotoesQueGravam(page, 'rotina');
    await expect(page.getByRole('main').locator('textarea, input[type=file]')).toHaveCount(0);
  });

  test('importações e configurações: "sem acesso" com o caminho para a Gestão', async ({ page }) => {
    await entrar(page, GESTORA);
    await conferirSemAcesso(page, ['/interno/importar', '/interno/importar?aba=empresas', '/interno/configuracoes', '/interno/rotinas', '/interno/documentos'], 'Ir para a Gestão');
    await page.setViewportSize({ width: 390, height: 844 });
    await semRolagemLateral(page, 'sem acesso a 390 px');
  });

  test('API: 403 em cada escrita, e os dados continuam iguais', async ({ page }) => {
    await entrar(page, GESTORA);
    const rotina = (await rotinasDoPainel(page)).find((r) => r.empresa.grupo)!;
    const retrato = async () => JSON.stringify([await (await page.request.get(`/api/interno/empresas/${rotina.empresa.id}`)).json(), await (await page.request.get(`/api/interno/grupos/${rotina.empresa.grupo!.id}`)).json()]);
    const antes = await retrato();
    const escritas: [Metodo, string, object][] = [
      ['POST', '/api/interno/empresas', { razaoSocial: 'Tentativa Ltda' }],
      ['PATCH', `/api/interno/empresas/${rotina.empresa.id}`, { municipio: 'Outro' }],
      ['POST', '/api/interno/grupos', { nome: 'Tentativa' }],
      ['PATCH', `/api/interno/grupos/${rotina.empresa.grupo!.id}`, { nome: 'Outro nome' }],
      ['PUT', `/api/interno/grupos/${rotina.empresa.grupo!.id}/responsavel`, { responsavelFiscalId: null }],
      ['POST', '/api/interno/carteira/redistribuir', { empresaIds: [rotina.empresa.id], responsavelId: null }],
      ['PATCH', `/api/interno/rotinas/${rotina.id}/responsavel`, { responsavelId: null }],
      ['POST', `/api/interno/rotinas/${rotina.id}/status`, { para: 'EM_ANDAMENTO' }],
      ['POST', `/api/interno/empresas/${rotina.empresa.id}/rotinas`, {}],
      ['POST', '/api/interno/usuarios', { nome: 'Tentativa', email: 'tentativa@gcf.local', perfilInterno: 'FISCAL' }],
    ];
    for (const [metodo, caminho, corpo] of escritas) expect(await api(page, metodo, caminho, corpo), `${metodo} ${caminho}`).toBe(403);
    expect(await retrato()).toBe(antes);
  });
});
