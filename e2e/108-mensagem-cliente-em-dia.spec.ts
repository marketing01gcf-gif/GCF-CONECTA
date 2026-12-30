import { expect, test, type APIRequestContext } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';
import { central, pdfSintetico } from './apoioEnvios';
import { ADMIN, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D615 — mensagem positiva ao cliente em dia (pedido do T.I. de 30/12/2026, textos aprovados por ele). Aqui, o primeiro
 * momento: o cliente envia o último documento pedido do mês e recebe o agradecimento no sino, uma vez só. O segundo
 * momento ("Mês fechado") e o isolamento entre empresas estão em `server/tests/clienteEmDia.test.ts`.
 * Dados SINTÉTICOS. Prints 640 e 641.
 */
const CLIENTE = 'cliente8@cliente.local';
const MES = '2026-11';
const PEDIDO = 'Contrato social atualizado (roteiro 108)';
const TITULO = 'Recebemos todos os documentos de 11/2026';
const TEXTO = 'Obrigado! Você já enviou tudo o que pedimos para 11/2026. Agora é com a gente: avisamos quando as guias e os documentos do mês estiverem disponíveis.';

const csrf = async (ctx: APIRequestContext) => ({ 'x-csrf-token': ((await (await ctx.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken });
const corpo = async <T>(ctx: APIRequestContext, url: string) => (await (await ctx.get(url)).json()) as T;

test('o cliente envia o último documento pedido do mês e recebe o agradecimento no sino, uma vez só', async ({ page }) => {
  test.setTimeout(120_000);
  const cliente = await apiComo(CLIENTE);
  const admin = await apiComo(ADMIN);
  const { empresas } = await corpo<{ empresas: { id: string; razaoSocial: string }[] }>(cliente, '/api/auth/me');
  const empresa = empresas[0];
  const avisos = async () => JSON.stringify(await corpo<unknown>(cliente, `/api/notificacoes?empresaId=${empresa.id}&porPagina=100`));
  const quantos = async () => (await avisos()).split(TITULO).length - 1;
  const enviar = async (solicitacaoId: string, marca: string) => {
    const r = await cliente.post(`/api/cliente/empresas/${empresa.id}/solicitacoes/${solicitacaoId}/arquivos`, {
      headers: await csrf(cliente),
      multipart: { arquivo: { name: `${marca}.pdf`, mimeType: 'application/pdf', buffer: pdfSintetico(marca) } },
    });
    expect(r.status(), await r.text()).toBe(201);
  };
  expect(await quantos()).toBe(0);

  // A equipe pede mais um documento, obrigatório, numa rotina do mês
  const tipos = await corpo<{ id: string; ativo: boolean }[]>(admin, '/api/interno/tipos-documento');
  const rotinaId = (await central(cliente, empresa.id, MES)).rotinas[0].id;
  const pedido = await admin.post(`/api/interno/rotinas/${rotinaId}/solicitacoes`, { headers: await csrf(admin), data: { tipoDocumentoId: tipos.find((t) => t.ativo)!.id, titulo: PEDIDO, obrigatorio: true } });
  expect(pedido.status(), await pedido.text()).toBe(201);

  // O cliente envia o que depende dele naquele mês; o pedido novo fica por último
  const pendentes = (await central(cliente, empresa.id, MES)).solicitacoes.filter((s) => s.status === 'PENDENTE' || s.status === 'COMPLEMENTO_SOLICITADO');
  const ultimo = pendentes.find((s) => s.titulo === PEDIDO)!;
  expect(ultimo, 'o pedido novo aparece para o cliente').toBeTruthy();
  for (const [i, s] of pendentes.filter((p) => p.id !== ultimo.id).entries()) await enviar(s.id, `roteiro-108-${i + 1}`);
  expect(await quantos(), 'antes do último documento, nada').toBe(0);
  await enviar(ultimo.id, 'roteiro-108-contrato');
  expect(await quantos()).toBe(1);

  // No sino do cliente, com o texto aprovado
  await entrar(page, CLIENTE);
  await page.goto(`/empresas/${empresa.id}`);
  await esperarTela(page);
  await page.getByTestId('sino-notificacoes').click();
  await expect(page).toHaveURL(/\/notificacoes/);
  const aviso = page.getByTestId('notificacao').filter({ hasText: TITULO }).first();
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText(empresa.razaoSocial);
  await expect(aviso.getByTestId('texto-da-notificacao')).toContainText(TEXTO);
  await semRolagemLateral(page, 'notificações 1366');
  await print(page, '640-mensagem-enviou-tudo');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(aviso).toBeVisible();
  await semRolagemLateral(page, 'notificações 390');
  await print(page, '641-mensagem-enviou-tudo-celular');

  // Uma vez por empresa e por mês: a equipe pede complemento, o cliente reenvia, e a mensagem não se repete
  const complemento = await admin.post(`/api/interno/solicitacoes/${ultimo.id}/complemento`, { headers: await csrf(admin), data: { motivo: 'Falta a última alteração (roteiro 108)' } });
  expect(complemento.status(), await complemento.text()).toBe(200);
  await enviar(ultimo.id, 'roteiro-108-contrato-completo');
  expect(await quantos()).toBe(1);

  await cliente.dispose();
  await admin.dispose();
});
