import { expect, test, type Page } from '@playwright/test';
import { calcularDigitosCnpj } from '../shared/cnpj';
import { abrirFiltros, abrirVerMais, entrar, print } from './apoio';

/**
 * 8.11 — Alerta de empresa sem movimento (dados SINTÉTICOS). Arquivo da automação: UTF-8 com BOM, ";",
 * cabeçalho cnpj;razao_social;competencia;situacao. 3+ competências seguidas → alerta SÓ interno
 * (Visão geral, painel, ficha e aviso ao responsável fiscal). O cliente nunca vê.
 */

test.describe.configure({ mode: 'serial' });

const CNPJ_FORA = '11223344' + '0001' + calcularDigitosCnpj('112233440001');
const SEED_ALERTA = 'Gráfica Ilha Bela Ltda';

async function empresaPorBusca(page: Page, busca: string) {
  const r = await page.request.get(`/api/interno/empresas?busca=${encodeURIComponent(busca)}&porPagina=5`);
  expect(r.ok()).toBeTruthy();
  return (await r.json()).itens[0] as { id: string; cnpj: string; razaoSocial: string };
}

function arquivo(linhas: string[]) {
  return { name: 'sem_movimento.csv', mimeType: 'text/csv', buffer: Buffer.from('﻿' + ['cnpj;razao_social;competencia;situacao', ...linhas].join('\r\n') + '\r\n', 'utf8') };
}

