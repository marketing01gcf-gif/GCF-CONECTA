import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { CAPACIDADES_INTERNAS, CAPACIDADES_POR_PERFIL_INTERNO, PERFIS_QUE_OPERAM } from '../src/modules/acesso/capacidades';
import { usuariosInternosComCapacidade } from '../src/modules/notificacoes/notificacoes.service';
import { PERFIS_INTERNOS, type PerfilInterno } from '../../shared/dominio';
import { ClienteHttp, PDF, SENHA_PADRAO, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D600 a D605 — o que cada perfil da equipe pode fazer, conferido na API (a tela esconde, mas quem garante é o servidor):
 * - Administrador: tudo, e só ele cadastra empresas e grupos;
 * - Gestora: só leitura, 403 em TODA escrita;
 * - Supervisor: o trabalho do Fiscal em todas as carteiras, as rotinas das empresas e usuários novos do perfil Fiscal;
 * - Fiscal: o trabalho dele, só na própria carteira.
 */

type Metodo = 'get' | 'post' | 'patch' | 'put' | 'delete';
interface Rota {
  metodo: Metodo;
  caminho: string;
  capacidades: string[];
}

/** Todas as rotas da API interna com a permissão de cada uma, lidas do código: rota nova entra sozinha na varredura. */
function rotasInternas(): { rotas: Rota[]; escritasSemPermissao: string[] } {
  const raiz = join(__dirname, '../src/modules');
  const rotas: Rota[] = [];
  const escritasSemPermissao: string[] = [];
  for (const pasta of readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const arquivo of readdirSync(join(raiz, pasta.name)).filter((a) => a.endsWith('.rotas.ts'))) {
      const codigo = readFileSync(join(raiz, pasta.name, arquivo), 'utf8');
      for (const m of codigo.matchAll(/(\w+)\.(get|post|patch|put|delete)\(\s*['`]([^'`]+)['`],\s*(requireCap\(([^)]+)\))?/g)) {
        const [, roteador, metodo, caminho, , caps] = m;
        // Conta própria (senha, MFA, avisos lidos) e área do cliente têm as próprias regras
        if (!caps) {
          if (metodo !== 'get' && !/Cliente$|^rotasAuth$|^rotasNotificacoes$|^rotasErrosTela$|Publicas?$/.test(roteador)) escritasSemPermissao.push(`${arquivo}: ${metodo} ${caminho}`);
          continue;
        }
        rotas.push({
          metodo: metodo as Metodo,
          caminho: `/api/interno${caminho.replace(/\$\{caminho\}/, 'conferir').replace(/:\w+/g, 'inexistente')}`,
          capacidades: [...caps.matchAll(/'([^']+)'/g)].map((x) => x[1]),
        });
      }
    }
  }
  return { rotas, escritasSemPermissao };
}

const chamar = (quem: ClienteHttp, r: Rota) => (r.metodo === 'get' ? quem.get(r.caminho) : r.metodo === 'delete' ? quem.delete(r.caminho) : quem[r.metodo](r.caminho, {}));
const pode = (perfil: PerfilInterno, r: Rota) => r.capacidades.some((c) => (CAPACIDADES_POR_PERFIL_INTERNO[perfil] as readonly string[]).includes(c));

