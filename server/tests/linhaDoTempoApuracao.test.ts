import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { conferirComRotina, resultadoDaConferencia } from '../src/modules/rotinas/apuracao.service';
import { lerDocumento } from '../src/modules/lotes/leituraDocumento';
import { ETAPAS_APURACAO, mostrarProgressoApuracao, progressoDaApuracao } from '../../shared/apuracao';
import { ETAPAS_POR_REGIME, etapasDoMes, motivoNaoSeAplica, type EtapaChecklist, type LinhaDoTempoDaEmpresa } from '../../shared/checklistEmpresa';
import { formatarCnpj, ocultarCnpj } from '../../shared/cnpj';
import { pdfDasSintetico, pdfDemo, pdfSemTexto } from '../../prisma/seed-util';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D544 — a linha do tempo única, da empresa no mês: um "Feito" por passo; os arquivos só com o CNPJ e o mês conferidos; desfazer, só o
 * último passo, com motivo, pelo Supervisor ou Administrador. As etapas de cada rotina (D500) andam junto, para os filtros do Painel.
 * Só da equipe: o cliente não recebe nada dela. PDFs sintéticos.
 */
const MES = '2026-11';
const url = (empresaId: string, etapa = '') => `/api/interno/checklist-empresas/${empresaId}${etapa && `/${etapa}`}`;
const marcar = (p: ClienteHttp, empresaId: string, etapa: EtapaChecklist, justificativa?: string) => p.put(url(empresaId, etapa), { competencia: MES, justificativa, ...(etapa === 'APURAR' && { apuradoEm: 'SITTAX' }) });
const desfazer = (p: ClienteHttp, empresaId: string, etapa: EtapaChecklist, motivo = 'Marcado por engano') => p.post(`${url(empresaId, etapa)}/desfazer`, { competencia: MES, motivo });
const linhaDe = async (p: ClienteHttp, empresaId: string): Promise<LinhaDoTempoDaEmpresa> => {
  const r = await p.get(`${url(empresaId)}?competencia=${MES}`);
  expect(r.status).toBe(200);
  return r.body;
};
const passo = (l: LinhaDoTempoDaEmpresa, etapa: EtapaChecklist) => l.etapas.find((e) => e.etapa === etapa)!;
const guiaDas = (cnpj: string, mes = 11) => pdfDasSintetico({ cnpj, razaoSocial: 'Empresa de Teste', ano: 2026, mes, vencimento: new Date('2026-12-21T00:00:00Z'), valorCentavos: 98765 + mes, numeroDocumento: '07.20.26314.5873691-2' });

