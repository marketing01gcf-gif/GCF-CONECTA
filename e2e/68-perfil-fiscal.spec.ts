import { expect, test } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';
import { ADMIN, ANA, api, conferirSemAcesso, esperarTela, rotinasDoPainel, type Metodo } from './apoioPerfis';

/**
 * Perfil do Fiscal (D604, D605): o trabalho dele na PRÓPRIA carteira; nada de cadastros nem configurações (empresas,
 * grupos, rotinas, usuários, tipos de documento). Prints 461 e 462.
 */
test.describe('Perfil do Fiscal', () => {
  test('a própria carteira: trabalha nas rotinas; as telas de operação abrem', async ({ page }) => {
    await entrar(page, ANA);
    const linhas = await rotinasDoPainel(page);
    expect(linhas.length).toBeGreaterThan(0);
    const aberta = linhas.find((r) => r.status === 'EM_ANDAMENTO') ?? linhas[0];
    await page.goto(`/interno/rotinas/${aberta.id}`);
    await esperarTela(page);
    await expect(page.getByTestId('janela-empresa').getByTestId('checklist-empresa')).toBeVisible();
    expect(((await (await page.request.get(`/api/interno/rotinas/${aberta.id}`)).json()) as { podeOperar: boolean }).podeOperar).toBe(true);
    for (const tela of ['/interno/minha-carteira', '/interno/documentos']) {
      await page.goto(tela);
      await esperarTela(page);
      await expect(page.getByTestId('sem-acesso'), tela).toHaveCount(0);
    }
  });

  test('cadastros: sem botão nas telas, e "sem acesso" nas de configuração', async ({ page }) => {
    await entrar(page, ANA);
    const { empresa } = (await rotinasDoPainel(page))[0];
    await page.goto('/interno/empresas');
    await esperarTela(page);
    for (const nome of ['Nova empresa', 'Trocar responsável']) await expect(page.getByRole('button', { name: nome })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Importar planilha' })).toHaveCount(0);
    await page.goto(`/interno/empresas/${empresa.id}`);
    await esperarTela(page);
    await expect(page.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Rotinas' }).click();
    await expect(page.getByTestId('rotinas-so-consulta')).toContainText('é o Supervisor ou o Administrador');
    await expect(page.getByRole('button', { name: 'Adicionar rotina' })).toHaveCount(0);
    await print(page, '461-perfil-fiscal-rotinas-da-empresa-so-consulta');

    await conferirSemAcesso(page, ['/interno/usuarios', '/interno/vinculos', '/interno/rotinas', '/interno/tipos-documento', '/interno/competencias', '/interno/configuracoes', '/interno/auditoria', '/interno/indicadores', '/interno/importar', '/interno/conferencia'], 'Ir para Minhas atividades');
    await print(page, '462-perfil-fiscal-sem-acesso');
    await page.getByRole('link', { name: 'Ir para Minhas atividades' }).click();
    await expect(page).toHaveURL(/\/interno\/minha-carteira$/);
  });

  test('API: 403 nos cadastros e nas configurações; 404 na carteira de outro fiscal', async ({ page }) => {
    await entrar(page, ANA);
    const { empresa, id } = (await rotinasDoPainel(page))[0];
    const detalhe = (await (await page.request.get(`/api/interno/empresas/${empresa.id}/rotinas`)).json()) as { id: string }[];
    const proibidas: [Metodo, string, object][] = [
      ['POST', '/api/interno/empresas', { razaoSocial: 'Tentativa Ltda' }],
      ['PATCH', `/api/interno/empresas/${empresa.id}`, { municipio: 'Outro' }],
      ['POST', '/api/interno/grupos', { nome: 'Tentativa' }],
      ['POST', `/api/interno/empresas/${empresa.id}/rotinas`, {}],
      ['PATCH', `/api/interno/rotinas-empresa/${detalhe[0].id}`, { diaPrazoInterno: 5 }],
      ['POST', '/api/interno/tipos-documento', { nome: 'Tentativa' }],
      ['POST', '/api/interno/usuarios', { nome: 'Tentativa', email: 'tentativa@gcf.local', perfilInterno: 'FISCAL' }],
      ['PATCH', `/api/interno/rotinas/${id}/responsavel`, { responsavelId: null }],
      ['GET', '/api/interno/usuarios', {}],
      // D529: a Conferência é do Supervisor e do Administrador
      ['GET', '/api/interno/conferencia', {}],
      ['GET', '/api/interno/guias-importadas', {}],
      ['POST', '/api/interno/guias-importadas/conferir', { entregaIds: ['x'] }],
    ];
    for (const [metodo, caminho, corpo] of proibidas) expect(await api(page, metodo, caminho, metodo === 'GET' ? undefined : corpo), `${metodo} ${caminho}`).toBe(403);

    const admin = await apiComo(ADMIN);
    const todas = ((await (await admin.get('/api/interno/painel?competencia=todas&porPagina=100')).json()) as { itens: { id: string; empresa: { id: string }; responsavel: { nome: string } | null }[] }).itens;
    await admin.dispose();
    const dela = new Set((await rotinasDoPainel(page)).map((r) => r.id));
    const doBruno = todas.find((r) => !dela.has(r.id) && r.responsavel?.nome === 'Bruno Fiscal')!;
    expect(await api(page, 'GET', `/api/interno/rotinas/${doBruno.id}`)).toBe(404);
    expect(await api(page, 'POST', `/api/interno/rotinas/${doBruno.id}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Fora da carteira' })).toBe(404);
  });
});
