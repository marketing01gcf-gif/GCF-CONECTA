import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { entrar, print } from './apoio';
import { SUPERVISORA } from './apoioPerfis';

/**
 * D564 — pedido único: em "Pedir ao cliente", o mesmo documento (mesmo tipo e mesmo título) não é pedido duas vezes no mês, nem em
 * outra rotina da empresa. O nome 99b faz este roteiro rodar por último: ele cria pedidos na Alfa. Dados sintéticos. Print 628.
 */
const db = new PrismaClient({ datasources: { db: { url: 'file:./e2e.db' } } });
const TITULO = 'Contrato do roteiro 99b';
test.afterAll(() => db.$disconnect());

test('Pedir ao cliente: o mesmo documento não é pedido de novo em outra rotina da empresa; com outro título, é', async ({ page }) => {
  const rotinas = await db.rotinaCompetencia.findMany({
    where: { empresa: { razaoSocial: { startsWith: 'Empresa Alfa' } }, competencia: { ano: 2026, mes: 11 } },
    include: { tipoRotina: true },
  });
  const das = rotinas.find((r) => r.tipoRotina.codigo === 'SIMPLES_DAS')!;
  const outra = rotinas.find((r) => r.tipoRotina.codigo !== 'SIMPLES_DAS');
  expect(outra, 'a Alfa tem mais de uma rotina no mês').toBeTruthy();
  const criados = () => db.solicitacaoDocumento.count({ where: { empresaId: das.empresaId, titulo: { contains: 'roteiro 99b' } } });
  expect(await criados()).toBe(0);

  await entrar(page, SUPERVISORA);
  await page.goto(`/interno/rotinas/${das.id}?aba=pedir`);
  const pedir = page.getByTestId('pedir-ao-cliente');
  const pedirDocumento = async (rotinaId: string, titulo: string) => {
    await pedir.getByLabel('Rotina', { exact: true }).selectOption(rotinaId);
    await pedir.getByLabel('Tipo de documento').selectOption({ label: 'Outro documento' });
    await pedir.getByLabel(/^Título/).fill(titulo);
    await pedir.getByRole('button', { name: 'Pedir ao cliente' }).click();
  };

  await pedirDocumento(das.id, TITULO);
  await expect.poll(criados).toBe(1);
  // O formulário se limpa quando o pedido sai: só então dá para preencher o próximo
  await expect(pedir.getByLabel(/^Título/)).toHaveValue('');

  // Na outra rotina, o mesmo tipo e o mesmo título (maiúsculas não contam): o pedido não sai, e a tela diz onde ele já está
  await pedirDocumento(outra!.id, TITULO.toUpperCase());
  await expect(pedir.getByText(/já foi pedido ao cliente neste mês, na rotina Simples Nacional \/ DAS \(o cliente ainda não enviou\)/)).toBeVisible();
  expect(await criados()).toBe(1);
  await print(page, '628-pedido-unico-aviso');

  // Outro título é outro documento
  await pedirDocumento(outra!.id, `${TITULO}, aditivo`);
  await expect.poll(criados).toBe(2);
});
