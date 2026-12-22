import { expect, test, type Page } from '@playwright/test';
import { calcularDigitosCnpj, formatarCnpj } from '../shared/cnpj';
import { entrar, print } from './apoio';

/**
 * Roteiro de revisão do Bloco 3 — demandas do gestor atual e área de conferência.
 * Usa os dados do seed (importação de demonstração do "gestor atual") e roda depois dos Blocos 1 e 2.
 */

interface LinhaPainel {
  id: string;
  empresa: { razaoSocial: string; cnpj: string };
  rotina: { nome: string; codigo: string };
  responsavel: { nome: string } | null;
  etapa: string;
  situacaoGestor: string;
}

/** Rotina da Ana, sem documento, que o gestor atual ainda informa como pendente (alvo do cenário). */
async function escolherRotinaDaAna(page: Page) {
  const r = await page.request.get('/api/interno/painel?competencia=2026-11&porPagina=200');
  expect(r.ok()).toBeTruthy();
  const itens = (await r.json()).itens as LinhaPainel[];
  const alvo = itens.find(
    (l) =>
      l.responsavel?.nome === 'Ana Fiscal' &&
      l.etapa === 'APURACAO_NAO_IDENTIFICADA' &&
      l.situacaoGestor === 'PENDENTE' &&
      !/^(Empresa Alfa|Clínica|Academia|Padaria)/.test(l.empresa.razaoSocial),
  );
  expect(alvo, 'o seed deve ter uma rotina da Ana pendente e sem documento').toBeTruthy();
  return alvo!;
}

test.describe.serial('Bloco 3 — demandas do gestor atual e conferência', () => {
  let alvo: LinhaPainel;
  const cnpjNovo = (() => {
    const base = '112223330001';
    return formatarCnpj(base + calcularDigitosCnpj(base));
  })();

  test('administrador: importa a planilha do gestor atual — prévia e confirmação', async ({ page }) => {
    // D320: importar demandas é operação — saiu do Gestor
    await entrar(page, 'admin@gcf.local');
    alvo = await escolherRotinaDaAna(page);
    const csv = [
      'cnpj;competencia;rotina;status_gestor;data_conclusao;id_externo',
      `${formatarCnpj(alvo.empresa.cnpj)};2026-11;${alvo.rotina.codigo};concluído;30/11/2026;E2E-1`,
      `${cnpjNovo};2026-11;DAS;concluído;;E2E-2`,
      `${formatarCnpj(alvo.empresa.cnpj)};2026-11;${alvo.rotina.codigo};talvez;;E2E-3`,
    ].join('\r\n');

    await page.goto('/interno/importar?aba=demandas');
    await expect(page.getByRole('heading', { name: 'Importar demandas do gestor atual' })).toBeVisible();
    await page.getByLabel('Planilha de demandas').setInputFiles({ name: 'demandas-gestor-atual.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
    await page.getByRole('button', { name: '2. Validar e pré-visualizar' }).click();
    const cartao = (rotulo: string) => page.getByRole('button', { name: new RegExp(rotulo) }).getByTestId('valor-contador');
    await expect(cartao('Atualizar')).toHaveText('1');
    await expect(cartao('Para conferência')).toHaveText('1');
    await expect(cartao('Com erro')).toHaveText('1');
    await expect(page.getByText('Empresa não cadastrada no portal')).toBeVisible();
    await expect(page.getByText(/Status inválido/)).toBeVisible();
    await print(page, '20-admin-previa-demandas');

    await page.getByRole('button', { name: '3. Confirmar importação' }).click();
    const sucesso = page.getByText('Importação concluída');
    await expect(sucesso).toBeVisible();
    await expect(page.getByText(/1 rotina\(s\) atualizada\(s\)/)).toBeVisible();
    await print(page, '21-admin-importacao-concluida');
  });

  test('conferência: o Administrador descarta com motivo o item sem empresa; a fiscal1 vincula manualmente o da carteira', async ({ page }) => {
    // D254: linha da importação de demandas sem empresa reconhecida — a Fiscal não vê; era da Gestora e passou ao Administrador (D320)
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/conferencia?aba=documentos');
    await expect(page.getByRole('heading', { name: 'Área de conferência' })).toBeVisible();
    await expect(page.getByText('Empresa não cadastrada no portal (CNPJ 98.765.432/0001-98).')).toBeVisible();
    await expect(page.getByText(`Empresa não cadastrada no portal (CNPJ ${cnpjNovo}).`)).toBeVisible();

    // Descartar (CNPJ que não é cliente do escritório)
    const desconhecida = page.getByRole('row').filter({ hasText: '98.765.432/0001-98' });
    await desconhecida.getByRole('button', { name: 'Descartar' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Motivo do descarte').fill('CNPJ de empresa que não é cliente do escritório');
    await modal.getByRole('button', { name: 'Descartar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Empresa não cadastrada no portal (CNPJ 98.765.432/0001-98).')).toHaveCount(0);

    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/conferencia?aba=documentos');
    await expect(page.getByRole('heading', { name: 'Área de conferência' })).toBeVisible();
    await expect(page.getByText('A rotina ICMS não está configurada para Padaria Pão da Ilha Ltda.')).toBeVisible();
    await expect(page.getByText(`Empresa não cadastrada no portal (CNPJ ${cnpjNovo}).`)).toHaveCount(0);
    await print(page, '26-fiscal1-conferencia-pendentes');

    // Vincular: no gestor atual a demanda da Padaria foi lançada como ICMS, mas é o DAS
    const padaria = page.getByRole('row').filter({ hasText: 'Padaria Pão da Ilha Ltda' });
    await padaria.getByRole('button', { name: 'Vincular' }).click();
    const vinculo = page.getByRole('dialog');
    await expect(vinculo).toContainText('Padaria Pão da Ilha Ltda');
    await vinculo.getByLabel('Rotina').selectOption({ label: 'Simples Nacional / DAS · 11/2026' });
    await print(page, '27-fiscal1-vincular-item');
    await vinculo.getByRole('button', { name: 'Vincular' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('A rotina ICMS não está configurada para Padaria Pão da Ilha Ltda.')).toHaveCount(0);

    await page.getByRole('tab', { name: 'Resolvidos' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Padaria' })).toContainText('Vinculada a Padaria Pão da Ilha Ltda — Simples Nacional / DAS 11/2026');
    // O item sem empresa descartado pelo Administrador não aparece para a Fiscal (D254)
    await expect(page.getByRole('row').filter({ hasText: '98.765.432/0001-98' })).toHaveCount(0);
    await print(page, '28-fiscal1-conferencia-resolvidos');
  });

  test('fiscal1: a rotina mostra a situação no gestor atual e o documento', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    const { itens } = (await (await page.request.get('/api/interno/painel?busca=Clínica&documentoNaoLocalizado=true')).json()) as { itens: { id: string }[] };
    await page.goto(`/interno/rotinas/${itens[0].id}`);
    await expect(page.getByText('Gestor atual: Informado pelo fiscal')).toBeVisible();
    await expect(page.getByText('Documento: Não localizado')).toBeVisible();
    await print(page, '30-fiscal1-rotina-gestor-atual');
  });

});
