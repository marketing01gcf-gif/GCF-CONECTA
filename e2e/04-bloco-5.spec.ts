import { expect, test, type Page } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { abrirGuiasParaPagar, apiComo, entrar, print } from './apoio';

/**
 * Roteiro de revisão do Bloco 5 — pagamento de guias e guia vencida:
 * cliente (a guia vencida sai da página dele, D520; informar pagamento com comprovante),
 * equipe (conferir, confirmar, recusar, reenviar a vencida com juros e novo vencimento).
 * Comprovantes e guias usados aqui são PDFs SINTÉTICOS.
 */

interface GuiaCliente {
  id: string;
  titulo: string;
  vencida: boolean;
  arquivos: { id: string }[];
  rotina: { id: string; nome: string; competencia: string };
}

async function empresaDoCliente(page: Page, inicio: string): Promise<string> {
  const me = await (await page.request.get('/api/auth/me')).json();
  const e = (me.empresas as { id: string; razaoSocial: string }[]).find((x) => x.razaoSocial.startsWith(inicio));
  expect(e, `o usuário deve ter acesso à ${inicio}`).toBeTruthy();
  return e!.id;
}

async function guiasPendentes(page: Page, empresaId: string): Promise<GuiaCliente[]> {
  const r = await page.request.get(`/api/cliente/empresas/${empresaId}/dashboard`);
  expect(r.ok()).toBeTruthy();
  return (await r.json()).pagamentos as GuiaCliente[];
}

async function rotinaInterna(page: Page, competencia: string, empresa: string, codigo: string): Promise<string> {
  const r = await page.request.get(`/api/interno/painel?competencia=${competencia}&porPagina=200`);
  expect(r.ok()).toBeTruthy();
  const l = ((await r.json()).itens as { id: string; empresa: { razaoSocial: string }; rotina: { codigo: string } }[]).find((i) => i.empresa.razaoSocial.startsWith(empresa) && i.rotina.codigo === codigo);
  expect(l, `rotina ${codigo} da ${empresa} em ${competencia}`).toBeTruthy();
  return l!.id;
}

const comprovante = () => ({ name: 'comprovante.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Comprovante de pagamento (TESTE)', ['Documento fictício gerado pelo teste de ponta a ponta.']) });
const isoDaqui = (dias: number) => new Date(Date.now() + dias * 86400e3).toISOString().slice(0, 10);

