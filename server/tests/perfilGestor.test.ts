import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { CAPACIDADES_INTERNAS, CAPACIDADES_POR_PERFIL_INTERNO, PERFIS_QUE_OPERAM } from '../src/modules/acesso/capacidades';
import { ClienteHttp, PDF, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D319 a D324 e D601 — o Gestor acompanha a equipe e o escritório, só para consulta; quem opera é o Fiscal (na própria
 * carteira), o Supervisor e o Administrador (em todas). O que ele não pode responde 403, e nada do que tentou fica gravado.
 * A varredura de todas as rotas, perfil por perfil, está em permissoesPerfis.test.ts.
 */

/** O que saiu do Gestor: operação do dia a dia e configuração do sistema (D319, D320) e os cadastros (D601). */
const SAIU_DO_GESTOR = [
  'rotina.alterarStatus',
  'rotina.reabrir',
  'rotina.observar',
  'documento.analisar',
  'documento.solicitar',
  'entrega.publicar',
  'entrega.cancelar',
  'divergencia.resolver',
  'conferencia.operar',
  'lote.importar',
  'pagamento.conferir',
  'demanda.importar',
  'rotina.configurar',
  'competencia.abrir',
  'empresa.gerenciar',
  'empresa.importar',
  'empresa.configurarRotinas',
  'grupo.gerenciar',
  'carteira.redistribuir',
  'vinculo.revogar',
  'usuario.redefinirSenha',
];
/** Do que saiu, o que o Fiscal faz na própria carteira. O resto é do Administrador (D320, D601) ou do Supervisor (D602). */
const DO_FISCAL = SAIU_DO_GESTOR.slice(0, SAIU_DO_GESTOR.indexOf('demanda.importar'));

type Metodo = 'get' | 'post' | 'patch' | 'put' | 'delete';
interface RotaInterna {
  metodo: Metodo;
  caminho: string;
  capacidades: string[];
}

/** Todas as rotas da API interna com a capacidade que cada uma exige, lidas do código: rota nova entra sozinha na conferência. */
function rotasInternas(): RotaInterna[] {
  const raiz = join(__dirname, '../src/modules');
  const rotas: RotaInterna[] = [];
  for (const pasta of readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const arquivo of readdirSync(join(raiz, pasta.name)).filter((a) => a.endsWith('.rotas.ts'))) {
      const codigo = readFileSync(join(raiz, pasta.name, arquivo), 'utf8');
      for (const m of codigo.matchAll(/\.(get|post|patch|put|delete)\(\s*['`]([^'`]+)['`],\s*requireCap\(([^)]+)\)/g)) {
        rotas.push({
          metodo: m[1] as Metodo,
          // `${caminho}` do pagamento → uma das ações; ":id" → um id que não existe
          caminho: `/api/interno${m[2].replace(/\$\{caminho\}/, 'conferir').replace(/:\w+/g, 'inexistente')}`,
          capacidades: [...m[3].matchAll(/'([^']+)'/g)].map((x) => x[1]),
        });
      }
    }
  }
  return rotas;
}

const chamar = (quem: ClienteHttp, r: RotaInterna) => (r.metodo === 'get' ? quem.get(r.caminho) : r.metodo === 'delete' ? quem.delete(r.caminho) : quem[r.metodo](r.caminho, {}));

