import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { abrirVerMais, entrar, print } from './apoio';

/**
 * Ajustes depois da revisão das telas — item 4: o calendário não mostra mais os eventos concluídos (antes riscados),
 * em nenhum perfil (equipe e cliente), em lugar nenhum: prévia do dia, "+N", dia aberto (D312), lista e contagens.
 * A caixa "Só pendentes" da equipe saiu. As conferências comparam a tela com a API pedindo TAMBÉM os concluídos
 * (somentePendentes=false na equipe; o calendário do cliente sempre os traz). Dados SINTÉTICOS do seed.
 */

type Evento = { data: string; tipo: string; origem?: string; rotinaId: string; titulo: string; concluido: boolean; empresa?: { razaoSocial: string } };

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const iso = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const diaDe = (e: Evento) => e.data.slice(0, 10);

/** Mesmo período da grade da tela (semanas completas), como periodoDaGrade em web/src/components/Calendario.tsx. */
function periodoDaGrade(ano: number, mes: number) {
  const primeiro = new Date(Date.UTC(ano, mes - 1, 1));
  const inicio = new Date(primeiro.getTime() - primeiro.getUTCDay() * 864e5);
  const ultimo = new Date(Date.UTC(ano, mes, 0));
  const fim = new Date(ultimo.getTime() + (6 - ultimo.getUTCDay()) * 864e5);
  return { de: iso(inicio), ate: iso(fim) };
}

/** Mês atual (como a tela: data local) deslocado de "delta" meses. */
function mesAtual(delta = 0) {
  const hoje = new Date();
  const t = hoje.getFullYear() * 12 + hoje.getMonth() + delta;
  const ano = Math.floor(t / 12);
  const mes = (t % 12) + 1;
  return { ano, mes, prefixo: `${ano}-${String(mes).padStart(2, '0')}`, titulo: `${MESES[mes - 1]} de ${ano}` };
}

