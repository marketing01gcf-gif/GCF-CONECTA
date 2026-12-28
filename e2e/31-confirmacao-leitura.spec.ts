import { expect, test, type APIRequestContext } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';

/**
 * Confirmação de leitura das notificações do CLIENTE. Ao entrar, o cliente abre o aviso numa janela flutuante
 * (título, data e texto completo) e confirma com "Li e estou ciente": marca como lida e grava quem leu, quando e
 * de qual empresa (auditado). A EQUIPE vê na rotina e no item ligado ao aviso "Lido pelo cliente: <nome> · <data>"
 * ou "Ainda não lido pelo cliente". Isolamento: outra empresa → 404. Dados SINTÉTICOS do seed.
 */

const TITULO = 'Comprovante de teste da confirmação (e2e)';

async function csrf(ctx: APIRequestContext) {
  return { 'X-CSRF-Token': ((await (await ctx.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken };
}

interface Leitura {
  id: string;
  titulo: string;
  usuario: { id: string; nome: string };
  lidaEm: string | null;
  leituraConfirmadaEm: string | null;
  itensIds: string[];
}

test.describe.serial('Cliente confirma a leitura; a equipe vê "Lido pelo cliente"', () => {
  let alfaId = '';
  let rotinaId = '';
  let solicitacaoId = '';
  let clienteId = '';
  let clienteNome = '';
  let notificacaoId = '';

  test('a Fiscal pede um documento; na rotina, o aviso aparece como ainda não lido pelo cliente', async ({ page }) => {
    // Ponto de partida conhecido: todas as notificações da Alfa lidas
    const cli = await apiComo('responsavel@alfa.local');
    const me = (await (await cli.get('/api/auth/me')).json()) as { usuario: { id: string; nome: string }; empresas: { id: string; razaoSocial: string }[] };
    alfaId = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    clienteId = me.usuario.id;
    clienteNome = me.usuario.nome;
    expect((await cli.post(`/api/notificacoes/ler-todas?empresaId=${alfaId}`, { headers: await csrf(cli) })).status()).toBe(200);

    // A Fiscal da Alfa pede 1 documento avulso na rotina da Alfa
    const ana = await apiComo('fiscal1@gcf.local');
    const painel = (await (await ana.get('/api/interno/painel?competencia=2026-11&busca=Empresa%20Alfa&porPagina=50')).json()) as { itens: { id: string }[] };
    rotinaId = painel.itens[0].id;
    const tipos = (await (await ana.get('/api/interno/tipos-documento')).json()) as { id: string; nome: string; ativo: boolean }[];
    const tipo = tipos.find((t) => t.ativo && t.nome !== 'Outro documento')!;
    const r = await ana.post(`/api/interno/rotinas/${rotinaId}/solicitacoes`, { headers: await csrf(ana), data: { tipoDocumentoId: tipo.id, titulo: TITULO } });
    expect(r.status(), await r.text()).toBe(201);
    solicitacaoId = ((await r.json()) as { id: string }).id;

    // Pela API: a rotina traz a leitura do cliente, ainda sem confirmação
    const rotina = (await (await ana.get(`/api/interno/rotinas/${rotinaId}`)).json()) as { leiturasCliente: Leitura[] };
    const doCliente = rotina.leiturasCliente.find((l) => l.titulo.includes(TITULO) && l.usuario.id === clienteId);
    expect(doCliente, 'aviso do pedido para o cliente').toBeTruthy();
    expect(doCliente!.leituraConfirmadaEm).toBeNull();
    expect(doCliente!.itensIds).toContain(solicitacaoId);
    notificacaoId = doCliente!.id;

    // O aviso também está nas não lidas do cliente (escopo da Alfa)
    const naoLidas = (await (await cli.get(`/api/notificacoes?naoLidas=true&empresaId=${alfaId}&porPagina=20`)).json()) as { itens: { id: string }[] };
    expect(naoLidas.itens.map((n) => n.id)).toContain(notificacaoId);
    await cli.dispose();
    await ana.dispose();

    // Na janela da Fiscal, o pedido diz que o cliente ainda não leu; os avisos por pessoa estão na página completa (D546)
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto(`/interno/rotinas/${rotinaId}?aba=pedir`);
    await expect(page.getByTestId('ja-pedidos').getByRole('listitem').filter({ hasText: TITULO }).first().getByTestId('leitura-cliente-item')).toHaveText('Ainda não lido pelo cliente');
    await page.context().clearCookies();
    await entrar(page, 'supervisor@gcf.local');
    await page.goto(`/interno/rotinas/${rotinaId}`);
    await page.getByTestId('ver-mais-rotina-avisos').click();
    const aviso = page.getByTestId('avisos-ao-cliente').locator('li', { hasText: TITULO });
    await expect(aviso.getByTestId('leitura-cliente').filter({ hasText: `Ainda não lido pelo cliente (${clienteNome})` })).toBeVisible();
    await expect(page.locator('li', { hasText: TITULO }).getByTestId('leitura-cliente-item')).toHaveText('Ainda não lido pelo cliente');
  });

  test('o cliente abre o aviso na janela flutuante, lê o texto completo e confirma', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local', { avisosAoEntrar: true });
    const lista = page.getByTestId('avisos-obrigatorios');
    await expect(lista).toBeVisible();
    const item = lista.getByTestId('aviso-obrigatorio').filter({ hasText: TITULO });
    await expect(item).toHaveCount(1);
    await expect(lista.getByTestId('avisos-sair')).toBeVisible();
    await print(page, '320-cliente-lista-de-avisos-a-confirmar');

    // Clicar no aviso abre a janela flutuante, sem navegar
    const endereco = page.url();
    await item.getByTestId('aviso-abrir').click();
    const janela = page.getByTestId('aviso-janela');
    await expect(janela).toBeVisible();
    await expect(janela.getByRole('heading')).toContainText(TITULO);
    await expect(janela.getByTestId('aviso-data')).toContainText(/\d{2}\/\d{2}\/\d{4}/);
    await expect(janela.getByTestId('aviso-texto-completo')).toContainText(`A equipe fiscal solicitou "${TITULO}"`);
    await expect(janela.getByTestId('aviso-confirmar')).toHaveText('Li e estou ciente');
    expect(page.url()).toBe(endereco);
    await print(page, '321-cliente-janela-flutuante-texto-completo');

    // "Li e estou ciente": confirmada; o aviso tem link, então aparece "Ver o que foi pedido" (D524)
    await janela.getByTestId('aviso-confirmar').click();
    await expect(janela).toContainText('Leitura confirmada.');
    await expect(janela.getByTestId('aviso-ir-para')).toHaveText('Ver o que foi pedido');
    await expect(janela.getByTestId('aviso-voltar')).toHaveText(/^(Voltar à lista|Continuar)$/);
    await print(page, '322-cliente-leitura-confirmada');

    // Voltar: com todas confirmadas, a janela some
    await janela.getByTestId('aviso-voltar').click();
    await expect(janela).toHaveCount(0);
    await expect(lista).toHaveCount(0);
    expect(page.url()).toBe(endereco);
  });

  test('a Fiscal vê "Lido pelo cliente" no pedido, e a Supervisora também na rotina; a API traz a data da confirmação', async ({ page }) => {
    const ana = await apiComo('fiscal1@gcf.local');
    const rotina = (await (await ana.get(`/api/interno/rotinas/${rotinaId}`)).json()) as { leiturasCliente: Leitura[] };
    const leitura = rotina.leiturasCliente.find((l) => l.id === notificacaoId)!;
    expect(leitura.leituraConfirmadaEm).not.toBeNull();
    expect(leitura.lidaEm).not.toBeNull();
    await ana.dispose();

    await entrar(page, 'fiscal1@gcf.local');
    await page.goto(`/interno/rotinas/${rotinaId}?aba=pedir`);
    await expect(page.getByTestId('ja-pedidos').getByRole('listitem').filter({ hasText: TITULO }).first().getByTestId('leitura-cliente-item')).toContainText(`Lido pelo cliente: ${clienteNome}`);
    await page.context().clearCookies();
    await entrar(page, 'supervisor@gcf.local');
    await page.goto(`/interno/rotinas/${rotinaId}`);
    await page.getByTestId('ver-mais-rotina-avisos').click();
    const aviso = page.getByTestId('avisos-ao-cliente').locator('li', { hasText: TITULO });
    const linha = aviso.getByTestId('leitura-cliente').filter({ hasText: `Lido pelo cliente: ${clienteNome} · ` });
    await expect(linha).toBeVisible();
    await expect(linha).toContainText(/\d{2}\/\d{2}\/\d{4}/);
    const doItem = page.locator('li', { hasText: TITULO }).getByTestId('leitura-cliente-item');
    await expect(doItem).toContainText(`Lido pelo cliente: ${clienteNome}`);
    await linha.scrollIntoViewIfNeeded();
    await print(page, '323-fiscal-ve-lido-pelo-cliente');
  });

  test('isolamento: cliente de outra empresa não confirma a notificação da Alfa (404)', async () => {
    const beta = await apiComo('responsavel@beta.local');
    const meBeta = (await (await beta.get('/api/auth/me')).json()) as { empresas: { id: string }[] };
    const h = await csrf(beta);
    // Pela empresa da Alfa (sem acesso) e pela própria empresa: os dois dão 404, com a mesma resposta
    const pelaAlfa = await beta.post(`/api/cliente/empresas/${alfaId}/notificacoes/${notificacaoId}/confirmar-leitura`, { headers: h });
    expect(pelaAlfa.status()).toBe(404);
    for (const e of meBeta.empresas.filter((x) => x.id !== alfaId)) {
      const pelaPropria = await beta.post(`/api/cliente/empresas/${e.id}/notificacoes/${notificacaoId}/confirmar-leitura`, { headers: h });
      expect(pelaPropria.status()).toBe(404);
    }
    // Inexistente também é 404
    const inexistente = await beta.post(`/api/cliente/empresas/${meBeta.empresas[0].id}/notificacoes/nao-existe/confirmar-leitura`, { headers: h });
    expect(inexistente.status()).toBe(404);
    await beta.dispose();

    // Confirmar de novo (o próprio cliente) é idempotente: 200 com a mesma data
    const cli = await apiComo('responsavel@alfa.local');
    const r = await cli.post(`/api/cliente/empresas/${alfaId}/notificacoes/${notificacaoId}/confirmar-leitura`, { headers: await csrf(cli) });
    expect(r.status()).toBe(200);
    expect(((await r.json()) as { leituraConfirmadaEm: string | null }).leituraConfirmadaEm).not.toBeNull();
    await cli.dispose();
  });
});
