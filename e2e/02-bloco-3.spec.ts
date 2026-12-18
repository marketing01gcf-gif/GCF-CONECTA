import { expect, test, type Page } from '@playwright/test';
import { calcularDigitosCnpj, formatarCnpj } from '../shared/cnpj';
import { caixaDeBusca, entrar, print } from './apoio';

/**
 * Roteiro de revisão do Bloco 3 — demandas do gestor atual, divergências e área de conferência.
 * Usa os dados do seed (importação de demonstração do "gestor atual") e roda depois dos Blocos 1 e 2.
 */

interface LinhaPainel {
  id: string;
  empresa: { razaoSocial: string; cnpj: string };
  rotina: { nome: string; codigo: string };
  responsavel: { nome: string } | null;
  etapa: string;
  situacaoGestor: string;
  divergenciasAbertas: number;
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
      l.divergenciasAbertas === 0 &&
      !/^(Empresa Alfa|Clínica|Academia|Padaria)/.test(l.empresa.razaoSocial),
  );
  expect(alvo, 'o seed deve ter uma rotina da Ana pendente e sem documento').toBeTruthy();
  return alvo!;
}

test.describe.serial('Bloco 3 — demandas do gestor atual, divergências e conferência', () => {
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
    const cartao = (rotulo: string) => page.getByRole('button', { name: new RegExp(rotulo) }).locator('span.text-2xl');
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
    await expect(page.getByText(/Divergências: 1 aberta\(s\)/)).toBeVisible();
    await print(page, '21-admin-importacao-concluida');
  });

  test('fiscal1: recebe o aviso agrupado das divergências críticas', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    // Quantas críticas a carteira tem HOJE (o seed calcula os atrasos pela data do dia: o número muda com o calendário)
    const criticas = (await (await page.request.get('/api/interno/divergencias?gravidade=CRITICA&minhaCarteira=true&porPagina=1')).json()).total as number;
    expect(criticas).toBeGreaterThan(0);
    await page.goto('/notificacoes');
    const aviso = page.getByText(`${criticas} divergências críticas novas`);
    await expect(aviso).toBeVisible();
    await expect(page.getByText(/Clínica Bem Viver Ltda/).first()).toBeVisible();
    await print(page, '22-fiscal1-aviso-divergencias-criticas');
  });

  test('fiscal1: vê as divergências da carteira e resolve a nova com conclusão', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/divergencias');
    // D252: o Fiscal vê só a própria carteira, sem o filtro "Somente minha carteira"
    await expect(page.getByLabel('Somente minha carteira')).toHaveCount(0);
    const criticas = (await (await page.request.get('/api/interno/divergencias?gravidade=CRITICA&minhaCarteira=true&porPagina=1')).json()).total as number;
    await expect(page.getByRole('button', { name: /Críticas/ }).locator('span.text-2xl')).toHaveText(String(criticas));
    const linha = page.getByRole('row').filter({ hasText: alvo.empresa.razaoSocial }).filter({ hasText: 'Concluído sem evidência' });
    // A linha vem resumida: a descrição aparece ao abrir
    await linha.getByTestId('divergencia-expandir').click();
    await expect(linha).toContainText('o gestor anterior informa que a apuração foi concluída');
    await expect(linha).toContainText('Atenção');
    await print(page, '23-fiscal1-divergencias-abertas');

    await linha.getByRole('button', { name: 'Resolver' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByRole('button', { name: 'Resolver' })).toBeDisabled();
    await modal.getByLabel('Conclusão da verificação').fill('Apuração feita no gestor antigo; a guia será publicada no portal hoje.');
    await print(page, '24-fiscal1-resolver-divergencia');
    await modal.getByRole('button', { name: 'Resolver' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(linha).toHaveCount(0);

    await page.getByRole('tab', { name: 'Resolvidas' }).click();
    const resolvida = page.getByRole('row').filter({ hasText: alvo.empresa.razaoSocial }).filter({ hasText: 'Concluído sem evidência' });
    await resolvida.getByTestId('divergencia-expandir').click();
    await expect(resolvida).toContainText('Resolvida por Ana Fiscal');
    await expect(resolvida).toContainText('a guia será publicada no portal hoje');
    await print(page, '25-fiscal1-divergencias-resolvidas');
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

  test('fiscal1: o painel e a rotina mostram as divergências abertas', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/painel'); // o Fiscal entra em "Minha carteira"
    const busca = caixaDeBusca(page);
    await busca.fill('Clínica');
    await busca.press('Enter');
    // Um status por rotina: "Divergência" (de atenção) ou, perto do prazo, "Divergência crítica" — a gravidade muda
    // com a data de hoje (o seed calcula os prazos pelo dia); a gravidade e a quantidade ficam nos detalhes da linha
    await expect(page.getByTestId('resumo-empresa').first()).toContainText(/\d+ divergências?/); // D328: etiqueta, não texto corrido
    const linha = page.getByTestId('linha-rotina').filter({ has: page.getByTestId('status-principal').filter({ hasText: /^Divergência( crítica)?$/ }) }).first();
    await expect(linha).toBeVisible();
    await linha.getByRole('button', { name: /^Detalhes de Clínica Bem Viver Ltda/ }).click();
    await expect(page.getByTestId('detalhes-rotina')).toContainText(/divergência\(s\) aberta\(s\) — a mais grave: (Atenção|Crítica)/);
    await print(page, '29-fiscal1-painel-com-divergencia');
    await page.keyboard.press('Escape');

    await linha.getByRole('link').first().click();
    await expect(page.getByText(/Divergências abertas \(\d+\)/)).toBeVisible();
    await expect(page.getByText('Gestor atual: Informado pelo fiscal')).toBeVisible();
    await expect(page.getByText('Documento: Não localizado')).toBeVisible();
    await print(page, '30-fiscal1-rotina-com-divergencia');
  });

  test('administrador: vê as divergências de todo o escritório (carteira não marcada)', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/divergencias');
    await expect(page.getByLabel('Somente minha carteira')).not.toBeChecked();
    // O total depende da data de hoje (itens de 11/2026 ficam críticos ao se aproximar da data de entrega):
    // confere com a API do escritório todo, que precisa ir além da carteira da Ana (5 críticas)
    const api = await page.request.get('/api/interno/divergencias');
    const criticas = (await api.json()).resumo.porGravidade.CRITICA as number;
    expect(criticas).toBeGreaterThanOrEqual(9);
    await expect(page.getByRole('button', { name: /Críticas/ }).locator('span.text-2xl')).toHaveText(String(criticas));
    await expect(page.getByRole('cell', { name: 'Bruno Fiscal' }).first()).toBeVisible();
    await print(page, '31-admin-divergencias-escritorio');
  });
});
