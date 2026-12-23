import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { conferirComRotina, resultadoDaConferencia } from '../src/modules/rotinas/apuracao.service';
import { lerDocumento } from '../src/modules/lotes/leituraDocumento';
import { ETAPAS_APURACAO, mostrarProgressoApuracao, type EtapaApuracao } from '../../shared/apuracao';
import { formatarCnpj, ocultarCnpj } from '../../shared/cnpj';
import { pdfDasSintetico, pdfDemo, pdfSemTexto } from '../../prisma/seed-util';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Linha do tempo da apuração (D500 a D504): 5 etapas que a equipe confirma, uma por vez; a última só com os arquivos da
 * entrega conferidos (CNPJ e mês). Só da equipe: o cliente não recebe nada dela. PDFs sintéticos.
 */
describe('Linha do tempo da apuração', () => {
  const ids: Record<string, string> = {};
  let alfa: { id: string; cnpj: string };
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let supervisora: ClienteHttp;
  let gestora: ClienteHttp;
  let admin: ClienteHttp;
  let cliente: ClienteHttp;

  const das = (cnpj: string, mes = 11) => pdfDasSintetico({ cnpj, razaoSocial: 'Empresa de Teste', ano: 2026, mes, vencimento: new Date('2026-12-21T00:00:00Z'), valorCentavos: 98765 + mes, numeroDocumento: '07.20.26314.5873691-2' });
  const feito = (quem: ClienteHttp, etapa: EtapaApuracao, rotina = ids.rotina) => quem.post(`/api/interno/rotinas/${rotina}/apuracao/${etapa}/feito`);
  const desfazer = (quem: ClienteHttp, etapa: EtapaApuracao, motivo = 'Marcada por engano') => quem.post(`/api/interno/rotinas/${ids.rotina}/apuracao/desfazer`, { etapa, motivo });
  const linha = async (quem: ClienteHttp) => (await quem.get(`/api/interno/rotinas/${ids.rotina}`)).body.apuracao;
  const anexar = (nome: string, conteudo: Buffer, extras: Record<string, string> = {}) => ana.upload(`/api/interno/rotinas/${ids.rotina}/entregas`, { nome, conteudo }, { tipo: 'GUIA', titulo: nome, ...extras });
  const cancelar = async (titulo: string) => {
    const e = await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.rotina, titulo, canceladaEm: null } });
    expect((await ana.post(`/api/interno/entregas/${e.id}/cancelar`, { motivo: 'Arquivo trocado' })).status).toBe(200);
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    for (const [chave, nome, perfilInterno] of [['admin', 'Administrador', 'ADMIN'], ['gestora', 'Gestora', 'GESTOR'], ['supervisora', 'Sílvia Supervisora', 'SUPERVISOR'], ['ana', 'Ana Fiscal', 'FISCAL'], ['bruno', 'Bruno Fiscal', 'FISCAL']])
      ids[chave] = (await criarUsuario({ email: `${chave}@gcf.test`, nome, tipo: 'INTERNO', perfilInterno })).id;
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: ids.ana });
    const beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: ids.bruno });
    const resp = await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' });
    await vincular(resp.id, alfa, 'RESPONSAVEL');
    [ana, bruno, supervisora, gestora, admin, cliente] = await Promise.all(['ana@gcf.test', 'bruno@gcf.test', 'supervisora@gcf.test', 'gestora@gcf.test', 'admin@gcf.test', 'resp@alfa.test'].map((e) => logar(e)));
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id, beta.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    ids.rotina = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    ids.rotinaBeta = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: beta.id } })).id;
    await prisma.rotinaCompetencia.updateMany({ data: { status: 'EM_ANDAMENTO' } });
  });

  it('começa na primeira etapa, com as outras bloqueadas; pular etapa é recusado', async () => {
    const l = await linha(ana);
    expect(l).toMatchObject({ feitas: 0, total: 5, podeMarcar: true, podeDesfazer: false, arquivos: null });
    expect(l.etapas.map((e: { situacao: string }) => e.situacao)).toEqual(['ATUAL', 'BLOQUEADA', 'BLOQUEADA', 'BLOQUEADA', 'BLOQUEADA']);
    const r = await feito(ana, 'APURACAO');
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ codigo: 'ETAPA_BLOQUEADA' });
    expect(r.body.erro).toContain('Baixar ou colocar as notas');
    expect((await feito(ana, 'INEXISTENTE' as EtapaApuracao)).status).toBe(400);
  });

  it('"Feito" conclui a etapa com data, hora e quem fez, libera a seguinte e não muda o status da rotina', async () => {
    const r = await feito(ana, 'BAIXAR_NOTAS');
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('EM_ANDAMENTO');
    expect(r.body.apuracao.feitas).toBe(1);
    expect(r.body.apuracao.etapas[0]).toMatchObject({ situacao: 'CONCLUIDA', concluidaPor: 'Ana Fiscal', concluidaEm: expect.any(String) });
    expect(r.body.apuracao.etapas[1].situacao).toBe('ATUAL');
    expect(await prisma.historicoStatus.count({ where: { rotinaCompetenciaId: ids.rotina, para: { not: 'PROGRAMADO' } } })).toBe(0);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'apuracao.etapa_concluida', entidadeId: ids.rotina } });
    expect(log).toMatchObject({ usuarioId: ids.ana, empresaId: alfa.id });
    expect(log.depois).toContain('BAIXAR_NOTAS');
  });

  it('marcar de novo, ou duas pessoas ao mesmo tempo, conclui uma vez só', async () => {
    const repetida = await feito(supervisora, 'BAIXAR_NOTAS');
    expect(repetida.status).toBe(409);
    expect(repetida.body).toMatchObject({ codigo: 'ETAPA_JA_MARCADA', erro: 'A etapa "Baixar ou colocar as notas (Dropbox)" já foi marcada por Ana Fiscal.' });
    const juntas = await Promise.all([feito(ana, 'IMPORTAR_NOTAS'), feito(supervisora, 'IMPORTAR_NOTAS')]);
    expect(juntas.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await linha(ana)).feitas).toBe(2);
    expect(await prisma.etapaApuracao.count({ where: { rotinaCompetenciaId: ids.rotina, etapa: 'IMPORTAR_NOTAS' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { acao: 'apuracao.etapa_concluida', entidadeId: ids.rotina } })).toBe(2);
  });

  it('só marca quem trabalha na rotina: outra carteira 404, Gestora só vê (403), Administrador e Supervisora marcam', async () => {
    expect((await feito(bruno, 'APURACAO')).status).toBe(404);
    expect((await feito(gestora, 'APURACAO')).status).toBe(403);
    expect(await linha(gestora)).toMatchObject({ feitas: 2, podeMarcar: false, podeDesfazer: false });
    expect((await feito(supervisora, 'APURACAO')).status).toBe(200);
    expect((await feito(admin, 'BAIXAR_NOTAS', ids.rotinaBeta)).status).toBe(200);
  });

  it('desfazer: só a última, com motivo, pelo Supervisor ou Administrador; o registro fica guardado', async () => {
    expect((await desfazer(ana, 'APURACAO')).status).toBe(403);
    expect((await desfazer(gestora, 'APURACAO')).status).toBe(403);
    expect((await desfazer(supervisora, 'APURACAO', '  ')).status).toBe(400);
    expect((await desfazer(supervisora, 'BAIXAR_NOTAS')).body).toMatchObject({ codigo: 'NAO_E_A_ULTIMA' });
    const r = await desfazer(supervisora, 'APURACAO', 'Faltou uma nota de entrada');
    expect(r.status).toBe(200);
    expect(r.body.apuracao).toMatchObject({ feitas: 2, podeDesfazer: true });
    expect(await prisma.etapaApuracao.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.rotina, etapa: 'APURACAO' } })).toMatchObject({ desfeitaPorId: ids.supervisora, motivoDesfazer: 'Faltou uma nota de entrada', concluidaPorId: ids.supervisora });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'apuracao.etapa_desfeita', entidadeId: ids.rotina } });
    expect(log.depois).toContain('Faltou uma nota de entrada');
    // Marcada outra vez, vale o registro novo
    expect((await feito(ana, 'APURACAO')).body.apuracao.etapas[2]).toMatchObject({ situacao: 'CONCLUIDA', concluidaPor: 'Ana Fiscal' });
    expect((await feito(ana, 'DIFAL')).status).toBe(200);
  });

  it('verificação dos arquivos: sem arquivo, não conclui', async () => {
    expect((await linha(ana)).arquivos).toMatchObject({ ok: false, arquivos: [] });
    const r = await feito(ana, 'ARQUIVOS');
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ codigo: 'ARQUIVOS_NAO_CONFEREM' });
    expect((await linha(ana)).feitas).toBe(4);
  });

  it('verificação dos arquivos: guia de outro mês não conclui e diz o motivo; trocada pela certa, conclui', async () => {
    expect((await anexar('guia-outubro.pdf', das(alfa.cnpj, 10))).status).toBe(201);
    const errado = await feito(ana, 'ARQUIVOS');
    expect(errado.status).toBe(422);
    expect(errado.body.erro).toContain('é de 10/2026, e a rotina é de 11/2026');
    expect(await prisma.auditLog.count({ where: { acao: 'apuracao.arquivos_nao_conferem', entidadeId: ids.rotina } })).toBe(2);
    // Com a certa ao lado, a errada ainda impede
    expect((await anexar('guia-novembro.pdf', das(alfa.cnpj))).status).toBe(201);
    expect((await linha(ana)).arquivos.arquivos.map((a: { situacao: string }) => a.situacao)).toEqual(['NAO_CONFERE', 'CONFERE']);
    expect((await feito(ana, 'ARQUIVOS')).status).toBe(422);
    await cancelar('guia-outubro.pdf');
    const certo = await feito(ana, 'ARQUIVOS');
    expect(certo.status).toBe(200);
    expect(certo.body.apuracao).toMatchObject({ feitas: 5, podeMarcar: false, arquivos: { ok: true } });
    const registro = await prisma.etapaApuracao.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.rotina, etapa: 'ARQUIVOS' } });
    expect(JSON.parse(registro.conferencia!)).toMatchObject([{ nome: 'guia-novembro.pdf', situacao: 'CONFERE' }]);
  });

  it('arquivo anexado depois da verificação aparece como não conferido, e a etapa continua como estava', async () => {
    expect((await anexar('guia-setembro.pdf', das(alfa.cnpj, 9), { prontaParaEnvio: 'true' })).status).toBe(201);
    expect(await linha(ana)).toMatchObject({ feitas: 5, arquivos: { ok: false } });
    await cancelar('guia-setembro.pdf');
    expect(await linha(ana)).toMatchObject({ feitas: 5, arquivos: { ok: true } });
  });

  it('o cliente não recebe nada da linha do tempo', async () => {
    const respostas = await Promise.all([cliente.get(`/api/cliente/empresas/${alfa.id}/rotinas/${ids.rotina}`), cliente.get(`/api/cliente/empresas/${alfa.id}/dashboard`)]);
    for (const r of respostas) {
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.body)).not.toMatch(/apuracao"|etapasApuracao|BAIXAR_NOTAS|DIFAL/i);
    }
    expect((await cliente.post(`/api/interno/rotinas/${ids.rotina}/apuracao/ARQUIVOS/feito`)).status).toBe(403);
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

/** D540 e D541 — a etapa inicia a apuração, e a verificação dos arquivos pode ser concluída com justificativa. */
describe('Linha do tempo: início pela etapa e justificativa', () => {
  let quem: Record<'ana' | 'supervisora' | 'admin' | 'gestora', ClienteHttp>;
  const rotinas: string[] = [];
  let cnpj = '';
  const feito = (p: ClienteHttp, id: string, etapa: EtapaApuracao, justificativa?: string) => p.post(`/api/interno/rotinas/${id}/apuracao/${etapa}/feito`, justificativa === undefined ? undefined : { justificativa });
  const rotina = (id: string) => prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id }, select: { status: true, etapasApuracao: true, emAndamentoEm: true } });
  const anexar = async (id: string, nome: string, conteudo: Buffer) => expect((await quem.ana.upload(`/api/interno/rotinas/${id}/entregas`, { nome, conteudo }, { tipo: 'GUIA', titulo: nome, prontaParaEnvio: 'true' })).status).toBe(201);
  const TEXTO = 'Guia escaneada, conferida no papel';

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    const ids: Record<string, string> = {};
    for (const [chave, perfilInterno] of [['admin', 'ADMIN'], ['gestora', 'GESTOR'], ['supervisora', 'SUPERVISOR'], ['ana', 'FISCAL']]) ids[chave] = (await criarUsuario({ email: `${chave}@gcf.test`, nome: chave, tipo: 'INTERNO', perfilInterno })).id;
    quem = { ana: await logar('ana@gcf.test'), supervisora: await logar('supervisora@gcf.test'), admin: await logar('admin@gcf.test'), gestora: await logar('gestora@gcf.test') };
    const empresas = [];
    for (const razaoSocial of ['Empresa Um', 'Empresa Dois', 'Empresa Três']) empresas.push(await criarEmpresa({ razaoSocial, responsavelFiscalId: ids.ana }));
    cnpj = empresas[2].cnpj;
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await quem.admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: empresas.map((e) => e.id) });
    await quem.admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    for (const e of empresas) rotinas.push((await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: e.id } })).id);
    await prisma.rotinaCompetencia.updateMany({ data: { status: 'DOCUMENTOS_EM_ANALISE' } });
    await prisma.rotinaCompetencia.update({ where: { id: rotinas[1] }, data: { status: 'AGUARDANDO_CLIENTE' } });
    await prisma.rotinaCompetencia.update({ where: { id: rotinas[2] }, data: { status: 'EM_ANDAMENTO', etapasApuracao: 4 } });
  });

  it('a 1ª etapa inicia a apuração, com quem e quando no histórico; as seguintes não mexem no status', async () => {
    const r = await feito(quem.ana, rotinas[0], 'BAIXAR_NOTAS');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'EM_ANDAMENTO', apuracao: { feitas: 1 } });
    expect((await rotina(rotinas[0])).emAndamentoEm).not.toBeNull();
    const historico = await prisma.historicoStatus.findMany({ where: { rotinaCompetenciaId: rotinas[0], para: 'EM_ANDAMENTO' }, include: { usuario: true } });
    expect(historico).toMatchObject([{ de: 'DOCUMENTOS_EM_ANALISE', ator: 'INTERNO', usuario: { nome: 'ana' } }]);
    expect((await feito(quem.ana, rotinas[0], 'IMPORTAR_NOTAS')).status).toBe(200);
    expect(await prisma.historicoStatus.count({ where: { rotinaCompetenciaId: rotinas[0], para: 'EM_ANDAMENTO' } })).toBe(1);
  });

  it('com documento do cliente pendente, só com justificativa; sem ela, nada é gravado', async () => {
    const sem = await feito(quem.ana, rotinas[1], 'BAIXAR_NOTAS');
    expect(sem.status).toBe(422);
    expect(sem.body.codigo).toBe('FALTA_JUSTIFICATIVA');
    expect((await feito(quem.ana, rotinas[1], 'BAIXAR_NOTAS', 'ok')).status).toBe(400);
    expect(await rotina(rotinas[1])).toMatchObject({ status: 'AGUARDANDO_CLIENTE', etapasApuracao: 0 });
    expect(await prisma.etapaApuracao.count({ where: { rotinaCompetenciaId: rotinas[1] } })).toBe(0);
    expect((await feito(quem.ana, rotinas[1], 'BAIXAR_NOTAS', 'Notas recebidas por e-mail')).body.status).toBe('EM_ANDAMENTO');
    expect(await prisma.historicoStatus.findFirstOrThrow({ where: { rotinaCompetenciaId: rotinas[1], para: 'EM_ANDAMENTO' } })).toMatchObject({ justificativa: 'Notas recebidas por e-mail' });
  });

  it('etapa 5: sem arquivo ou com arquivo de outro mês, nem a justificativa conclui', async () => {
    expect((await feito(quem.supervisora, rotinas[2], 'ARQUIVOS', TEXTO)).body.codigo).toBe('ARQUIVOS_NAO_CONFEREM');
    await anexar(rotinas[2], 'outro-mes.pdf', pdfDasSintetico({ cnpj, razaoSocial: 'Empresa de Teste', ano: 2026, mes: 10, vencimento: new Date('2026-12-21T00:00:00Z'), valorCentavos: 1000, numeroDocumento: '07.20.26314.5873691-2' }));
    expect((await feito(quem.admin, rotinas[2], 'ARQUIVOS', TEXTO)).body.codigo).toBe('ARQUIVOS_NAO_CONFEREM');
    await prisma.entrega.updateMany({ where: { rotinaCompetenciaId: rotinas[2] }, data: { canceladaEm: new Date() } });
  });

  it('etapa 5 com PDF escaneado: o Fiscal não conclui nem com justificativa; a Supervisora conclui, e fica na auditoria', async () => {
    await anexar(rotinas[2], 'escaneado.pdf', pdfSemTexto());
    const daAna = await feito(quem.ana, rotinas[2], 'ARQUIVOS', TEXTO);
    expect([daAna.status, daAna.body.codigo]).toEqual([422, 'ARQUIVOS_NAO_CONFEREM']);
    expect((await feito(quem.gestora, rotinas[2], 'ARQUIVOS', TEXTO)).status).toBe(403);
    expect((await feito(quem.supervisora, rotinas[2], 'ARQUIVOS')).status).toBe(422);
    const ver = async (p: ClienteHttp) => (await p.get(`/api/interno/rotinas/${rotinas[2]}`)).body.apuracao;
    expect(await ver(quem.ana)).toMatchObject({ podeJustificar: false, arquivos: { ok: false, justificavel: true } });
    expect(await ver(quem.supervisora)).toMatchObject({ podeJustificar: true });
    const r = await feito(quem.supervisora, rotinas[2], 'ARQUIVOS', TEXTO);
    expect(r.status).toBe(200);
    expect(r.body.apuracao.feitas).toBe(5);
    expect(r.body.apuracao.etapas[4]).toMatchObject({ situacao: 'CONCLUIDA', concluidaPor: 'supervisora', justificativa: TEXTO });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'apuracao.etapa_concluida', entidadeId: rotinas[2] } });
    expect(JSON.parse(log.depois!)).toMatchObject({ etapa: 'ARQUIVOS', semConferencia: true, justificativa: TEXTO });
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
