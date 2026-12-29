import { expect, test, type Page } from '@playwright/test';
import { abrirFichaEmpresa, abrirVerMais, entrar, print } from './apoio';

/**
 * Roteiro de revisão do Bloco 6 — calendário preventivo:
 * feriados (nacionais do seed + municipal cadastrado na tela), alerta de conferência de vencimento,
 * data recomendada (regra geral × preferência da empresa), "preferência não atendida",
 * preferência editável na ficha e etapa real nos calendários interno e do cliente.
 */

interface Linha {
  id: string;
  empresa: { razaoSocial: string };
  rotina: { codigo: string };
  dataRecomendada: string | null;
  dataRecomendadaOrigem: string | null;
  alertaVencimento: { tipo: string; mensagem: string } | null;
  vencimentoFiscal: string | null;
}

async function linhaInterna(page: Page, competencia: string, empresa: string, codigo: string): Promise<Linha> {
  const r = await page.request.get(`/api/interno/painel?competencia=${competencia}&porPagina=200`);
  expect(r.ok()).toBeTruthy();
  const l = ((await r.json()).itens as Linha[]).find((i) => i.empresa.razaoSocial.startsWith(empresa) && i.rotina.codigo === codigo);
  expect(l, `rotina ${codigo} da ${empresa} em ${competencia}`).toBeTruthy();
  return l!;
}

const dia = (iso: string | null) => (iso ?? '').slice(0, 10);

