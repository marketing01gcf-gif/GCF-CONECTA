import { expect, test, type Locator, type Page } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';

/**
 * Visual azul (D326 a D329), dados SINTÉTICOS do seed:
 *  - a lista de empresas é a mesma no Painel, na Gestão, em Minhas atividades e em Empresas (D328): colunas que batem com
 *    o cabeçalho, etiquetas com ícone e número, o mais urgente primeiro e a seta que abre as rotinas;
 *  - no celular, cada empresa é um cartão empilhado;
 *  - fonte embutida e indicadores neutros com faixa fina (D326 e D327);
 *  - nenhuma tela rola para o lado a 390 px, nos dois temas e em todos os perfis.
 */
const GESTOR = 'gestor@gcf.local';
const ADMIN = 'admin@gcf.local';
const FISCAL = 'fiscal1@gcf.local';

async function esperarTela(page: Page) {
  await expect(page.getByRole('heading').first()).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.getByText(/^Carregando\.\.\.$/)).toHaveCount(0);
}

/** O que a linha mostra, na ordem da urgência: 0 = atrasada, 1 = em aberto, 2 = nada em aberto; e os dias até o vencimento. */
async function urgencias(linhas: Locator) {
  const textos = await linhas.evaluateAll((trs) =>
    trs.map((tr) => [(tr.querySelector('[data-testid="resumo-empresa"]') as unknown as { innerText: string }).innerText, (tr.querySelector('[data-testid="vencimento-empresa"]') as unknown as { innerText: string }).innerText]),
  );
  return textos.map(([situacao, vencimento]) => {
    const m = /(hoje)|(em|há) (\d+) dias?/.exec(vencimento);
    return {
      faixa: /\d+ atrasadas?/.test(situacao) ? 0 : /com guia disponível|Sem rotinas/.test(situacao) ? 2 : 1,
      dias: !m ? null : m[1] ? 0 : Number(m[3]) * (m[2] === 'há' ? -1 : 1),
    };
  });
}

function conferirOrdem(lista: { faixa: number; dias: number | null }[]) {
  expect(lista.length).toBeGreaterThan(1);
  for (let i = 1; i < lista.length; i++) {
    const [a, b] = [lista[i - 1], lista[i]];
    expect(a.faixa, `linha ${i + 1}: a situação mais urgente vem antes`).toBeLessThanOrEqual(b.faixa);
    if (a.faixa === b.faixa && b.dias !== null) expect(a.dias ?? Infinity, `linha ${i + 1}: o vencimento mais próximo vem antes`).toBeLessThanOrEqual(b.dias);
  }
}

const COLUNAS = ['Empresa', 'Situação', 'Responsável', 'Próximo vencimento'];

