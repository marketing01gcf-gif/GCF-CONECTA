import { expect, test } from '@playwright/test';
import { entrar, print } from './apoio';
import { SUPERVISORA, esperarTela } from './apoioPerfis';

/**
 * D611 — ponto 6 do Supervisor (T.I., 30/12/2026): as três listas da Gestão mostram o número da empresa antes do nome
 * (pedidos de nova guia, pagamentos a conferir e comprovantes atrasados). Dados SINTÉTICOS do seed. Print 634.
 */
interface Empresa { id: string; numero?: string | null; razaoSocial: string }
interface Operacao { pedidos: { empresa: Empresa }[]; pagamentosAConferir: { empresa: Empresa }[]; comprovantesAtrasados: { empresa: Empresa }[] }

test('D611: as três listas da Gestão mostram o número da empresa antes do nome', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/gestao');
  await esperarTela(page);
  // A mesma consulta da tela, sem filtro
  const { operacao } = (await (await page.request.get('/api/interno/visao-geral')).json()) as { operacao: Operacao };

  let conferidas = 0;
  for (const [secao, item, lista] of [
    ['pedidos', 'pedido-cliente', operacao.pedidos],
    ['pagamentos', 'pagamento-a-conferir', operacao.pagamentosAConferir],
    ['comprovantes', 'comprovante-atrasado', operacao.comprovantesAtrasados],
  ] as const) {
    const comNumero = lista.findIndex((i) => i.empresa.numero);
    if (comNumero < 0) continue;
    const botao = page.getByTestId(`ver-mais-${secao}`);
    if ((await botao.getAttribute('aria-expanded')) !== 'true') await botao.click();
    const { numero, razaoSocial } = lista[comNumero].empresa;
    const linha = page.getByTestId(item).nth(comNumero);
    await expect(linha.getByTestId('numero-empresa-painel'), secao).toHaveText(`${numero} ·`);
    await expect(linha.getByRole('link').first(), secao).toHaveText(`${numero} · ${razaoSocial}`);
    conferidas++;
  }
  expect(conferidas, 'o seed deve ter ao menos uma das três listas com empresa numerada').toBeGreaterThan(0);
  await print(page, '634-gestao-numero-da-empresa');
});
