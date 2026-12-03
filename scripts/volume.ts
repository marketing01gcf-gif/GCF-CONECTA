/**
 * Bloco 9 — Teste de volume (dados 100% SINTÉTICOS).
 *
 *   npm run volume            → recria prisma/volume.db (60 empresas × 24 competências × 3 usuários por empresa),
 *                               sobe o build (dist/) na porta 3200 e mede as telas principais (meta: < 2 s)
 *   npm run volume -- --so-medir   → mede de novo sem recriar o banco
 *
 * Pré-requisito: npm run build (as telas são medidas no navegador, com o build de produção).
 * Resultado: docs/VOLUME.md (tabela) e a saída no terminal. O dev.db e o e2e.db não são tocados.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

const raiz = process.cwd();
const PORTA = 3200;
const BASE = `http://localhost:${PORTA}`;
const SENHA = 'Gcf@2026Teste';
const META_MS = 2000;
Object.assign(process.env, {
  NODE_ENV: 'development',
  DATABASE_URL: 'file:./volume.db',
  STORAGE_DIR: './storage-volume',
  BACKUP_DIR: './backups-volume',
  PORT: String(PORTA),
  APP_URL: BASE,
  COOKIE_SECURE: 'false',
  TRUST_PROXY: '0',
  JOBS_ATIVOS: 'false',
  EMAIL_ATIVO: 'false',
  ENVIO_EMAILS: 'desligado',
  RATE_LIMIT_DESATIVADO: 'true',
});

const soMedir = process.argv.includes('--so-medir');
const N_EMPRESAS = 60;
const N_MESES = 24;
const USUARIOS_POR_EMPRESA = 3;

function competencias(): { ano: number; mes: number }[] {
  // 24 competências terminando em 11/2026 (a competência "em andamento" do piloto)
  const r: { ano: number; mes: number }[] = [];
  for (let i = N_MESES - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(2026, 10 - i, 1));
    r.push({ ano: d.getUTCFullYear(), mes: d.getUTCMonth() + 1 });
  }
  return r;
}

async function popular() {
  for (const f of ['prisma/volume.db', 'prisma/volume.db-journal']) fs.rmSync(path.join(raiz, f), { force: true });
  fs.rmSync(path.join(raiz, 'storage-volume'), { recursive: true, force: true });
  console.log('[volume] aplicando migrations em prisma/volume.db...');
  execSync('npx prisma migrate deploy', { cwd: raiz, env: process.env, stdio: 'ignore' });

  const { prisma } = await import('../server/src/lib/prisma');
  const { gerarHashSenha } = await import('../server/src/modules/auth/senha');
  const { garantirCatalogoPadrao } = await import('../server/src/modules/rotinas/catalogo');
  const { garantirTiposDocumentoPadrao } = await import('../server/src/modules/documentos/catalogo');
  const { copiarPadroes } = await import('../server/src/modules/documentos/configuracao.service');
  const { abrirCompetencia } = await import('../server/src/modules/rotinas/competencias.service');
  const { montarBusca } = await import('../server/src/modules/empresas/empresas.service');
  const { calcularDigitosCnpj } = await import('../shared/cnpj');
  const { TERMO_VERSAO_ATUAL } = await import('../shared/dominio');

  const inicio = Date.now();
  const senhaHash = await gerarHashSenha(SENHA);
  const agora = new Date();
  const base = { senhaHash, status: 'ATIVO', termoAceitoEm: agora, termoVersao: TERMO_VERSAO_ATUAL, senhaAlteradaEm: agora };
  const interno = async (email: string, nome: string, perfilInterno: string) => prisma.usuario.create({ data: { ...base, email, nome, tipo: 'INTERNO', perfilInterno } });
  const admin = await interno('admin@volume.local', 'Admin Volume', 'ADMIN');
  await interno('gestor@volume.local', 'Gestora Volume', 'GESTOR');
  const fiscais = [];
  for (let i = 1; i <= 4; i++) fiscais.push(await interno(`fiscal${i}@volume.local`, `Fiscal Volume ${i}`, 'FISCAL'));

  await garantirCatalogoPadrao();
  await garantirTiposDocumentoPadrao();
  const tipos = await prisma.tipoRotina.findMany({ where: { codigo: { in: ['SIMPLES_DAS', 'PARCELAMENTO', 'ISS'] } } });

  console.log(`[volume] ${N_EMPRESAS} empresas, ${N_EMPRESAS * USUARIOS_POR_EMPRESA} usuários de cliente, ${tipos.length} rotinas por empresa...`);
  for (let i = 1; i <= N_EMPRESAS; i++) {
    const n = String(i).padStart(2, '0');
    const raizCnpj = `7${String(i).padStart(7, '0')}0001`;
    const cnpj = raizCnpj + calcularDigitosCnpj(raizCnpj);
    const razaoSocial = `Empresa Volume ${n} Ltda`;
    const e = await prisma.empresa.create({
      data: { razaoSocial, cnpj, regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', responsavelFiscalId: fiscais[i % fiscais.length].id, busca: montarBusca({ razaoSocial, cnpj }) },
    });
    for (const [perfil, prefixo] of [
      ['RESPONSAVEL', 'responsavel'],
      ['FINANCEIRO', 'financeiro'],
      ['ADMINISTRATIVO', 'administrativo'],
    ] as const) {
      const u = await prisma.usuario.create({ data: { ...base, email: `${prefixo}@volume${n}.local`, nome: `${prefixo} ${n}`, tipo: 'EXTERNO', emailConfirmadoEm: agora } });
      await prisma.vinculoUsuarioEmpresa.create({ data: { usuarioId: u.id, empresaId: e.id, cnpj, perfil, status: 'APROVADO', origem: 'ESCRITORIO', aprovadoPorId: admin.id, aprovadoEm: agora } });
    }
    for (const t of tipos) {
      await prisma.$transaction(async (tx) => {
        const re = await tx.rotinaEmpresa.create({ data: { empresaId: e.id, tipoRotinaId: t.id } });
        await copiarPadroes(tx, re.id, t.id);
      });
    }
  }

  const lista = competencias();
  console.log(`[volume] abrindo ${lista.length} competências (${lista[0].mes}/${lista[0].ano} a 11/2026)...`);
  for (const c of lista) await abrirCompetencia(null, c, admin.id);

  // Competências passadas: rotinas concluídas com guia disponibilizada (e paga em boa parte); a atual fica em andamento
  console.log('[volume] gerando entregas, arquivos, notificações e auditoria...');
  const rotinas = await prisma.rotinaCompetencia.findMany({ include: { competencia: true, tipoRotina: true }, orderBy: { id: 'asc' } });
  const ultima = lista[lista.length - 1];
  const entregas: Parameters<typeof prisma.entrega.createMany>[0]['data'] = [];
  const arquivos: Parameters<typeof prisma.arquivo.createMany>[0]['data'] = [];
  let k = 0;
  for (const r of rotinas) {
    const atual = r.competencia.ano === ultima.ano && r.competencia.mes === ultima.mes;
    if (atual) continue;
    const id = `vol-entrega-${k++}`;
    const disponibilizada = new Date(Date.UTC(r.competencia.ano, r.competencia.mes, 12, 15));
    entregas.push({
      id,
      rotinaCompetenciaId: r.id,
      empresaId: r.empresaId,
      competenciaId: r.competenciaId,
      tipo: r.tipoRotina.codigo === 'PARCELAMENTO' ? 'GUIA' : 'GUIA',
      titulo: `${r.tipoRotina.nome} ${String(r.competencia.mes).padStart(2, '0')}/${r.competencia.ano}`,
      valorCentavos: 10000 + (k % 90000),
      vencimento: new Date(Date.UTC(r.competencia.ano, r.competencia.mes, 20)),
      publicadoEm: disponibilizada,
      publicadoPorId: admin.id,
      disponibilizadaEm: disponibilizada,
      disponibilizadaPorId: admin.id,
      visualizadaEm: k % 3 ? disponibilizada : null,
      pagamentoStatus: k % 4 ? 'CONFIRMADO' : 'NAO_INFORMADO',
      origem: 'MANUAL',
      conferencia: 'MANUAL',
    });
    arquivos.push({
      empresaId: r.empresaId,
      competenciaId: r.competenciaId,
      rotinaCompetenciaId: r.id,
      entregaId: id,
      origem: 'ESCRITORIO',
      enviadoPorId: admin.id,
      nomeOriginal: `guia-${k}.pdf`,
      chaveArmazenamento: `volume/sem-arquivo-${k}.pdf`,
      mime: 'application/pdf',
      tamanho: 1024,
      sha256: `volume-${k}`.padEnd(64, '0'),
      criadoEm: disponibilizada,
    });
  }
  for (let i = 0; i < entregas.length; i += 500) await prisma.entrega.createMany({ data: entregas.slice(i, i + 500) });
  for (let i = 0; i < arquivos.length; i += 500) await prisma.arquivo.createMany({ data: arquivos.slice(i, i + 500) });
  const passadas = rotinas.filter((r) => !(r.competencia.ano === ultima.ano && r.competencia.mes === ultima.mes)).map((r) => r.id);
  for (let i = 0; i < passadas.length; i += 500) await prisma.rotinaCompetencia.updateMany({ where: { id: { in: passadas.slice(i, i + 500) } }, data: { status: 'RECEBIMENTO_CONFIRMADO' } });
  await prisma.solicitacaoDocumento.updateMany({ where: { rotinaCompetenciaId: { in: passadas } }, data: { status: 'ACEITO' } });

  const usuarios = await prisma.usuario.findMany({ select: { id: true } });
  const notificacoes = usuarios.flatMap((u, i) =>
    Array.from({ length: 20 }, (_, j) => ({ usuarioId: u.id, tipo: 'SISTEMA', titulo: `Aviso sintético ${j + 1}`, mensagem: 'Notificação de teste de volume.', lidaEm: j % 2 ? agora : null, criadoEm: new Date(agora.getTime() - (i * 20 + j) * 3600e3) })),
  );
  for (let i = 0; i < notificacoes.length; i += 1000) await prisma.notificacao.createMany({ data: notificacoes.slice(i, i + 1000) });
  const empresas = await prisma.empresa.findMany({ select: { id: true } });
  const auditoria = Array.from({ length: 30000 }, (_, i) => ({ usuarioId: admin.id, acao: 'volume.sintetico', entidade: 'Empresa', entidadeId: empresas[i % empresas.length].id, empresaId: empresas[i % empresas.length].id, criadoEm: new Date(agora.getTime() - i * 60e3) }));
  for (let i = 0; i < auditoria.length; i += 2000) await prisma.auditLog.createMany({ data: auditoria.slice(i, i + 2000) });

  const totais = {
    empresas: await prisma.empresa.count(),
    usuarios: await prisma.usuario.count(),
    competencias: await prisma.competencia.count(),
    rotinas: await prisma.rotinaCompetencia.count(),
    solicitacoes: await prisma.solicitacaoDocumento.count(),
    entregas: await prisma.entrega.count(),
    arquivos: await prisma.arquivo.count(),
    notificacoes: await prisma.notificacao.count(),
    auditoria: await prisma.auditLog.count(),
  };
  console.log(`[volume] banco pronto em ${Math.round((Date.now() - inicio) / 1000)} s`, totais);
  return totais;
}

interface Medida {
  perfil: string;
  tela: string;
  url: string;
  ms: number[];
}

async function medir(totais: Record<string, number> | null) {
  if (!fs.existsSync(path.join(raiz, 'dist/web/index.html'))) throw new Error('Build não encontrado: rode "npm run build" antes.');
  const { criarApp } = await import('../server/src/app');
  const { prisma } = await import('../server/src/lib/prisma');
  if (!totais) {
    totais = {
      empresas: await prisma.empresa.count(),
      usuarios: await prisma.usuario.count(),
      competencias: await prisma.competencia.count(),
      rotinas: await prisma.rotinaCompetencia.count(),
      solicitacoes: await prisma.solicitacaoDocumento.count(),
      entregas: await prisma.entrega.count(),
      arquivos: await prisma.arquivo.count(),
      notificacoes: await prisma.notificacao.count(),
      auditoria: await prisma.auditLog.count(),
    };
  }
  const servidor = criarApp().listen(PORTA);
  await new Promise((r) => servidor.once('listening', r));
  console.log(`[volume] servidor na porta ${(servidor.address() as AddressInfo).port}; medindo...`);

  const empresa = await prisma.empresa.findFirstOrThrow({ where: { razaoSocial: 'Empresa Volume 07 Ltda' } });
  const rotina = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: empresa.id, competencia: { ano: 2026, mes: 11 }, tipoRotina: { codigo: 'SIMPLES_DAS' } } });

  const { chromium } = await import('@playwright/test');
  const navegador = await chromium.launch();
  const medidas: Medida[] = [];
  const telas: Record<string, { tela: string; url: string }[]> = {
    'gestor@volume.local': [
      { tela: 'Painel (todas as carteiras, 11/2026)', url: '/interno?competencia=2026-11&minhaCarteira=false' },
      { tela: 'Painel com filtro "sem movimento"', url: '/interno?competencia=2026-11&minhaCarteira=false&semMovimento=true' },
      { tela: 'Visão geral', url: '/interno/visao-geral?competencia=2026-11' },
      { tela: 'Empresas (lista)', url: '/interno/empresas' },
      { tela: 'Ficha da empresa', url: `/interno/empresas/${empresa.id}` },
      { tela: 'Rotina (execução)', url: `/interno/rotinas/${rotina.id}` },
      { tela: 'Documentos (fila)', url: '/interno/documentos' },
      { tela: 'Conferir guias', url: '/interno/conferencia/guias' },
      { tela: 'Indicadores', url: '/interno/indicadores' },
      { tela: 'Auditoria', url: '/interno/auditoria' },
      { tela: 'Notificações', url: '/notificacoes' },
    ],
    'fiscal1@volume.local': [{ tela: 'Painel (carteira do fiscal)', url: '/interno?competencia=2026-11' }],
    'admin@volume.local': [{ tela: 'Saúde do sistema', url: '/saude' }],
    'responsavel@volume07.local': [
      { tela: 'Cliente: painel da empresa', url: `/empresas/${empresa.id}` },
      { tela: 'Cliente: central de documentos', url: `/empresas/${empresa.id}/documentos` },
      { tela: 'Cliente: calendário', url: `/empresas/${empresa.id}/calendario` },
    ],
  };
  try {
    for (const [email, lista] of Object.entries(telas)) {
      const ctx = await navegador.newContext({ baseURL: BASE, viewport: { width: 1366, height: 900 }, locale: 'pt-BR' });
      const page = await ctx.newPage();
      await page.goto(email.endsWith('@volume.local') ? '/equipe/login' : '/login');
      await page.getByLabel('E-mail').fill(email);
      await page.getByLabel('Senha').fill(SENHA);
      await page.getByRole('button', { name: 'Entrar' }).click();
      await page.waitForURL((u) => !u.pathname.includes('login'));
      for (const t of lista) {
        const ms: number[] = [];
        for (let i = 0; i < 3; i++) {
          // Mede do pedido da tela até ela estar pronta: sem "Carregando..." e com o título desenhado
          const t0 = Date.now();
          await page.goto(t.url);
          await page.waitForFunction(() => {
            const texto = document.body.innerText;
            return !!document.querySelector('main h1') && !/Carregando\.\.\.|Verificando sessão|atualizando/i.test(texto);
          }, null, { timeout: 30_000 });
          ms.push(Date.now() - t0);
        }
        // A tela precisa ter carregado de verdade (não vale medir uma tela de erro)
        const erroNaTela = await page.locator('[data-testid="pagina-erro"], [role="alert"]').filter({ hasText: /Não foi possível|Algo deu errado|sem permissão/i }).count();
        if (erroNaTela) throw new Error(`A tela "${t.tela}" mostrou erro durante a medição.`);
        medidas.push({ perfil: email, tela: t.tela, url: t.url, ms });
        console.log(`  ${t.tela.padEnd(42)} ${ms.join(' / ')} ms`);
      }
      await ctx.close();
    }
  } finally {
    await navegador.close();
    servidor.close();
    await prisma.$disconnect();
  }
  return { medidas, totais };
}

function relatorio(medidas: Medida[], totais: Record<string, number>) {
  const mediana = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const linhas = medidas.map((m) => {
    const md = mediana(m.ms);
    return `| ${m.tela} | ${m.perfil} | ${m.ms.join(' / ')} | **${md}** | ${md < META_MS ? 'OK' : 'ACIMA DA META'} |`;
  });
  const acima = medidas.filter((m) => mediana(m.ms) >= META_MS);
  const conteudo = `# Teste de volume (Bloco 9)

Gerado por \`npm run volume\` em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' })}. **Dados 100% sintéticos** (banco próprio \`prisma/volume.db\`, fora do git).

## Volume

| Item | Quantidade |
|---|---|
${Object.entries(totais)
  .map(([k, v]) => `| ${k} | ${v.toLocaleString('pt-BR')} |`)
  .join('\n')}

${N_EMPRESAS} empresas × ${N_MESES} competências × ${USUARIOS_POR_EMPRESA} usuários por empresa (Responsável, Financeiro, Administrativo), 3 rotinas por empresa, guias disponibilizadas em todas as competências passadas, 20 notificações por usuário e 30.000 registros de auditoria.

## Tempo das telas principais (meta: abaixo de ${META_MS / 1000} s)

Medido no navegador (Chromium), com o build de produção servido pelo próprio Node na mesma máquina: do pedido da tela até ela estar pronta (título desenhado e nenhum "Carregando..."). Três medições por tela; a primeira inclui carregar o código da tela.

| Tela | Perfil | Medições (ms) | Mediana (ms) | Situação |
|---|---|---|---|---|
${linhas.join('\n')}

${acima.length ? `**${acima.length} tela(s) acima da meta.**` : '**Todas as telas abaixo da meta.**'}

Como repetir: \`npm run build && npm run volume\` (recria o banco) ou \`npm run volume -- --so-medir\`.
`;
  fs.writeFileSync(path.join(raiz, 'docs', 'VOLUME.md'), conteudo);
  console.log(`[volume] relatório em docs/VOLUME.md — ${acima.length ? `${acima.length} tela(s) ACIMA da meta` : 'todas abaixo da meta'}`);
  return acima.length;
}

const totais = soMedir ? null : await popular();
const { medidas, totais: t } = await medir(totais);
process.exitCode = relatorio(medidas, t) ? 1 : 0;
