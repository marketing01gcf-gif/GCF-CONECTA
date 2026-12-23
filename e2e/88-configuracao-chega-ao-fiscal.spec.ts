import { expect, test, type APIRequestContext } from '@playwright/test';
import { apiComo, entrar } from './apoio';

/**
 * O que o Administrador e o Supervisor configuram chega ao Fiscal pela API, e a Gestora só consulta (D601, D602).
 * Dados SINTÉTICOS do seed. Sem prints.
 */
const csrf = async (api: APIRequestContext) => ({ 'X-CSRF-Token': ((await (await api.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken });
const eu = async (api: APIRequestContext) => ((await (await api.get('/api/auth/me')).json()) as { usuario: { id: string } }).usuario.id;
type Item = { id: string; razaoSocial: string };
const carteira = async (api: APIRequestContext) => ((await (await api.get('/api/interno/checklist-empresas?competencia=2026-11')).json()) as { itens: Item[] }).itens;

test.describe.serial('Configuração da gestão chega ao Fiscal', () => {
  test('carteira: o Administrador passa a empresa para outro fiscal e ela troca de tela; a Gestora e o Fiscal não podem', async ({ page }) => {
    const [admin, gestora, f1, f2] = await Promise.all(['admin@gcf.local', 'gestor@gcf.local', 'fiscal1@gcf.local', 'fiscal2@gcf.local'].map(apiComo));
    const [id1, id2] = [await eu(f1), await eu(f2)];
    // Uma empresa só do fiscal 1 (outros roteiros delegam rotinas de algumas ao fiscal 2)
    const doF2 = new Set((await carteira(f2)).map((e) => e.id));
    const empresa = (await carteira(f1)).find((e) => !doF2.has(e.id))!;
    expect(empresa, 'o fiscal 1 tem empresa só dele no mês').toBeTruthy();

    for (const quem of [gestora, f1]) expect((await quem.post('/api/interno/carteira/redistribuir', { headers: await csrf(quem), data: { empresaIds: [empresa.id], responsavelId: id2, confirmarDivisao: true } })).status()).toBe(403);
    const r = await admin.post('/api/interno/carteira/redistribuir', { headers: await csrf(admin), data: { empresaIds: [empresa.id], responsavelId: id2, confirmarDivisao: true, motivoDivisao: 'Roteiro 88' } });
    expect(r.ok(), await r.text()).toBe(true);

    // Na API: sai da carteira do fiscal 1 e entra na do fiscal 2, com as rotinas não terminadas (D606)
    // (a empresa só continua na lista do fiscal 1 se ele tiver rotina terminada, com recebimento confirmado, naquele mês)
    const doF1 = (await (await f1.get('/api/interno/painel?competencia=2026-11&porPagina=200')).json()) as { itens: { status: string; empresa: { razaoSocial: string } }[] };
    expect(doF1.itens.filter((l) => l.empresa.razaoSocial === empresa.razaoSocial && l.status !== 'RECEBIMENTO_CONFIRMADO')).toEqual([]);
    expect((await carteira(f2)).some((e) => e.id === empresa.id)).toBe(true);
    // Na tela do fiscal 2, ao abrir Minhas atividades
    await entrar(page, 'fiscal2@gcf.local');
    await page.goto(`/interno/minha-carteira?competencia=2026-11&busca=${encodeURIComponent(empresa.razaoSocial)}`);
    await expect(page.getByTestId('abrir-empresa').filter({ hasText: empresa.razaoSocial }).first()).toBeVisible();

    // Volta para o fiscal 1, para não mudar os outros roteiros
    const volta = await admin.post('/api/interno/carteira/redistribuir', { headers: await csrf(admin), data: { empresaIds: [empresa.id], responsavelId: id1, confirmarDivisao: true, motivoDivisao: 'Roteiro 88' } });
    expect(volta.ok(), await volta.text()).toBe(true);
    expect((await carteira(f1)).some((e) => e.id === empresa.id)).toBe(true);
    await Promise.all([admin, gestora, f1, f2].map((a) => a.dispose()));
  });

  test('rotinas (Supervisor) e tipos de entrega (só o Administrador, D533): o Fiscal recebe; a Gestora não grava', async () => {
    const [admin, sup, gestora, f1] = await Promise.all(['admin@gcf.local', 'supervisor@gcf.local', 'gestor@gcf.local', 'fiscal1@gcf.local'].map(apiComo));
    const empresa = (await carteira(f1))[0];
    const rotinas = async (api: APIRequestContext) => (await (await api.get(`/api/interno/empresas/${empresa.id}/rotinas`)).json()) as { id: string; diaVencimento: number | null }[];
    const rotina = (await rotinas(sup))[0];
    const novoDia = rotina.diaVencimento === 25 ? 24 : 25;

    expect((await gestora.patch(`/api/interno/rotinas-empresa/${rotina.id}`, { headers: await csrf(gestora), data: { diaVencimento: novoDia } })).status()).toBe(403);
    expect((await f1.patch(`/api/interno/rotinas-empresa/${rotina.id}`, { headers: await csrf(f1), data: { diaVencimento: novoDia } })).status()).toBe(403);
    const r = await sup.patch(`/api/interno/rotinas-empresa/${rotina.id}`, { headers: await csrf(sup), data: { diaVencimento: novoDia } });
    expect(r.ok(), await r.text()).toBe(true);
    expect((await rotinas(f1)).find((x) => x.id === rotina.id)?.diaVencimento).toBe(novoDia);
    await sup.patch(`/api/interno/rotinas-empresa/${rotina.id}`, { headers: await csrf(sup), data: { diaVencimento: rotina.diaVencimento } });

    const nome = `Guia do roteiro 88 ${Date.now() % 100000}`;
    const dados = { nome, natureza: 'GUIA', tributacoes: ['SIMPLES_NACIONAL'] };
    expect((await gestora.post('/api/interno/tipos-entrega', { headers: await csrf(gestora), data: dados })).status()).toBe(403);
    expect((await f1.post('/api/interno/tipos-entrega', { headers: await csrf(f1), data: dados })).status()).toBe(403);
    expect((await sup.post('/api/interno/tipos-entrega', { headers: await csrf(sup), data: dados })).status()).toBe(403);
    const t = await admin.post('/api/interno/tipos-entrega', { headers: await csrf(admin), data: dados });
    expect(t.status(), await t.text()).toBe(201);
    const criado = (await t.json()) as { id: string };
    const doFiscal = (await (await f1.get('/api/interno/tipos-entrega')).json()) as { id: string; nome: string }[];
    expect(doFiscal.some((x) => x.nome === nome)).toBe(true);
    await admin.patch(`/api/interno/tipos-entrega/${criado.id}`, { headers: await csrf(admin), data: { ativo: false } });
    await Promise.all([admin, sup, gestora, f1].map((a) => a.dispose()));
  });
});