describe('Linha do tempo única', () => {
  const ids: Record<string, string> = {};
  let alfa: { id: string; cnpj: string };
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let supervisora: ClienteHttp;
  let gestora: ClienteHttp;
  let admin: ClienteHttp;
  let cliente: ClienteHttp;

  const anexar = async (nome: string, conteudo: Buffer, extras: Record<string, string> = {}) =>
    expect((await ana.upload(`/api/interno/rotinas/${ids.rotina}/entregas`, { nome, conteudo }, { tipo: 'GUIA', titulo: nome, ...extras })).status).toBe(201);
  const cancelar = async (titulo: string) => {
    const e = await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.rotina, titulo, canceladaEm: null } });
    expect((await ana.post(`/api/interno/entregas/${e.id}/cancelar`, { motivo: 'Arquivo trocado' })).status).toBe(200);
  };
  const etapasDaRotina = async (id = ids.rotina) => (await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id } })).etapasApuracao;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    for (const [chave, nome, perfilInterno] of [['admin', 'Administrador', 'ADMIN'], ['gestora', 'Gestora', 'GESTOR'], ['supervisora', 'Sílvia Supervisora', 'SUPERVISOR'], ['ana', 'Ana Fiscal', 'FISCAL'], ['bruno', 'Bruno Fiscal', 'FISCAL']])
      ids[chave] = (await criarUsuario({ email: `${chave}@gcf.test`, nome, tipo: 'INTERNO', perfilInterno })).id;
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: ids.ana });
    const beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: ids.bruno });
    ids.beta = beta.id;
    const resp = await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' });
    await vincular(resp.id, alfa, 'RESPONSAVEL');
    [ana, bruno, supervisora, gestora, admin, cliente] = await Promise.all(['ana@gcf.test', 'bruno@gcf.test', 'supervisora@gcf.test', 'gestora@gcf.test', 'admin@gcf.test', 'resp@alfa.test'].map((e) => logar(e)));
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id, beta.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: MES });
    ids.rotina = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    ids.rotinaBeta = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: beta.id } })).id;
    await prisma.rotinaCompetencia.updateMany({ data: { status: 'EM_ANDAMENTO' } });
  });

  it('começa sem nada feito; "Feito" guarda quem e quando, marca a etapa da rotina e não muda a situação dela', async () => {
    expect(await linhaDe(ana, alfa.id)).toMatchObject({ feitas: 0, total: 8, finalizada: false, esperaCliente: false, arquivos: { ok: false, justificavel: false }, rotinas: [{ id: ids.rotina }] });
    expect((await marcar(ana, alfa.id, 'BAIXAR_NOTAS')).status).toBe(200);
    expect(passo(await linhaDe(ana, alfa.id), 'BAIXAR_NOTAS')).toMatchObject({ situacao: 'FEITA', feitoPor: 'Ana Fiscal', feitoEm: expect.any(String), justificativa: null });
    expect(await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.rotina } })).toMatchObject({ status: 'EM_ANDAMENTO', etapasApuracao: 1 });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'checklist.passo_marcado', entidadeId: alfa.id } });
    expect(log).toMatchObject({ usuarioId: ids.ana, empresaId: alfa.id });
    expect((await ana.put(url(alfa.id, 'INEXISTENTE'), { competencia: MES })).status).toBe(400);
  });

  it('marcar de novo, ou duas pessoas ao mesmo tempo, conclui uma vez só: vale quem marcou primeiro', async () => {
    expect((await marcar(supervisora, alfa.id, 'BAIXAR_NOTAS')).status).toBe(200);
    expect(passo(await linhaDe(ana, alfa.id), 'BAIXAR_NOTAS').feitoPor).toBe('Ana Fiscal');
    await Promise.all([marcar(ana, alfa.id, 'IMPORTAR_NOTAS'), marcar(supervisora, alfa.id, 'IMPORTAR_NOTAS')]);
    expect(await etapasDaRotina()).toBe(2);
    expect(await prisma.etapaApuracao.count({ where: { rotinaCompetenciaId: ids.rotina, etapa: 'IMPORTAR_NOTAS' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { acao: 'checklist.passo_marcado', entidadeId: alfa.id } })).toBe(2);
  });

  it('só marca quem trabalha na empresa: outra carteira 404 (também para ver), Gestora só vê (403)', async () => {
    expect((await bruno.get(`${url(alfa.id)}?competencia=${MES}`)).status).toBe(404);
    expect((await marcar(bruno, alfa.id, 'CONFERIR_NOTAS')).status).toBe(404);
    expect((await marcar(gestora, alfa.id, 'CONFERIR_NOTAS')).status).toBe(403);
    expect(await linhaDe(gestora, alfa.id)).toMatchObject({ feitas: 2, rotinas: [{ id: ids.rotina }] });
    for (const r of [await cliente.get(`${url(alfa.id)}?competencia=${MES}`), await marcar(cliente, alfa.id, 'CONFERIR_NOTAS'), await desfazer(cliente, alfa.id, 'IMPORTAR_NOTAS')]) expect(r.status).toBe(403);
    expect((await marcar(admin, ids.beta, 'BAIXAR_NOTAS')).status).toBe(200);
  });

  it('desfazer: o Fiscal não; o Supervisor e o Administrador, só o último passo e com motivo, que fica na auditoria', async () => {
    for (const p of [ana, gestora]) expect((await desfazer(p, alfa.id, 'IMPORTAR_NOTAS')).status).toBe(403);
    expect((await desfazer(supervisora, alfa.id, 'IMPORTAR_NOTAS', '   ')).status).toBe(400);
    const antigo = await desfazer(supervisora, alfa.id, 'BAIXAR_NOTAS');
    expect([antigo.status, antigo.body.codigo]).toEqual([409, 'NAO_E_O_ULTIMO']);
    expect(antigo.body.erro).toContain(passo(await linhaDe(ana, alfa.id), 'IMPORTAR_NOTAS').rotulo);
    expect((await desfazer(supervisora, alfa.id, 'IMPORTAR_NOTAS', 'Faltou uma nota de entrada')).status).toBe(200);
    expect((await linhaDe(ana, alfa.id)).feitas).toBe(1);
    expect(await etapasDaRotina()).toBe(1);
    expect(await prisma.etapaApuracao.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.rotina, etapa: 'IMPORTAR_NOTAS' } })).toMatchObject({ desfeitaPorId: ids.supervisora, motivoDesfazer: 'Faltou uma nota de entrada' });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'checklist.passo_desmarcado', entidadeId: alfa.id } });
    expect(log.usuarioId).toBe(ids.supervisora);
    expect(log.depois).toContain('Faltou uma nota de entrada');
    // O Administrador também; depois, não sobra nada para desfazer
    expect((await desfazer(admin, alfa.id, 'BAIXAR_NOTAS')).status).toBe(200);
    expect((await desfazer(admin, alfa.id, 'BAIXAR_NOTAS')).body.codigo).toBe('NADA_A_DESFAZER');
    for (const etapa of ['BAIXAR_NOTAS', 'IMPORTAR_NOTAS', 'CONFERIR_NOTAS', 'DIFAL', 'APURAR', 'TRANSMITIR_PGDAS'] as const) expect((await marcar(ana, alfa.id, etapa)).status, etapa).toBe(200);
    expect(await etapasDaRotina()).toBe(4);
  });

  it('passo dos arquivos: sem arquivo, ou com guia de outro mês, não conclui e diz o motivo; com a certa, conclui', async () => {
    const semArquivo = await marcar(ana, alfa.id, 'ENVIAR_ARQUIVOS');
    expect([semArquivo.status, semArquivo.body.codigo]).toEqual([422, 'ARQUIVOS_NAO_CONFEREM']);
    await anexar('guia-outubro.pdf', guiaDas(alfa.cnpj, 10));
    const errado = await marcar(ana, alfa.id, 'ENVIAR_ARQUIVOS');
    expect(errado.status).toBe(422);
    expect(errado.body.erro).toContain('é de 10/2026, e a rotina é de 11/2026');
    expect(await prisma.auditLog.count({ where: { acao: 'checklist.arquivos_nao_conferem', entidadeId: alfa.id } })).toBe(2);
    // Com a certa ao lado, a errada ainda impede
    await anexar('guia-novembro.pdf', guiaDas(alfa.cnpj));
    expect((await linhaDe(ana, alfa.id)).arquivos.rotinas[0].arquivos.map((a) => a.situacao)).toEqual(['NAO_CONFERE', 'CONFERE']);
    expect((await marcar(ana, alfa.id, 'ENVIAR_ARQUIVOS')).status).toBe(422);
    await cancelar('guia-outubro.pdf');
    expect((await marcar(ana, alfa.id, 'ENVIAR_ARQUIVOS')).status).toBe(200);
    expect(await etapasDaRotina()).toBe(5);
    const registro = await prisma.etapaApuracao.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.rotina, etapa: 'ARQUIVOS' } });
    expect(registro.conferencia).toContain('guia-novembro.pdf');
  });

  it('arquivo anexado depois da conferência aparece como não conferido, e o passo continua como estava', async () => {
    const ver = async () => {
      const l = await linhaDe(ana, alfa.id);
      return [passo(l, 'ENVIAR_ARQUIVOS').situacao, l.arquivos.ok];
    };
    await anexar('guia-setembro.pdf', guiaDas(alfa.cnpj, 9), { prontaParaEnvio: 'true' });
    expect(await ver()).toEqual(['FEITA', false]);
    await cancelar('guia-setembro.pdf');
    expect(await ver()).toEqual(['FEITA', true]);
  });

  it('"Finalizado": só com todos os passos feitos e os documentos publicados; desfazer um passo o tira', async () => {
    // Todos os passos feitos, mas faltam 3 dos 4 documentos
    expect(await linhaDe(ana, alfa.id)).toMatchObject({ feitas: 7, total: 8, finalizada: false, documentos: { anexados: 1, total: 4 } });
    for (const tipo of ['EXTRATO', 'RECIBO', 'DECLARACAO']) await anexar(`${tipo}.pdf`, pdfDemo(tipo, [`CNPJ: ${formatarCnpj(alfa.cnpj)}`, 'Competência: 11/2026']), { tipo });
    expect(await linhaDe(ana, alfa.id)).toMatchObject({ feitas: 8, finalizada: true });
    expect((await desfazer(supervisora, alfa.id, 'ENVIAR_ARQUIVOS', 'Conferir a guia outra vez')).status).toBe(200);
    expect(await linhaDe(ana, alfa.id)).toMatchObject({ feitas: 6, finalizada: false, documentos: { anexados: 4, total: 4 } });
    expect((await marcar(ana, alfa.id, 'ENVIAR_ARQUIVOS')).status).toBe(200);
    expect((await linhaDe(ana, alfa.id)).finalizada).toBe(true);
  });

  it('a marca de antes da conferência não vale: o passo volta a ficar por fazer e pode ser marcado de novo', async () => {
    const [ano, mes] = [2026, 11];
    const { id: competenciaId } = await prisma.competencia.findFirstOrThrow({ where: { ano, mes } });
    await prisma.checklistEmpresa.updateMany({ where: { empresaId: alfa.id, competenciaId, etapa: 'ENVIAR_ARQUIVOS' }, data: { conferencia: null } });
    await prisma.rotinaCompetencia.update({ where: { id: ids.rotina }, data: { etapasApuracao: 4 } });
    expect(passo(await linhaDe(ana, alfa.id), 'ENVIAR_ARQUIVOS').situacao).toBe('A_FAZER');
    expect((await marcar(ana, alfa.id, 'ENVIAR_ARQUIVOS')).status).toBe(200);
    expect(passo(await linhaDe(ana, alfa.id), 'ENVIAR_ARQUIVOS').situacao).toBe('FEITA');
    expect(await prisma.checklistEmpresa.count({ where: { empresaId: alfa.id, competenciaId, etapa: 'ENVIAR_ARQUIVOS' } })).toBe(1);
  });

  it('as rotas antigas, das etapas dentro da rotina, saíram: há um caminho só', async () => {
    expect((await supervisora.post(`/api/interno/rotinas/${ids.rotina}/apuracao/BAIXAR_NOTAS/feito`)).status).toBe(404);
    expect((await supervisora.post(`/api/interno/rotinas/${ids.rotina}/apuracao/desfazer`, { etapa: 'ARQUIVOS', motivo: 'Marcada por engano' })).status).toBe(404);
    expect((await ana.get(`/api/interno/rotinas/${ids.rotina}`)).body).not.toHaveProperty('apuracao');
  });

  it('o cliente não recebe nada da linha do tempo', async () => {
    const respostas = await Promise.all([cliente.get(`/api/cliente/empresas/${alfa.id}/rotinas/${ids.rotina}`), cliente.get(`/api/cliente/empresas/${alfa.id}/dashboard`)]);
    for (const r of respostas) {
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.body)).not.toMatch(/apuracao"|etapasApuracao|BAIXAR_NOTAS|DIFAL|justificativa/i);
    }
  });

  it('progresso e filtro por etapa no Painel; o número das opções é o da lista', async () => {
    const painel = async (filtro = '') => (await supervisora.get(`/api/interno/painel?competencia=todas${filtro}`)).body;
    const tudo = await painel();
    expect(Object.fromEntries(tudo.itens.map((l: { empresa: { razaoSocial: string }; etapasApuracao: number }) => [l.empresa.razaoSocial, l.etapasApuracao]))).toEqual({ 'Empresa Alfa': 5, 'Empresa Beta': 1 });
    for (const etapa of [...ETAPAS_APURACAO, 'CONCLUIDA', 'EM_CURSO'] as const) expect((await painel(`&etapaApuracao=${etapa}`)).total, etapa).toBe(tudo.resumo.porEtapaApuracao[etapa]);
    expect((await painel('&etapaApuracao=IMPORTAR_NOTAS')).itens.map((l: { id: string }) => l.id)).toEqual([ids.rotinaBeta]);
    expect((await painel('&etapaApuracao=CONCLUIDA')).itens.map((l: { id: string }) => l.id)).toEqual([ids.rotina]);
    expect((await supervisora.get('/api/interno/painel?etapaApuracao=QUALQUER')).status).toBe(400);
  });

  it('Minhas atividades: as apurações em andamento, com o progresso, e só da carteira', async () => {
    const doBruno = (await bruno.get('/api/interno/minha-carteira')).body.apuracoes;
    expect(doBruno).toMatchObject({ total: 1, itens: [{ id: ids.rotinaBeta, etapasApuracao: 1 }] });
    // A da Ana já tem as cinco
    expect((await ana.get('/api/interno/minha-carteira')).body.apuracoes.total).toBe(0);
    expect((await supervisora.get('/api/interno/minha-carteira?todas=true')).body.apuracoes.total).toBe(1);
  });

  it('rotina entregue antes da linha do tempo (nenhuma etapa marcada) não aparece como "0 de 5" nem no filtro', async () => {
    expect(mostrarProgressoApuracao({ status: 'RECEBIMENTO_CONFIRMADO', feitas: 0 })).toBe(false);
    expect(mostrarProgressoApuracao({ status: 'RECEBIMENTO_CONFIRMADO', feitas: 4 })).toBe(true);
    expect(mostrarProgressoApuracao({ status: 'PROGRAMADO', feitas: 0 })).toBe(true);
    await prisma.rotinaCompetencia.update({ where: { id: ids.rotinaBeta }, data: { status: 'RECEBIMENTO_CONFIRMADO', etapasApuracao: 0 } });
    expect((await supervisora.get('/api/interno/painel?competencia=todas&etapaApuracao=BAIXAR_NOTAS')).body.total).toBe(0);
  });
});

