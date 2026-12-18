import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Confirmação de leitura das notificações do cliente ("Li e estou ciente").
 * - o cliente confirma a PRÓPRIA notificação da empresa aberta (auditado, idempotente);
 * - notificação de outra pessoa, de outra empresa ou empresa sem vínculo → 404;
 * - a equipe vê, na rotina ligada ao aviso, quem leu e quando (Fiscal só a carteira dele).
 * Dados 100% sintéticos.
 */
describe('Confirmação de leitura das notificações do cliente', () => {
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let gestor: ClienteHttp;
  let clara: ClienteHttp;
  let davi: ClienteHttp;
  const ids: Record<string, string> = {};

  type Leitura = { id: string; titulo: string; usuario: { id: string; nome: string }; lidaEm: string | null; leituraConfirmadaEm: string | null; itensIds: string[] };
  const confirmar = (c: ClienteHttp, empresaId: string, notificacaoId: string) => c.post(`/api/cliente/empresas/${empresaId}/notificacoes/${notificacaoId}/confirmar-leitura`);

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });

    const alfa = await criarEmpresa({ razaoSocial: 'Alfa Leitura Teste Ltda', responsavelFiscalId: uAna.id });
    const beta = await criarEmpresa({ razaoSocial: 'Beta Leitura Teste Ltda', responsavelFiscalId: uAna.id });
    const gama = await criarEmpresa({ razaoSocial: 'Gama Sem Vinculo Teste Ltda', responsavelFiscalId: uAna.id });
    Object.assign(ids, { alfa: alfa.id, beta: beta.id, gama: gama.id });

    const uClara = await criarUsuario({ email: 'clara@cliente.test', nome: 'Clara Cliente' });
    await vincular(uClara.id, alfa, 'RESPONSAVEL');
    await vincular(uClara.id, beta, 'RESPONSAVEL');
    const uDavi = await criarUsuario({ email: 'davi@cliente.test', nome: 'Davi Cliente' });
    await vincular(uDavi.id, alfa, 'RESPONSAVEL');
    Object.assign(ids, { clara: uClara.id, davi: uDavi.id });

    const admin = await logar('admin@gcf.test');
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    for (const e of [alfa, beta]) expect((await admin.post(`/api/interno/empresas/${e.id}/rotinas`, { tipoRotinaId: das.id })).status).toBeLessThan(300);
    expect((await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' })).status).toBe(200);
    ids.rotinaAlfa = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    ids.rotinaBeta = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: beta.id } })).id;

    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
    gestor = await logar('gestor@gcf.test');
    clara = await logar('clara@cliente.test');
    davi = await logar('davi@cliente.test');

    // Pedido avulso da equipe (fluxo real): gera o aviso ligado à rotina e ao pedido
    const tipoDoc = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } });
    const sol = await ana.post(`/api/interno/rotinas/${ids.rotinaAlfa}/solicitacoes`, { tipoDocumentoId: tipoDoc.id, titulo: 'Extrato bancário de teste' });
    expect(sol.status, JSON.stringify(sol.body)).toBe(201);
    ids.sol = sol.body.id;
    const solBeta = await ana.post(`/api/interno/rotinas/${ids.rotinaBeta}/solicitacoes`, { tipoDocumentoId: tipoDoc.id, titulo: 'Extrato da Beta' });
    expect(solBeta.status).toBe(201);

    const aviso = (usuarioId: string, empresaId: string, trecho: string) =>
      prisma.notificacao.findFirstOrThrow({ where: { usuarioId, empresaId, titulo: { contains: trecho } } });
    ids.notClara = (await aviso(uClara.id, alfa.id, 'Extrato bancário de teste')).id;
    ids.notDavi = (await aviso(uDavi.id, alfa.id, 'Extrato bancário de teste')).id;
    ids.notClaraBeta = (await aviso(uClara.id, beta.id, 'Extrato da Beta')).id;
  });

  it('o aviso do pedido avulso fica ligado à rotina e ao pedido (sem mudar título, texto e link)', async () => {
    const n = await prisma.notificacao.findUniqueOrThrow({ where: { id: ids.notClara } });
    expect(JSON.parse(n.rotinaIds!)).toEqual([ids.rotinaAlfa]);
    expect(JSON.parse(n.itensIds!)).toEqual([ids.sol]);
    expect(n.link).toBe(`/empresas/${ids.alfa}/documentos?aba=pedidos&competencia=2026-11`); // D403: na competência do pedido
    expect(n.leituraConfirmadaEm).toBeNull();
    // O aviso da abertura da competência também fica ligado à rotina
    const abertura = await prisma.notificacao.findFirstOrThrow({ where: { usuarioId: ids.clara, empresaId: ids.alfa, tipo: 'DOCUMENTO_SOLICITADO', titulo: { contains: 'competência' } } });
    expect(JSON.parse(abertura.rotinaIds!)).toEqual([ids.rotinaAlfa]);
  });

  it('antes da confirmação, a equipe vê o aviso como ainda não lido', async () => {
    const r = await ana.get(`/api/interno/rotinas/${ids.rotinaAlfa}`);
    expect(r.status).toBe(200);
    const leituras: Leitura[] = r.body.leiturasCliente;
    const daClara = leituras.find((l) => l.id === ids.notClara)!;
    expect(daClara).toBeTruthy();
    expect(daClara.usuario.nome).toBe('Clara Cliente');
    expect(daClara.leituraConfirmadaEm).toBeNull();
    expect(daClara.itensIds).toEqual([ids.sol]);
    // Só avisos desta rotina (nada da Beta)
    expect(leituras.some((l) => l.id === ids.notClaraBeta)).toBe(false);
  });

  it('o cliente confirma a própria notificação: 200, marca como lida e grava a auditoria (idempotente)', async () => {
    const r = await confirmar(clara, ids.alfa, ids.notClara);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.id).toBe(ids.notClara);
    expect(r.body.lidaEm).toBeTruthy();
    expect(r.body.leituraConfirmadaEm).toBeTruthy();
    const n = await prisma.notificacao.findUniqueOrThrow({ where: { id: ids.notClara } });
    expect(n.lidaEm).not.toBeNull();
    expect(n.leituraConfirmadaEm).not.toBeNull();
    const auditoria = await prisma.auditLog.findMany({ where: { acao: 'notificacao.leitura_confirmada', entidadeId: ids.notClara } });
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0].usuarioId).toBe(ids.clara);
    expect(auditoria[0].empresaId).toBe(ids.alfa);

    const de_novo = await confirmar(clara, ids.alfa, ids.notClara);
    expect(de_novo.status).toBe(200);
    expect(de_novo.body.leituraConfirmadaEm).toBe(r.body.leituraConfirmadaEm);
    expect(await prisma.auditLog.count({ where: { acao: 'notificacao.leitura_confirmada', entidadeId: ids.notClara } })).toBe(1);
  });

  it('notificação de outra pessoa → 404, e nada muda', async () => {
    const r = await confirmar(clara, ids.alfa, ids.notDavi);
    expect(r.status).toBe(404);
    expect(JSON.stringify(r.body)).not.toContain('Davi');
    expect((await prisma.notificacao.findUniqueOrThrow({ where: { id: ids.notDavi } })).leituraConfirmadaEm).toBeNull();
  });

  it('notificação da própria pessoa, mas de outra empresa ou de empresa sem vínculo → 404', async () => {
    // Aviso da Beta confirmado "pela Alfa"
    expect((await confirmar(clara, ids.alfa, ids.notClaraBeta)).status).toBe(404);
    // Empresa sem vínculo
    expect((await confirmar(clara, ids.gama, ids.notClara)).status).toBe(404);
    expect((await confirmar(davi, ids.beta, ids.notClaraBeta)).status).toBe(404);
    // Inexistente
    expect((await confirmar(clara, ids.alfa, 'nao-existe')).status).toBe(404);
    expect((await prisma.notificacao.findUniqueOrThrow({ where: { id: ids.notClaraBeta } })).leituraConfirmadaEm).toBeNull();
    // Na empresa certa, vale
    expect((await confirmar(clara, ids.beta, ids.notClaraBeta)).status).toBe(200);
  });

  it('a equipe vê "lido pelo cliente" com nome e data; Fiscal de outra carteira recebe 404; Gestor vê', async () => {
    const confirmada = (await prisma.notificacao.findUniqueOrThrow({ where: { id: ids.notClara } })).leituraConfirmadaEm!.toISOString();
    for (const quem of [ana, gestor]) {
      const r = await quem.get(`/api/interno/rotinas/${ids.rotinaAlfa}`);
      expect(r.status).toBe(200);
      const leituras: Leitura[] = r.body.leiturasCliente;
      const daClara = leituras.find((l) => l.id === ids.notClara)!;
      expect(daClara.usuario).toEqual({ id: ids.clara, nome: 'Clara Cliente' });
      expect(daClara.leituraConfirmadaEm).toBe(confirmada);
      // O Davi ainda não confirmou
      expect(leituras.find((l) => l.id === ids.notDavi)!.leituraConfirmadaEm).toBeNull();
      // Só avisos de usuários de cliente
      expect(leituras.every((l) => [ids.clara, ids.davi].includes(l.usuario.id))).toBe(true);
    }
    expect((await bruno.get(`/api/interno/rotinas/${ids.rotinaAlfa}`)).status).toBe(404);
  });
});
