import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias, somarMeses } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { executarAlertasDiarios } from '../src/jobs/alertas';
import { DIAS_LEMBRETE_COMPROVANTE, DIAS_PRAZO_COMPROVANTE } from '../../shared/guias';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D356 — prazo do comprovante: até 5 dias corridos depois do vencimento da guia (constante única em shared/guias.ts).
 * O cliente vê "Envie o comprovante até DD/MM"; depois do prazo, a guia fica como "Comprovante atrasado" para o cliente,
 * o Fiscal (só a carteira dele) e a Gestora (só consulta). Perto do fim, um lembrete por empresa.
 */
describe('D356 — prazo do comprovante', () => {
  const agora = hoje();
  const chave = (meses: number) => {
    const c = somarMeses(agora.getUTCFullYear(), agora.getUTCMonth() + 1, meses);
    return `${c.ano}-${String(c.mes).padStart(2, '0')}`;
  };
  const [ANTERIOR, RECENTE] = [chave(-2), chave(-1)];
  const u: Record<string, ClienteHttp> = {};
  const ids: Record<string, string> = {};
  const rotinas: Record<string, string> = {};

  type Guia = { titulo: string; pagamento: { prazoComprovante: string | null; comprovanteAtrasado: boolean } };
  const guiasDoCliente = async (quem: ClienteHttp, empresaId: string, rotinaId: string) => {
    const r = await quem.get(`/api/cliente/empresas/${empresaId}/rotinas/${rotinaId}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return new Map((r.body.entregas as Guia[]).map((g) => [g.titulo, g.pagamento]));
  };
  const painel = async (quem: ClienteHttp, q: string) => {
    const r = await quem.get(`/api/interno/painel?porPagina=100&${q}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as { total: number; itens: { id: string; comprovantesAtrasados: number }[]; resumo: { comprovantesAtrasados: number } };
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    ids.ana = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.bruno = (await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: ids.ana });
    const beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: ids.bruno });
    Object.assign(ids, { alfa: alfa.id, beta: beta.id });
    for (const [nome, empresa, perfil] of [['renata', alfa, 'RESPONSAVEL'], ['fabio', alfa, 'FINANCEIRO'], ['adriana', alfa, 'ADMINISTRATIVO'], ['beto', beta, 'RESPONSAVEL']] as const) {
      ids[nome] = (await criarUsuario({ email: `${nome}@cliente.test`, nome })).id;
      await vincular(ids[nome], empresa, perfil);
      u[nome] = await logar(`${nome}@cliente.test`);
    }
    // A mesma pessoa em duas empresas: o lembrete nunca mistura as duas
    ids.duas = (await criarUsuario({ email: 'duas@cliente.test', nome: 'Duas' })).id;
    await vincular(ids.duas, alfa, 'RESPONSAVEL');
    await vincular(ids.duas, beta, 'RESPONSAVEL');
    for (const nome of ['admin', 'gestor', 'ana', 'bruno']) u[nome] = await logar(`${nome}@gcf.test`);

    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    expect((await u.admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [alfa.id, beta.id] })).status).toBe(200);
    for (const c of [ANTERIOR, RECENTE]) expect((await u.admin.post('/api/interno/competencias/abrir', { competencia: c })).status).toBe(200);
    await prisma.rotinaCompetencia.updateMany({ data: { status: 'DISPONIVEL' } });
    await prisma.alertaEnviado.deleteMany();

    const rotina = async (empresaId: string, competencia: string) => {
      const [ano, mes] = competencia.split('-').map(Number);
      return prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, competencia: { ano, mes } } });
    };
    const guia = async (r: { id: string; empresaId: string; competenciaId: string }, titulo: string, vencimento: number | null, extras: Record<string, unknown> = {}) => {
      await prisma.entrega.create({
        data: {
          rotinaCompetenciaId: r.id,
          empresaId: r.empresaId,
          competenciaId: r.competenciaId,
          tipo: 'GUIA',
          titulo,
          vencimento: vencimento === null ? null : somarDias(agora, vencimento),
          disponibilizadaEm: somarDias(agora, -20),
          controlePagamento: true,
          ...extras,
        },
      });
    };
    const [alfaAnt, alfaRec, betaAnt, betaRec] = [await rotina(alfa.id, ANTERIOR), await rotina(alfa.id, RECENTE), await rotina(beta.id, ANTERIOR), await rotina(beta.id, RECENTE)];
    Object.assign(rotinas, { alfaAnt: alfaAnt.id, alfaRec: alfaRec.id, betaAnt: betaAnt.id, betaRec: betaRec.id });
    // Alfa, competência anterior: duas atrasadas na MESMA rotina (contam uma rotina)
    await guia(alfaAnt, 'Atrasada', -(DIAS_PRAZO_COMPROVANTE + 1));
    await guia(alfaAnt, 'Informada sem comprovante', -10, { pagamentoStatus: 'INFORMADO', pagamentoData: somarDias(agora, -10) });
    // Alfa, competência recente: nenhuma atrasada
    await guia(alfaRec, 'No último dia', -DIAS_PRAZO_COMPROVANTE);
    await guia(alfaRec, 'Perto do fim', -(DIAS_PRAZO_COMPROVANTE - DIAS_LEMBRETE_COMPROVANTE));
    await guia(alfaRec, 'Ainda longe', -(DIAS_PRAZO_COMPROVANTE - DIAS_LEMBRETE_COMPROVANTE - 1));
    await guia(alfaRec, 'A vencer', 3);
    await guia(alfaRec, 'Sem vencimento', null);
    await guia(alfaRec, 'Com comprovante', -10, { pagamentoStatus: 'COMPROVANTE_ANEXADO' });
    await guia(alfaRec, 'Verificada', -10, { pagamentoStatus: 'CONFIRMADO' });
    await guia(alfaRec, 'Cancelada', -10, { canceladaEm: agora });
    await guia(alfaRec, 'Substituída', -10, { substituidaEm: agora });
    await guia(alfaRec, 'Não publicada', -10, { disponibilizadaEm: null });
    await guia(alfaRec, 'Sem controle', -10, { controlePagamento: false });
    await guia(alfaRec, 'Relatório', -10, { tipo: 'RELATORIO' });
    // Beta (do Bruno): uma atrasada na recente e uma perto do fim na anterior
    await guia(betaRec, 'Atrasada da Beta', -8);
    await guia(betaAnt, 'Perto do fim da Beta', -4);
  });

  it('o cliente vê até quando enviar o comprovante, e "Comprovante atrasado" só depois do prazo', async () => {
    const recente = await guiasDoCliente(u.renata, ids.alfa, rotinas.alfaRec);
    const prazo = (dias: number) => somarDias(agora, dias).toISOString();
    // O último dia ainda vale
    expect(recente.get('No último dia')).toMatchObject({ prazoComprovante: prazo(0), comprovanteAtrasado: false });
    expect(recente.get('A vencer')).toMatchObject({ prazoComprovante: prazo(3 + DIAS_PRAZO_COMPROVANTE), comprovanteAtrasado: false });
    for (const t of ['Sem vencimento', 'Com comprovante', 'Verificada', 'Substituída', 'Sem controle']) expect(recente.get(t), t).toMatchObject({ prazoComprovante: null, comprovanteAtrasado: false });
    const anterior = await guiasDoCliente(u.fabio, ids.alfa, rotinas.alfaAnt);
    expect(anterior.get('Atrasada')).toMatchObject({ prazoComprovante: prazo(-1), comprovanteAtrasado: true });
    expect(anterior.get('Informada sem comprovante')).toMatchObject({ prazoComprovante: prazo(DIAS_PRAZO_COMPROVANTE - 10), comprovanteAtrasado: true });
    // Outra empresa: 404, como sempre
    expect((await u.beto.get(`/api/cliente/empresas/${ids.alfa}/rotinas/${rotinas.alfaAnt}`)).status).toBe(404);
  });

  it('a equipe vê o prazo e o atraso na rotina; o Gestor também, só para consulta', async () => {
    for (const quem of [u.ana, u.gestor]) {
      const r = await quem.get(`/api/interno/rotinas/${rotinas.alfaAnt}`);
      expect(r.status).toBe(200);
      const guia = (r.body.entregas as { titulo: string; prazoComprovante: string; comprovanteAtrasado: boolean }[]).find((e) => e.titulo === 'Atrasada')!;
      expect(guia).toMatchObject({ prazoComprovante: somarDias(agora, -1).toISOString(), comprovanteAtrasado: true });
    }
  });

  it('Painel: filtro e contador de "Comprovante atrasado", em rotinas, com a carteira do Fiscal respeitada', async () => {
    const todas = await painel(u.gestor, 'competencia=todas&comprovanteAtrasado=true');
    expect(todas.itens.map((i) => i.id).sort()).toEqual([rotinas.alfaAnt, rotinas.betaRec].sort());
    expect(todas.itens.find((i) => i.id === rotinas.alfaAnt)!.comprovantesAtrasados).toBe(2);
    expect(todas.resumo.comprovantesAtrasados).toBe(2);
    expect((await painel(u.gestor, `competencia=${RECENTE}&comprovanteAtrasado=true`)).itens.map((i) => i.id)).toEqual([rotinas.betaRec]);
    expect((await painel(u.ana, 'competencia=todas&comprovanteAtrasado=true')).itens.map((i) => i.id)).toEqual([rotinas.alfaAnt]);
    expect((await painel(u.bruno, 'competencia=todas')).resumo.comprovantesAtrasados).toBe(1);
  });

  it('Minhas atividades e Gestão contam o mesmo que o Painel lista', async () => {
    const daAna = (await u.ana.get('/api/interno/minha-carteira')).body.comprovantesAtrasados;
    expect(daAna.total).toBe(1);
    expect(daAna.itens).toHaveLength(1);
    expect(daAna.itens[0]).toMatchObject({ id: rotinas.alfaAnt, empresa: { razaoSocial: 'Empresa Alfa' }, guias: ['Informada sem comprovante', 'Atrasada'], prazo: somarDias(agora, DIAS_PRAZO_COMPROVANTE - 10).toISOString() });
    for (const [q, esperado] of [['', 2], [`responsavelId=${ids.ana}`, 1], [`responsavelId=${ids.bruno}`, 1]] as const) {
      const { operacao } = (await u.gestor.get(`/api/interno/visao-geral?${q}`)).body;
      expect(operacao.cartoes.comprovantesAtrasados, q).toBe(esperado);
      expect(operacao.comprovantesAtrasados, q).toHaveLength(esperado);
      expect((await painel(u.gestor, `competencia=todas&comprovanteAtrasado=true&${q}`)).total, q).toBe(esperado);
    }
  });

  it('lembrete diário perto do fim do prazo: só para quem informa o pagamento, um por empresa, uma vez por guia', async () => {
    const resultado = await executarAlertasDiarios(agora);
    expect(resultado.comprovantes).toBe(3);
    const lembretes = (usuarioId: string) => prisma.notificacao.findMany({ where: { usuarioId, titulo: { contains: 'comprovante' } } });
    for (const nome of ['renata', 'fabio']) {
      const [aviso, ...outros] = await lembretes(ids[nome]);
      expect(outros, nome).toHaveLength(0);
      expect(aviso.empresaId).toBe(ids.alfa);
      expect(aviso.link).toBe(`/empresas/${ids.alfa}`);
      for (const t of ['No último dia', 'Perto do fim']) expect(aviso.mensagem).toContain(`${t} — Empresa Alfa`);
      for (const t of ['Ainda longe', 'Atrasada', 'Com comprovante', 'A vencer', 'Beta']) expect(aviso.mensagem, t).not.toContain(t);
    }
    // Quem não vê guias nem informa pagamento (Administrativo) não recebe
    expect(await lembretes(ids.adriana)).toHaveLength(0);
    // Uma guia só: a data vai no título (e o nome da empresa, como em todo aviso de uma empresa)
    const prazoDaBeta = somarDias(agora, DIAS_PRAZO_COMPROVANTE - 4);
    const diaMes = `${String(prazoDaBeta.getUTCDate()).padStart(2, '0')}/${String(prazoDaBeta.getUTCMonth() + 1).padStart(2, '0')}`;
    expect((await lembretes(ids.beto)).map((a) => a.titulo)).toEqual([`Envie o comprovante até ${diaMes} — Empresa Beta`]);
    // Em duas empresas: dois avisos, nunca misturados
    const daPessoa = await lembretes(ids.duas);
    expect(daPessoa.map((a) => a.empresaId).sort()).toEqual([ids.alfa, ids.beta].sort());
    for (const a of daPessoa) expect(a.mensagem).not.toContain(a.empresaId === ids.alfa ? 'Empresa Beta' : 'Empresa Alfa');
    // No dia seguinte não repete as mesmas guias
    const antes = await prisma.notificacao.count({ where: { titulo: { contains: 'comprovante' } } });
    expect((await executarAlertasDiarios(agora)).comprovantes).toBe(0);
    expect(await prisma.notificacao.count({ where: { titulo: { contains: 'comprovante' } } })).toBe(antes);
  });
});