/** D555 — o ISS não tem "Verificar DIFAL", o Parcelamento só tem o envio dos arquivos, e o resto continua com tudo. */
describe('Etapas por tipo de rotina', () => {
  const NOV = { ano: 2026, mes: 11 };
  let supervisora: ClienteHttp;
  let ana: ClienteHttp;
  const empresas: Record<string, { id: string; cnpj: string }> = {};
  const rotina = (nome: string, codigo: string) => prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: empresas[nome].id, tipoRotina: { codigo } }, select: { id: true, etapasApuracao: true } });
  const painel = async (etapa: string) => (await supervisora.get(`/api/interno/painel?competencia=${MES}&etapaApuracao=${etapa}`)).body;
  const naEtapa = async (etapa: string) => ((await painel(etapa)).itens as { empresa: { razaoSocial: string }; rotina: { codigo: string } }[]).map((l) => `${l.empresa.razaoSocial}: ${l.rotina.codigo}`).sort();

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    const fiscal = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    await criarUsuario({ email: 'supervisora@gcf.test', nome: 'Sílvia', tipo: 'INTERNO', perfilInterno: 'SUPERVISOR' });
    await criarUsuario({ email: 'admin@gcf.test', nome: 'Admin', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const admin = await logar('admin@gcf.test');
    [ana, supervisora] = [await logar('ana@gcf.test'), await logar('supervisora@gcf.test')];
    for (const [nome, regime] of [['Prestadora', 'SIMPLES_NACIONAL'], ['Parcelada', 'LUCRO_REAL'], ['Completa', 'SIMPLES_NACIONAL']]) empresas[nome] = await criarEmpresa({ razaoSocial: nome, regime, responsavelFiscalId: fiscal.id });
    for (const [codigo, nomes] of [['ISS', ['Prestadora']], ['PARCELAMENTO', ['Parcelada', 'Completa']], ['SIMPLES_DAS', ['Completa']]] as const) {
      const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo } });
      await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: nomes.map((n) => empresas[n].id) });
    }
    await admin.post('/api/interno/competencias/abrir', { competencia: MES });
    await prisma.rotinaCompetencia.updateMany({ data: { status: 'EM_ANDAMENTO' } });
  });

  it('na linha do tempo: só ISS, sem o DIFAL; só parcelamento, um passo e o "Finalizado"; com o DAS, todos', async () => {
    const iss = await linhaDe(ana, empresas.Prestadora.id);
    expect(iss.etapas.filter((e) => e.situacao === 'NAO_SE_APLICA')).toMatchObject([{ etapa: 'DIFAL', motivo: 'Não se aplica: neste mês a empresa só tem ISS' }]);
    expect((await marcar(ana, empresas.Prestadora.id, 'DIFAL')).body).toMatchObject({ codigo: 'ETAPA_NAO_SE_APLICA' });

    const parcelada = await linhaDe(ana, empresas.Parcelada.id);
    expect(parcelada).toMatchObject({ feitas: 0, total: 2, etapas: [{ etapa: 'ENVIAR_ARQUIVOS', situacao: 'A_FAZER' }] });
    expect(parcelada.etapas).toHaveLength(1);
    const r = await marcar(ana, empresas.Parcelada.id, 'BAIXAR_NOTAS');
    expect(r.status).toBe(422);
    expect(r.body.erro).toBe('Não se aplica: neste mês a empresa só tem parcelamento.');

    const completa = await linhaDe(ana, empresas.Completa.id);
    expect(completa.etapas.every((e) => e.situacao === 'A_FAZER')).toBe(true);
    expect(completa.etapas.map((e) => e.etapa)).toEqual(ETAPAS_POR_REGIME.SIMPLES_NACIONAL.filter((e) => e !== 'SALDO_CBS_IBS'));
  });

  it('vale em todas as tributações, e outra rotina junto devolve a lista inteira', () => {
    for (const regime of ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL', 'MEI']) expect(etapasDoMes(regime, NOV, ['PARCELAMENTO', 'PARCELAMENTO']), regime).toEqual(['ENVIAR_ARQUIVOS']);
    for (const rotinas of [['ISS'], ['ISS', 'PARCELAMENTO']]) expect(motivoNaoSeAplica('DIFAL', 'SIMPLES_NACIONAL', NOV, rotinas)).toMatch(/só tem ISS/);
    for (const rotinas of [['SIMPLES_DAS'], ['SIMPLES_DAS', 'ISS'], ['SIMPLES_DAS', 'PARCELAMENTO']]) expect(motivoNaoSeAplica('DIFAL', 'SIMPLES_NACIONAL', NOV, rotinas), rotinas.join()).toBeNull();
    for (const regime of ['LUCRO_PRESUMIDO', 'LUCRO_REAL']) expect(motivoNaoSeAplica('DIFAL', regime, NOV, ['ISS', 'ICMS']), regime).toBeNull();
  });

  it('no Painel, cada rotina anda só pelas etapas dela, e o número das opções é o da lista', async () => {
    expect(await naEtapa('BAIXAR_NOTAS')).toEqual(['Completa: SIMPLES_DAS', 'Prestadora: ISS']);
    expect(await naEtapa('ARQUIVOS')).toEqual(['Completa: PARCELAMENTO', 'Parcelada: PARCELAMENTO']);
    for (const etapa of ['BAIXAR_NOTAS', 'IMPORTAR_NOTAS', 'APURAR'] as const) for (const nome of ['Prestadora', 'Completa']) expect((await marcar(ana, empresas[nome].id, etapa)).status, `${nome} ${etapa}`).toBe(200);
    // O ISS pula o DIFAL e já espera os arquivos; o DAS para nele
    expect(await naEtapa('DIFAL')).toEqual(['Completa: SIMPLES_DAS']);
    expect(await naEtapa('ARQUIVOS')).toEqual(['Completa: PARCELAMENTO', 'Parcelada: PARCELAMENTO', 'Prestadora: ISS']);
    const { porEtapaApuracao } = (await supervisora.get(`/api/interno/painel?competencia=${MES}`)).body.resumo;
    for (const etapa of [...ETAPAS_APURACAO, 'CONCLUIDA', 'EM_CURSO'] as const) expect((await painel(etapa)).total, etapa).toBe(porEtapaApuracao[etapa]);
    const iss = progressoDaApuracao({ codigo: 'ISS', feitas: (await rotina('Prestadora', 'ISS')).etapasApuracao });
    expect(iss).toEqual({ feitas: 3, total: 4, atual: 'ARQUIVOS' });
    expect(progressoDaApuracao({ codigo: 'PARCELAMENTO', feitas: (await rotina('Completa', 'PARCELAMENTO')).etapasApuracao })).toEqual({ feitas: 0, total: 1, atual: 'ARQUIVOS' });
    expect(progressoDaApuracao({ codigo: 'SIMPLES_DAS', feitas: 5 })).toEqual({ feitas: 5, total: 5, atual: null });
  });

  it('parcelamento do começo ao fim: publica a parcela, marca o único passo (o que inicia a apuração) e a rotina fica com 1 de 1', async () => {
    const { id, etapasApuracao } = await rotina('Parcelada', 'PARCELAMENTO');
    expect(etapasApuracao).toBe(0);
    await prisma.rotinaCompetencia.update({ where: { id }, data: { status: 'PROGRAMADO' } });
    expect((await marcar(ana, empresas.Parcelada.id, 'ENVIAR_ARQUIVOS')).body.erro).toMatch(/Falta anexar/);
    const r = await ana.upload(`/api/interno/rotinas/${id}/entregas`, { nome: 'parcela.pdf', conteudo: await guiaDas(empresas.Parcelada.cnpj) }, { tipo: 'GUIA', titulo: 'Guia da parcela', prontaParaEnvio: 'true', vencimento: '2026-12-31' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await marcar(ana, empresas.Parcelada.id, 'ENVIAR_ARQUIVOS')).status).toBe(200);
    expect((await linhaDe(ana, empresas.Parcelada.id)).etapas).toMatchObject([{ etapa: 'ENVIAR_ARQUIVOS', situacao: 'FEITA' }]);
    const feitas = (await rotina('Parcelada', 'PARCELAMENTO')).etapasApuracao;
    expect(progressoDaApuracao({ codigo: 'PARCELAMENTO', feitas })).toEqual({ feitas: 1, total: 1, atual: null });
    expect(await naEtapa('CONCLUIDA')).toEqual(['Parcelada: PARCELAMENTO']);
  });

  it('desfazer o último passo volta a rotina para a etapa dela', async () => {
    expect((await desfazer(supervisora, empresas.Prestadora.id, 'APURAR')).status).toBe(200);
    expect(progressoDaApuracao({ codigo: 'ISS', feitas: (await rotina('Prestadora', 'ISS')).etapasApuracao })).toEqual({ feitas: 2, total: 4, atual: 'APURACAO' });
    expect((await desfazer(supervisora, empresas.Completa.id, 'APURAR')).status).toBe(200);
    expect(progressoDaApuracao({ codigo: 'PARCELAMENTO', feitas: (await rotina('Completa', 'PARCELAMENTO')).etapasApuracao })).toEqual({ feitas: 0, total: 1, atual: 'ARQUIVOS' });
  });
});