test.describe('Lista de empresas (D328)', () => {
  test('gestor: a mesma lista em Painel, Gestão e Empresas, com as colunas alinhadas ao cabeçalho', async ({ page }) => {
    await entrar(page, GESTOR);
    for (const endereco of ['/interno/painel?competencia=2026-11', '/interno/gestao', '/interno/empresas']) {
      await page.goto(endereco);
      const lista = page.getByTestId('lista-empresas');
      await expect(lista, endereco).toHaveCount(1);
      const linha = lista.getByTestId('linha-empresa').first();
      await expect(linha).toBeVisible();
      for (const coluna of COLUNAS) await expect(lista.getByRole('columnheader', { name: coluna, exact: true }), `${endereco}: ${coluna}`).toBeVisible();

      // Cada coluna começa no mesmo lugar do título dela
      const pares = [
        ['Situação', linha.getByTestId('resumo-empresa')],
        ['Responsável', linha.getByTestId('responsavel-empresa')],
        ['Próximo vencimento', linha.getByTestId('vencimento-empresa')],
      ] as const;
      for (const [coluna, celula] of pares) {
        const titulo = (await lista.getByRole('columnheader', { name: coluna, exact: true }).boundingBox())!;
        const conteudo = (await celula.boundingBox())!;
        expect(conteudo.x, `${endereco}: ${coluna} embaixo do título`).toBeGreaterThanOrEqual(titulo.x - 1);
        expect(conteudo.x + 1, `${endereco}: ${coluna} embaixo do título`).toBeLessThan(titulo.x + titulo.width);
      }
      // Etiquetas curtas, com ícone e número; nada de texto corrido
      await expect(linha.getByTestId('resumo-empresa')).not.toContainText('·');
      await expect(linha.getByTestId('resumo-empresa').locator('svg').first()).toBeVisible();
    }
  });

  test('gestor: o mais urgente vem primeiro no Painel e em Empresas; dá para voltar à ordem por nome', async ({ page }) => {
    await entrar(page, GESTOR);
    await page.goto('/interno/painel?competencia=2026-11');
    const linhas = page.getByTestId('linha-empresa');
    await expect(linhas.first()).toBeVisible();
    conferirOrdem(await urgencias(linhas));
    await print(page, '373-painel-mais-urgente-primeiro');

    await page.goto('/interno/empresas');
    await page.getByTestId('agrupar-por-grupo').uncheck();
    await expect(page.getByTestId('cabecalho-grupo')).toHaveCount(0);
    await expect(linhas.first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    conferirOrdem(await urgencias(linhas));
    await print(page, '374-empresas-mais-urgente-primeiro');

    await page.goto('/interno/empresas?ordenar=empresa');
    await expect(linhas.first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    const nomes = await page.getByTestId('nome-empresa').allInnerTexts();
    expect(nomes).toEqual([...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR')));
  });

  test('gestor: a seta ou um toque na linha abre as rotinas em uma tabela simples; o nome leva à ficha só em Empresas', async ({ page }) => {
    await entrar(page, GESTOR);
    await page.goto('/interno/painel?competencia=2026-11');
    const linha = page.getByTestId('linha-empresa').filter({ hasText: 'Empresa Alfa Comércio Ltda' });
    const seta = linha.getByTestId('abrir-empresa');
    await expect(seta).toHaveAttribute('aria-expanded', 'false');
    await seta.click();
    await expect(seta).toHaveAttribute('aria-expanded', 'true');
    const detalhe = page.getByTestId('detalhe-empresa');
    await expect(detalhe).toHaveCount(1);
    for (const coluna of ['Rotina', 'Prazo interno', 'Vencimento', 'Status']) await expect(detalhe.getByRole('columnheader', { name: coluna, exact: true })).toBeVisible();
    await print(page, '375-painel-empresa-aberta');
    // Um toque em qualquer lugar da linha fecha e abre
    await linha.getByTestId('resumo-empresa').click();
    await expect(detalhe).toHaveCount(0);
    await linha.getByTestId('resumo-empresa').click();
    await expect(detalhe).toHaveCount(1);
    await expect(linha.getByRole('link')).toHaveCount(0);

    // Teclado: a seta recebe o foco e o Enter fecha
    await seta.focus();
    await page.keyboard.press('Enter');
    await expect(detalhe).toHaveCount(0);

    await page.goto('/interno/empresas?busca=Alfa');
    await page.getByRole('link', { name: 'Empresa Alfa Comércio Ltda' }).click();
    await expect(page).toHaveURL(/\/interno\/empresas\/[^/?]+$/);
  });

  test('fiscal: só as empresas da carteira, sem a coluna Responsável no Painel e em Minhas atividades', async ({ page }) => {
    // Quem diz o que é da carteira é a visão do Gestor, e não a do próprio Fiscal. Pela D252, a rotina é da carteira de
    // quem responde por ela ou pela empresa (o roteiro 13 passa a Alfa ao Bruno, e as rotinas já abertas ficam com a Ana)
    const api = await apiComo(GESTOR);
    type Linha = { responsavel: { nome: string } | null; empresa: { razaoSocial: string; responsavelFiscal: { nome: string } | null } };
    const linhas: Linha[] = [];
    for (const competencia of ['2026-09', '2026-10', '2026-11']) {
      const r = await api.get(`/api/interno/painel?competencia=${competencia}&agrupar=true&porPagina=100`);
      expect(r.ok(), competencia).toBe(true);
      linhas.push(...((await r.json()) as { itens: Linha[] }).itens);
    }
    await api.dispose();
    const daCarteira = new Set(linhas.filter((l) => [l.responsavel?.nome, l.empresa.responsavelFiscal?.nome].includes('Ana Fiscal')).map((l) => l.empresa.razaoSocial));
    const doEscritorio = new Set(linhas.map((l) => l.empresa.razaoSocial));
    expect(daCarteira.size, 'há empresas fora da carteira, para o teste valer').toBeLessThan(doEscritorio.size);

    await entrar(page, FISCAL);
    for (const endereco of ['/interno/painel?competencia=2026-11', '/interno/minha-carteira']) {
      await page.goto(endereco);
      await expect(page.getByTestId('linha-empresa').first()).toBeVisible();
      await expect(page.getByRole('columnheader', { name: 'Responsável', exact: true })).toHaveCount(0);
      for (const nome of await page.getByTestId('nome-empresa').allInnerTexts()) expect(daCarteira.has(nome), `${endereco}: ${nome} é da carteira`).toBe(true);
    }
    await print(page, '376-fiscal-minhas-atividades');
  });

  test('celular (390 px): cartão empilhado, com nome em cima, etiquetas embaixo e responsável e vencimento na última linha', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, GESTOR);
    for (const [endereco, nome] of [
      ['/interno/painel?competencia=2026-11', '377-celular-painel'],
      ['/interno/gestao', '378-celular-gestao'],
      ['/interno/empresas', '379-celular-empresas'],
    ] as const) {
      await page.goto(endereco);
      const linha = page.getByTestId('linha-empresa').first();
      await expect(linha).toBeVisible();
      const caixa = async (id: string) => (await linha.getByTestId(id).boundingBox())!;
      const [empresa, situacao, responsavel, vencimento, seta] = [await caixa('nome-empresa'), await caixa('resumo-empresa'), await caixa('responsavel-empresa'), await caixa('vencimento-empresa'), await caixa('abrir-empresa')];
      expect(situacao.y, endereco).toBeGreaterThanOrEqual(empresa.y + empresa.height - 1);
      expect(responsavel.y, endereco).toBeGreaterThanOrEqual(situacao.y + situacao.height - 1);
      expect(vencimento.x, endereco).toBeGreaterThan(responsavel.x);
      expect(vencimento.y, `${endereco}: responsável e vencimento na mesma linha`).toBeLessThan(responsavel.y + responsavel.height);
      // Alvo de toque da seta
      expect(Math.min(seta.width, seta.height), endereco).toBeGreaterThanOrEqual(44);
      await linha.getByTestId('abrir-empresa').click();
      await expect(page.getByTestId('detalhe-empresa')).toHaveCount(1);
      expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), `${endereco}: rolagem lateral`).toBeLessThanOrEqual(0);
      await print(page, nome);
    }
  });
});