describe('Perfis e permissões da equipe (D600 a D605)', () => {
  const quem = {} as Record<PerfilInterno, ClienteHttp>;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    for (const [chave, email, nome, perfilInterno] of [
      ['admin', 'admin@gcf.test', 'Administrador', 'ADMIN'],
      ['gestora', 'gestora@gcf.test', 'Gestora', 'GESTOR'],
      ['supervisor', 'supervisor@gcf.test', 'Supervisora', 'SUPERVISOR'],
      ['ana', 'ana@gcf.test', 'Ana Fiscal', 'FISCAL'],
      ['bruno', 'bruno@gcf.test', 'Bruno Fiscal', 'FISCAL'],
    ])
      ids[chave] = (await criarUsuario({ email, nome, tipo: 'INTERNO', perfilInterno })).id;
    const grupo = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Teste', numero: 10 } });
    const daAna = await criarEmpresa({ razaoSocial: 'Empresa da Ana', responsavelFiscalId: ids.ana });
    const doBruno = await criarEmpresa({ razaoSocial: 'Empresa do Bruno', responsavelFiscalId: ids.bruno });
    Object.assign(ids, { grupo: grupo.id, daAna: daAna.id, doBruno: doBruno.id });
    quem.ADMIN = await logar('admin@gcf.test');
    quem.GESTOR = await logar('gestora@gcf.test');
    quem.SUPERVISOR = await logar('supervisor@gcf.test');
    quem.FISCAL = await logar('ana@gcf.test');

    ids.das = (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } })).id;
    expect((await quem.ADMIN.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: ids.das, empresaIds: [daAna.id, doBruno.id] })).status).toBe(200);
    expect((await quem.ADMIN.post('/api/interno/competencias/abrir', { competencia: '2026-11' })).status).toBe(200);
    for (const [chave, empresaId] of [['rotinaAna', daAna.id], ['rotinaBruno', doBruno.id]]) {
      const r = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId } });
      ids[chave] = r.id;
      ids[`${chave}Empresa`] = r.rotinaEmpresaId;
    }
    ids.tipoDoc = (await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } })).id;
  });

  it('os perfis: Administrador com tudo, Supervisor novo e ninguém sem dono', () => {
    expect([...PERFIS_INTERNOS].sort()).toEqual(['ADMIN', 'FISCAL', 'GESTOR', 'SUPERVISOR']);
    // D607 — só os avisos do escritório não vão para o Administrador
    expect([...CAPACIDADES_POR_PERFIL_INTERNO.ADMIN, 'aviso.escritorio'].sort()).toEqual([...CAPACIDADES_INTERNAS].sort());
    expect([...PERFIS_QUE_OPERAM].sort()).toEqual(['ADMIN', 'FISCAL', 'SUPERVISOR']);
    // Tudo o que o Fiscal faz, o Supervisor faz
    for (const c of CAPACIDADES_POR_PERFIL_INTERNO.FISCAL) expect(CAPACIDADES_POR_PERFIL_INTERNO.SUPERVISOR, c).toContain(c);
  });

  it('empresas e grupos: só o Administrador cadastra, edita e importa; quem distribui é ele e o Supervisor (D533)', () => {
    for (const c of ['empresa.gerenciar', 'empresa.importar', 'grupo.gerenciar', 'lote.importar', 'entrega.configurarTipos'] as const)
      for (const p of ['GESTOR', 'SUPERVISOR', 'FISCAL'] as const) expect(CAPACIDADES_POR_PERFIL_INTERNO[p], `${p}: ${c}`).not.toContain(c);
    expect(CAPACIDADES_POR_PERFIL_INTERNO.SUPERVISOR).toContain('carteira.redistribuir');
    for (const p of ['GESTOR', 'FISCAL'] as const) expect(CAPACIDADES_POR_PERFIL_INTERNO[p], p).not.toContain('carteira.redistribuir');
  });

  it('varredura: toda rota da API interna responde 403 a quem não tem a permissão, e só a ele', async () => {
    const { rotas, escritasSemPermissao } = rotasInternas();
    expect(escritasSemPermissao, 'toda escrita da API interna precisa exigir permissão').toEqual([]);
    expect(rotas.filter((r) => r.metodo !== 'get').length).toBeGreaterThan(45);
    for (const r of rotas)
      for (const perfil of PERFIS_INTERNOS) {
        const status = (await chamar(quem[perfil], r)).status;
        const nome = `${perfil}: ${r.metodo.toUpperCase()} ${r.caminho}`;
        // Sem dados válidos, quem pode recebe 200, 400, 404 ou 422, mas nunca "sem permissão"
        if (pode(perfil, r)) expect([401, 403], nome).not.toContain(status);
        else expect(status, nome).toBe(403);
      }
  });

  it('Gestora: 403 em TODA escrita da API interna', async () => {
    for (const r of rotasInternas().rotas.filter((x) => x.metodo !== 'get')) expect((await chamar(quem.GESTOR, r)).status, `${r.metodo.toUpperCase()} ${r.caminho}`).toBe(403);
  });

  it('Gestora: com dados válidos, nada do que ela tenta fica gravado; a consulta e a própria conta continuam', async () => {
    const retrato = async () =>
      JSON.stringify([
        await prisma.empresa.findMany({ orderBy: { id: 'asc' } }),
        await prisma.grupoEmpresarial.findMany({ orderBy: { id: 'asc' } }),
        await prisma.rotinaCompetencia.findMany({ orderBy: { id: 'asc' } }),
        await prisma.rotinaEmpresa.findMany({ orderBy: { id: 'asc' } }),
        (await prisma.usuario.findMany({ orderBy: { id: 'asc' } })).map((u) => [u.id, u.nome, u.status, u.perfilInterno, u.senhaHash]),
      ]);
    const antes = await retrato();
    const g = quem.GESTOR;
    const tentativas: [string, () => Promise<{ status: number }>][] = [
      ['editar o cadastro da empresa', () => g.patch(`/api/interno/empresas/${ids.daAna}`, { municipio: 'Imperatriz' })],
      ['cadastrar empresa', () => g.post('/api/interno/empresas', { razaoSocial: 'Nova', cnpj: cnpjTeste(), regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís' })],
      ['inativar empresa', () => g.patch(`/api/interno/empresas/${ids.daAna}`, { ativa: false })],
      ['pôr a empresa num grupo', () => g.patch(`/api/interno/empresas/${ids.daAna}`, { grupoId: ids.grupo })],
      ['criar grupo', () => g.post('/api/interno/grupos', { nome: 'Grupo Novo' })],
      ['editar grupo', () => g.patch(`/api/interno/grupos/${ids.grupo}`, { nome: 'Outro nome' })],
      ['responsável do grupo', () => g.put(`/api/interno/grupos/${ids.grupo}/responsavel`, { responsavelFiscalId: ids.bruno })],
      ['distribuir carteira', () => g.post('/api/interno/carteira/redistribuir', { empresaIds: [ids.daAna], responsavelId: ids.bruno })],
      ['responsável da rotina', () => g.patch(`/api/interno/rotinas/${ids.rotinaAna}/responsavel`, { responsavelId: ids.bruno })],
      ['rotina da empresa', () => g.patch(`/api/interno/rotinas-empresa/${ids.rotinaAnaEmpresa}`, { diaPrazoInterno: 9 })],
      ['redefinir senha', () => g.post(`/api/interno/usuarios/${ids.ana}/senha-temporaria`, { modo: 'GERAR' })],
      ['novo usuário', () => g.post('/api/interno/usuarios', { nome: 'Fiscal Nova', email: 'nova@gcf.test', perfilInterno: 'FISCAL' })],
      ['importar planilha', () => g.upload('/api/interno/empresas/importacao/confirmar', { nome: 'e.csv', conteudo: Buffer.from('cnpj;razao_social\r\n') })],
    ];
    for (const [nome, tentar] of tentativas) expect((await tentar()).status, nome).toBe(403);
    expect(await retrato()).toBe(antes);

    for (const url of ['/api/interno/visao-geral', '/api/interno/empresas', `/api/interno/empresas/${ids.daAna}`, '/api/interno/grupos', `/api/interno/empresas/${ids.daAna}/rotinas`, '/api/interno/usuarios', '/api/interno/vinculos', '/api/interno/auditoria', '/api/interno/indicadores'])
      expect((await g.get(url)).status, url).toBe(200);
    // A própria conta não é cadastro de ninguém: marcar avisos como lidos continua
    expect((await g.post('/api/notificacoes/ler-todas')).status).toBe(200);
  });

  it('o aviso consolidado do escritório chega à Gestora e ao Supervisor, e não ao Administrador (D607)', async () => {
    expect((await usuariosInternosComCapacidade('aviso.escritorio')).sort()).toEqual([ids.gestora, ids.supervisor].sort());
  });

  it('Supervisor: trabalha nas rotinas de qualquer carteira', async () => {
    const s = quem.SUPERVISOR;
    for (const rotina of [ids.rotinaAna, ids.rotinaBruno]) {
      const r = await s.get(`/api/interno/rotinas/${rotina}`);
      expect(r.status).toBe(200);
      expect(r.body.podeOperar).toBe(true);
      // Título próprio: o mesmo documento não é pedido duas vezes no mês (D564), e a varredura já pediu o padrão
      expect((await s.post(`/api/interno/rotinas/${rotina}/solicitacoes`, { tipoDocumentoId: ids.tipoDoc, titulo: 'Pedido do Supervisor' })).status).toBe(201);
      expect((await s.post(`/api/interno/rotinas/${rotina}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos fora do portal' })).status).toBe(200);
      const publicar = await s.upload(`/api/interno/rotinas/${rotina}/entregas`, { nome: 'recibo.pdf', conteudo: PDF }, { tipo: 'RECIBO', titulo: 'Recibo' });
      expect(publicar.status, JSON.stringify(publicar.body)).toBe(201);
    }
    // O Fiscal segue preso à própria carteira
    expect((await quem.FISCAL.get(`/api/interno/rotinas/${ids.rotinaBruno}`)).status).toBe(404);
  });

  it('Supervisor: "Minhas atividades" junta todas as carteiras; a do Fiscal continua só a dele, mesmo pedindo todas', async () => {
    const total = (b: { empresas: number }) => b.empresas;
    expect(total((await quem.SUPERVISOR.get('/api/interno/minha-carteira?todas=true')).body)).toBe(2);
    expect(total((await quem.FISCAL.get('/api/interno/minha-carteira?todas=true')).body)).toBe(1);
    expect((await quem.GESTOR.get('/api/interno/minha-carteira?todas=true')).status).toBe(403);
  });

  it('Supervisor: configura as rotinas das empresas, mas não cadastra empresa nem grupo', async () => {
    const s = quem.SUPERVISOR;
    expect((await s.patch(`/api/interno/rotinas-empresa/${ids.rotinaBrunoEmpresa}`, { diaPrazoInterno: 12 })).status).toBe(200);
    expect((await prisma.rotinaEmpresa.findUniqueOrThrow({ where: { id: ids.rotinaBrunoEmpresa } })).diaPrazoInterno).toBe(12);
    expect((await s.post(`/api/interno/rotinas-empresa/${ids.rotinaBrunoEmpresa}/documentos`, { tipoDocumentoId: ids.tipoDoc, obrigatorio: false })).status).toBe(201);
    const outroTipo = await prisma.tipoRotina.findFirstOrThrow({ where: { ativo: true, id: { not: ids.das } } });
    expect((await s.post(`/api/interno/empresas/${ids.daAna}/rotinas`, { tipoRotinaId: outroTipo.id })).status).toBe(201);
    for (const [nome, r] of [
      ['cadastrar empresa', await s.post('/api/interno/empresas', { razaoSocial: 'Nova', cnpj: cnpjTeste(), regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís' })],
      ['editar empresa', await s.patch(`/api/interno/empresas/${ids.daAna}`, { municipio: 'Imperatriz' })],
      ['criar grupo', await s.post('/api/interno/grupos', { nome: 'Grupo do Supervisor' })],
      ['catálogo de rotinas', await s.patch(`/api/interno/tipos-rotina/${ids.das}`, { nome: 'Outro nome' })],
      ['configurações', await s.put('/api/interno/configuracoes/alertas.semMovimento.meses', { valor: 2 })],
    ] as const)
      expect(r.status, nome).toBe(403);
  });

  it('Supervisor: adiciona usuários só do perfil Fiscal e não muda perfil de ninguém, nem o próprio', async () => {
    const s = quem.SUPERVISOR;
    for (const perfilInterno of ['ADMIN', 'SUPERVISOR', 'GESTOR']) {
      const r = await s.post('/api/interno/usuarios', { nome: 'Pessoa Nova', email: `${perfilInterno.toLowerCase()}.novo@gcf.test`, perfilInterno });
      expect(r.status, perfilInterno).toBe(403);
      expect(r.body.erro).toContain('perfil Fiscal');
    }
    expect(await prisma.usuario.count({ where: { nome: 'Pessoa Nova' } })).toBe(0);
    const novo = await s.post('/api/interno/usuarios', { nome: 'Fiscal Novo', email: 'fiscal.novo@gcf.test', perfilInterno: 'FISCAL' });
    expect(novo.status, JSON.stringify(novo.body)).toBe(201);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { email: 'fiscal.novo@gcf.test' } })).perfilInterno).toBe('FISCAL');

    expect((await s.patch(`/api/interno/usuarios/${ids.supervisor}`, { perfilInterno: 'ADMIN' })).status).toBe(403);
    expect((await s.patch(`/api/interno/usuarios/${ids.ana}`, { perfilInterno: 'SUPERVISOR' })).status).toBe(403);
    expect((await s.post(`/api/interno/usuarios/${ids.ana}/senha-temporaria`, { modo: 'DIGITAR', senha: SENHA_PADRAO })).status).toBe(403);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: ids.supervisor } })).perfilInterno).toBe('SUPERVISOR');
    // O Administrador cria um Supervisor
    expect((await quem.ADMIN.post('/api/interno/usuarios', { nome: 'Outro Supervisor', email: 'outro.supervisor@gcf.test', perfilInterno: 'SUPERVISOR' })).status).toBe(201);
  });

  it('Supervisor: vê a Gestão do escritório, mas não importa nem conclui lote de documentos (D533)', async () => {
    const s = quem.SUPERVISOR;
    for (const url of ['/api/interno/visao-geral', '/api/interno/visao-geral/reconciliacao', '/api/interno/visao-geral/documentos-por-tributacao', '/api/interno/vencimentos?escopo=escritorio'])
      expect((await s.get(url)).status, url).toBe(200);
    const lote = await quem.ADMIN.post('/api/interno/lotes', { nome: 'Lote do Administrador' });
    expect(lote.status).toBe(201);
    expect((await s.post(`/api/interno/lotes/${lote.body.id}/concluir`)).status).toBe(403);
  });

  it('Fiscal: não mexe em cadastros nem configurações', async () => {
    const f = quem.FISCAL;
    for (const [nome, r] of [
      ['empresa', await f.patch(`/api/interno/empresas/${ids.daAna}`, { municipio: 'Imperatriz' })],
      ['grupo', await f.post('/api/interno/grupos', { nome: 'Grupo da Ana' })],
      ['rotina da empresa', await f.patch(`/api/interno/rotinas-empresa/${ids.rotinaAnaEmpresa}`, { diaPrazoInterno: 8 })],
      ['documento exigido', await f.post(`/api/interno/rotinas-empresa/${ids.rotinaAnaEmpresa}/documentos`, { tipoDocumentoId: ids.tipoDoc, obrigatorio: false })],
      ['catálogo de rotinas', await f.post('/api/interno/tipos-rotina', { nome: 'Nova rotina' })],
      ['tipo de documento', await f.post('/api/interno/tipos-documento', { nome: 'Novo tipo' })],
      ['usuário', await f.post('/api/interno/usuarios', { nome: 'Fiscal Amiga', email: 'amiga@gcf.test', perfilInterno: 'FISCAL' })],
      ['lista de usuários', await f.get('/api/interno/usuarios')],
      ['competência', await f.post('/api/interno/competencias/abrir', { competencia: '2026-12' })],
    ] as const)
      expect(r.status, nome).toBe(403);
  });
});
