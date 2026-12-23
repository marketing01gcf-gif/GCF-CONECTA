import { expect, test } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { apiComo, entrar, print } from './apoio';
import { ANA, esperarTela } from './apoioPerfis';

/**
 * Arquivo vazio na tela da equipe (D539): o aviso vem na escolha do arquivo, e o que o servidor recusa na leitura também aparece
 * antes de publicar. Dados SINTÉTICOS do seed e arquivos criados aqui. Print 579.
 */
test('anexar: arquivo de 0 B e PDF inválido são avisados na hora, e nada é publicado', async ({ page }) => {
  const ana = await apiComo(ANA);
  // Os roteiros anteriores publicam as rotinas em andamento: serve qualquer uma que não espere o cliente
  const { itens } = (await (await ana.get('/api/interno/painel?porPagina=100')).json()) as { itens: { id: string; status: string }[] };
  const rotina = itens.find((r) => r.status !== 'AGUARDANDO_CLIENTE')!;
  await ana.dispose();
  await entrar(page, ANA);
  await page.goto(`/interno/rotinas/${rotina.id}`);
  await esperarTela(page);
  await page.getByRole('button', { name: 'Publicar entrega' }).first().click();
  const janela = page.getByRole('dialog', { name: 'Publicar entrega' });
  const publicar = janela.getByRole('button', { name: /^(Publicar para o cliente|Guardar para publicar depois)$/ });
  const anexar = (name: string, buffer: Buffer) => janela.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/pdf', buffer });

  await anexar('guia-vazia.pdf', Buffer.alloc(0));
  await expect(janela.getByTestId('arquivo-vazio')).toContainText('O arquivo "guia-vazia.pdf" está vazio (0 B) e não foi anexado.');
  await expect(janela.getByRole('listitem')).toHaveCount(0);
  await expect(publicar).toBeDisabled();
  await print(page, '579-anexar-arquivo-vazio');

  // Tem conteúdo, mas não é um PDF: a recusa do servidor aparece antes de publicar
  await anexar('guia-estragada.pdf', Buffer.from('isto não é um PDF'));
  await expect(janela.getByTestId('arquivo-vazio')).toHaveCount(0);
  await expect(janela.getByRole('alert').filter({ hasText: 'não corresponde a um PDF válido' })).toBeVisible();
  await expect(publicar).toBeDisabled();

  await janela.getByRole('button', { name: 'Remover guia-estragada.pdf' }).click();
  await anexar('guia-boa.pdf', pdfDemo('Guia sintética', ['Roteiro 93']));
  await expect(janela.getByTestId('dados-do-documento')).toBeVisible();
  await expect(janela.getByRole('alert')).toHaveCount(0);
});
