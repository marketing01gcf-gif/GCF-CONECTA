import { expect, test, type Page } from '@playwright/test';
import type { ChecklistDaEmpresa, RespostaChecklistEmpresas } from '../shared/checklistEmpresa';
import { pdfDemo } from '../prisma/seed-util';
import { apiComo, entrar, print } from './apoio';
import { ANA, GESTORA, SUPERVISORA, api, desfazerPasso, esperarTela, linhaDoTempo, marcarPasso, semRolagemLateral } from './apoioPerfis';
import { formatarCnpj } from '../shared/cnpj';

/**
 * Checklist da apuração dentro de cada empresa da lista de Minhas atividades, ligado às etapas das rotinas (D510 a D514): os passos da tributação, marcados pelo fiscal, e o
 * "Finalizado" automático, quando todos os passos estão feitos e os documentos do mês, disponíveis ao cliente (D544). Dados sintéticos. Prints 496 a 498.
 */
const consultar = async (page: Page) => (await (await page.request.get('/api/interno/checklist-empresas')).json()) as RespostaChecklistEmpresas;

/** A janela da empresa em Minhas atividades (D519). */
async function abrirEmpresa(page: Page, empresa: ChecklistDaEmpresa) {
  await page.goto('/interno/minha-carteira');
  await esperarTela(page);
  await page.getByLabel('Buscar empresa').fill(empresa.razaoSocial);
  await expect(page.getByTestId('linha-empresa')).toHaveCount(1);
  await page.getByTestId('linha-empresa').click();
  const passos = page.getByTestId('checklist-empresa');
  await expect(passos).toBeVisible();
  return passos;
}