/** D540, D541 e D544 — o passo inicia a apuração, e a conferência dos arquivos pode ser concluída com justificativa. */
describe('Linha do tempo: início pelo passo, justificativa e mais de uma rotina', () => {
  let quem: Record<'ana' | 'supervisora' | 'admin' | 'gestora', ClienteHttp>;
  const empresas: { id: string; cnpj: string }[] = [];
  const rotinas: string[] = [];
  const idsDe: Record<string, string> = {};
  const rotina = (id: string) => prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id }, select: { status: true, etapasApuracao: true, emAndamentoEm: true } });
  const anexar = async (id: string, nome: string, conteudo: Buffer) => expect((await quem.supervisora.upload(`/api/interno/rotinas/${id}/entregas`, { nome, conteudo }, { tipo: 'GUIA', titulo: nome, prontaParaEnvio: 'true' })).status).toBe(201);
  const TEXTO = 'Guia escaneada, conferida no papel';

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    for (const [chave, perfilInterno] of [['admin', 'ADMIN'], ['gestora', 'GESTOR'], ['supervisora', 'SUPERVISOR'], ['ana', 'FISCAL'], ['bruno', 'FISCAL']]) idsDe[chave] = (await criarUsuario({ email: `${chave}@gcf.test`, nome: chave, tipo: 'INTERNO', perfilInterno })).id;
    quem = { ana: await logar('ana@gcf.test'), supervisora: await logar('supervisora@gcf.test'), admin: await logar('admin@gcf.test'), gestora: await logar('gestora@gcf.test') };
    for (const razaoSocial of ['Empresa Um', 'Empresa Dois', 'Empresa Três', 'Empresa Quatro']) empresas.push(await criarEmpresa({ razaoSocial, responsavelFiscalId: idsDe.ana }));
    const tipo = async (codigo: string) => (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo } })).id;
    await quem.admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: await tipo('SIMPLES_DAS'), empresaIds: empresas.map((e) => e.id) });
    await quem.admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: await tipo('ISS'), empresaIds: [empresas[3].id] });
    await quem.admin.post('/api/interno/competencias/abrir', { competencia: MES });
    for (const e of empresas) rotinas.push((await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: e.id, tipoRotina: { codigo: 'SIMPLES_DAS' } } })).id);
    rotinas.push((await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: empresas[3].id, tipoRotina: { codigo: 'ISS' } } })).id);
    await prisma.rotinaCompetencia.updateMany({ data: { status: 'DOCUMENTOS_EM_ANALISE' } });
    await prisma.rotinaCompetencia.update({ where: { id: rotinas[1] }, data: { status: 'AGUARDANDO_CLIENTE' } });
  });

  it('o 1º passo inicia a apuração, com quem e quando no histórico; os seguintes não mexem na situação', async () => {
    expect((await marcar(quem.ana, empresas[0].id, 'BAIXAR_NOTAS')).status).toBe(200);
    expect(await rotina(rotinas[0])).toMatchObject({ status: 'EM_ANDAMENTO', etapasApuracao: 1, emAndamentoEm: expect.any(Date) });
    const historico = await prisma.historicoStatus.findMany({ where: { rotinaCompetenciaId: rotinas[0], para: 'EM_ANDAMENTO' }, include: { usuario: true } });
    expect(historico).toMatchObject([{ de: 'DOCUMENTOS_EM_ANALISE', ator: 'INTERNO', usuario: { nome: 'ana' } }]);
    expect((await marcar(quem.ana, empresas[0].id, 'IMPORTAR_NOTAS')).status).toBe(200);
    expect(await prisma.historicoStatus.count({ where: { rotinaCompetenciaId: rotinas[0], para: 'EM_ANDAMENTO' } })).toBe(1);
  });

  it('com documento do cliente pendente, só com justificativa; sem ela, nada é gravado', async () => {
    const id = empresas[1].id;
    expect((await linhaDe(quem.ana, id)).esperaCliente).toBe(true);
    const sem = await marcar(quem.ana, id, 'BAIXAR_NOTAS');
    expect([sem.status, sem.body.codigo]).toEqual([422, 'FALTA_JUSTIFICATIVA']);
    expect((await marcar(quem.ana, id, 'BAIXAR_NOTAS', 'ok')).status).toBe(400);
    expect(await rotina(rotinas[1])).toMatchObject({ status: 'AGUARDANDO_CLIENTE', etapasApuracao: 0 });
    expect(await prisma.checklistEmpresa.count({ where: { empresaId: id } })).toBe(0);
    expect((await marcar(quem.ana, id, 'BAIXAR_NOTAS', 'Notas recebidas por e-mail')).status).toBe(200);
    expect((await rotina(rotinas[1])).status).toBe('EM_ANDAMENTO');
    expect(await prisma.historicoStatus.findFirstOrThrow({ where: { rotinaCompetenciaId: rotinas[1], para: 'EM_ANDAMENTO' } })).toMatchObject({ justificativa: 'Notas recebidas por e-mail' });
    // Não é a justificativa do passo dos arquivos: não aparece como "sem a conferência"
    const l = await linhaDe(quem.ana, id);
    expect([l.esperaCliente, passo(l, 'BAIXAR_NOTAS').justificativa]).toEqual([false, null]);
  });

  it('com a guia já publicada, o pedido obrigatório em aberto também pede justificativa, uma vez; pedido novo pede de novo', async () => {
    const [id, r] = [empresas[0].id, rotinas[0]];
    const { status } = await rotina(r);
    await prisma.rotinaCompetencia.update({ where: { id: r }, data: { status: 'DISPONIVEL' } });
    const tipoDocumentoId = (await prisma.tipoDocumento.create({ data: { nome: 'Extratos bancários' } })).id;
    // Um título por pedido: o mesmo documento não é pedido duas vezes no mês (D564)
    const pedir = async (obrigatorio: boolean, titulo: string) => expect((await quem.ana.post(`/api/interno/rotinas/${r}/solicitacoes`, { tipoDocumentoId, obrigatorio, titulo })).status).toBe(201);
    await pedir(false, 'Extrato de novembro, conta 1');
    expect((await linhaDe(quem.ana, id)).esperaCliente).toBe(false);
    await pedir(true, 'Extrato de novembro, conta 2');
    expect([(await rotina(r)).status, (await linhaDe(quem.ana, id)).esperaCliente]).toEqual(['DISPONIVEL', true]);
    const sem = await marcar(quem.ana, id, 'CONFERIR_NOTAS');
    expect([sem.status, sem.body.codigo]).toEqual([422, 'FALTA_JUSTIFICATIVA']);
    expect(passo(await linhaDe(quem.ana, id), 'CONFERIR_NOTAS').situacao).toBe('A_FAZER');
    expect((await marcar(quem.ana, id, 'CONFERIR_NOTAS', 'O cliente manda amanhã')).status).toBe(200);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'checklist.passo_marcado', entidadeId: id }, orderBy: { id: 'desc' } });
    expect(JSON.parse(log.depois!)).toMatchObject({ etapa: 'CONFERIR_NOTAS', justificativa: 'O cliente manda amanhã' });
    // Já justificado: os passos seguintes não perguntam de novo
    expect((await linhaDe(quem.ana, id)).esperaCliente).toBe(false);
    expect((await marcar(quem.ana, id, 'DIFAL')).status).toBe(200);
    await pedir(true, 'Extrato de novembro, conta 3');
    expect((await marcar(quem.ana, id, 'APURAR')).body.codigo).toBe('FALTA_JUSTIFICATIVA');
    // Tudo aceito: não falta nada do cliente
    await prisma.solicitacaoDocumento.updateMany({ where: { rotinaCompetenciaId: r }, data: { status: 'ACEITO' } });
    expect((await marcar(quem.ana, id, 'APURAR')).status).toBe(200);
    await prisma.rotinaCompetencia.update({ where: { id: r }, data: { status } });
  });

  it('arquivos: sem nenhum, ou com um de outro mês, nem a justificativa do Administrador conclui', async () => {
    const [id, r] = [empresas[2].id, rotinas[2]];
    expect((await marcar(quem.supervisora, id, 'ENVIAR_ARQUIVOS', TEXTO)).body.codigo).toBe('ARQUIVOS_NAO_CONFEREM');
    await anexar(r, 'outro-mes.pdf', guiaDas(empresas[2].cnpj, 10));
    expect((await marcar(quem.admin, id, 'ENVIAR_ARQUIVOS', TEXTO)).body.codigo).toBe('ARQUIVOS_NAO_CONFEREM');
    await prisma.entrega.updateMany({ where: { rotinaCompetenciaId: r }, data: { canceladaEm: new Date() } });
  });

  it('arquivos com PDF escaneado: o Fiscal não conclui nem com justificativa; a Supervisora conclui, e fica na auditoria', async () => {
    const id = empresas[2].id;
    await anexar(rotinas[2], 'escaneado.pdf', pdfSemTexto());
    expect((await linhaDe(quem.ana, id)).arquivos).toMatchObject({ ok: false, justificavel: true });
    const daAna = await marcar(quem.ana, id, 'ENVIAR_ARQUIVOS', TEXTO);
    expect([daAna.status, daAna.body.codigo]).toEqual([422, 'ARQUIVOS_NAO_CONFEREM']);
    expect((await marcar(quem.gestora, id, 'ENVIAR_ARQUIVOS', TEXTO)).status).toBe(403);
    expect((await marcar(quem.supervisora, id, 'ENVIAR_ARQUIVOS')).status).toBe(422);
    expect((await marcar(quem.supervisora, id, 'ENVIAR_ARQUIVOS', TEXTO)).status).toBe(200);
    expect(passo(await linhaDe(quem.ana, id), 'ENVIAR_ARQUIVOS')).toMatchObject({ situacao: 'FEITA', feitoPor: 'supervisora', justificativa: TEXTO });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'checklist.passo_marcado', entidadeId: id } });
    expect(JSON.parse(log.depois!)).toMatchObject({ etapa: 'ENVIAR_ARQUIVOS', semConferencia: true, justificativa: TEXTO });
  });

  it('duas rotinas no mês: os arquivos das duas precisam conferir; a de outro responsável entra sem nome para o Fiscal', async () => {
    const { id, cnpj } = empresas[3];
    await anexar(rotinas[3], 'das.pdf', guiaDas(cnpj));
    const falta = await marcar(quem.ana, id, 'ENVIAR_ARQUIVOS');
    expect(falta.status).toBe(422);
    expect(falta.body.erro).toContain('ISS');
    await anexar(rotinas[4], 'iss.pdf', pdfDemo('DAM', [`CNPJ: ${formatarCnpj(cnpj)}`, 'Competência: 10/2026']));
    // O ISS passa para o Bruno, e a empresa também: a Ana fica só com o DAS
    await prisma.rotinaCompetencia.update({ where: { id: rotinas[4] }, data: { responsavelId: idsDe.bruno } });
    await prisma.rotinaCompetencia.update({ where: { id: rotinas[3] }, data: { responsavelId: idsDe.ana } });
    await prisma.empresa.update({ where: { id }, data: { responsavelFiscalId: idsDe.bruno } });
    const l = await linhaDe(quem.ana, id);
    expect(l.arquivos).toMatchObject({ ok: false, rotinas: [{ ok: true }, { nome: 'Rotina de outro responsável', ok: false, arquivos: [] }] });
    expect(JSON.stringify(l.arquivos)).not.toMatch(/iss\.pdf|ISS/);
    expect(l.rotinas.map((r) => r.id)).toEqual([rotinas[3]]);
    await prisma.entrega.updateMany({ where: { rotinaCompetenciaId: rotinas[4] }, data: { canceladaEm: new Date() } });
    await anexar(rotinas[4], 'iss-novembro.pdf', pdfDemo('DAM', [`CNPJ: ${formatarCnpj(cnpj)}`, 'Competência: 11/2026']));
    expect((await marcar(quem.ana, id, 'ENVIAR_ARQUIVOS')).status).toBe(200);
  });
});

