import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { executarAlertasDiarios } from '../src/jobs/alertas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { abrirEntregasDaRotina, ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D403 a D406 — achados da auditoria que o cliente sentia: aviso que abria a competência errada (A-15), guia cancelada com
 * mensagem de permissão (GN12), confirmação em dobro com erro técnico (B-5) e comprovante listado entre os documentos (DN3).
 */
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('Correções da área do cliente', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let outubro: string;
  let novembro: string;
  let idResp: string;
  let tipoDoc: string;
  let admin: ClienteHttp;
  let ana: ClienteHttp;
  let resp: ClienteHttp;
  let adm: ClienteHttp;

  const central = (competencia: string) => `/empresas/${alfa.id}/documentos?aba=pedidos&competencia=${competencia}`;
  const ultimoAviso = (tipo: string) => prisma.notificacao.findFirstOrThrow({ where: { usuarioId: idResp, tipo }, orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }] });
  const pedir = async (rotinaId: string, titulo: string, prazo?: string) => {
    const r = await ana.post(`/api/interno/rotinas/${rotinaId}/solicitacoes`, { tipoDocumentoId: tipoDoc, titulo, obrigatorio: true, ...(prazo ? { prazo } : {}) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as string;
  };
  const publicarGuia = async (titulo: string) => {
    const r = await ana.upload(`/api/interno/rotinas/${novembro}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo, vencimento: iso(somarDias(hoje(), 20)) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return { entrega: r.body.id as string, arquivo: (await prisma.arquivo.findFirstOrThrow({ where: { entregaId: r.body.id } })).id };
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    idResp = (await criarUsuario({ email: 'resp@alfa.test' })).id;
    await vincular(idResp, alfa, 'RESPONSAVEL');
    await vincular((await criarUsuario({ email: 'adm@alfa.test' })).id, alfa, 'ADMINISTRATIVO');
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: uAna.id });
    await vincular((await criarUsuario({ email: 'resp@beta.test' })).id, beta, 'RESPONSAVEL');
    [admin, ana] = [await logar('admin@gcf.test'), await logar('ana@gcf.test')];

    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id, beta.id] });
    for (const competencia of ['2026-10', '2026-11']) expect((await admin.post('/api/interno/competencias/abrir', { competencia })).status).toBeLessThan(300);
    const daCompetencia = async (mes: number) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id, competencia: { ano: 2026, mes } } })).id;
    [outubro, novembro] = [await daCompetencia(10), await daCompetencia(11)];
    tipoDoc = (await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } })).id;
    [resp, adm] = [await logar('resp@alfa.test'), await logar('adm@alfa.test')];
  });

  describe('D403 (A-15): o aviso de documento abre Documentos na competência do pedido', () => {
    it('documentos da abertura da competência', async () => {
      const avisos = await prisma.notificacao.findMany({ where: { usuarioId: idResp, tipo: 'DOCUMENTO_SOLICITADO' }, orderBy: { criadoEm: 'asc' } });
      expect(avisos.map((a) => a.link)).toEqual([central('2026-10'), central('2026-11')]);
    });

    it('pedido novo e complemento numa competência que não é a mais recente', async () => {
      const id = await pedir(outubro, 'Contrato de locação');
      expect((await ultimoAviso('DOCUMENTO_SOLICITADO')).link).toBe(central('2026-10'));

      const envio = await resp.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${id}/arquivos`, { nome: 'contrato.pdf', conteudo: PDF });
      expect(envio.status, JSON.stringify(envio.body)).toBeLessThan(300);
      const r = await ana.post(`/api/interno/solicitacoes/${id}/complemento`, { motivo: 'Falta a assinatura da segunda página.' });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect((await ultimoAviso('COMPLEMENTO_SOLICITADO')).link).toBe(central('2026-10'));
    });

    it('lembrete diário com prazos de competências diferentes: abre a do prazo mais próximo', async () => {
      await pedir(outubro, 'Extrato de outubro', iso(somarDias(hoje(), 2)));
      await pedir(novembro, 'Extrato de novembro', iso(somarDias(hoje(), 1)));
      expect((await executarAlertasDiarios(hoje())).prazosDocumentos).toBeGreaterThanOrEqual(2);
      expect((await ultimoAviso('PRAZO_DOCUMENTOS_PROXIMO')).link).toBe(central('2026-11'));
    });

    it('religar os pedidos de uma empresa com duas competências abertas: abre a mais antiga, que vence primeiro', async () => {
      for (const pedirDocumentosPortal of [false, true]) {
        const r = await admin.patch(`/api/interno/empresas/${beta.id}`, { pedirDocumentosPortal, aplicarRotinasAbertas: true });
        expect(r.status, JSON.stringify(r.body)).toBe(200);
      }
      const aviso = await prisma.notificacao.findFirstOrThrow({ where: { empresaId: beta.id, titulo: { contains: 'Documentos pedidos pelo escritório' } } });
      expect(JSON.parse(aviso.rotinaIds!)).toHaveLength(2);
      expect(aviso.link).toBe(`/empresas/${beta.id}/documentos?aba=pedidos&competencia=2026-10`);
    });

    it('a Central responde naquela competência com o pedido do aviso', async () => {
      const r = await resp.get(`/api/cliente/empresas/${alfa.id}/documentos?competencia=2026-10`);
      expect(r.body.competencia.chave).toBe('2026-10');
      expect(r.body.solicitacoes.map((s: { titulo: string }) => s.titulo)).toContain('Contrato de locação');
    });
  });

  describe('com a guia publicada', () => {
    beforeAll(async () => {
      for (const s of await prisma.solicitacaoDocumento.findMany({ where: { rotinaCompetenciaId: novembro, status: { not: 'ACEITO' } } })) {
        expect((await ana.post(`/api/interno/solicitacoes/${s.id}/aceitar`, { recebidoForaPortal: true })).status).toBe(200);
      }
      if ((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: novembro } })).status !== 'EM_ANDAMENTO') {
        expect((await ana.post(`/api/interno/rotinas/${novembro}/status`, { para: 'EM_ANDAMENTO' })).status).toBe(200);
      }
    });

    it('D405 (B-5): confirmar o recebimento em dobro responde bem nas duas vezes e grava uma', async () => {
      const { entrega } = await publicarGuia('DAS 11/2026');
      await abrirEntregasDaRotina(resp, alfa.id, novembro);
      const confirmar = () => resp.post(`/api/cliente/empresas/${alfa.id}/entregas/${entrega}/confirmar`);
      const rs = await Promise.all([confirmar(), confirmar(), confirmar()]);
      expect(rs.map((r) => r.status), JSON.stringify(rs.map((r) => r.body))).toEqual([200, 200, 200]);
      expect(rs.filter((r) => r.body.jaConfirmada === false)).toHaveLength(1);
      for (const r of rs) expect(r.body).toMatchObject({ confirmadaPor: 'resp', confirmadaEm: expect.any(String) });
      expect(await prisma.confirmacaoRecebimento.count({ where: { entregaId: entrega } })).toBe(1);
      expect(await prisma.auditLog.count({ where: { acao: 'entrega.recebimento_confirmado', entidadeId: entrega } })).toBe(1);
    });

    it('D406 (DN3): o comprovante de pagamento não entra na lista de documentos enviados, para nenhum perfil', async () => {
      const guia = await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: novembro, titulo: 'DAS 11/2026' } });
      const pago = await resp.upload(`/api/cliente/empresas/${alfa.id}/entregas/${guia.id}/pagamento`, { nome: 'comprovante-pagamento.pdf', conteudo: PDF }, { dataPagamento: iso(hoje()) });
      expect(pago.status, JSON.stringify(pago.body)).toBe(200);
      const enviado = await resp.upload(`/api/cliente/empresas/${alfa.id}/documentos/avulso`, { nome: 'planilha.csv', conteudo: Buffer.from('a;b\n1;2\n'), tipo: 'text/csv' }, { rotinaCompetenciaId: novembro, descricao: 'Planilha de apoio' });
      expect(enviado.status, JSON.stringify(enviado.body)).toBe(201);
      for (const quem of [resp, adm]) {
        const r = await quem.get(`/api/cliente/empresas/${alfa.id}/documentos?competencia=2026-11`);
        expect(r.body.historico.map((a: { nome: string }) => a.nome)).toEqual(['planilha.csv']);
        expect(JSON.stringify(r.body)).not.toContain('comprovante-pagamento');
      }
      // Quem vê as guias continua vendo o comprovante na guia
      const rotina = await resp.get(`/api/cliente/empresas/${alfa.id}/rotinas/${novembro}`);
      expect(JSON.stringify(rotina.body)).toContain('comprovante-pagamento.pdf');
    });

    it('D404 (GN12): baixar uma guia cancelada diz que ela foi cancelada, sem falar em permissão', async () => {
      const { entrega, arquivo } = await publicarGuia('DAS complementar 11/2026');
      const url = `/api/cliente/empresas/${alfa.id}/arquivos/${arquivo}`;
      expect((await ana.post(`/api/interno/entregas/${entrega}/cancelar`, { motivo: 'Valor calculado errado' })).status).toBeLessThan(300);
      for (const q of ['', '?inline=1']) {
        const r = await resp.get(url + q);
        expect(r.status).toBe(422);
        expect(r.body).toMatchObject({ codigo: 'ENTREGA_CANCELADA', erro: expect.stringMatching(/cancelad[oa] pelo escritório/) });
        expect(r.body.erro).not.toContain('Valor calculado errado'); // o motivo é interno
      }
      // "Ver" abre uma aba do navegador: a mensagem em texto, sem a resposta técnica
      const aba = await resp.get(url + '?inline=1').set('Accept', 'text/html,application/xhtml+xml,*/*;q=0.8');
      expect(aba.status).toBe(422);
      expect(aba.headers['content-type']).toContain('text/plain');
      expect(aba.text).toMatch(/^Este documento foi cancelado pelo escritório[^{}]+Feche esta aba para voltar ao portal\.$/);
      expect(await prisma.auditLog.count({ where: { acao: 'arquivo.bloqueado', entidadeId: arquivo } })).toBe(3);
      expect(await prisma.entrega.findUniqueOrThrow({ where: { id: entrega } })).toMatchObject({ downloads: 0, abertaEm: null });
      // Quem não vê guias continua recebendo "sem permissão", sem saber que ela existiu ou foi cancelada
      const semGuias = await adm.get(url);
      expect(semGuias.status).toBe(403);
      expect(semGuias.body.erro).not.toMatch(/cancelad/);
    });
  });
});