test.describe.serial('Checklist por empresa', () => {
  test('o fiscal marca os passos da empresa, e a marca fica guardada; ele não tem "Desfazer" (D544)', async ({ page }) => {
    await entrar(page, ANA);
    const { itens, empresas } = await consultar(page);
    // Todas as empresas do mês estão na lista, com ou sem rotina vencendo
    await page.goto('/interno/minha-carteira');
    await esperarTela(page);
    await expect(page.getByTestId('checklist-resumo')).toContainText(`de ${empresas} empresas`);
    await expect(page.getByTestId('linha-empresa').first().getByTestId('checklist-progresso')).toBeVisible();
    // Uma empresa sem nenhuma etapa marcada nas rotinas: os roteiros anteriores (o 70, por exemplo) já marcaram algumas
    const comecadas = new Set<string>();
    const { itens: rotinas } = (await (await page.request.get('/api/interno/painel?competencia=todas&porPagina=200')).json()) as { itens: { id: string; status: string; competencia: string; etapasApuracao: number; empresa: { id: string } }[] };
    for (const r of rotinas) if (r.etapasApuracao > 0) comecadas.add(r.empresa.id);
    // E com uma rotina do mês por entregar: a já entregue sem etapa não acompanha os passos (D504)
    const porEntregar = new Set(rotinas.filter((r) => r.competencia === '11/2026' && ['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'].includes(r.status)).map((r) => r.empresa.id));
    const empresa = itens.find((e) => e.regime === 'SIMPLES_NACIONAL' && !e.finalizada && !comecadas.has(e.id) && porEntregar.has(e.id) && e.etapas.every((p) => p.situacao === 'A_FAZER'));
    if (!empresa) throw new Error('nenhuma empresa do Simples sem passo feito');
    // Com documento do cliente pendente, o primeiro "Feito" pede justificativa (roteiro 94): aqui, todos já chegaram
    for (const r of rotinas.filter((r) => r.empresa.id === empresa.id && r.competencia === '11/2026')) {
      const { solicitacoes } = (await (await page.request.get(`/api/interno/rotinas/${r.id}`)).json()) as { solicitacoes: { id: string; status: string }[] };
      for (const s of solicitacoes.filter((s) => s.status !== 'ACEITO')) expect(await api(page, 'POST', `/api/interno/solicitacoes/${s.id}/aceitar`, { recebidoForaPortal: s.status !== 'EM_ANALISE' })).toBe(200);
    }
    expect((await linhaDoTempo(page.request, empresa.id)).esperaCliente).toBe(false);
    const passos = await abrirEmpresa(page, empresa);
    const passo = passos.getByTestId('passo-BAIXAR_NOTAS');
    await passo.getByTestId('feito-passo').click();
    await expect(passo).toHaveAttribute('data-situacao', 'FEITA');
    await expect(passo).toContainText('Ana Fiscal');
    await expect(page.getByTestId('checklist-progresso')).toContainText(`1 de ${empresa.total}`);
    // A mesma marca vale na linha do tempo das rotinas (D512)
    const etapas = async () => ((await (await page.request.get(`/api/interno/painel?competencia=todas&busca=${encodeURIComponent(empresa.razaoSocial)}&porPagina=50`)).json()) as { itens: { etapasApuracao: number }[] }).itens.map((r) => r.etapasApuracao);
    expect(await etapas()).toContain(1);
    // A apuração pede o lugar: sem ele, o "Feito" não marca (D513)
    const apurar = passos.getByTestId('passo-APURAR');
    await apurar.getByTestId('feito-passo').click();
    await expect(apurar.getByRole('alert')).toContainText('Escolha onde foi apurado');
    await expect(apurar).toHaveAttribute('data-situacao', 'A_FAZER');
    await apurar.getByLabel('Apurado em:').selectOption({ label: 'SITTAX' });
    await apurar.getByTestId('feito-passo').click();
    await expect(apurar).toHaveAttribute('data-situacao', 'FEITA');
    await expect(apurar.getByLabel('Apurado em:')).toHaveValue('SITTAX');
    await expect(apurar.getByRole('alert')).toHaveCount(0);
    // O último passo não tem "Feito": é do sistema
    await expect(passos.getByTestId('passo-FINALIZADO').getByTestId('feito-passo')).toHaveCount(0);
    await print(page, '496-checklist-por-empresa');
    await abrirEmpresa(page, empresa);
    await expect(passo).toHaveAttribute('data-situacao', 'FEITA');
    await expect(apurar.getByLabel('Apurado em:')).toHaveValue('SITTAX');
    await expect(page.getByTestId('desfazer-passo')).toHaveCount(0);
    // A Supervisora desfaz, do último para o primeiro, e a tela acompanha
    const supervisora = await apiComo(SUPERVISORA);
    for (const etapa of ['APURAR', 'BAIXAR_NOTAS'] as const) expect(await desfazerPasso(supervisora, empresa.id, etapa)).toMatchObject({ status: 200 });
    await supervisora.dispose();
    await abrirEmpresa(page, empresa);
    await expect(passo).toHaveAttribute('data-situacao', 'A_FAZER');
    await expect(apurar.getByLabel('Apurado em:')).toHaveValue('');
  });

  test('com o último documento publicado e o último passo feito, a empresa aparece como finalizada sozinha', async ({ page }) => {
    await entrar(page, ANA);
    const { itens, finalizadas } = await consultar(page);
    // A empresa a que falta menos; os documentos que faltam são publicados pela API
    const empresa = itens.filter((e) => !e.finalizada).sort((a, b) => a.documentos.faltam.length - b.documentos.faltam.length)[0];
    const { csrfToken } = (await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const TIPO: Record<string, string> = { Extrato: 'EXTRATO', Recibo: 'RECIBO', 'Comprovante de declaração': 'DECLARACAO', 'Extrato do parcelamento': 'EXTRATO', 'Termo do parcelamento': 'TERMO' };
    for (const [n, f] of empresa.documentos.faltam.entries()) {
      const rotina = (await (await page.request.get(`/api/interno/rotinas/${f.rotinaId}`)).json()) as { status: string };
      if (['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE'].includes(rotina.status))
        expect(await api(page, 'POST', `/api/interno/rotinas/${f.rotinaId}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Roteiro 75' })).toBe(200);
      const r = await page.request.post(`/api/interno/rotinas/${f.rotinaId}/entregas`, {
        headers: { 'x-csrf-token': csrfToken },
        multipart: { tipo: TIPO[f.documento] ?? 'GUIA', titulo: f.documento, arquivo: { name: `documento-${n}.pdf`, mimeType: 'application/pdf', buffer: pdfDemo(f.documento, [`Roteiro 75, documento ${n}`, `CNPJ: ${formatarCnpj(empresa.cnpj)}`, 'Competência: 11/2026']) } },
      });
      expect(r.status(), await r.text()).toBe(201);
    }
    // Só com os documentos ainda não: faltam os passos
    const passos = await abrirEmpresa(page, empresa);
    await expect(passos).toHaveAttribute('data-finalizada', 'false');
    await expect(passos.getByTestId('passo-FINALIZADO')).toContainText(/Faltam? \d+ passos?/);
    const supervisora = await apiComo(SUPERVISORA);
    for (const { etapa } of (await linhaDoTempo(supervisora, empresa.id)).etapas.filter((e) => e.situacao === 'A_FAZER')) expect(await marcarPasso(supervisora, empresa.id, etapa, { justificativa: 'Roteiro 75' }), etapa).toMatchObject({ status: 200 });
    await supervisora.dispose();
    await abrirEmpresa(page, empresa);
    await expect(page.getByTestId('checklist-resumo')).toContainText(`${finalizadas + 1} de`);
    await expect(passos).toHaveAttribute('data-finalizada', 'true');
    await expect(passos.getByTestId('passo-FINALIZADO')).toContainText('Todos os passos feitos e todos os documentos disponíveis ao cliente');
    await print(page, '497-checklist-finalizada');
  });

  test('a Gestora e o cliente não têm acesso', async ({ page, browser }) => {
    await entrar(page, GESTORA);
    expect((await page.request.get('/api/interno/checklist-empresas')).status()).toBe(403);
    const outra = await (await browser.newContext()).newPage();
    await entrar(outra, 'responsavel@alfa.local');
    expect((await outra.request.get('/api/interno/checklist-empresas')).status()).toBe(403);
    await outra.context().close();
  });

  test('celular: sem rolagem lateral e com 44 px em cada passo', async ({ browser }) => {
    const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', reducedMotion: 'reduce' });
    const page = await contexto.newPage();
    await entrar(page, ANA);
    await abrirEmpresa(page, (await consultar(page)).itens.find((e) => !e.finalizada)!);
    for (const passo of await page.locator('[data-testid^="passo-"]').all()) expect((await passo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await semRolagemLateral(page, 'checklist 360');
    await print(page, '498-checklist-celular');
    await contexto.close();
  });
});