/** D545 — voltar a situação e mudar as datas da rotina: só o Supervisor e o Administrador, também no servidor. */
describe('Situação e datas da rotina por perfil', () => {
  let ana: ClienteHttp;
  let supervisora: ClienteHttp;
  let id = '';
  const status = (p: ClienteHttp, para: string) => p.post(`/api/interno/rotinas/${id}/status`, { para, justificativa: 'Guia emitida com valor errado' });

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'supervisora@gcf.test', tipo: 'INTERNO', perfilInterno: 'SUPERVISOR' });
    const responsavelFiscalId = (await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ana = await logar('ana@gcf.test');
    supervisora = await logar('supervisora@gcf.test');
    const empresa = await criarEmpresa({ razaoSocial: 'Empresa Um', responsavelFiscalId });
    const admin = await logar('admin@gcf.test');
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } })).id, empresaIds: [empresa.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: MES });
    id = (await prisma.rotinaCompetencia.findFirstOrThrow()).id;
    await prisma.rotinaCompetencia.update({ where: { id }, data: { status: 'DISPONIVEL' } });
  });

  it('o Fiscal não recebe as opções de voltar, e o pedido direto é 403; o Supervisor volta, menos para "Programado"', async () => {
    expect((await ana.get(`/api/interno/rotinas/${id}`)).body.transicoes).toEqual([]);
    expect((await status(ana, 'EM_ANDAMENTO')).status).toBe(403);
    const opcoes = (await supervisora.get(`/api/interno/rotinas/${id}`)).body.transicoes.map((t: { para: string }) => t.para);
    expect(opcoes).toEqual(['AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO']);
    expect((await status(supervisora, 'PROGRAMADO')).status).toBe(422);
    expect((await status(supervisora, 'EM_ANDAMENTO')).status).toBe(200);
  });

  it('o Fiscal escreve as observações, mas não muda as datas; nada é gravado no pedido recusado', async () => {
    const patch = (p: ClienteHttp, corpo: object) => p.patch(`/api/interno/rotinas/${id}`, corpo);
    const antes = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id } });
    for (const campo of ['prazoInterno', 'vencimentoFiscal', 'inicioPrevisto']) expect((await patch(ana, { [campo]: '2026-12-01', observacoesInternas: 'não grava' })).status, campo).toBe(403);
    expect(await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id } })).toEqual(antes);
    expect((await patch(ana, { observacoesInternas: 'Conferir o ICMS', observacoesCliente: 'Guia com valor menor este mês' })).status).toBe(200);
    expect((await patch(supervisora, { prazoInterno: '2026-12-10' })).status).toBe(200);
  });
});