test.describe.serial('Bloco 5 — pagamento de guias e guia vencida', () => {
  let alfaId: string;
  let vencida: Pick<GuiaCliente, 'id' | 'titulo' | 'rotina'>;
  let informada: GuiaCliente;

  test('responsável da Alfa: a guia vencida saiu da página (e o servidor não entrega o arquivo); fica o aviso de que vem outra', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    alfaId = await empresaDoCliente(page, 'Empresa Alfa');
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByTestId('inicio-cartao-guias')).toContainText('1 vencida');
    await abrirGuiasParaPagar(page, alfaId);

    expect((await guiasPendentes(page, alfaId)).filter((g) => g.vencida)).toEqual([]);
    vencida = (await (await page.request.get(`/api/cliente/empresas/${alfaId}/dashboard`)).json()).guiasVencidas[0];
    const aviso = page.getByTestId('guia-vencida-cliente').filter({ hasText: vencida.titulo });
    await expect(aviso).toContainText('O escritório vai enviar outra guia, com juros e novo vencimento.');
    await expect(aviso.getByRole('button', { name: 'Enviar comprovante' })).toBeVisible();
    await expect(page.getByTestId('guia-pendente').filter({ hasText: vencida.titulo })).toHaveCount(0);
    await print(page, '50-cliente-guia-vencida-bloqueada');

    // O bloqueio é do SERVIDOR (não só da tela): 422 GUIA_VENCIDA
    const fiscal = await apiComo('fiscal1@gcf.local');
    const { entregas } = (await (await fiscal.get(`/api/interno/rotinas/${vencida.rotina.id}`)).json()) as { entregas: GuiaCliente[] };
    await fiscal.dispose();
    const r = await page.request.get(`/api/cliente/empresas/${alfaId}/arquivos/${entregas.find((e) => e.id === vencida.id)!.arquivos[0].id}`);
    expect(r.status()).toBe(422);
    expect((await r.json()).codigo).toBe('GUIA_VENCIDA');
    await page.goto(`/empresas/${alfaId}/rotinas/${vencida.rotina.id}`);
    await expect(page.getByTestId('guia-vencida-cliente')).toBeVisible();
    await expect(page.getByTestId('entrega-cliente')).toHaveCount(0);
    await print(page, '51-cliente-rotina-com-guia-vencida');
  });

  test('financeiro da Alfa: informa o pagamento de uma guia no prazo, com comprovante', async ({ page }) => {
    await entrar(page, 'financeiro@alfa.local');
    informada = (await guiasPendentes(page, alfaId)).find((g) => !g.vencida)!;
    expect(informada, 'o seed deve ter guia da Alfa no prazo, sem pagamento informado').toBeTruthy();
    await abrirGuiasParaPagar(page, alfaId);
    const cartao = page.getByTestId('guia-pendente').filter({ hasText: informada.titulo }).first();
    await cartao.getByRole('button', { name: 'Enviar comprovante' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByLabel(/Data do pagamento/)).toHaveValue(/\d{4}-\d{2}-\d{2}/);
    await modal.locator('input[type=file]').setInputFiles(comprovante());
    await print(page, '52-financeiro-informar-pagamento');
    await modal.locator('footer').getByRole('button', { name: 'Enviar comprovante' }).click();
    await expect(page.getByText('Comprovante enviado. O escritório vai conferir.')).toBeVisible();

    await page.goto(`/empresas/${alfaId}/rotinas/${informada.rotina.id}`);
    const entrega = page.getByTestId('entrega-cliente').filter({ hasText: informada.titulo }).first();
    await expect(entrega).toContainText('Comprovante anexado');
    await expect(entrega).toContainText('Comprovante: comprovante.pdf');
    await expect(entrega.getByRole('button', { name: 'Enviar comprovante' })).toHaveCount(0); // D543: um botão só, e só enquanto falta
    await print(page, '53-financeiro-pagamento-informado');
  });

  test('supervisora: dá baixa no pagamento da Beta com um botão só (D548); fiscal1: recusa a informação da Alfa com motivo, na janela', async ({ page }) => {
    await entrar(page, 'supervisor@gcf.local');
    await page.goto(`/interno/rotinas/${await rotinaInterna(page, '2026-10', 'Empresa Beta', 'SIMPLES_DAS')}?aba=documentos`);
    const pagamento = page.getByTestId('comprovante-da-rotina').first();
    await expect(pagamento.getByTitle(/comprovante-pagamento\.pdf/).first()).toBeVisible();
    await print(page, '54-fiscal1-comprovante-anexado');
    // Dois botões, os mesmos da janela do Fiscal
    await expect(pagamento.getByRole('button', { name: /Conferir|Verificar/ })).toHaveCount(0);
    await expect(pagamento.getByRole('button', { name: /^Recusar/ })).toBeVisible();
    await pagamento.getByRole('button', { name: /^Dar baixa/ }).click();
    await expect(pagamento).toHaveCount(0);
    // D549 — depois da baixa, o comprovante e quem fez o quê ficam no histórico do pagamento
    const paga = page.getByTestId('documento-anexado').filter({ hasText: 'Pagamento verificado' }).first();
    await paga.getByTestId('historico-pagamento').locator('summary').click();
    await expect(paga.getByTestId('historico-pagamento')).toContainText('comprovante-pagamento.pdf');
    await expect(paga.getByTestId('historico-pagamento')).toContainText('Pagamento verificado · Sílvia');
    await print(page, '55-fiscal1-pagamento-confirmado');

    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto(`/interno/rotinas/${informada.rotina.id}?aba=documentos`);
    const janela = page.getByTestId('janela-empresa');
    const faixa = janela.getByTestId('comprovante-da-rotina').filter({ hasText: informada.titulo });
    await faixa.getByRole('button', { name: /^Recusar/ }).click();
    const modal = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Recusar e avisar o cliente' }) });
    await modal.getByLabel(/Motivo/).fill('O comprovante enviado é de outra guia.');
    await modal.getByRole('button', { name: 'Recusar e avisar o cliente' }).click();
    await expect(modal).toHaveCount(0);
    await expect(faixa).toHaveCount(0);
    await expect(janela.getByTestId('documento-anexado').filter({ hasText: informada.titulo })).toContainText('Pagamento não informado');
    await print(page, '56-fiscal1-pagamento-recusado');
  });

  test('fiscal1: a guia vencida voltou para Minhas atividades; reenvia com juros e novo vencimento, no lugar da anterior', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    const linha = page.getByTestId('guias-vencidas').getByTestId('guia-para-resolver').filter({ hasText: vencida.titulo });
    await expect(linha).toContainText('Empresa Alfa');
    await print(page, '57-fiscal1-guia-vencida-para-reenviar');
    await linha.getByTestId('reenviar-guia').click();
    const modal = page.getByRole('dialog', { name: 'Reenviar guia com juros' });
    await expect(modal).toContainText('Venceu em');
    await modal.locator('input[type=file]').setInputFiles({ ...comprovante(), name: 'guia-atualizada.pdf' });
    await modal.getByRole('button', { name: 'Alterar' }).click();
    await modal.getByLabel('Título').fill(`${vencida.titulo} (atualizada)`);
    await modal.getByLabel(/Novo vencimento/).fill('');
    // Sem um vencimento que ainda não passou, não publica
    const publicar = modal.getByRole('button', { name: 'Publicar para o cliente' });
    await expect(publicar).toBeDisabled();
    await modal.getByLabel(/Novo vencimento/).fill(isoDaqui(-1));
    await expect(publicar).toBeDisabled();
    await modal.getByLabel(/Novo vencimento/).fill(isoDaqui(5));
    await modal.getByLabel('Valor').fill('1234,56');
    await print(page, '58-fiscal1-publicar-substituindo');
    await publicar.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(linha).toHaveCount(0);
    // D549 — a guia substituída sai da janela do Fiscal; para a Supervisora, fica recolhida em "Canceladas e substituídas"
    await page.goto(`/interno/rotinas/${vencida.rotina.id}?aba=documentos`);
    await expect(page.getByTestId('documento-anexado').filter({ hasText: vencida.titulo })).toHaveCount(1);
    await expect(page.getByTestId('documento-anexado').filter({ hasText: vencida.titulo })).toContainText('(atualizada)');
    await page.context().clearCookies();
    await entrar(page, 'supervisor@gcf.local');
    await page.goto(`/interno/rotinas/${vencida.rotina.id}?aba=documentos`);
    await page.getByTestId('ver-canceladas').first().click();
    await expect(page.getByTestId('canceladas-e-substituidas').getByText('Substituída por guia atualizada')).toBeVisible();
    await print(page, '59-fiscal1-guia-substituida');
  });

  test('responsável da Alfa: vê só a guia atualizada e o aviso de recusa', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByTestId('inicio-cartao-guias')).toBeVisible();
    await expect(page.getByTestId('inicio-cartao-guias')).not.toContainText('vencida');
    await page.goto(`/empresas/${alfaId}/rotinas/${vencida.rotina.id}`);
    const nova = page.getByTestId('entrega-cliente').filter({ hasText: `${vencida.titulo} (atualizada)` });
    await expect(nova.getByTitle(/^Baixar /)).toBeVisible();
    await expect(nova).toContainText('1.234,56');
    await expect(page.getByTestId('entrega-cliente')).toHaveCount(1);
    await expect(page.getByTestId('guia-vencida-cliente')).toHaveCount(0);
    await print(page, '60-cliente-guia-atualizada');

    await page.goto('/notificacoes');
    await expect(page.getByText(/Informação de pagamento não aceita/)).toBeVisible();
    await print(page, '61-cliente-notificacao-recusa');
  });

  test('fiscal2 vê o pedido aberto da Gama; a supervisora, a guia substituída da Delta', async ({ page }) => {
    await entrar(page, 'fiscal2@gcf.local');
    await page.goto(`/interno/rotinas/${await rotinaInterna(page, '2026-10', 'Empresa Gama', 'ICMS')}?aba=documentos`);
    await expect(page.getByText('Cliente pediu uma nova guia')).toBeVisible();
    await print(page, '62-fiscal2-pedido-gama');
    await page.context().clearCookies();
    await entrar(page, 'supervisor@gcf.local');
    await page.goto(`/interno/rotinas/${await rotinaInterna(page, '2026-10', 'Empresa Delta', 'SIMPLES_DAS')}?aba=documentos`);
    await page.getByTestId('ver-canceladas').first().click();
    await expect(page.getByTestId('canceladas-e-substituidas').getByText('Substituída por guia atualizada')).toBeVisible();
    await print(page, '63-fiscal2-delta-substituida');
  });

  test('administrativo da Alfa: não vê guias nem pagamentos', async ({ page }) => {
    await entrar(page, 'administrativo@alfa.local');
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await expect(page.getByTestId('inicio-cartoes')).toBeVisible();
    await expect(page.getByTestId('inicio-cartao-guias')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enviar comprovante' })).toHaveCount(0);
  });
});
