import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { buscarEmpresa, dispensarAvisosAoEntrar, entrar, print } from './apoio';

/**
 * Simplificação depois da revisão do sistema (dados SINTÉTICOS do seed):
 *  1. o Fiscal não tem "Acessos de clientes" nem "Usuários" (menu e servidor);
 *  2. "Redefinir senha" (só o Administrador, D601): senha temporária mostrada uma vez, troca obrigatória no próximo acesso;
 *  3. cabeçalho com nome · perfil; Gestora entra na "Gestão do escritório", Fiscal na "Minha carteira";
 *  4. menu por seções; telas únicas "Importar" e "Conferência" com abas;
 *  7. rolagem: abas sem barra vertical (a barrinha ↑↓ em "Acessos de clientes").
 */

const pasta = (nome: string) => path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`);

async function csrf(page: Page) {
  return (await (await page.request.get('/api/auth/csrf')).json()).csrfToken as string;
}

/** Títulos das seções do menu lateral, na ordem. */
async function secoesDoMenu(page: Page) {
  return page.getByTestId('menu-lateral').getByTestId('menu-secao').locator('p').allInnerTexts();
}

/** Print só do menu lateral (tela alta, para caber inteiro). */
async function printMenu(page: Page, nome: string) {
  await page.setViewportSize({ width: 1366, height: 1100 });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.getByTestId('menu-lateral').screenshot({ path: pasta(nome) });
  await page.setViewportSize({ width: 1366, height: 900 });
}

test.describe.serial('Simplificação — perfis, menu, telas únicas e redefinir senha', () => {
  test('Gestora: menu curto (acompanhamento e, depois, Administração) e cabeçalho com nome e perfil; o Administrador com as seções completas', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await expect(page.getByRole('heading', { name: 'Gestão do escritório', exact: true })).toBeVisible();
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Gabriela');
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Gestor(a)');
    // D323: o menu da Gestora é curto; as telas de operação e de configuração ficam com o Administrador (no fim deste teste)
    expect((await secoesDoMenu(page)).map((t) => t.toUpperCase())).toEqual(['ADMINISTRAÇÃO']);
    const menu = page.getByTestId('menu-lateral').getByTestId('menu-principal');
    for (const item of ['Gestão do escritório', 'Empresas', 'Calendário', 'Indicadores', 'Usuários', 'Acessos de clientes', 'Auditoria'])
      await expect(menu.getByRole('link', { name: item, exact: true })).toBeVisible();
    // Uma entrada por tela: sem "Conferir guias", sem as 4 importações separadas e sem "Notificações" (o sino do cabeçalho leva lá)
    // D335: o Painel saiu do menu dela (abre por dentro da Gestão)
    for (const antigo of ['Painel de apuração', 'Visão geral', 'Conferir guias', 'Importar documentos', 'Importar demandas', 'Importar sem movimento', 'Notificações'])
      await expect(menu.getByRole('link', { name: antigo, exact: true })).toHaveCount(0);
    await expect(page.getByTestId('sino-notificacoes')).toBeVisible();
    // Configurações e Saúde do sistema são do Administrador
    await expect(menu.getByRole('link', { name: 'Configurações' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: 'Saúde do sistema' })).toHaveCount(0);
    await printMenu(page, '240-menu-gestora');
    await print(page, '240b-gestora-gestao-do-escritorio');

    // Administrador: as quatro seções, com tudo
    await page.context().clearCookies();
    await entrar(page, 'admin@gcf.local');
    await expect(page.getByRole('heading', { name: 'Gestão do escritório', exact: true })).toBeVisible();
    expect((await secoesDoMenu(page)).map((t) => t.toUpperCase())).toEqual(['DIA A DIA', 'ACOMPANHAMENTO', 'ADMINISTRAÇÃO']);
    for (const item of ['Gestão do escritório', 'Painel de apuração', 'Conferência', 'Análise de documentos', 'Calendário', 'Empresas', 'Rotinas', 'Competências', 'Importar', 'Usuários', 'Acessos de clientes', 'Auditoria', 'Configurações', 'Saúde do sistema'])
      await expect(menu.getByRole('link', { name: item, exact: true })).toBeVisible();
  });

  test('Fiscal: menu enxuto (sem Administração), "Minhas atividades" como tela inicial', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible();
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Ana');
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Fiscal');
    expect((await secoesDoMenu(page)).map((t) => t.toUpperCase())).toEqual(['DIA A DIA']);
    const menu = page.getByTestId('menu-lateral').getByTestId('menu-principal');
    for (const item of ['Usuários', 'Acessos de clientes', 'Auditoria', 'Gestão do escritório', 'Rotinas', 'Competências', 'Indicadores'])
      await expect(menu.getByRole('link', { name: item, exact: true })).toHaveCount(0);
    await printMenu(page, '241-menu-fiscal');
    await print(page, '242-fiscal-minha-carteira');

    // Bruno também entra só com a carteira dele
    await page.context().clearCookies();
    await entrar(page, 'fiscal2@gcf.local');
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Bruno');
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-usuario')).toContainText('Fiscal');
    await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible();
  });

  test('Importar: uma tela com abas; os endereços antigos abrem a aba certa', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Importar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Importar', exact: true })).toBeVisible();
    const abas = page.getByRole('tablist', { name: 'O que importar' }).getByRole('tab');
    await expect(abas).toHaveText(['Documentos', 'Demandas do gestor atual', 'Sem movimento', 'Empresas']);
    await expect(page.getByTestId('aba-importar-documentos')).toHaveAttribute('aria-selected', 'true');
    await print(page, '243-importar-abas');
    for (const [antigo, aba] of [
      ['/interno/documentos/importar', 'documentos'],
      ['/interno/demandas/importar', 'demandas'],
      ['/interno/movimento/importar', 'sem-movimento'],
      ['/interno/empresas/importar', 'empresas'],
    ]) {
      await page.goto(antigo);
      await expect(page).toHaveURL(new RegExp(`/interno/importar\\?aba=${aba}$`));
      await expect(page.getByTestId(`aba-importar-${aba}`)).toHaveAttribute('aria-selected', 'true');
    }
    await page.getByTestId('aba-importar-sem-movimento').click();
    await expect(page).toHaveURL(/aba=sem-movimento/);
    await expect(page.getByLabel('Arquivo sem_movimento.csv')).toBeAttached();
    await print(page, '243b-importar-sem-movimento');
  });

  test('Conferência: uma tela com as abas "Guias para publicar" e "Documentos não identificados"', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Conferência', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Conferência', exact: true })).toBeVisible();
    await expect(page.getByTestId('aba-conferencia-guias')).toContainText(/^Guias para publicar \(\d+\)$/);
    await expect(page.getByTestId('aba-conferencia-documentos')).toContainText(/^Documentos não identificados \(\d+\)$/);
    await page.getByTestId('aba-conferencia-guias').click();
    await expect(page.getByTestId('aba-conferencia-guias')).toHaveAttribute('aria-selected', 'true');
    await print(page, '244-conferencia-guias');
    await page.getByTestId('aba-conferencia-documentos').click();
    await expect(page).toHaveURL(/aba=documentos/);
    await print(page, '245-conferencia-documentos');
    // Endereço antigo de "Conferir guias"
    await page.goto('/interno/conferencia/guias');
    await expect(page).toHaveURL(/\/interno\/conferencia\?aba=guias$/);
    await expect(page.getByTestId('aba-conferencia-guias')).toHaveAttribute('aria-selected', 'true');
  });

  test('Acessos de clientes: as abas não têm barra de rolagem vertical (só horizontal, se não couberem)', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/vinculos');
    await expect(page.getByRole('heading', { name: 'Acessos de clientes' })).toBeVisible();
    const faixas = async () =>
      (await page.evaluate(`[...document.querySelectorAll('[role="tablist"]')].map((n) => {
        const c = n.parentElement;
        return { overflowY: getComputedStyle(c).overflowY, sobraVertical: c.scrollHeight - c.clientHeight };
      })`)) as { overflowY: string; sobraVertical: number }[];
    for (const largura of [390, 768, 1366]) {
      await page.setViewportSize({ width: largura, height: 900 });
      // No celular da gestão (D338), as três abas são uma grade que divide a largura e não rola: nada a esconder.
      // A troca de forma vem depois do redimensionamento (a tela reage à largura nova): espera assentar
      const overflowY = largura < 768 ? 'visible' : 'hidden';
      await expect
        .poll(
          async () => {
            const f = await faixas();
            return f.length > 0 && f.every((x) => x.overflowY === overflowY && x.sobraVertical === 0) ? 'ok' : JSON.stringify(f);
          },
          { message: `abas @${largura}px` },
        )
        .toBe('ok');
    }
    await page.setViewportSize({ width: 1366, height: 900 });
    await print(page, '249-acessos-de-clientes-abas');
  });

  test('Redefinir senha: o Administrador gera a senha temporária (uma vez, com Copiar); a pessoa troca no próximo acesso', async ({ page }) => {
    test.setTimeout(120_000);
    const email = 'fiscal.temporaria@gcf.local';
    // Pessoa nova (não mexe nos usuários do seed usados pelos outros testes)
    await entrar(page, 'admin@gcf.local');
    const criado = await page.request.post('/api/interno/usuarios', { headers: { 'X-CSRF-Token': await csrf(page) }, data: { nome: 'Fiscal Temporária', email, perfilInterno: 'FISCAL' } });
    expect([201, 409]).toContain(criado.status());

    // D601: a Gestora vê a lista, sem o botão em ninguém
    await page.context().clearCookies();
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/usuarios');
    const busca = page.getByPlaceholder('Buscar por nome ou e-mail');
    await busca.fill(email);
    await expect(page.getByRole('row').filter({ hasText: email })).toBeVisible();
    await expect(page.getByTestId('redefinir-senha')).toHaveCount(0);

    await page.context().clearCookies();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await entrar(page, 'admin@gcf.local');
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Usuários', exact: true }).click();
    // Ninguém redefine a própria senha por aqui (é em "Meu perfil")
    await busca.fill('admin@gcf.local');
    await expect(page.getByRole('row').filter({ hasText: 'admin@gcf.local' })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'admin@gcf.local' }).getByTestId('redefinir-senha')).toHaveCount(0);
    await busca.fill(email);
    const linha = page.getByRole('row').filter({ hasText: email });
    await expect(linha).toBeVisible();
    await linha.getByTestId('redefinir-senha').click();
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText('Gerar senha temporária (recomendado)');
    await print(page, '246-redefinir-senha');
    await modal.getByTestId('confirmar-redefinir-senha').click();
    const senha = (await modal.getByTestId('senha-temporaria').innerText()).trim();
    expect(senha).toMatch(/^[A-Za-z0-9]{4}(-[A-Za-z0-9]{4}){3}$/);
    await modal.getByTestId('copiar-senha').click();
    await expect(modal.getByTestId('copiar-senha')).toHaveText('Copiada');
    await print(page, '247-redefinir-senha-gerada');
    await modal.locator('footer').getByRole('button', { name: 'Fechar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(linha).toContainText(/Senha temporária|troca pendente/);
    // A senha não fica na auditoria (só quem, de quem e quando)
    const auditoria = await (await page.request.get('/api/interno/auditoria?acao=usuario.senha_temporaria&porPagina=5')).json();
    expect(auditoria.total).toBeGreaterThan(0);
    expect(JSON.stringify(auditoria)).not.toContain(senha);

    // Cliente também: na ficha da empresa (usuários com acesso) e em Acessos de clientes
    await page.goto('/interno/vinculos');
    await page.getByRole('tab', { name: 'Acessos ativos' }).click();
    await expect(page.getByTestId('redefinir-senha').first()).toBeVisible();
    await print(page, '247b-acessos-de-clientes-redefinir-senha');

    // Próximo acesso: troca obrigatória antes de qualquer tela
    await page.context().clearCookies();
    await dispensarAvisosAoEntrar(page);
    await page.goto('/equipe/login');
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/trocar-senha/);
    await expect(page.getByRole('heading', { name: 'Crie sua nova senha' })).toBeVisible();
    await print(page, '248-trocar-senha-obrigatoria');
    // Nenhuma tela interna abre antes da troca
    expect((await page.request.get('/api/interno/minha-carteira')).status()).toBe(422);
    await page.getByLabel('Senha temporária').fill(senha);
    await page.getByLabel(/^Nova senha/).fill('Outra@Senha2026');
    await page.getByLabel('Confirme a nova senha').fill('Outra@Senha2026');
    await page.getByRole('button', { name: 'Salvar nova senha' }).click();
    await expect(page).not.toHaveURL(/\/trocar-senha/);

    // Fiscal não redefine (servidor)
    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local');
    const alvo = (await (await page.request.get('/api/auth/me')).json()).usuario.id as string;
    const r = await page.request.post(`/api/interno/usuarios/${alvo}/senha-temporaria`, { headers: { 'X-CSRF-Token': await csrf(page) }, data: { modo: 'GERAR' } });
    expect(r.status()).toBe(403);
  });

  test('Empresas: Inscrição Estadual e Municipal ao abrir a linha; ficha com cabeçalho completo; regime no painel', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Empresas', exact: true }).click();
    // D328: só as colunas essenciais, com a tributação embaixo do nome; as inscrições aparecem ao abrir a linha
    await expect(page.getByTestId('regime-empresa-painel').first()).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Insc. estadual' })).toHaveCount(0);
    await expect(page.getByTestId('ie-empresa')).toHaveCount(0);
    await page.getByTestId('abrir-empresa').first().click();
    await expect(page.getByTestId('detalhe-empresa')).toHaveCount(1);
    await expect(page.getByTestId('ie-empresa').first()).toBeVisible();
    await expect(page.getByTestId('im-empresa').first()).toBeVisible();
    await print(page, '250-empresas-ie-im');
    // Celular: o mesmo detalhe, dentro do cartão da empresa
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('ie-empresa').first()).toBeVisible();
    await expect(page.getByTestId('im-empresa').first()).toBeVisible();
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);
    await print(page, '250b-empresas-ie-im-celular');
    await page.setViewportSize({ width: 1366, height: 900 });

    // Ficha: razão social, CNPJ, regime, IE, IM, município/UF e responsável fiscal no topo
    await buscarEmpresa(page, 'Alfa');
    await page.getByRole('link', { name: /^Empresa Alfa/ }).first().click();
    const cabecalho = page.getByTestId('cabecalho-empresa');
    for (const rotulo of ['CNPJ', 'Regime', 'Inscrição estadual', 'Inscrição municipal', 'Município/UF', 'Responsável fiscal']) await expect(cabecalho).toContainText(rotulo);
    await print(page, '251-ficha-empresa-cabecalho');

    // O Fiscal tem a mesma lista (D328): as inscrições também aparecem ao abrir a linha
    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/empresas');
    await page.getByTestId('abrir-empresa').first().click();
    await expect(page.getByTestId('ie-empresa').first()).toBeVisible();
    await expect(page.getByTestId('im-empresa').first()).toBeVisible();
  });

  test('Cliente: etapas na linguagem dele (Enviar documentos → Escritório trabalhando → Guia disponível → Pago ou Recebimento confirmado), sem status internos', async ({ page }) => {
    test.setTimeout(120_000);
    await entrar(page, 'responsavel@alfa.local');
    const me = await (await page.request.get('/api/auth/me')).json();
    const alfa = (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    await page.goto(`/empresas/${alfa}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await expect(page.getByTestId('inicio-cartoes')).toBeVisible();
    await expect(page.getByTestId('regime-empresa-cliente')).toBeVisible();
    const internos = /Aguardando cliente|Documentos em análise|Em andamento|Programado|Linha do tempo/;
    await expect(page.locator('main')).not.toContainText(internos);
    await page.goto(`/empresas/${alfa}/rotinas`);
    for (const passo of ['Enviar documentos', 'Escritório trabalhando', 'Guia disponível', 'Pago ou confirmado']) await expect(page.getByTestId('filtros-rotinas')).toContainText(passo);
    await expect(page.locator('main')).not.toContainText(internos);
    await print(page, '252-cliente-painel-etapas');

    // Uma rotina em cada passo (as competências do seed cobrem os quatro)
    const vistas = new Set<string>();
    for (const competencia of ['2026-11', '2026-10', '2026-09']) {
      const dash = await (await page.request.get(`/api/cliente/empresas/${alfa}/dashboard?competencia=${competencia}`)).json();
      for (const r of dash.rotinas as { id: string; etapaCliente: { etapa: string; numero: number; titulo: string } }[]) {
        const { etapa, numero, titulo } = r.etapaCliente;
        if (vistas.has(etapa)) continue;
        vistas.add(etapa);
        await page.goto(`/empresas/${alfa}/rotinas/${r.id}`);
        const passo = page.getByTestId('passo-do-cliente');
        await expect(passo).toContainText(`Etapa ${numero} de 4`);
        await expect(passo).toContainText(titulo);
        await expect(passo.getByTestId('proximo-passo')).not.toBeEmpty();
        if (etapa === 'ENVIAR_DOCUMENTOS') {
          await expect(passo).toContainText(/Falta/);
          await expect(passo.getByRole('button', { name: 'Enviar agora' })).toBeVisible();
        }
        if (etapa === 'GUIA_DISPONIVEL') await expect(passo.getByRole('link', { name: /^Baixar / }).or(passo.getByRole('button', { name: /^Baixar / })).first()).toBeVisible();
        await expect(page.locator('main')).not.toContainText(internos);
        await print(page, `253-cliente-etapa-${numero}-${etapa.toLowerCase().replace(/_/g, '-')}`);
      }
    }
    expect([...vistas].sort()).toEqual(['CONCLUIDO', 'ENVIAR_DOCUMENTOS', 'ESCRITORIO_TRABALHANDO', 'GUIA_DISPONIVEL']);
  });
});