describe('Verificação dos arquivos: leitura', () => {
  const cnpj = '12345678000195';
  const rotina = { cnpj, ano: 2026, mes: 11 };
  const conferir = async (conteudo: Buffer, extensao = 'pdf') => conferirComRotina(await lerDocumento(conteudo, extensao), rotina);

  it('reconhece o mês do DAS, do DARF (data inteira) e das guias com "Competência" ou "Referência"', async () => {
    expect(await conferir(pdfDemo('DARF', [`CNPJ: ${formatarCnpj(cnpj)}`, 'Período de Apuração: 30/11/2026', 'Data de Vencimento: 18/12/2026']))).toEqual({ situacao: 'CONFERE', motivos: [] });
    expect(await conferir(pdfDemo('DAM', [`CNPJ: ${formatarCnpj(cnpj)}`, 'Competência: 11/2026']))).toMatchObject({ situacao: 'CONFERE' });
    expect(await conferir(pdfDemo('DARE', [`CNPJ: ${formatarCnpj(cnpj)}`, 'Referência: novembro/2026']))).toMatchObject({ situacao: 'CONFERE' });
    // O vencimento sozinho não é o período
    expect(await conferir(pdfDemo('DARF', [`CNPJ: ${formatarCnpj(cnpj)}`, 'Período de Apuração Data de Vencimento: 18/12/2026']))).toMatchObject({ situacao: 'INCOMPLETO' });
  });

  it('CNPJ de outra empresa: motivo com o CNPJ mascarado', async () => {
    const outro = '11222333000181';
    const r = await conferir(pdfDemo('DARF', [`CNPJ: ${formatarCnpj(outro)}`, 'Período de Apuração: 30/11/2026']));
    expect(r.situacao).toBe('NAO_CONFERE');
    expect(r.motivos.join()).toContain(ocultarCnpj(outro));
    expect(r.motivos.join()).not.toContain(formatarCnpj(outro));
    expect(r.motivos.join()).not.toContain(formatarCnpj(cnpj));
  });

  it('o que não dá para ler não conclui sozinho, mas não atrapalha quando outro arquivo confere', async () => {
    const escaneado = { id: 'a', nome: 'escaneado.pdf', ...(await conferir(pdfSemTexto())) };
    const planilha = { id: 'b', nome: 'memoria.xlsx', ...(await conferir(Buffer.from('PK'), 'xlsx')) };
    expect([escaneado.situacao, planilha.situacao]).toEqual(['NAO_LIDO', 'NAO_LIDO']);
    expect(resultadoDaConferencia([escaneado, planilha])).toMatchObject({ ok: false });
    expect(resultadoDaConferencia([escaneado, planilha, { id: 'c', nome: 'guia.pdf', situacao: 'CONFERE', motivos: [] }])).toMatchObject({ ok: true, motivo: null });
  });
});
