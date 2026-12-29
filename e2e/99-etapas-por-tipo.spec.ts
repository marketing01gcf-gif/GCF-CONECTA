import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { calcularDigitosCnpj } from '../shared/cnpj';
import { entrar, print } from './apoio';
import { ADMIN, ANA, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D555 — a linha do tempo segue o tipo das rotinas do mês: empresa só com ISS não tem "Verificar DIFAL", e empresa só com
 * parcelamento tem um passo só, o de enviar os arquivos. No Painel, cada rotina mostra quantas etapas ela tem. Dados sintéticos.
 * Prints 607 a 609.
 */
test.describe.configure({ mode: 'serial' });

const db = new PrismaClient({ datasources: { db: { url: 'file:./e2e.db' } } });
const cnpj = (base: string) => base + calcularDigitosCnpj(base);
const PRESTADORA = 'Prestadora do Roteiro 99';
const PARCELADA = 'Parcelada do Roteiro 99';
const criadas: string[] = [];

/** Uma empresa da Ana com uma rotina só em 11/2026, em andamento. */
async function criarEmpresa(razaoSocial: string, base: string, regime: string, codigo: string, extras: { descricao?: string; modalidade?: string } = {}) {
  const ana = await db.usuario.findUniqueOrThrow({ where: { email: ANA } });
  const competencia = await db.competencia.findFirstOrThrow({ where: { ano: 2026, mes: 11 } });
  const tipo = await db.tipoRotina.findUniqueOrThrow({ where: { codigo } });
  const empresa = await db.empresa.create({ data: { razaoSocial, cnpj: cnpj(base), regime, uf: 'MA', municipio: 'São Luís', busca: razaoSocial.toLowerCase(), responsavelFiscalId: ana.id } });
  const re = await db.rotinaEmpresa.create({ data: { empresaId: empresa.id, tipoRotinaId: tipo.id, ...extras } });
  await db.rotinaCompetencia.create({
    data: { rotinaEmpresaId: re.id, empresaId: empresa.id, tipoRotinaId: tipo.id, competenciaId: competencia.id, status: 'EM_ANDAMENTO', responsavelId: ana.id, prazoInterno: new Date('2026-12-15T00:00:00Z'), vencimentoFiscal: new Date('2026-12-21T00:00:00Z') },
  });
  criadas.push(empresa.id);
}

test.beforeAll(async () => {
  await criarEmpresa(PRESTADORA, '990000010001', 'SIMPLES_NACIONAL', 'ISS');
  await criarEmpresa(PARCELADA, '990000020001', 'SIMPLES_NACIONAL', 'PARCELAMENTO', { descricao: 'PGFN', modalidade: 'PGFN' });
});
test.afterAll(async () => {
  await db.empresa.deleteMany({ where: { id: { in: criadas } } });
  await db.$disconnect();
});

const abrirJanela = async (page: Page, empresa: string) => {
  await page.goto(`/interno/minha-carteira?competencia=2026-11&busca=${encodeURIComponent(empresa)}`);
  await esperarTela(page);
  await page.getByTestId('linha-empresa').filter({ hasText: empresa }).click();
  const janela = page.getByTestId('janela-empresa');
  await expect(janela.getByTestId('checklist-empresa')).toBeVisible();
  return janela;
};

test('Fiscal: só ISS, "Verificar DIFAL" não se aplica; só parcelamento, um passo e o "Finalizado"', async ({ page }) => {
  await entrar(page, ANA);
  let janela = await abrirJanela(page, PRESTADORA);
  const difal = janela.getByTestId('passo-DIFAL');
  await expect(difal).toHaveAttribute('data-situacao', 'NAO_SE_APLICA');
  await expect(difal).toContainText('neste mês a empresa só tem ISS');
  await expect(difal.getByRole('button', { name: /Feito/ })).toHaveCount(0);
  await print(page, '607-linha-do-tempo-so-iss');

  janela = await abrirJanela(page, PARCELADA);
  await expect(janela.locator('[data-testid^="passo-"][data-situacao]')).toHaveCount(2);
  await expect(janela.getByTestId('passo-ENVIAR_ARQUIVOS')).toHaveAttribute('data-situacao', 'A_FAZER');
  await expect(janela.getByTestId('passo-FINALIZADO')).toContainText('0 de 3 documentos disponíveis ao cliente');
  await print(page, '608-linha-do-tempo-so-parcelamento');
  await page.setViewportSize({ width: 360, height: 780 });
  await semRolagemLateral(page, 'parcelamento 360');
});

test('Administrador, Painel: o parcelamento conta "0 de 1" e o ISS, "0 de 4"', async ({ page }) => {
  await entrar(page, ADMIN);
  for (const [empresa, progresso] of [[PRESTADORA, '0 de 4'], [PARCELADA, '0 de 1']]) {
    await page.goto(`/interno/painel?competencia=2026-11&busca=${encodeURIComponent(empresa)}`);
    await esperarTela(page);
    await expect(page.getByTestId('progresso-apuracao').first(), empresa).toContainText(progresso);
  }
  await print(page, '609-painel-progresso-do-parcelamento');
  // Na etapa de baixar notas, só quem tem nota para baixar
  await page.goto('/interno/painel?competencia=2026-11&etapaApuracao=BAIXAR_NOTAS&busca=Roteiro%2099');
  await esperarTela(page);
  await expect(page.getByText(PRESTADORA).first()).toBeVisible();
  await expect(page.getByText(PARCELADA)).toHaveCount(0);
});