/** Print só da tela visível, com o dia aberto à vista. */
async function printTela(page: Page, nome: string) {
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`) });
}

/** Dias da grade com evento pendente (cada um vira um botão "dia-calendario") e dias só com concluídos (sem botão). */
function resumoDaGrade(eventos: Evento[]) {
  const pendentes = new Map<string, Evento[]>();
  const concluidos = new Map<string, Evento[]>();
  for (const e of eventos) {
    const m = e.concluido ? concluidos : pendentes;
    m.set(diaDe(e), [...(m.get(diaDe(e)) ?? []), e]);
  }
  const soConcluidos = [...concluidos.keys()].filter((d) => !pendentes.has(d)).sort();
  const mistos = [...concluidos.keys()].filter((d) => pendentes.has(d)).sort();
  return { pendentes, concluidos, soConcluidos, mistos };
}

test.describe.serial('Calendário sem os eventos concluídos', () => {
  test('equipe: sem "Só pendentes"; nenhum concluído no mês, no dia aberto nem na lista', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/calendario');
    await expect(page.getByRole('heading', { name: 'Calendário interno' })).toBeVisible();
    await expect(page.getByLabel('Só pendentes')).toHaveCount(0);

    const m = mesAtual();
    await expect(page.getByRole('heading', { name: m.titulo })).toBeVisible();
    // Espera o calendário terminar de carregar (sem isso, a grade pode estar vazia ou com dados antigos)
    await expect(page.getByText('carregando...', { exact: true })).toHaveCount(0);
    const { de, ate } = periodoDaGrade(m.ano, m.mes);
    const resp = await page.request.get(`/api/interno/calendario?de=${de}&ate=${ate}&somentePendentes=false`);
    expect(resp.status()).toBe(200);
    // D521: a data recomendada da regra geral, no mesmo dia do prazo interno da mesma rotina, não aparece duas vezes
    const todos = (await resp.json()) as Evento[];
    const eventos = todos.filter((e) => e.tipo !== 'DATA_RECOMENDADA' || e.origem === 'PREFERENCIA' || !todos.some((p) => p.tipo === 'PRAZO_INTERNO' && p.rotinaId === e.rotinaId && p.data === e.data));
    const grade = resumoDaGrade(eventos);
    if (grade.concluidos.size === 0) test.info().annotations.push({ type: 'aviso', description: 'Nenhum evento concluído na grade deste mês: só foi conferido que os pendentes aparecem.' });

    // Grade do mês: um botão por dia com evento PENDENTE; o dia que só tem concluídos fica vazio
    await expect(page.getByTestId('dia-calendario')).toHaveCount(grade.pendentes.size);
    for (const d of grade.soConcluidos.slice(0, 5)) await expect(page.locator(`[data-testid="dia-calendario"][data-dia="${d}"]`)).toHaveCount(0);
    await expect(page.locator('[data-testid="evento-dia-previa"].line-through')).toHaveCount(0);

    // Um dia com concluídos E pendentes: a prévia e o dia aberto mostram só os pendentes
    const dia = grade.mistos[0];
    if (!dia) {
      test.info().annotations.push({ type: 'aviso', description: 'Nenhum dia com concluídos e pendentes juntos neste mês: o dia aberto não foi conferido.' });
    } else {
      const pendentes = grade.pendentes.get(dia)!;
      // O link de cada evento: "Empresa — título"
      const textoDoLink = (e: Evento) => norm(`${e.empresa ? `${e.empresa.razaoSocial} — ` : ''}${e.titulo}`);
      const textosPendentes = new Set(pendentes.map(textoDoLink));
      const soDosConcluidos = grade.concluidos.get(dia)!.map(textoDoLink).filter((t) => !textosPendentes.has(t));

      await expect(page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"] ~ div [data-testid="evento-dia-previa"]`)).toHaveCount(Math.min(pendentes.length, 4));
      const celula = page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`);
      await celula.click();
      const painel = page.getByTestId('painel-dia');
      await expect(painel).toBeVisible();
      await expect(painel.getByTestId('evento-dia-completo')).toHaveCount(pendentes.length);
      await expect(painel.getByRole('heading')).toContainText(pendentes.length === 1 ? '1 evento' : `${pendentes.length} eventos`);
      const naTela = (await painel.getByTestId('evento-dia-completo').allInnerTexts()).map(norm);
      expect(new Set(naTela)).toEqual(textosPendentes);
      for (const t of soDosConcluidos) expect(naTela, `concluído não aparece no dia aberto: ${t}`).not.toContain(t);
      await printTela(page, '318-calendario-equipe-sem-concluidos');
    }

    // Lista do mês: exatamente os pendentes do mês
    await page.getByRole('button', { name: 'Lista' }).click();
    const doMes = eventos.filter((e) => e.data.startsWith(m.prefixo));
    const pendentesDoMes = doMes.filter((e) => !e.concluido);
    // D305: na gestão a lista começa curta (5 dias a partir de hoje); "Ver o mês inteiro" mostra todos
    await abrirVerMais(page, 'calendario');
    await expect(page.getByTestId('evento-calendario')).toHaveCount(pendentesDoMes.length);
    if (!dia) await print(page, '318-calendario-equipe-sem-concluidos');
  });

  test('cliente: o calendário dele também não mostra os concluídos', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const eu = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
    const alfaId = eu.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;

    // Procura, do mês atual para trás, um mês com evento concluído (a API do cliente traz todos, com "concluido")
    let escolhido: { delta: number; eventos: Evento[] } | null = null;
    for (let delta = 0; delta >= -2 && !escolhido; delta--) {
      const m = mesAtual(delta);
      const { de, ate } = periodoDaGrade(m.ano, m.mes);
      const r = await page.request.get(`/api/cliente/empresas/${alfaId}/calendario?de=${de}&ate=${ate}`);
      expect(r.status()).toBe(200);
      const eventos = (await r.json()) as Evento[];
      if (eventos.some((e) => e.concluido)) escolhido = { delta, eventos };
    }
    if (!escolhido) {
      test.info().annotations.push({ type: 'aviso', description: 'Nenhum evento concluído no calendário da Alfa nos últimos 3 meses: só foi conferido que os pendentes aparecem.' });
      const m = mesAtual();
      const { de, ate } = periodoDaGrade(m.ano, m.mes);
      escolhido = { delta: 0, eventos: (await (await page.request.get(`/api/cliente/empresas/${alfaId}/calendario?de=${de}&ate=${ate}`)).json()) as Evento[] };
    }
    const m = mesAtual(escolhido.delta);

    await page.goto(`/empresas/${alfaId}/calendario`);
    await expect(page.getByRole('heading', { name: 'Calendário e vencimentos' })).toBeVisible();
    for (let i = 0; i < -escolhido.delta; i++) await page.getByRole('button', { name: 'Mês anterior' }).click();
    await expect(page.getByRole('heading', { name: m.titulo })).toBeVisible();
    // Ao trocar de mês, a tela mantém o mês anterior enquanto o novo carrega: espera terminar
    await expect(page.getByText('carregando...', { exact: true })).toHaveCount(0);

    // Grade: um botão por dia com evento pendente; o dia só com concluídos fica vazio
    const grade = resumoDaGrade(escolhido.eventos);
    await expect(page.getByTestId('dia-calendario')).toHaveCount(grade.pendentes.size);
    for (const d of grade.soConcluidos.slice(0, 5)) await expect(page.locator(`[data-testid="dia-calendario"][data-dia="${d}"]`)).toHaveCount(0);

    // A janela de cada dia (D525): exatamente os pendentes; nenhum título que só exista entre os concluídos
    const doMes = escolhido.eventos.filter((e) => e.data.startsWith(m.prefixo));
    const pendentesDoMes = doMes.filter((e) => !e.concluido);
    const titulosPendentes = new Set(pendentesDoMes.map((e) => norm(e.titulo)));
    const naTela: string[] = [];
    for (const dia of new Set(pendentesDoMes.map((e) => e.data.slice(0, 10)))) {
      await page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`).click();
      naTela.push(...(await page.getByTestId('painel-dia').getByTestId('titulo-do-evento').allInnerTexts()).map(norm));
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('painel-dia')).toHaveCount(0);
    }
    expect(naTela).toHaveLength(pendentesDoMes.length);
    for (const e of doMes.filter((x) => x.concluido && !titulosPendentes.has(norm(x.titulo)))) expect(naTela, `concluído não aparece na lista: ${e.titulo}`).not.toContain(norm(e.titulo));
    await print(page, '319-calendario-cliente-sem-concluidos');
  });
});
