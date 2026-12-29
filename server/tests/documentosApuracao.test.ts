import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { calcularDatas } from '../src/modules/rotinas/datasRotina';
import { garantirTiposEntregaIniciais } from '../src/modules/entregas/tiposEntrega.service';
import { canais, type CanalNotificacao } from '../src/modules/notificacoes/canais';
import { garantirFeriadosNacionais } from '../src/modules/preventivo/preventivo.service';
import { CalendarioUtil, feriadosNacionais } from '../src/modules/preventivo/regras';
import { pdfDemo } from '../../prisma/seed-util';
import { cnpjTeste, ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/** D408 a D412 — documentos da apuração por tributação. Só dados sintéticos. */

const PDF = Buffer.from('%PDF-1.4 documento de teste');
const dia = (d: Date | null) => d?.toISOString().slice(0, 10);

let admin: ClienteHttp;
let supervisor: ClienteHttp;
let gestor: ClienteHttp;
let ana: ClienteHttp;
let bruno: ClienteHttp;
let anaId = '';

async function preparar() {
  await limparBanco();
  await garantirCatalogoPadrao();
  await garantirFeriadosNacionais([2026, 2027], { forcar: true });
  await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
  await criarUsuario({ email: 'super@gcf.test', tipo: 'INTERNO', perfilInterno: 'SUPERVISOR' });
  await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
  anaId = (await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
  await criarUsuario({ email: 'bruno@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
  admin = await logar('admin@gcf.test');
  supervisor = await logar('super@gcf.test');
  gestor = await logar('gestor@gcf.test');
  ana = await logar('ana@gcf.test');
  bruno = await logar('bruno@gcf.test');
}

const cadastro = (dados: Record<string, unknown> = {}) => ({ razaoSocial: 'Empresa Nova Teste', cnpj: cnpjTeste(), regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', ...dados });

async function rotinasAtivas(empresaId: string) {
  const r = await prisma.rotinaEmpresa.findMany({ where: { empresaId, ativa: true }, include: { tipoRotina: true }, orderBy: [{ tipoRotina: { ordem: 'asc' } }, { descricao: 'asc' }] });
  return r.map((x) => (x.modalidade ? `${x.tipoRotina.codigo}:${x.modalidade}` : x.tipoRotina.codigo));
}

async function abrir(competencia: string) {
  const r = await admin.post('/api/interno/competencias/abrir', { competencia });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}

async function rotinaDe(empresaId: string, codigo: string, mes = 11, ano = 2026) {
  return prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, competencia: { ano, mes }, tipoRotina: { codigo } } });
}

async function enviar(rotinaId: string, tipo: string, titulo: string, extra: Record<string, string> = {}) {
  await ana.post(`/api/interno/rotinas/${rotinaId}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Teste dos documentos da apuração' });
  const r = await ana.upload(`/api/interno/rotinas/${rotinaId}/entregas`, { nome: `${tipo.toLowerCase()}.pdf`, conteudo: Buffer.concat([PDF, Buffer.from(`${tipo} ${titulo}`)]) }, { tipo, titulo, ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

type Linha = { tipo: string; situacao: string; rotinaId: string | null };
const resumo = (lista: Linha[]) => Object.fromEntries(lista.map((d) => [d.tipo, d.situacao]));

describe('vencimentos conforme a lei (D410)', () => {
  const semAjuste = { diaInicio: null, diaPrazoInterno: null, diaVencimento: null };
  const calendario = new CalendarioUtil(
    [2026, 2027].flatMap((a) => feriadosNacionais(a).map((f) => ({ ...f, abrangencia: 'NACIONAL', uf: null, municipio: null }))),
    { uf: 'MA', municipio: 'São Luís' },
  );
  let tipos: Record<string, Awaited<ReturnType<typeof prisma.tipoRotina.findMany>>[number]>;
  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    tipos = Object.fromEntries((await prisma.tipoRotina.findMany()).map((t) => [t.codigo, t]));
  });
  const vence = (codigo: string, ano: number, mes: number) => dia(calcularDatas(tipos[codigo], semAjuste, ano, mes, calendario).vencimentoFiscal);

  it('PIS/Cofins de 11/2026 vence em 24/12: o dia 25 é feriado e o imposto antecipa', () => {
    expect(vence('PIS_COFINS', 2026, 11)).toBe('2026-12-24');
    // Sem o calendário da empresa, a data continua a de antes
    expect(dia(calcularDatas(tipos.PIS_COFINS, semAjuste, 2026, 11).vencimentoFiscal)).toBe('2026-12-25');
  });
  it('ICMS dia 20 e ISS dia 12, para o próximo dia útil; parcela no último dia útil', () => {
    expect(vence('ICMS', 2026, 11)).toBe('2026-12-21'); // 20/12 é domingo
    expect(vence('ISS', 2026, 11)).toBe('2026-12-14'); // 12/12 é sábado
    expect(vence('PARCELAMENTO', 2026, 12)).toBe('2027-01-29'); // 31/01 é domingo
  });
  it('quem prorroga não anda sozinho no feriado: fica a data com o aviso de conferência', () => {
    expect(vence('SIMPLES_DAS', 2026, 10)).toBe('2026-11-20'); // Consciência Negra
  });
  it('IRPJ e CSLL do 4º trimestre vencem no último dia útil de janeiro; o IBS de janeiro a março, em 30/04/2027', () => {
    expect(vence('IRPJ', 2026, 12)).toBe('2027-01-29');
    expect(vence('CSLL', 2026, 12)).toBe('2027-01-29');
    for (const m of [1, 2, 3]) expect(vence('IBS', 2027, m)).toBe('2027-04-30');
    expect(vence('IBS', 2027, 4)).toBe('2027-05-31');
    expect(vence('CBS', 2027, 1)).toBe('2027-02-26');
  });
});

describe('rotinas da tributação (D409)', () => {
  beforeEach(preparar);

  it('empresa nova do Simples já nasce com o DAS e os parcelamentos marcados', async () => {
    const r = await admin.post('/api/interno/empresas', { ...cadastro(), rotinasDaTributacao: { parcelamentos: ['RELP', 'SEFAZ'] } });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.rotinasCriadas).toEqual(['Simples Nacional / DAS', 'Parcelamento — RELP', 'Parcelamento — SEFAZ']);
    expect(await rotinasAtivas(r.body.id)).toEqual(['SIMPLES_DAS', 'PARCELAMENTO:RELP', 'PARCELAMENTO:SEFAZ']);
  });

  it('Lucro Presumido com ICMS; sem o campo, nada é criado', async () => {
    const r = await admin.post('/api/interno/empresas', { ...cadastro({ regime: 'LUCRO_PRESUMIDO' }), rotinasDaTributacao: { icms: true } });
    expect(await rotinasAtivas(r.body.id)).toEqual(['ICMS', 'PIS_COFINS', 'IRPJ', 'CSLL', 'CBS', 'IBS']);
    const sem = await admin.post('/api/interno/empresas', cadastro());
    expect(sem.status).toBe(201);
    expect(await rotinasAtivas(sem.body.id)).toEqual([]);
    expect((await admin.post('/api/interno/empresas', { ...cadastro(), rotinasDaTributacao: { parcelamentos: ['OUTRO'] } })).status).toBe(400);
  });

  it('mudou de tributação: cria as novas, desativa as antigas e guarda o histórico; repetir não duplica', async () => {
    const empresa = await criarEmpresa({ razaoSocial: 'Empresa Troca', regime: 'SIMPLES_NACIONAL', responsavelFiscalId: anaId });
    const url = `/api/interno/empresas/${empresa.id}/rotinas/tributacao`;
    expect((await supervisor.post(url, {})).body.criadas).toEqual(['Simples Nacional / DAS']);
    await abrir('2026-11');
    await prisma.empresa.update({ where: { id: empresa.id }, data: { regime: 'LUCRO_REAL' } });
    const r = await supervisor.post(url, { estimativaMensal: true, desativarOutras: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.desativadas).toEqual(['Simples Nacional / DAS']);
    expect(await rotinasAtivas(empresa.id)).toEqual(['PIS_COFINS', 'IRPJ_ESTIMATIVA', 'CSLL_ESTIMATIVA', 'CBS', 'IBS']);
    expect(await prisma.rotinaCompetencia.count({ where: { empresaId: empresa.id } })).toBe(1);
    // Dois cliques: nada a mais
    const [a, b] = await Promise.all([supervisor.post(url, { estimativaMensal: true }), supervisor.post(url, { estimativaMensal: true })]);
    expect([a.body.criadas, b.body.criadas]).toEqual([[], []]);
    // Voltou ao Simples: o DAS antigo volta a valer, sem criar outro
    await prisma.empresa.update({ where: { id: empresa.id }, data: { regime: 'SIMPLES_NACIONAL' } });
    expect((await supervisor.post(url, { desativarOutras: true })).body.reativadas).toEqual(['Simples Nacional / DAS']);
    // No Simples, a CBS e o IBS vêm dentro do DAS: saem junto com as outras rotinas do Lucro Real
    expect(await rotinasAtivas(empresa.id)).toEqual(['SIMPLES_DAS']);
    // Quem optou por pagar por fora continua com as duas
    await supervisor.post(url, { cbsIbsForaDoDas: true, desativarOutras: true });
    expect(await rotinasAtivas(empresa.id)).toEqual(['SIMPLES_DAS', 'CBS', 'IBS']);
    expect(await prisma.rotinaEmpresa.count({ where: { empresaId: empresa.id, tipoRotina: { codigo: 'SIMPLES_DAS' } } })).toBe(1);
  });

  it('do IRPJ trimestral para a estimativa mensal: um substitui o outro', async () => {
    const empresa = await criarEmpresa({ razaoSocial: 'Empresa Real', regime: 'LUCRO_REAL' });
    const url = `/api/interno/empresas/${empresa.id}/rotinas/tributacao`;
    await admin.post(url, {});
    expect((await admin.post(url, { estimativaMensal: true })).body.desativadas).toEqual(['IRPJ', 'CSLL']);
    expect(await rotinasAtivas(empresa.id)).toEqual(['PIS_COFINS', 'IRPJ_ESTIMATIVA', 'CSLL_ESTIMATIVA', 'CBS', 'IBS']);
  });

  it('só o Administrador e o Supervisor mexem', async () => {
    const empresa = await criarEmpresa({ razaoSocial: 'Empresa Permissão', responsavelFiscalId: anaId });
    for (const quem of [gestor, ana]) expect((await quem.post(`/api/interno/empresas/${empresa.id}/rotinas/tributacao`, {})).status).toBe(403);
    expect(await rotinasAtivas(empresa.id)).toEqual([]);
  });

  it('a abertura da competência respeita o trimestre e a reforma tributária', async () => {
    const empresa = await criarEmpresa({ razaoSocial: 'Empresa Presumida', regime: 'LUCRO_PRESUMIDO', responsavelFiscalId: anaId });
    await admin.post(`/api/interno/empresas/${empresa.id}/rotinas/tributacao`, {});
    for (const c of ['2026-11', '2026-12', '2027-01']) await abrir(c);
    const abertas = async (ano: number, mes: number) =>
      (await prisma.rotinaCompetencia.findMany({ where: { empresaId: empresa.id, competencia: { ano, mes } }, include: { tipoRotina: true }, orderBy: { tipoRotina: { ordem: 'asc' } } })).map((r) => r.tipoRotina.codigo);
    expect(await abertas(2026, 11)).toEqual(['PIS_COFINS']);
    expect(await abertas(2026, 12)).toEqual(['PIS_COFINS', 'IRPJ', 'CSLL']);
    expect(await abertas(2027, 1)).toEqual(['CBS', 'IBS']);
    expect(dia((await rotinaDe(empresa.id, 'PIS_COFINS')).vencimentoFiscal)).toBe('2026-12-24');
  });

  it('D518 — abrir 01/2027 completa a CBS e o IBS de quem não tinha; desativada continua desativada; Simples e 2026 não mudam', async () => {
    const [antiga, escolheu, simples] = await Promise.all([
      criarEmpresa({ razaoSocial: 'Presumida antiga', regime: 'LUCRO_PRESUMIDO', responsavelFiscalId: anaId }),
      criarEmpresa({ razaoSocial: 'Real sem CBS', regime: 'LUCRO_REAL', responsavelFiscalId: anaId }),
      criarEmpresa({ razaoSocial: 'Simples no DAS', responsavelFiscalId: anaId }),
    ]);
    const cbs = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'CBS' } });
    await prisma.rotinaEmpresa.create({ data: { empresaId: escolheu.id, tipoRotinaId: cbs.id, ativa: false } });
    const empresaIds = [antiga.id, escolheu.id, simples.id];
    const abrirSo = async (competencia: string) => expect((await admin.post('/api/interno/competencias/abrir', { competencia, empresaIds })).status).toBe(200);
    await abrirSo('2026-12');
    expect(await rotinasAtivas(antiga.id)).toEqual([]);
    await abrirSo('2027-01');
    await abrirSo('2027-01');
    expect(await rotinasAtivas(antiga.id)).toEqual(['CBS', 'IBS']);
    expect(await rotinasAtivas(escolheu.id)).toEqual(['IBS']);
    expect(await rotinasAtivas(simples.id)).toEqual([]);
    expect(dia((await rotinaDe(antiga.id, 'CBS', 1, 2027)).vencimentoFiscal)).toBe('2027-02-26');
    expect(dia((await rotinaDe(antiga.id, 'IBS', 1, 2027)).vencimentoFiscal)).toBe('2027-04-30');
    expect(await prisma.auditLog.count({ where: { acao: 'rotina_empresa.tributacao', empresaId: antiga.id } })).toBe(2);
  });

  it('a modalidade dá o nome do parcelamento e só vale nele', async () => {
    const empresa = await criarEmpresa({ razaoSocial: 'Empresa Parcelada' });
    const tipo = async (codigo: string) => (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo } })).id;
    const r = await admin.post(`/api/interno/empresas/${empresa.id}/rotinas`, { tipoRotinaId: await tipo('PARCELAMENTO'), modalidade: 'SIMPLES_NACIONAL' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ modalidade: 'SIMPLES_NACIONAL', descricao: 'Simples Nacional' });
    expect((await admin.post(`/api/interno/empresas/${empresa.id}/rotinas`, { tipoRotinaId: await tipo('ICMS'), modalidade: 'SEFAZ' })).status).toBe(400);
    const editada = await admin.patch(`/api/interno/rotinas-empresa/${r.body.id}`, { modalidade: 'ISS', descricao: null });
    expect(editada.body).toMatchObject({ modalidade: 'ISS', descricao: 'ISS' });
  });
});

describe('a lista de documentos (D408, D411 e D412)', () => {
  let alfa: { id: string };
  let beta: { id: string };
  let clienteAlfa: ClienteHttp;
  let financeiro: ClienteHttp;
  let administrativo: ClienteHttp;
  let clienteBeta: ClienteHttp;

  beforeEach(async () => {
    await preparar();
    alfa = await criarEmpresa({ razaoSocial: 'Alfa Documentos', responsavelFiscalId: anaId });
    beta = await criarEmpresa({ razaoSocial: 'Beta Documentos', responsavelFiscalId: anaId });
    for (const e of [alfa, beta]) await admin.post(`/api/interno/empresas/${e.id}/rotinas/tributacao`, { parcelamentos: ['RELP'] });
    await abrir('2026-11');
    const pessoa = async (email: string, e: { id: string }, perfil: 'RESPONSAVEL' | 'FINANCEIRO' | 'ADMINISTRATIVO') => {
      const u = await criarUsuario({ email });
      await vincular(u.id, e as never, perfil);
      return logar(email);
    };
    clienteAlfa = await pessoa('alfa@cliente.test', alfa, 'RESPONSAVEL');
    financeiro = await pessoa('financeiro@cliente.test', alfa, 'FINANCEIRO');
    administrativo = await pessoa('administrativo@cliente.test', alfa, 'ADMINISTRATIVO');
    clienteBeta = await pessoa('beta@cliente.test', beta, 'RESPONSAVEL');
  });

  const doCliente = async (c: ClienteHttp, empresaId: string, rotinaId: string) => (await c.get(`/api/cliente/empresas/${empresaId}/rotinas/${rotinaId}`)).body.documentosPrevistos as Linha[];

  it('Simples: o cliente vê os quatro documentos e cada um muda quando o escritório publica', async () => {
    const das = await rotinaDe(alfa.id, 'SIMPLES_DAS');
    expect(resumo(await doCliente(clienteAlfa, alfa.id, das.id))).toEqual({ GUIA: 'A_ENVIAR', EXTRATO: 'A_ENVIAR', RECIBO: 'A_ENVIAR', DECLARACAO: 'A_ENVIAR' });
    await enviar(das.id, 'GUIA', 'DAS 11/2026', { valorCentavos: '15000', vencimento: '2026-12-21' });
    await enviar(das.id, 'DECLARACAO', 'Comprovante de declaração 11/2026');
    for (const c of [clienteAlfa, financeiro]) expect(resumo(await doCliente(c, alfa.id, das.id))).toEqual({ GUIA: 'DISPONIVEL', EXTRATO: 'A_ENVIAR', RECIBO: 'A_ENVIAR', DECLARACAO: 'DISPONIVEL' });
    // Na aba Guias: o que ainda vai chegar, por rotina
    const guias = await clienteAlfa.get(`/api/cliente/empresas/${alfa.id}/documentos/disponibilizados`);
    expect(guias.body.aReceber.map((r: { rotina: { nome: string }; documentos: Linha[] }) => [r.rotina.nome, r.documentos.map((d) => d.tipo)])).toEqual([
      ['Simples Nacional / DAS', ['EXTRATO', 'RECIBO']],
      ['Parcelamento — RELP', ['GUIA', 'EXTRATO', 'TERMO']],
    ]);
  });

  it('o que está só preparado é segredo da equipe: o cliente continua lendo que ainda vai ser enviado', async () => {
    const das = await rotinaDe(alfa.id, 'SIMPLES_DAS');
    await enviar(das.id, 'EXTRATO', 'Extrato 11/2026', { prontaParaEnvio: 'true' });
    expect(resumo((await ana.get(`/api/interno/rotinas/${das.id}`)).body.documentosDaApuracao)).toMatchObject({ EXTRATO: 'PREPARADO' });
    expect(resumo(await doCliente(clienteAlfa, alfa.id, das.id))).toMatchObject({ EXTRATO: 'A_ENVIAR' });
    const parc = await rotinaDe(alfa.id, 'PARCELAMENTO');
    await enviar(parc.id, 'TERMO', 'Termo do parcelamento', { prontaParaEnvio: 'true' });
    expect(resumo(await doCliente(clienteAlfa, alfa.id, parc.id))).toMatchObject({ TERMO: 'A_ENVIAR' });
  });

  it('D542 — publicar a guia leva junto o que estava guardado, com um aviso só; o de outra rotina e o de outra empresa ficam', async () => {
    const das = await rotinaDe(alfa.id, 'SIMPLES_DAS');
    const parc = await rotinaDe(alfa.id, 'PARCELAMENTO');
    const daBeta = await rotinaDe(beta.id, 'SIMPLES_DAS');
    for (const [rotina, tipo, titulo] of [[das.id, 'EXTRATO', 'Extrato 11/2026'], [das.id, 'RECIBO', 'Recibo 11/2026'], [parc.id, 'TERMO', 'Termo da Alfa'], [daBeta.id, 'EXTRATO', 'Extrato da Beta']]) await enviar(rotina, tipo, titulo, { prontaParaEnvio: 'true' });
    expect(await prisma.notificacao.count({ where: { tipo: 'ENTREGA_DISPONIVEL' } })).toBe(0);

    await enviar(das.id, 'GUIA', 'DAS 11/2026', { valorCentavos: '15000', vencimento: '2026-12-21' });
    expect(resumo(await doCliente(clienteAlfa, alfa.id, das.id))).toEqual({ GUIA: 'DISPONIVEL', EXTRATO: 'DISPONIVEL', RECIBO: 'DISPONIVEL', DECLARACAO: 'A_ENVIAR' });
    expect((await prisma.entrega.findMany({ where: { disponibilizadaEm: null }, orderBy: { titulo: 'asc' } })).map((e) => e.titulo)).toEqual(['Extrato da Beta', 'Termo da Alfa']);

    const avisos = await prisma.notificacao.findMany({ where: { tipo: 'ENTREGA_DISPONIVEL', usuario: { email: 'alfa@cliente.test' } } });
    expect(avisos).toHaveLength(1);
    for (const texto of ['DAS 11/2026', 'Extrato 11/2026', 'Recibo 11/2026', 'Vencimento: 21/12/2026']) expect(avisos[0].mensagem).toContain(texto);
    expect(await prisma.notificacao.count({ where: { tipo: 'ENTREGA_DISPONIVEL', usuario: { email: 'beta@cliente.test' } } })).toBe(0);
    const registros = await prisma.auditLog.findMany({ where: { acao: 'entrega.disponibilizada' } });
    expect(registros.map((r) => [r.usuarioId, JSON.parse(String(r.depois)).juntoComAGuia])).toEqual([[anaId, true], [anaId, true]]);

    // Com a guia fora, o que chega depois é publicado na hora e não mexe em mais nada
    await enviar(das.id, 'DECLARACAO', 'Declaração 11/2026');
    expect(await prisma.entrega.count({ where: { disponibilizadaEm: null } })).toBe(2);
  });

  it('D542 — guia publicada já vencida, com justificativa, não leva os guardados: o cliente não a vê', async () => {
    const das = await rotinaDe(alfa.id, 'SIMPLES_DAS');
    await enviar(das.id, 'EXTRATO', 'Extrato 11/2026', { prontaParaEnvio: 'true' });
    const r = await admin.upload(`/api/interno/rotinas/${das.id}/entregas`, { nome: 'guia.pdf', conteudo: pdfDemo('Guia vencida', ['Documento sintético']) }, { tipo: 'GUIA', titulo: 'DAS vencido', vencimento: '2026-12-09', justificativa: 'Registro da guia paga no balcão' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await prisma.entrega.count({ where: { titulo: 'Extrato 11/2026', disponibilizadaEm: null } })).toBe(1);
    expect(await prisma.notificacao.count({ where: { tipo: 'ENTREGA_DISPONIVEL' } })).toBe(0);
  });

  it('D542 — a guia que estava pronta também leva o que foi guardado; outra guia, o que espera conferência e o que falta confirmar ficam', async () => {
    const das = await rotinaDe(alfa.id, 'SIMPLES_DAS');
    for (const [tipo, titulo] of [['GUIA', 'DAS pronto'], ['GUIA', 'DAS complementar'], ['EXTRATO', 'Extrato 11/2026'], ['RECIBO', 'Recibo por conferir'], ['DECLARACAO', 'Declaração por confirmar']]) await enviar(das.id, tipo, titulo, { prontaParaEnvio: 'true', ...(tipo === 'GUIA' ? { vencimento: '2026-12-21' } : {}) });
    await prisma.entrega.updateMany({ where: { titulo: 'Recibo por conferir' }, data: { aguardandoConferencia: true } });
    await prisma.entrega.updateMany({ where: { titulo: 'Declaração por confirmar' }, data: { sugestaoPendente: true } });
    const guia = await prisma.entrega.findFirstOrThrow({ where: { titulo: 'DAS pronto' } });
    expect((await ana.post(`/api/interno/entregas/${guia.id}/disponibilizar`, {})).status).toBe(200);
    expect((await prisma.entrega.findMany({ where: { disponibilizadaEm: { not: null } }, orderBy: { titulo: 'asc' } })).map((e) => e.titulo)).toEqual(['DAS pronto', 'Extrato 11/2026']);
    expect(await prisma.notificacao.count({ where: { tipo: 'ENTREGA_DISPONIVEL', usuario: { email: 'alfa@cliente.test' } } })).toBe(1);
  });

  it('D553 — o aviso do portal diz o tipo do documento; o assunto do e-mail continua o de antes', async () => {
    await garantirTiposEntregaIniciais();
    const tipos = Object.fromEntries((await prisma.tipoDocumentoEntrega.findMany()).map((t) => [t.nome, t.id]));
    const emails: string[] = [];
    const canal: CanalNotificacao = { nome: 'teste', ativo: () => true, enviar: async (d, msg) => void (d.email === 'alfa@cliente.test' && msg.tipo === 'ENTREGA_DISPONIVEL' && emails.push(msg.titulo)) };
    canais.push(canal);
    try {
      const das = await rotinaDe(alfa.id, 'SIMPLES_DAS');
      const publicar = async (nome: string, mais: Record<string, string> = {}) => {
        const r = await ana.upload(`/api/interno/rotinas/${das.id}/entregas`, { nome: 'documento.pdf', conteudo: Buffer.concat([PDF, Buffer.from(nome + JSON.stringify(mais))]) }, { tipoEntregaId: tipos[nome], titulo: `${nome} 11/2026`, ...mais });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      };
      /** O que o sino e o e-mail disseram desde a última olhada, sem a rotina e a empresa */
      let vistos = 0;
      const ultimo = async () => {
        await expect.poll(() => emails.length).toBe(vistos + 1);
        const avisos = await prisma.notificacao.findMany({ where: { tipo: 'ENTREGA_DISPONIVEL', usuario: { email: 'alfa@cliente.test' } }, orderBy: { criadoEm: 'asc' } });
        expect(avisos).toHaveLength(++vistos);
        const fim = / — Simples Nacional \/ DAS 11\/2026 — .+$/;
        for (const t of [avisos[vistos - 1].titulo, emails[vistos - 1]]) expect(t).toMatch(fim);
        return { sino: avisos[vistos - 1].titulo.replace(fim, ''), email: emails[vistos - 1].replace(fim, '') };
      };
      await ana.post(`/api/interno/rotinas/${das.id}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Teste do aviso com o tipo' });
      await publicar('Extrato', { prontaParaEnvio: 'true' });
      await publicar('Guia DAS', { vencimento: '2026-12-21' });
      expect(await ultimo()).toEqual({ sino: 'Guia DAS e Extrato disponíveis', email: 'Documentos disponíveis' });
      await publicar('Comprovante de declaração');
      expect(await ultimo()).toEqual({ sino: 'Comprovante de declaração disponível', email: 'Declaração disponível' });
      await publicar('Outro documento');
      expect(await ultimo()).toEqual({ sino: 'Documento disponível', email: 'Outro disponível' });
      await publicar('Guia DAS', { vencimento: '2026-12-22', titulo: 'DAS complementar' });
      expect(await ultimo()).toEqual({ sino: 'Guia DAS disponível', email: 'Guia disponível' });

      // Três ou mais no mesmo aviso: a guia e quantos vieram com ela
      const prontas: string[] = [];
      for (const nome of ['Recibo', 'Extrato', 'Guia ISS (DAM)']) {
        await publicar(nome, { prontaParaEnvio: 'true', titulo: `${nome} para o lote`, vencimento: '2026-12-21' });
        prontas.push((await prisma.entrega.findFirstOrThrow({ where: { titulo: `${nome} para o lote` } })).id);
      }
      expect((await ana.post('/api/interno/entregas/disponibilizar', { entregaIds: prontas })).status).toBe(200);
      expect(await ultimo()).toEqual({ sino: 'Guia ISS (DAM) e mais 2 documentos disponíveis', email: 'Documentos disponíveis' });
    } finally {
      canais.splice(canais.indexOf(canal), 1);
    }
  });

  it('os tipos do cadastro "Tipos de entrega" (D506) completam a lista, e o cliente lê o nome deles', async () => {
    await garantirTiposEntregaIniciais();
    const tipo = async (nome: string) => (await prisma.tipoDocumentoEntrega.findUniqueOrThrow({ where: { nome } })).id;
    const publicar = async (rotinaId: string, nome: string) => {
      await ana.post(`/api/interno/rotinas/${rotinaId}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Teste dos documentos da apuração' });
      const r = await ana.upload(`/api/interno/rotinas/${rotinaId}/entregas`, { nome: 'documento.pdf', conteudo: Buffer.concat([PDF, Buffer.from(nome)]) }, { tipoEntregaId: await tipo(nome), titulo: `Documento ${nome}` });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    };
    const das = await rotinaDe(alfa.id, 'SIMPLES_DAS');
    for (const nome of ['Guia DAS', 'Extrato', 'Recibo', 'Comprovante de declaração']) await publicar(das.id, nome);
    const detalhe = (await clienteAlfa.get(`/api/cliente/empresas/${alfa.id}/rotinas/${das.id}`)).body;
    expect(resumo(detalhe.documentosPrevistos)).toEqual({ GUIA: 'DISPONIVEL', EXTRATO: 'DISPONIVEL', RECIBO: 'DISPONIVEL', DECLARACAO: 'DISPONIVEL' });
    // O mesmo nome na lista e na entrega (D344)
    expect(detalhe.entregas.map((e: { tipoNome: string }) => e.tipoNome).sort()).toEqual(detalhe.documentosPrevistos.map((d: { nome: string }) => d.nome).sort());
    const parc = await rotinaDe(alfa.id, 'PARCELAMENTO');
    await publicar(parc.id, 'Termo do parcelamento');
    expect(resumo(await doCliente(clienteAlfa, alfa.id, parc.id))).toMatchObject({ TERMO: 'DISPONIVEL' });
  });

  it('quem não vê guias não recebe a lista', async () => {
    const das = await rotinaDe(alfa.id, 'SIMPLES_DAS');
    expect(await doCliente(administrativo, alfa.id, das.id)).toEqual([]);
    expect((await administrativo.get(`/api/cliente/empresas/${alfa.id}/documentos/disponibilizados`)).status).toBe(403);
  });

  it('o termo é publicado uma vez e vale para os outros meses, só no parcelamento e na empresa dele', async () => {
    const parc = await rotinaDe(alfa.id, 'PARCELAMENTO');
    await enviar(parc.id, 'TERMO', 'Termo do parcelamento');
    await abrir('2026-12');
    const dezembro = await rotinaDe(alfa.id, 'PARCELAMENTO', 12);
    const termo = (await doCliente(clienteAlfa, alfa.id, dezembro.id)).find((d) => d.tipo === 'TERMO');
    expect(termo).toMatchObject({ situacao: 'DISPONIVEL', rotinaId: parc.id });
    const daBeta = await rotinaDe(beta.id, 'PARCELAMENTO', 12);
    expect((await doCliente(clienteBeta, beta.id, daBeta.id)).find((d) => d.tipo === 'TERMO')).toMatchObject({ situacao: 'A_ENVIAR', rotinaId: null });
    expect((await clienteBeta.get(`/api/cliente/empresas/${alfa.id}/rotinas/${dezembro.id}`)).status).toBe(404);
    expect((await clienteBeta.get(`/api/cliente/empresas/${beta.id}/rotinas/${dezembro.id}`)).status).toBe(404);
  });

  it('RELP: o extrato só é esperado depois do pagamento da parcela', async () => {
    const parc = await rotinaDe(alfa.id, 'PARCELAMENTO');
    const guia = await enviar(parc.id, 'GUIA', 'Parcela 11/2026', { valorCentavos: '30000', vencimento: '2026-12-31' });
    expect(resumo(await doCliente(clienteAlfa, alfa.id, parc.id))).toEqual({ GUIA: 'DISPONIVEL', EXTRATO: 'DEPOIS_DO_PAGAMENTO', TERMO: 'A_ENVIAR' });
    await prisma.entrega.update({ where: { id: guia }, data: { pagamentoStatus: 'COMPROVANTE_ANEXADO', pagamentoInformadoEm: new Date() } });
    expect(resumo(await doCliente(clienteAlfa, alfa.id, parc.id))).toMatchObject({ EXTRATO: 'A_ENVIAR' });
  });

  it('"Não há neste mês": some do que falta, pode ser desfeito e fica na auditoria', async () => {
    const das = await rotinaDe(alfa.id, 'SIMPLES_DAS');
    const url = `/api/interno/rotinas/${das.id}/documentos-previstos`;
    const r = await ana.patch(url, { tipo: 'GUIA', dispensado: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(resumo(r.body.documentosDaApuracao)).toMatchObject({ GUIA: 'NAO_HA', EXTRATO: 'A_ENVIAR' });
    expect(resumo(await doCliente(clienteAlfa, alfa.id, das.id))).toMatchObject({ GUIA: 'NAO_HA' });
    expect(resumo((await ana.patch(url, { tipo: 'GUIA', dispensado: false })).body.documentosDaApuracao)).toMatchObject({ GUIA: 'A_ENVIAR' });
    expect(await prisma.auditLog.count({ where: { acao: 'rotina.documento_dispensado', entidadeId: das.id } })).toBe(2);
    // Documento que não é desta rotina; perfil que só consulta; outra carteira
    expect((await ana.patch(url, { tipo: 'TERMO', dispensado: true })).status).toBe(400);
    expect((await gestor.patch(url, { tipo: 'GUIA', dispensado: true })).status).toBe(403);
    expect((await bruno.patch(url, { tipo: 'GUIA', dispensado: true })).status).toBe(404);
  });

  it('competência anterior à regra não cobra documento', async () => {
    await abrir('2026-10');
    const das = await rotinaDe(alfa.id, 'SIMPLES_DAS', 10);
    expect(await doCliente(clienteAlfa, alfa.id, das.id)).toEqual([]);
  });
});