describe('D319 e D601 — o Gestor acompanha, não opera nem cadastra', () => {
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    ids.admin = (await criarUsuario({ email: 'admin@gcf.test', nome: 'Administrador', tipo: 'INTERNO', perfilInterno: 'ADMIN' })).id;
    ids.gestor = (await criarUsuario({ email: 'gestor@gcf.test', nome: 'Gestora', tipo: 'INTERNO', perfilInterno: 'GESTOR' })).id;
    ids.ana = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.bruno = (await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    const alfa = await criarEmpresa({ razaoSocial: 'Alfa da Ana', responsavelFiscalId: ids.ana });
    const solta = await criarEmpresa({ razaoSocial: 'Sem Ninguém' });
    Object.assign(ids, { alfa: alfa.id, solta: solta.id });

    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');

    // O Administrador faz o que antes também era do Gestor: atribuição em lote e abertura da competência
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    ids.das = das.id;
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [alfa.id, solta.id] })).status).toBe(200);
    expect((await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' })).status).toBe(200);
    const rotina = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } });
    ids.rotina = rotina.id;
    ids.rotinaSolta = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: solta.id } })).id;
    ids.rotinaEmpresa = rotina.rotinaEmpresaId;
    ids.tipoDoc = (await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } })).id;
    ids.divergencia = (
      await prisma.divergencia.create({ data: { rotinaCompetenciaId: rotina.id, empresaId: alfa.id, competenciaId: rotina.competenciaId, tipo: 'ENTREGA_ATRASADA', gravidade: 'CRITICA', mensagem: 'Teste' } })
    ).id;
    ids.itemSemEmpresa = (await prisma.itemConferencia.create({ data: { origem: 'DEMANDA', motivo: 'EMPRESA_NAO_ENCONTRADA', titulo: 'Linha sem empresa', mensagem: 'Empresa não cadastrada' } })).id;
  });

  it('a lista de permissões do Gestor é só de consulta', () => {
    const doGestor = CAPACIDADES_POR_PERFIL_INTERNO.GESTOR;
    expect([...doGestor].sort()).toEqual(
      [
        'arquivo.baixar',
        'auditoria.visualizar',
        'aviso.escritorio',
        'calendario.visualizar',
        'carteira.visualizarTudo',
        'empresa.visualizar',
        'indicadores.visualizar',
        'interno.acessar',
        'painel.visualizar',
        'usuario.visualizar',
        'vinculo.visualizar',
      ].sort(),
    );
    for (const c of SAIU_DO_GESTOR) expect(doGestor, c).not.toContain(c);
    // Nenhuma função ficou sem dono: o Administrador tem todas, e o Fiscal manteve as dele
    expect([...CAPACIDADES_POR_PERFIL_INTERNO.ADMIN].sort()).toEqual([...CAPACIDADES_INTERNAS].sort());
    for (const c of DO_FISCAL) expect(CAPACIDADES_POR_PERFIL_INTERNO.FISCAL, c).toContain(c);
    expect([...PERFIS_QUE_OPERAM].sort()).toEqual(['ADMIN', 'FISCAL', 'SUPERVISOR']);
  });

  it('varredura: toda rota operacional responde 403 ao Gestor; Administrador e Fiscal continuam entrando', async () => {
    const todas = rotasInternas();
    const operacionais = todas.filter((r) => r.capacidades.every((c) => SAIU_DO_GESTOR.includes(c)));
    // As telas que saíram estão todas na varredura
    const caminhos = operacionais.map((r) => `${r.metodo} ${r.caminho}`);
    for (const c of [
      'get /api/interno/conferencia',
      'get /api/interno/guias-importadas',
      'post /api/interno/guias-importadas/conferir',
      'get /api/interno/documentos/fila',
      'get /api/interno/documentos/por-tributacao',
      'get /api/interno/divergencias',
      'post /api/interno/lotes',
      'post /api/interno/demandas/importacao/confirmar',
      'post /api/interno/movimento/importacao/confirmar',
      'post /api/interno/competencias/abrir',
      'post /api/interno/tipos-rotina',
      'post /api/interno/tipos-documento',
      'get /api/interno/minha-carteira',
      'post /api/interno/rotinas/inexistente/entregas',
      'post /api/interno/rotinas/inexistente/solicitacoes',
      'post /api/interno/entregas/inexistente/pagamento/conferir',
    ])
      expect(caminhos, c).toContain(c);

    for (const r of operacionais) {
      const nome = `${r.metodo.toUpperCase()} ${r.caminho}`;
      expect((await chamar(gestor, r)).status, `Gestor: ${nome}`).toBe(403);
      // Sem dados válidos a resposta é 400, 404 ou 422, mas nunca "sem permissão"
      expect([401, 403], `Administrador: ${nome}`).not.toContain((await chamar(admin, r)).status);
      const fiscalEntra = r.capacidades.some((c) => DO_FISCAL.includes(c));
      const doFiscal = (await chamar(ana, r)).status;
      if (fiscalEntra) expect([401, 403], `Fiscal: ${nome}`).not.toContain(doFiscal);
      else expect(doFiscal, `Fiscal: ${nome}`).toBe(403);
    }

    // E o que ficou com ele continua aberto
    for (const r of todas.filter((x) => x.capacidades.some((c) => (CAPACIDADES_POR_PERFIL_INTERNO.GESTOR as readonly string[]).includes(c))))
      expect([401, 403], `Gestor: ${r.metodo.toUpperCase()} ${r.caminho}`).not.toContain((await chamar(gestor, r)).status);
  });

  it('com dados reais: o Gestor leva 403 em cada ação e nada muda; o Fiscal da carteira e o Administrador conseguem', async () => {
    const entrega = await ana.upload(`/api/interno/rotinas/${ids.rotina}/entregas`, { nome: 'recibo.pdf', conteudo: PDF }, { tipo: 'RECIBO', titulo: 'Recibo', prontaParaEnvio: 'true' });
    // A rotina recém-aberta pode pedir a etapa antes: o Fiscal começa a apuração e publica
    if (entrega.status !== 201) {
      expect((await ana.post(`/api/interno/rotinas/${ids.rotina}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos fora do portal' })).status).toBe(200);
      expect((await ana.upload(`/api/interno/rotinas/${ids.rotina}/entregas`, { nome: 'recibo.pdf', conteudo: PDF }, { tipo: 'RECIBO', titulo: 'Recibo', prontaParaEnvio: 'true' })).status).toBe(201);
    }
    ids.entrega = (await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.rotina } })).id;
    ids.arquivo = (await prisma.arquivo.findFirstOrThrow({ where: { entregaId: ids.entrega } })).id;

    const retrato = async () =>
      JSON.stringify([
        await prisma.rotinaCompetencia.findMany({ orderBy: { id: 'asc' } }),
        await prisma.entrega.findMany({ orderBy: { id: 'asc' } }),
        await prisma.divergencia.findMany({ orderBy: { id: 'asc' } }),
        await prisma.itemConferencia.findMany({ orderBy: { id: 'asc' } }),
        await prisma.solicitacaoDocumento.count(),
      ]);
    const antes = await retrato();
    const acoes: [string, () => Promise<{ status: number }>][] = [
      ['mudar a etapa', () => gestor.post(`/api/interno/rotinas/${ids.rotina}/status`, { para: 'PROGRAMADO', justificativa: 'Tentativa do gestor' })],
      ['editar datas e recado', () => gestor.patch(`/api/interno/rotinas/${ids.rotina}`, { observacoesCliente: 'Recado' })],
      ['sem movimento', () => gestor.post(`/api/interno/rotinas/${ids.rotina}/movimento`, { semMovimento: true, motivo: 'Tentativa do gestor' })],
      ['publicar', () => gestor.upload(`/api/interno/rotinas/${ids.rotina}/entregas`, { nome: 'g.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS' })],
      ['disponibilizar', () => gestor.post(`/api/interno/entregas/${ids.entrega}/disponibilizar`)],
      ['disponibilizar em lote', () => gestor.post('/api/interno/entregas/disponibilizar', { entregaIds: [ids.entrega] })],
      ['cancelar entrega', () => gestor.post(`/api/interno/entregas/${ids.entrega}/cancelar`, { motivo: 'Tentativa do gestor' })],
      ['pedir documento', () => gestor.post(`/api/interno/rotinas/${ids.rotina}/solicitacoes`, { tipoDocumentoId: ids.tipoDoc })],
      ['resolver divergência', () => gestor.post(`/api/interno/divergencias/${ids.divergencia}/resolver`, { conclusao: 'Tentativa do gestor de resolver' })],
      ['descartar item sem empresa (D254)', () => gestor.post(`/api/interno/conferencia/${ids.itemSemEmpresa}/descartar`, { motivo: 'Tentativa do gestor' })],
    ];
    for (const [nome, acao] of acoes) expect((await acao()).status, nome).toBe(403);
    expect(await retrato()).toBe(antes);

    // Quem opera: o Fiscal na carteira dele e o Administrador em qualquer uma, inclusive nas que não têm responsável
    expect((await ana.post(`/api/interno/rotinas/${ids.rotina}/solicitacoes`, { tipoDocumentoId: ids.tipoDoc })).status).toBe(201);
    // (o sistema fecha sozinho a divergência que deixou de valer quando a rotina anda: aqui ela precisa estar aberta)
    await prisma.divergencia.update({ where: { id: ids.divergencia }, data: { status: 'ABERTA', resolvidaEm: null, resolucao: null } });
    expect((await ana.post(`/api/interno/divergencias/${ids.divergencia}/resolver`, { conclusao: 'Conferido com o documento do cliente' })).status).toBe(200);
    // Pedir documento deixa a rotina esperando o cliente: para disponibilizar, ela volta à apuração
    expect((await ana.post(`/api/interno/rotinas/${ids.rotina}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos fora do portal' })).status).toBe(200);
    expect((await ana.post(`/api/interno/entregas/${ids.entrega}/disponibilizar`)).status).toBe(200);
    expect((await ana.get(`/api/interno/rotinas/${ids.rotinaSolta}`)).status).toBe(404);
    expect((await admin.patch(`/api/interno/rotinas/${ids.rotinaSolta}`, { observacoesInternas: 'Sem responsável: o Administrador cuida' })).status).toBe(200);
    expect((await admin.post(`/api/interno/conferencia/${ids.itemSemEmpresa}/descartar`, { motivo: 'Empresa encerrada, fora da carteira' })).status).toBe(200);
  });

  it('o Gestor consulta o escritório todo, e a rotina vem só para leitura', async () => {
    for (const url of [
      '/api/interno/visao-geral',
      '/api/interno/visao-geral/reconciliacao',
      '/api/interno/vencimentos?escopo=escritorio',
      '/api/interno/painel',
      '/api/interno/calendario?de=2026-11-01&ate=2026-12-31',
      '/api/interno/empresas',
      `/api/interno/empresas/${ids.alfa}`,
      `/api/interno/empresas/${ids.alfa}/arquivos`,
      '/api/interno/empresas/responsaveis',
      '/api/interno/grupos',
      '/api/interno/indicadores',
      '/api/interno/usuarios',
      '/api/interno/vinculos',
      '/api/interno/auditoria',
      '/api/interno/tipos-rotina',
      '/api/interno/tipos-documento',
      '/api/interno/competencias',
      `/api/interno/arquivos/${ids.arquivo}`,
      '/api/notificacoes',
    ])
      expect((await gestor.get(url)).status, url).toBe(200);

    const doGestor = (await gestor.get(`/api/interno/rotinas/${ids.rotina}`)).body;
    expect(doGestor).toMatchObject({ podeOperar: false, transicoes: [] });
    const doAdmin = (await admin.get(`/api/interno/rotinas/${ids.rotina}`)).body;
    expect(doAdmin.podeOperar).toBe(true);
    expect((await ana.get(`/api/interno/rotinas/${ids.rotina}`)).body.podeOperar).toBe(true);
    // D501 e D502 — vê a linha do tempo da apuração, sem marcar nem desfazer
    expect(doGestor.apuracao).toMatchObject({ podeMarcar: false, podeDesfazer: false });
    expect(doAdmin.apuracao.podeMarcar).toBe(true);
    // Fora isso, o que ele vê é o mesmo que o Administrador vê
    const semAcoes = ({ podeOperar: _p, transicoes: _t, apuracao, ...resto }: Record<string, unknown>) => {
      const { podeMarcar: _m, podeDesfazer: _d, ...linhaDoTempo } = apuracao as Record<string, unknown>;
      return { ...resto, linhaDoTempo };
    };
    expect(semAcoes(doGestor)).toEqual(semAcoes(doAdmin));
  });

  it('D322 — a Gestão traz a quantidade para conferir sem a lista, também por responsável', async () => {
    const rotina = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.rotina } });
    await prisma.entrega.create({
      data: { rotinaCompetenciaId: ids.rotina, empresaId: ids.alfa, competenciaId: rotina.competenciaId, tipo: 'GUIA', titulo: 'DAS importado', aguardandoConferencia: true, controlePagamento: false },
    });
    const cartoes = async (quem: ClienteHttp, q = '') => (await quem.get(`/api/interno/visao-geral${q}`)).body.operacao.cartoes;
    expect((await cartoes(gestor)).guiasParaConferir).toBe(1);
    expect((await cartoes(gestor, `?responsavelId=${ids.ana}`)).guiasParaConferir).toBe(1);
    expect((await cartoes(gestor, `?responsavelId=${ids.bruno}`)).guiasParaConferir).toBe(0);
    // O mesmo número da tela de quem confere
    for (const quem of [admin, ana]) expect((await cartoes(quem)).guiasParaConferir).toBe((await quem.get('/api/interno/guias-importadas/contagem')).body.total);
  });

  it('D601 — o Administrador cadastra empresa e distribui as carteiras; o Gestor consulta, inclusive as rotinas da empresa', async () => {
    const nova = await admin.post('/api/interno/empresas', { razaoSocial: 'Nova do Administrador', cnpj: cnpjTeste(), regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', responsavelFiscalId: ids.ana });
    expect(nova.status, JSON.stringify(nova.body)).toBe(201);
    expect((await gestor.post('/api/interno/carteira/redistribuir', { empresaIds: [nova.body.id], responsavelId: ids.bruno })).status).toBe(403);
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: nova.body.id } })).responsavelFiscalId).toBe(ids.ana);
    expect((await admin.post('/api/interno/carteira/redistribuir', { empresaIds: [nova.body.id], responsavelId: ids.bruno })).status).toBe(200);
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: nova.body.id } })).responsavelFiscalId).toBe(ids.bruno);
    expect((await gestor.patch(`/api/interno/rotinas/${ids.rotinaSolta}/responsavel`, { responsavelId: ids.bruno })).status).toBe(403);
    expect((await admin.patch(`/api/interno/rotinas/${ids.rotinaSolta}/responsavel`, { responsavelId: ids.bruno })).status).toBe(200);
    // D353 e D602 — criar, remover ou alterar as rotinas (e os documentos exigidos) de uma empresa é do Administrador e do Supervisor
    const antes = await prisma.rotinaEmpresa.findUniqueOrThrow({ where: { id: ids.rotinaEmpresa } });
    expect((await gestor.patch(`/api/interno/rotinas-empresa/${ids.rotinaEmpresa}`, { diaPrazoInterno: 12 })).status).toBe(403);
    expect((await gestor.patch(`/api/interno/rotinas-empresa/${ids.rotinaEmpresa}`, { ativa: false })).status).toBe(403);
    expect((await gestor.post(`/api/interno/rotinas-empresa/${ids.rotinaEmpresa}/documentos`, { tipoDocumentoId: ids.tipoDoc, obrigatorio: false })).status).toBe(403);
    expect((await gestor.post(`/api/interno/empresas/${nova.body.id}/rotinas`, { tipoRotinaId: ids.das })).status).toBe(403);
    expect(await prisma.rotinaEmpresa.findUniqueOrThrow({ where: { id: ids.rotinaEmpresa } })).toEqual(antes);
    expect(await prisma.rotinaEmpresa.count({ where: { empresaId: nova.body.id } })).toBe(0);
    // ...mas consulta as rotinas e os documentos exigidos
    expect((await gestor.get(`/api/interno/empresas/${ids.alfa}/rotinas`)).status).toBe(200);
    expect((await gestor.get(`/api/interno/rotinas-empresa/${ids.rotinaEmpresa}/documentos`)).status).toBe(200);
    // O Administrador faz
    expect((await admin.patch(`/api/interno/rotinas-empresa/${ids.rotinaEmpresa}`, { diaPrazoInterno: 12 })).status).toBe(200);
    expect((await admin.post(`/api/interno/rotinas-empresa/${ids.rotinaEmpresa}/documentos`, { tipoDocumentoId: ids.tipoDoc, obrigatorio: false })).status).toBe(201);
    expect((await admin.post(`/api/interno/empresas/${nova.body.id}/rotinas`, { tipoRotinaId: ids.das })).status).toBe(201);
    // O Fiscal continua sem cadastrar nem distribuir
    expect((await ana.patch(`/api/interno/rotinas-empresa/${ids.rotinaEmpresa}`, { diaPrazoInterno: 13 })).status).toBe(403);
    expect((await ana.post('/api/interno/carteira/redistribuir', { empresaIds: [ids.alfa], responsavelId: ids.ana })).status).toBe(403);
  });

  it('D324 — o Gestor não vira responsável por carteira: nem na ficha, no grupo, na rotina ou na planilha', async () => {
    const grupo = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Teste' } });
    const tentativas: [string, () => Promise<{ status: number; body: { erro?: string } }>][] = [
      // D601: quem distribui é o Administrador — é ele quem tenta pôr o Gestor como responsável
      ['ficha', () => admin.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.gestor })],
      ['redistribuir', () => admin.post('/api/interno/carteira/redistribuir', { empresaIds: [ids.alfa], responsavelId: ids.gestor })],
      ['grupo', () => admin.put(`/api/interno/grupos/${grupo.id}/responsavel`, { responsavelFiscalId: ids.gestor })],
      ['rotina', () => admin.patch(`/api/interno/rotinas/${ids.rotina}/responsavel`, { responsavelId: ids.gestor })],
      ['rotina da empresa', () => admin.patch(`/api/interno/rotinas-empresa/${ids.rotinaEmpresa}`, { responsavelId: ids.gestor })],
      ['atribuição em lote', () => admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: ids.das, empresaIds: [ids.alfa], responsavelId: ids.gestor })],
    ];
    for (const [nome, tentar] of tentativas) {
      const r = await tentar();
      expect(r.status, nome).toBe(400);
      expect(r.body.erro, nome).toContain('perfil Gestor');
    }
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: ids.alfa } })).responsavelFiscalId).toBe(ids.ana);
    // A lista para escolher o responsável já vem sem ele
    expect((await gestor.get('/api/interno/equipe')).body.map((u: { id: string }) => u.id).sort()).toEqual([ids.admin, ids.ana, ids.bruno].sort());

    // Planilha: a linha entra com um aviso, e o responsável fica como estava
    const alfa = await prisma.empresa.findUniqueOrThrow({ where: { id: ids.alfa } });
    const planilha = Buffer.from(`cnpj;razao_social;regime;uf;municipio;responsavel_email\r\n${alfa.cnpj};Alfa da Ana;Simples Nacional;MA;São Luís;gestor@gcf.test\r\n`, 'utf8');
    const previa = await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'empresas.csv', conteudo: planilha });
    expect(previa.status).toBe(200);
    expect(previa.body.linhas[0]).toMatchObject({ acao: 'ATUALIZAR', erros: [] });
    expect(previa.body.linhas[0].avisos.join(' ')).toContain('perfil Gestor');
    expect((await admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'empresas.csv', conteudo: planilha })).status).toBe(200);
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: ids.alfa } })).responsavelFiscalId).toBe(ids.ana);
  });

  it('D324 — empresa que já estava no nome de um gestor continua podendo ser editada até trocarem o responsável', async () => {
    const antiga = await criarEmpresa({ razaoSocial: 'Antiga do Gestor', responsavelFiscalId: ids.gestor });
    const editar = await admin.patch(`/api/interno/empresas/${antiga.id}`, { municipio: 'Imperatriz', responsavelFiscalId: ids.gestor });
    expect(editar.status, JSON.stringify(editar.body)).toBe(200);
    expect((await admin.patch(`/api/interno/empresas/${antiga.id}`, { responsavelFiscalId: ids.bruno })).status).toBe(200);
    expect((await admin.patch(`/api/interno/empresas/${antiga.id}`, { responsavelFiscalId: ids.gestor })).status).toBe(400);
  });
});