test.describe('Visual azul (D326, D327 e D329)', () => {
  test('fonte embutida, indicadores neutros com faixa fina e cartões com cantos de até 12 px', async ({ page }) => {
    const deFora: string[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith('http://localhost:3100') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) deFora.push(r.url());
    });
    await entrar(page, GESTOR);
    await page.goto('/interno/gestao');
    const cartao = page.getByTestId('contador-ATRASADAS');
    await expect(cartao).toBeVisible();
    await page.evaluate('document.fonts.ready.then(() => true)');
    expect(await page.evaluate<string>('getComputedStyle(document.body).fontFamily')).toMatch(/^"Plus Jakarta Sans Variable"/);
    expect(await page.evaluate<boolean>('[...document.fonts].some((f) => f.family.includes("Plus Jakarta Sans") && f.status === "loaded")')).toBe(true);
    expect(deFora, 'nada vem de fora do site').toEqual([]);

    // O cartão do indicador tem o fundo dos outros cartões: a cor fica só na faixa de 3 px
    await expect(cartao).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const faixa = await cartao.evaluate((e) => {
      const g = globalThis as unknown as { getComputedStyle(x: unknown, p?: string): { height: string } };
      return g.getComputedStyle(e, '::before').height;
    });
    expect(faixa).toBe('3px');
    for (const raio of await page.evaluate<number[]>(`[...document.querySelectorAll('main .sombra-suave')].map((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius))`)) {
      expect(raio).toBeGreaterThanOrEqual(8);
      expect(raio).toBeLessThanOrEqual(12);
    }
  });

  test('390 px: nenhuma tela rola para o lado, em todos os perfis e nos dois temas', async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const varrer = async (email: string, telas: (p: Page) => Promise<string[]>) => {
      await page.context().clearCookies();
      await entrar(page, email);
      for (const endereco of await telas(page)) {
        await page.goto(endereco);
        await esperarTela(page);
        for (const tema of ['claro', 'escuro']) {
          await page.evaluate(`document.documentElement.setAttribute('data-tema', '${tema}')`);
          const sobra = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth');
          expect.soft(sobra, `${email} ${endereco} (${tema}): rolagem lateral`).toBeLessThanOrEqual(0);
        }
      }
    };
    const primeiraRotina = async (p: Page) => ((await (await p.request.get('/api/interno/painel?competencia=2026-11&porPagina=1')).json()) as { itens: { id: string; empresa: { id: string } }[] }).itens[0];

    await varrer(GESTOR, async (p) => {
      const r = await primeiraRotina(p);
      return ['/interno/gestao', '/interno/painel', '/interno/empresas', `/interno/empresas/${r.empresa.id}`, `/interno/rotinas/${r.id}`, '/interno/grupos', '/interno/calendario', '/interno/indicadores', '/interno/importar', '/interno/usuarios', '/interno/vinculos', '/interno/auditoria', '/notificacoes', '/perfil'];
    });
    await varrer(ADMIN, async (p) => {
      const r = await primeiraRotina(p);
      return [`/interno/rotinas/${r.id}`, '/interno/minha-carteira', '/interno/documentos', '/interno/divergencias', '/interno/conferencia', '/interno/rotinas', '/interno/competencias', '/interno/tipos-documento', '/interno/padroes-documento', '/interno/configuracoes', '/interno/feriados', '/saude'];
    });
    await varrer(FISCAL, async (p) => {
      const r = await primeiraRotina(p);
      return ['/interno/minha-carteira', '/interno/painel?competencia=2026-11', `/interno/rotinas/${r.id}`, '/interno/empresas', '/interno/documentos', '/interno/divergencias', '/interno/conferencia', '/interno/calendario', '/notificacoes'];
    });
    await varrer('responsavel@alfa.local', async (p) => {
      const me = (await (await p.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
      const id = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
      const dash = (await (await p.request.get(`/api/cliente/empresas/${id}/dashboard?competencia=2026-11`)).json()) as { rotinas?: { id: string }[] };
      const rotina = dash.rotinas?.[0]?.id;
      return ['/empresas', `/empresas/${id}`, `/empresas/${id}/documentos`, `/empresas/${id}/calendario`, ...(rotina ? [`/empresas/${id}/rotinas/${rotina}`] : []), '/solicitar-acesso', '/notificacoes', '/perfil'];
    });
  });
});