test.describe('8.11 — empresa sem movimento', () => {
  test('gestor: Gestão do escritório e painel mostram a empresa sem movimento há 3+ meses', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/gestao?competencia=2026-11');
    await abrirVerMais(page, 'sem-movimento'); // D298: seção recolhida de "Ver mais"
    const item = page.getByTestId('empresa-sem-movimento').filter({ hasText: SEED_ALERTA });
    await expect(item).toContainText('3 meses');
    await item.scrollIntoViewIfNeeded();
    await print(page, '200-visao-geral-sem-movimento');

    await page.goto('/interno/painel?competencia=2026-11&minhaCarteira=false');
    await abrirFiltros(page); // D266: o painel de filtros começa escondido
    const filtro = page.getByTestId('filtro-sem-movimento').getByRole('checkbox');
    await expect(filtro).toBeVisible();
    await filtro.click();
    await expect(page).toHaveURL(/semMovimento=true/);
    await expect(filtro).toBeChecked();
    await expect(page.getByText('atualizando')).toHaveCount(0);
    await expect(page.getByText(SEED_ALERTA).first()).toBeVisible();
    await expect(page.getByText('Sem movimento há 3 meses').first()).toBeVisible();
    await print(page, '201-painel-filtro-sem-movimento');
  });

  test('administrador: importa o sem_movimento.csv com prévia (CNPJ mascarado, empresa inexistente no relatório) e reimportar não duplica', async ({ page }) => {
    // D320: importar é operação — saiu do Gestor
    await entrar(page, 'admin@gcf.local');
    const delta = await empresaPorBusca(page, 'Delta');
    const linhas = [
      ...['2026-09', '2026-10', '2026-11'].map((c) => `${delta.cnpj};${delta.razaoSocial.toUpperCase()};${c};SEM_MOVIMENTO`),
      `${CNPJ_FORA};EMPRESA FORA DO PORTAL LTDA;2026-11;SEM_MOVIMENTO`,
      `${delta.cnpj};${delta.razaoSocial.toUpperCase()};11/2026;SEM_MOVIMENTO`,
    ];
    await page.goto('/interno/importar?aba=sem-movimento');
    await page.getByLabel('Arquivo sem_movimento.csv').setInputFiles(arquivo(linhas));
    await page.getByRole('button', { name: '2. Validar e pré-visualizar' }).click();
    const tabela = page.getByTestId('previa-sem-movimento');
    await expect(tabela).toContainText('Empresa não cadastrada');
    await expect(tabela).toContainText('EMPRESA FORA DO PORTAL LTDA');
    await expect(tabela).toContainText(`11.***.***/****-${CNPJ_FORA.slice(12)}`);
    await expect(tabela).toContainText('Competência inválida');
    // CNPJ completo não aparece na tela
    expect(await tabela.textContent()).not.toContain(delta.cnpj);
    await print(page, '202-importar-sem-movimento-previa');

    await page.getByTestId('confirmar-sem-movimento').click();
    await expect(page.getByTestId('resultado-sem-movimento')).toContainText('3 competência(s) marcada(s) sem movimento');
    await expect(page.getByTestId('quem-acompanha')).toContainText('o Supervisor e o Gestor, na Gestão do escritório'); // D607
    await print(page, '203-importar-sem-movimento-resultado');

    // De novo: tudo "Já importado", nada a confirmar
    await page.goto('/interno/importar?aba=sem-movimento');
    await page.getByLabel('Arquivo sem_movimento.csv').setInputFiles(arquivo(linhas));
    await page.getByRole('button', { name: '2. Validar e pré-visualizar' }).click();
    await expect(page.getByTestId('previa-sem-movimento')).toContainText('Já importado');
    await expect(page.getByTestId('confirmar-sem-movimento')).toBeDisabled();
    await print(page, '204-importar-sem-movimento-ja-importado');
  });

  test('fiscal responsável: recebe o aviso (uma vez), vê na ficha e desmarca na rotina com motivo', async ({ page }) => {
    await entrar(page, 'fiscal2@gcf.local');
    const delta = await empresaPorBusca(page, 'Delta');
    await page.goto('/notificacoes');
    await expect(page.getByText('Empresa sem movimento há 3 meses').first()).toBeVisible();
    // Um aviso por sequência: um para a Delta (e outro para a empresa do seed que também é do Bruno)
    await expect(page.getByText(new RegExp(`${delta.razaoSocial}.*está sem movimento há 3 competências`))).toHaveCount(1);
    await print(page, '205-fiscal-aviso-sem-movimento');
    await page.goto(`/interno/empresas/${delta.id}`);
    await expect(page.getByTestId('ficha-movimento')).toContainText('Sem movimento há 3 meses');
    await page.getByTestId('ficha-movimento').scrollIntoViewIfNeeded();
    await print(page, '206-ficha-sem-movimento');

    // Rotina DAS da Delta em 11/2026: desmarcar (teve movimento) com motivo
    const painel = await page.request.get(`/api/interno/painel?competencia=2026-11&minhaCarteira=false&busca=${encodeURIComponent(delta.cnpj)}&porPagina=10`);
    const rotinaId = ((await painel.json()).itens as { id: string }[])[0].id;
    await page.goto(`/interno/rotinas/${rotinaId}?aba=rotina`);
    const cartao = page.getByTestId('movimento-do-mes');
    await expect(cartao).toContainText('Sem movimento neste mês');
    await expect(cartao).toContainText('Sem movimento há 3 competências seguidas');
    await print(page, '207-rotina-movimento');
    await cartao.getByTestId('desmarcar-sem-movimento').click();
    await page.getByLabel('Motivo').fill('Cliente enviou notas de novembro.');
    await page.getByTestId('confirmar-movimento').click();
    await expect(cartao.getByTestId('marcar-sem-movimento')).toBeVisible();
    await expect(cartao).not.toContainText('Sem movimento há');
    await print(page, '208-rotina-desmarcada');
  });

  test('cliente (grupo da Delta): não vê nada de "sem movimento"', async ({ page }) => {
    await entrar(page, 'grupo@cliente.local');
    await page.goto('/notificacoes');
    await expect(page.getByText(/sem movimento/i)).toHaveCount(0);
    await page.goto('/');
    await expect(page.getByText(/sem movimento/i)).toHaveCount(0);
    await print(page, '209-cliente-sem-aviso-de-movimento');
    // Rotas internas bloqueadas no servidor
    expect((await page.request.get('/api/interno/movimento/importacao/modelo')).status()).toBe(403);
  });
});