test.describe.serial('Bloco 6 — calendário preventivo, preferências e feriados', () => {
  let vencimentoDasAlfa = '';

  test('administrador: feriados nacionais do seed (com os móveis) e cadastro de um feriado municipal', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/configuracoes');
    await page.getByRole('button', { name: 'Feriados' }).click();
    await expect(page.getByRole('heading', { name: 'Feriados', exact: true })).toBeVisible();
    await expect(page.getByTestId('feriado').filter({ hasText: 'Sexta-feira Santa' })).toContainText('03/04/2026');
    await expect(page.getByTestId('feriado').filter({ hasText: 'Consciência Negra' })).toContainText('20/11/2026');
    await print(page, '70-admin-feriados-nacionais');

    const das = await linhaInterna(page, '2026-11', 'Empresa Alfa', 'SIMPLES_DAS');
    vencimentoDasAlfa = dia(das.vencimentoFiscal);
    expect(das.alertaVencimento).toBeNull();
    await page.getByRole('button', { name: 'Cadastrar feriado' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel(/^Data/).fill(vencimentoDasAlfa);
    await modal.getByLabel(/^Nome do feriado/).fill('Feriado municipal de teste (e2e)');
    await modal.getByLabel(/^Abrangência/).selectOption('MUNICIPAL');
    await modal.getByLabel(/^UF/).selectOption('MA');
    await modal.getByLabel(/^Município/).fill('Sao Luis');
    await print(page, '71-admin-cadastrar-feriado-municipal');
    await modal.getByRole('button', { name: 'Cadastrar', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('feriado').filter({ hasText: 'Feriado municipal de teste (e2e)' })).toContainText('Sao Luis/MA');
    await print(page, '72-admin-feriado-municipal-cadastrado');
  });

  test('fiscal1: painel e rotina com alerta de conferência do vencimento e a data recomendada pela preferência', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    const das = await linhaInterna(page, '2026-11', 'Empresa Alfa', 'SIMPLES_DAS');
    expect(das.alertaVencimento?.tipo).toBe('FERIADO');
    // Alfa prefere receber até o dia 10: antecipa a regra geral (4 dias antes do vencimento)
    expect(das.dataRecomendadaOrigem).toBe('PREFERENCIA');
    expect(dia(das.dataRecomendada)).toBe('2026-12-10');

    await page.goto('/interno/painel?competencia=2026-11&busca=Alfa');
    // Na janela da empresa (D519), o alerta fica ao lado do vencimento; a data recomendada, em "Ver mais dados" da aba Rotina (D549)
    await page.getByTestId('linha-empresa').filter({ hasText: 'Empresa Alfa' }).click();
    await page.getByTestId('aba-documentos').click();
    await expect(page.getByTestId('rotina-da-empresa').filter({ hasText: 'Simples Nacional / DAS' }).getByTestId('alerta-vencimento')).toBeVisible();
    await print(page, '73-fiscal1-painel-alerta-e-recomendada');

    await page.context().clearCookies();
    await entrar(page, 'supervisor@gcf.local');
    await page.goto(`/interno/rotinas/${das.id}?aba=documentos`);
    const alerta = page.getByTestId('rotina-da-empresa').first().getByTestId('alerta-vencimento').getByRole('button');
    await expect(alerta).toHaveAccessibleName(/Feriado municipal de teste \(e2e\)/);
    await expect(alerta).toHaveAccessibleName(/Verifique a regra de antecipação\/prorrogação aplicável/);
    await page.goto(`/interno/rotinas/${das.id}?aba=rotina`);
    const dados = page.getByTestId('dados-da-rotina').first();
    await dados.getByTestId('ver-mais-dados').click();
    await expect(dados.getByTestId('data-recomendada')).toHaveText('10/12/2026');
    await expect(dados.getByText('(preferência da empresa)')).toBeVisible();
    await expect(dados.getByText('Receber até o dia 10')).toBeVisible();
    await print(page, '74-fiscal1-rotina-data-recomendada');
  });

  test('supervisora: DAS 10/2026 da Alfa — vencimento no feriado da Consciência Negra e preferência não atendida', async ({ page }) => {
    await entrar(page, 'supervisor@gcf.local');
    const das10 = await linhaInterna(page, '2026-10', 'Empresa Alfa', 'SIMPLES_DAS');
    expect(dia(das10.vencimentoFiscal)).toBe('2026-11-20');
    await page.goto(`/interno/rotinas/${das10.id}?aba=documentos`);
    await expect(page.getByTestId('rotina-da-empresa').first().getByTestId('alerta-vencimento').getByRole('button')).toHaveAccessibleName(/Consciência Negra/);
    await page.goto(`/interno/rotinas/${das10.id}?aba=rotina`);
    await page.getByTestId('dados-da-rotina').first().getByTestId('ver-mais-dados').click();
    await expect(page.getByTestId('mais-dados-da-rotina').getByText(/^Preferência não atendida: saiu em/)).toBeVisible();
    await print(page, '75-fiscal1-preferencia-nao-atendida');
  });

  test('fiscal1: calendário interno com datas recomendadas, etapa real e marcação de feriado', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/calendario');
    await expect(page.getByText('Data recomendada de entrega').first()).toBeVisible();
    // No mês, cada dia mostra poucos eventos ("+N evento(s)"); a Alfa é conferida na lista logo abaixo.
    // A prévia do dia é só visual; os links ficam no painel que abre ao clicar no dia (D312).
    await expect(page.getByTestId('evento-dia-previa').filter({ hasText: /^Rec\.: / }).first()).toBeVisible();
    await print(page, '76-fiscal1-calendario-datas-recomendadas');

    await page.getByRole('button', { name: 'Lista' }).click();
    const rec = page.getByTestId('evento-calendario').filter({ hasText: 'Data recomendada de entrega' }).filter({ hasText: 'Empresa Alfa' }).first();
    await expect(rec).toContainText('(preferência da empresa)');
    await expect(rec.locator('span[title^="Etapa real"]')).toBeVisible();
    const venc = page.getByTestId('evento-calendario').filter({ hasText: 'Vencimento fiscal' }).filter({ hasText: 'Empresa Alfa Comércio Ltda — Simples Nacional / DAS' }).first();
    // D312: o motivo curto fica à vista, e a explicação abre no ⚠ (mouse, toque ou teclado)
    await expect(venc.getByTestId('alerta-vencimento')).toContainText('Feriado');
    await venc.getByTestId('alerta-vencimento').getByRole('button').hover();
    await expect(page.getByTestId('dica-texto')).toContainText('Feriado municipal de teste (e2e)');
    await page.mouse.move(5, 5);
    await print(page, '77-fiscal1-calendario-lista-etapa');

    // Novembro: DAS 10/2026 vence em 20/11 (Consciência Negra) → marcado
    await page.getByRole('button', { name: 'Mês', exact: true }).click();
    await page.getByRole('button', { name: 'Mês anterior' }).click();
    await expect(page.getByRole('heading', { name: 'Novembro de 2026' })).toBeVisible();
    await expect(page.getByTestId('alerta-vencimento').first()).toBeVisible();
    await print(page, '78-fiscal1-calendario-novembro-feriado');
  });

  test('administrador: preferência na ficha da Alfa (com histórico de não atendidas) e alteração que recalcula', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await abrirFichaEmpresa(page, 'Alfa', 'Empresa Alfa Comércio Ltda');
    await abrirVerMais(page, 'ficha-preferencia'); // D306: seção recolhida da ficha
    const cartao = page.getByTestId('ficha-preferencia');
    await expect(cartao).toContainText('Receber até o dia 10');
    await expect(cartao).toContainText('O financeiro programa os pagamentos no dia 10');
    await expect(page.getByTestId('preferencias-nao-atendidas')).toContainText('Simples Nacional / DAS 10/2026');
    await print(page, '79-admin-ficha-preferencia');

    await page.getByRole('button', { name: 'Alterar', exact: true }).click();
    const modal = page.getByRole('dialog');
    const pref = modal.getByTestId('preferencia-entrega');
    await pref.getByLabel('Preferência').selectOption('DIAS_ANTES');
    await pref.getByLabel(/Dias antes do vencimento/).fill('7');
    await print(page, '80-admin-editar-preferencia');
    await modal.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cartao).toContainText('Receber 7 dia(s) antes do vencimento');
    await print(page, '81-admin-preferencia-alterada');

    // Recalculada a rotina ainda não disponibilizada (venc. 21/12 − 7 dias = 14/12, segunda-feira)
    const das = await linhaInterna(page, '2026-11', 'Empresa Alfa', 'SIMPLES_DAS');
    expect(dia(das.dataRecomendada)).toBe('2026-12-14');
    expect(das.dataRecomendadaOrigem).toBe('PREFERENCIA');
  });

  test('responsável da Alfa: calendário com a etapa de cada item e sem nada do calendário preventivo', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const me = await (await page.request.get('/api/auth/me')).json();
    const alfaId = (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    const api = await page.request.get(`/api/cliente/empresas/${alfaId}/calendario?de=2026-11-29&ate=2027-01-02`);
    const lista = (await api.json()) as { data: string; tipo: string; concluido: boolean }[];
    const corpo = JSON.stringify(lista);
    expect(corpo).not.toMatch(/DATA_RECOMENDADA|dataRecomendada|preferencia|alerta/);
    await page.goto(`/empresas/${alfaId}/calendario`);
    // O cliente vê só o que a equipe pediu ou publicou (ajustes do supervisor, item 5): aqui, o vencimento da guia publicada.
    // D525: só o mês; cada dia abre uma janela com o tipo de cada item
    expect(lista.some((e) => e.tipo === 'VENCIMENTO')).toBe(false);
    const pendente = lista.find((e) => e.tipo === 'GUIA_VENCE' && !e.concluido) ?? lista.find((e) => !e.concluido)!;
    await page.locator(`[data-testid="dia-calendario"][data-dia="${pendente.data.slice(0, 10)}"]`).click();
    await expect(page.getByTestId('painel-dia')).toContainText(/Guia vence|Enviar|Guia disponível/);
    await expect(page.getByText('Data recomendada')).toHaveCount(0);
    await expect(page.getByTestId('alerta-vencimento')).toHaveCount(0);
    await print(page, '82-cliente-calendario-etapa');
  });
});
