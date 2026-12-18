import { expect, test } from '@playwright/test';
import { abrirFichaEmpresa, abrirVerMais, caixaDeBusca, entrar, print } from './apoio';

/**
 * Roteiro de revisão dos Blocos 1 e 2 (dados do seed de demonstração).
 * Os cenários dependem uns dos outros (ex.: o cliente só vê a guia depois da
 * disponibilização pelo fiscal), por isso rodam em série e na ordem abaixo.
 */
test.describe.serial('Blocos 1 e 2 — responsabilidade por grupo, evidência e rastreio', () => {
  test('admin: o grupo de exemplo aparece como "Dividido"', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    // Administrador entra na "Gestão do escritório"; o painel abre vendo todo o escritório
    await expect(page.getByRole('heading', { name: 'Gestão do escritório' })).toBeVisible();
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Painel de apuração' }).click();
    await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
    await expect(page.getByLabel('Somente minha carteira')).not.toBeChecked();
    // 8.8: as guias do lote de demonstração aguardam conferência e não contam como "prontas para envio"
    await expect(page.getByRole('button', { name: /Prontos para envio/ }).locator('span.text-2xl')).toHaveText('4');
    await print(page, '00-admin-painel-escritorio-inteiro');
    await page.goto('/interno/grupos');
    const linha = page.getByRole('row', { name: /Grupo Exemplo Participações/ });
    await expect(linha).toContainText('Dividido');
    await expect(linha).toContainText('Ana Fiscal');
    await expect(linha).toContainText('Bruno Fiscal');
    await print(page, '01-admin-grupos-dividido');

    await linha.getByRole('link', { name: 'Grupo Exemplo Participações' }).click();
    await expect(page.getByText('Grupo dividido entre 2 responsáveis')).toBeVisible();
    await expect(page.getByText('Exceção autorizada').first()).toBeVisible();
    await print(page, '02-admin-ficha-do-grupo');
  });

  test('gestor: trocar o responsável da Beta não pode dividir o grupo (só manter ou reorganizar)', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await abrirFichaEmpresa(page, 'Beta', 'Empresa Beta Serviços Ltda');
    await page.getByRole('button', { name: 'Editar' }).click();
    await page.getByLabel('Responsável fiscal').selectOption({ label: 'Bruno Fiscal' });
    await expect(page.getByText(/diferente do responsável do grupo \(Ana Fiscal\)/)).toBeVisible();
    await page.getByRole('button', { name: 'Salvar' }).click();

    const modal = page.getByRole('dialog');
    await expect(modal.getByText('Possível conflito de responsabilidade').first()).toBeVisible();
    await expect(modal).toContainText('esta empresa pertence ao Grupo Exemplo Participações, atualmente atribuído ao fiscal Ana Fiscal');
    await expect(modal).toContainText('Somente o Administrador pode confirmar a divisão.');
    // 8.5 — "continuar mesmo assim" (exceção) fica indisponível para o gestor; manter e reorganizar, não
    await expect(modal.getByRole('radio', { name: /Continuar mesmo assim/ })).toBeDisabled();
    await expect(modal.getByTestId('saida-excecao')).toContainText('Somente o Administrador pode autorizar a divisão do grupo.');
    await expect(modal.getByRole('radio', { name: /Manter o grupo com o fiscal atual/ })).toBeEnabled();
    await expect(modal.getByRole('radio', { name: /Reorganizar o grupo/ })).toBeEnabled();
    await expect(modal.getByLabel('Motivo da divisão')).toHaveCount(0);
    await print(page, '03-gestor-troca-bloqueada');
    await modal.getByRole('button', { name: 'Voltar' }).click();
  });

  test('admin: a troca mostra o alerta com motivo; ao confirmar, a exceção e o histórico aparecem na ficha', async ({ page }) => {
    const motivo = 'Bruno assume a Beta durante a implantação do novo sistema de notas';
    await entrar(page, 'admin@gcf.local');
    await abrirFichaEmpresa(page, 'Beta', 'Empresa Beta Serviços Ltda');
    await abrirVerMais(page, 'ficha-responsabilidade'); // D306: histórico recolhido na ficha
    await expect(page.getByText('Nenhuma alteração de responsabilidade registrada')).toBeVisible();
    await page.getByRole('button', { name: 'Editar' }).click();
    await page.getByLabel('Responsável fiscal').selectOption({ label: 'Bruno Fiscal' });
    await page.getByRole('button', { name: 'Salvar' }).click();

    const modal = page.getByRole('dialog');
    await expect(modal).toContainText('A atribuição a Bruno Fiscal fará com que o grupo seja dividido');
    // 8.5 — terceira saída: "Continuar mesmo assim" (exceção, só o Administrador, com motivo)
    await modal.getByRole('radio', { name: /Continuar mesmo assim/ }).check();
    const confirmar = modal.getByRole('button', { name: 'Continuar mesmo assim' });
    await expect(confirmar).toBeDisabled();
    await modal.getByLabel('Motivo da divisão').fill(motivo);
    await expect(confirmar).toBeEnabled();
    await print(page, '04-admin-alerta-com-motivo');
    await confirmar.click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Responsável diferente do responsável do grupo (exceção autorizada)')).toBeVisible();
    await expect(page.getByText(motivo).first()).toBeVisible();
    const historico = page.getByRole('row', { name: /Divisão autorizada/ });
    await expect(historico).toContainText('Ana Fiscal');
    await expect(historico).toContainText('Bruno Fiscal');
    await expect(historico).toContainText(motivo);
    await print(page, '05-admin-ficha-excecao-e-historico');
  });

  test('cliente7: antes de disponibilizar, a guia não aparece', async ({ page }) => {
    await entrar(page, 'cliente7@cliente.local');
    // D400: sem guia publicada, nada depende do cliente; a rotina está "Em dia" e aparece na lista de Rotinas
    await expect(page.getByTestId('inicio-depende-vazio')).toBeVisible();
    await print(page, '06-cliente7-dashboard-antes');
    await page.getByTestId('inicio-ver-todos').click();
    await page.getByTestId('rotina-cliente').getByRole('link', { name: 'Simples Nacional / DAS', exact: true }).click();
    await expect(page.getByText('Nenhuma entrega publicada ainda')).toBeVisible();
    await expect(page.getByTitle(/^Baixar /)).toHaveCount(0);
    await print(page, '07-cliente7-detalhe-sem-guia');
    await page.goto('/notificacoes');
    await expect(page.getByRole('heading', { name: 'Notificações' })).toBeVisible();
    await expect(page.getByText(/Guia disponível/)).toHaveCount(0);
  });

  test('fiscal1: o card "Prontos para envio" mostra 3 na carteira; disponibilizar em lote funciona', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    // O Fiscal entra em "Minha carteira"; o painel já abre em "Somente minha carteira" (Administrador e Gestor veem tudo).
    await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible();
    await page.getByTestId('menu-principal').getByRole('link', { name: 'Painel de apuração' }).click();
    await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
    // D252: o Fiscal vê só a própria carteira, sem o filtro "Somente minha carteira"
    await expect(page.getByLabel('Somente minha carteira')).toHaveCount(0);
    const cartao = page.getByRole('button', { name: /Prontos para envio/ });
    await expect(cartao.locator('span.text-2xl')).toHaveText('3');
    await print(page, '08-fiscal1-card-prontos-para-envio');

    await cartao.click();
    // Painel agrupado por empresa: até 3 empresas já vêm abertas; cada rotina pronta tem a caixa de seleção
    await expect(page).toHaveURL(/prontoParaEnvio=true/);
    await expect(page.getByText('atualizando')).toHaveCount(0);
    await expect(page.getByTestId('linha-empresa').first()).toBeVisible();
    const abrirTodas = page.getByTestId('abrir-todas-empresas');
    if ((await abrirTodas.innerText()).includes('Abrir')) await abrirTodas.click();
    const linhas = page.getByTestId('linha-rotina');
    await expect(linhas).toHaveCount(3);
    await expect(linhas.getByRole('checkbox')).toHaveCount(3);
    await page.getByLabel('Selecionar as rotinas desta página com documento pronto').check();
    await expect(page.getByText('3 rotina(s) com documento pronto selecionada(s)')).toBeVisible();
    await print(page, '09-fiscal1-selecionadas');
    await page.getByRole('button', { name: 'Publicar selecionadas para o cliente' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Publicar para o cliente \(3 rotinas\)/ }).click();
    await expect(page.getByRole('dialog')).toContainText('3 entrega(s) disponibilizada(s).');
    await print(page, '10-fiscal1-resultado-disponibilizacao');
    await page.getByRole('dialog').locator('footer').getByRole('button', { name: 'Fechar' }).click();
    await expect(cartao.locator('span.text-2xl')).toHaveText('0');
  });

  test('cliente7: depois de disponibilizar, recebe a notificação; abre, baixa e confirma', async ({ page }) => {
    await entrar(page, 'cliente7@cliente.local');
    await page.goto('/notificacoes');
    await expect(page.getByText('Guia disponível — Simples Nacional / DAS 11/2026')).toBeVisible();
    await print(page, '11-cliente7-notificacao');

    await page.goto('/');
    // Painel carregado antes do clique; depois, a rotina aberta (o link é o da rotina em "Depende de você")
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await page.getByRole('link', { name: 'Simples Nacional / DAS', exact: true }).click();
    await expect(page).toHaveURL(/\/rotinas\//);
    // A tela anterior fica à mostra enquanto a da rotina carrega: espera a tela da rotina antes de procurar o texto
    await expect(page.getByRole('link', { name: 'Meu acompanhamento' }).first()).toBeVisible();
    await expect(page.getByTestId('rotina-cliente')).toHaveCount(0);
    await expect(page.getByText('Simples Nacional / DAS 11/2026', { exact: true })).toBeVisible();
    await print(page, '12-cliente7-guia-disponivel');

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTitle(/^Baixar /).first().click()]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/);
    await download.path();

    await page.getByRole('button', { name: 'Confirmar recebimento' }).click();
    await expect(page.getByText('Recebimento confirmado').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirmar recebimento' })).toHaveCount(0);
    await print(page, '13-cliente7-recebimento-confirmado');
  });

  test('fiscal1: a linha do tempo mostra visualizado, baixado e confirmado separados', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/painel'); // o Fiscal entra em "Minha carteira"
    const busca = caixaDeBusca(page);
    await busca.fill('Restaurante');
    await busca.press('Enter');
    // Painel agrupado por empresa: uma empresa só na busca, já aberta; a rotina é o link dentro dela
    await expect(page.getByTestId('abrir-empresa').filter({ hasText: 'Restaurante Sabor do Reviver Ltda' })).toHaveAttribute('aria-expanded', 'true');
    await page.getByTestId('linha-rotina').getByRole('link', { name: 'Simples Nacional / DAS' }).first().click();
    await expect(page.getByRole('heading', { name: 'Simples Nacional / DAS' })).toBeVisible();

    // Passos da linha do tempo da entrega (lista ordenada dentro do item da entrega)
    const passo = (rotulo: string) => page.locator('ol > li', { has: page.getByText(rotulo, { exact: true }) });
    for (const rotulo of ['Disponibilizada ao cliente', 'Cliente notificado', 'Visualizada pelo cliente', 'Baixada pelo cliente', 'Recebimento confirmado']) {
      await expect(passo(rotulo)).toContainText(/\d{2}\/\d{2}\/\d{4}/);
      await expect(passo(rotulo)).not.toContainText('ainda não');
    }
    await expect(passo('Visualizada pelo cliente')).toContainText('Cliente Sabor do Reviver');
    await expect(passo('Baixada pelo cliente')).toContainText('1 download(s)');
    await expect(passo('Recebimento confirmado')).toContainText('Cliente Sabor do Reviver');
    await expect(page.getByText('Recebido').first()).toBeVisible();
    await print(page, '14-fiscal1-linha-do-tempo-da-entrega');
  });
});
