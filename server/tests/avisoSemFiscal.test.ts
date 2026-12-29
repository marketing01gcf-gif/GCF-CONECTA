import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { canais, type CanalNotificacao } from '../src/modules/notificacoes/canais';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D556 — empresa sem fiscal: o que o cliente envia ou pede avisa os Supervisores, no sino e sem e-mail. Com fiscal ativo na empresa, só ele.
 */
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('Aviso ao Supervisor quando a empresa está sem fiscal', () => {
  let empresa: { id: string; cnpj: string };
  let supervisora: ClienteHttp;
  let cliente: ClienteHttp;
  let fiscalId: string;
  let rotinaId: string;
  const emails: string[] = [];
  const canal: CanalNotificacao = { nome: 'teste', ativo: () => true, enviar: async (d, msg) => void emails.push(`${msg.tipo} ${d.email}`) };

  /** Quem da equipe recebeu o aviso deste tipo desde a última limpeza. */
  const avisados = async (tipo: string) =>
    (await prisma.notificacao.findMany({ where: { tipo, usuario: { tipo: 'INTERNO' } }, select: { usuario: { select: { email: true } } } })).map((n) => n.usuario.email).sort();
  const base = () => `/api/cliente/empresas/${empresa.id}`;
  const pdf = (nome: string) => ({ nome: `${nome}.pdf`, conteudo: Buffer.concat([PDF, Buffer.from(nome)]) });
  const enviarAvulso = (nome: string) => cliente.upload(`${base()}/documentos/avulso`, pdf(nome), { rotinaCompetenciaId: rotinaId, descricao: nome });
  async function publicarGuia(titulo: string) {
    const r = await supervisora.upload(`/api/interno/rotinas/${rotinaId}/entregas`, pdf(titulo), { tipo: 'GUIA', titulo, prontaParaEnvio: 'true', vencimento: iso(somarDias(hoje(), 10)) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await supervisora.post(`/api/interno/entregas/${r.body.id}/disponibilizar`, { confirmarSugestao: true })).status).toBe(200);
    return r.body.id as string;
  }

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    for (const [nome, perfilInterno, status] of [['admin', 'ADMIN'], ['gestora', 'GESTOR'], ['silvia', 'SUPERVISOR'], ['saiu', 'SUPERVISOR', 'REVOGADO'], ['outro', 'FISCAL']]) await criarUsuario({ email: `${nome}@gcf.test`, tipo: 'INTERNO', perfilInterno, ...(status && { status }) });
    fiscalId = (await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    empresa = await criarEmpresa({ razaoSocial: 'Empresa Sem Fiscal' });
    await vincular((await criarUsuario({ email: 'resp@cliente.test', nome: 'Renata' })).id, empresa);
    const admin = await logar('admin@gcf.test');
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [empresa.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    rotinaId = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: empresa.id } })).id;
    supervisora = await logar('silvia@gcf.test');
    cliente = await logar('resp@cliente.test');
    canais.push(canal);
  });
  afterAll(() => void canais.splice(canais.indexOf(canal), 1));

  it('documento pedido e documento avulso: só o Supervisor ativo, com o caminho para escolher um fiscal', async () => {
    const sol = await prisma.solicitacaoDocumento.findFirstOrThrow({ where: { rotinaCompetenciaId: rotinaId, obrigatorio: true } });
    expect((await cliente.upload(`${base()}/solicitacoes/${sol.id}/arquivos`, pdf('extrato'))).status).toBe(201);
    expect(await avisados('ARQUIVO_RECEBIDO')).toEqual(['silvia@gcf.test']);
    const r = await enviarAvulso('contrato');
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await avisados('ARQUIVO_RECEBIDO')).toEqual(['silvia@gcf.test', 'silvia@gcf.test']);
    const sino = (await supervisora.get('/api/notificacoes')).body.itens as { titulo: string; mensagem: string; link: string }[];
    expect(sino.map((n) => n.titulo).sort()).toEqual(['Documento avulso — Empresa Sem Fiscal', 'Novo documento — Empresa Sem Fiscal']);
    for (const n of sino) expect(n).toMatchObject({ mensagem: expect.stringMatching(/Renata enviou[^]+Esta empresa está sem fiscal\. Para escolher um, abra "Distribuição"\./), link: '/interno/documentos' });
  });

  it('comprovante, recebimento confirmado e pedido de nova guia também', async () => {
    const paga = await publicarGuia('DAS 11/2026');
    const { id: arquivoId } = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: paga } });
    expect((await cliente.get(`${base()}/arquivos/${arquivoId}`)).status).toBe(200);
    expect((await cliente.post(`${base()}/entregas/${paga}/confirmar`)).status).toBe(200);
    expect(await avisados('RECEBIMENTO_CONFIRMADO')).toEqual(['silvia@gcf.test']);
    expect((await cliente.upload(`${base()}/entregas/${paga}/pagamento`, pdf('comprovante'), { dataPagamento: iso(hoje()) })).status).toBe(200);
    expect(await avisados('COMPROVANTE_ANEXADO')).toEqual(['silvia@gcf.test']);

    const vencida = await publicarGuia('DAS complementar 11/2026');
    await prisma.entrega.update({ where: { id: vencida }, data: { vencimento: somarDias(hoje(), -2) } });
    expect((await cliente.post(`${base()}/entregas/${vencida}/nova-guia`, {})).status).toBe(201);
    expect(await avisados('PEDIDO_NOVA_GUIA')).toEqual(['silvia@gcf.test']);
  });

  it('o aviso do Supervisor fica no sino: nenhum e-mail para a equipe', () => {
    expect(emails.filter((e) => e.endsWith('@gcf.test'))).toEqual([]);
  });

  it('com fiscal na empresa, o aviso é só dele; só na rotina, dele e do Supervisor; com o fiscal inativo, do Supervisor', async () => {
    const enviar = async (nome: string) => {
      await prisma.notificacao.deleteMany({});
      expect((await enviarAvulso(nome)).status).toBe(201);
      return avisados('ARQUIVO_RECEBIDO');
    };
    await prisma.empresa.update({ where: { id: empresa.id }, data: { responsavelFiscalId: fiscalId } });
    expect(await enviar('com fiscal na empresa')).toEqual(['ana@gcf.test']);
    await expect.poll(() => emails).toContain('ARQUIVO_RECEBIDO ana@gcf.test');
    expect((await prisma.notificacao.findFirstOrThrow({ where: { usuarioId: fiscalId } })).mensagem).not.toContain('sem fiscal');

    await prisma.empresa.update({ where: { id: empresa.id }, data: { responsavelFiscalId: null } });
    await prisma.rotinaCompetencia.update({ where: { id: rotinaId }, data: { responsavelId: fiscalId } });
    // Tirar o fiscal da empresa deixa as rotinas do mês com quem estava: ele continua avisado, e o Supervisor também sabe
    expect(await enviar('com fiscal só na rotina')).toEqual(['ana@gcf.test', 'silvia@gcf.test']);

    await prisma.usuario.update({ where: { id: fiscalId }, data: { status: 'REVOGADO' } });
    expect(await enviar('com o fiscal inativo')).toEqual(['silvia@gcf.test']);
  });
});
