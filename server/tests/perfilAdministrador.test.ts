import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { executarAlertasDiarios } from '../src/jobs/alertas';
import { CAPACIDADES_INTERNAS, CAPACIDADES_POR_PERFIL_INTERNO, PERFIS_QUE_OPERAM, PERFIS_QUE_RESPONDEM } from '../src/modules/acesso/capacidades';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D607 — o Administrador cuida do cadastro e do que é técnico. Ele não responde por carteira nem recebe os avisos do dia a dia,
 * mas continua podendo agir em qualquer empresa, para emergências. O menu dele é conferido no roteiro e2e 100.
 */
describe('D607 — Administrador: cadastro e técnico, com a emergência garantida', () => {
  let admin: ClienteHttp;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    for (const [nome, perfilInterno] of [['admin', 'ADMIN'], ['gestora', 'GESTOR'], ['silvia', 'SUPERVISOR'], ['ana', 'FISCAL']]) {
      ids[nome] = (await criarUsuario({ email: `${nome}@gcf.test`, nome, tipo: 'INTERNO', perfilInterno })).id;
    }
    admin = await logar('admin@gcf.test');
    ids.alfa = (await criarEmpresa({ razaoSocial: 'Alfa da Ana', responsavelFiscalId: ids.ana })).id;
    ids.das = (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } })).id;
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: ids.das, empresaIds: [ids.alfa] })).status).toBe(200);
    expect((await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' })).status).toBe(200);
    const rotina = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.alfa } });
    ids.rotina = rotina.id;
    ids.rotinaEmpresa = rotina.rotinaEmpresaId;
  });

  it('continua com todas as permissões, menos a de receber os avisos do escritório', () => {
    expect([...CAPACIDADES_POR_PERFIL_INTERNO.ADMIN, 'aviso.escritorio'].sort()).toEqual([...CAPACIDADES_INTERNAS].sort());
    expect(PERFIS_QUE_OPERAM).toContain('ADMIN');
    expect([...PERFIS_QUE_RESPONDEM].sort()).toEqual(['FISCAL', 'SUPERVISOR']);
  });

  it('não vira responsável: nem na ficha, no grupo, na rotina, em lote ou na planilha', async () => {
    const grupo = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Teste' } });
    const tentativas: [string, () => Promise<{ status: number; body: { erro?: string } }>][] = [
      ['ficha', () => admin.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.admin })],
      ['redistribuir', () => admin.post('/api/interno/carteira/redistribuir', { empresaIds: [ids.alfa], responsavelId: ids.admin })],
      ['grupo', () => admin.put(`/api/interno/grupos/${grupo.id}/responsavel`, { responsavelFiscalId: ids.admin })],
      ['rotina', () => admin.patch(`/api/interno/rotinas/${ids.rotina}/responsavel`, { responsavelId: ids.admin })],
      ['rotina da empresa', () => admin.patch(`/api/interno/rotinas-empresa/${ids.rotinaEmpresa}`, { responsavelId: ids.admin })],
      ['atribuição em lote', () => admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: ids.das, empresaIds: [ids.alfa], responsavelId: ids.admin })],
    ];
    for (const [nome, tentar] of tentativas) {
      const r = await tentar();
      expect(r.status, nome).toBe(400);
      expect(r.body.erro, nome).toContain('perfil Administrador');
    }
    expect((await admin.get('/api/interno/equipe')).body.map((u: { id: string }) => u.id).sort()).toEqual([ids.ana, ids.silvia].sort());

    const alfa = await prisma.empresa.findUniqueOrThrow({ where: { id: ids.alfa } });
    const planilha = Buffer.from(`cnpj;razao_social;regime;uf;municipio;responsavel_email\r\n${alfa.cnpj};Alfa da Ana;Simples Nacional;MA;São Luís;admin@gcf.test\r\n`, 'utf8');
    const previa = await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'empresas.csv', conteudo: planilha });
    expect(previa.body.linhas[0]).toMatchObject({ acao: 'ATUALIZAR', erros: [] });
    expect(previa.body.linhas[0].avisos.join(' ')).toContain('perfil Administrador');
    expect(alfa.responsavelFiscalId).toBe(ids.ana);
  });

  it('empresa que já estava no nome dele continua podendo ser editada até trocarem o responsável', async () => {
    const antiga = await criarEmpresa({ razaoSocial: 'Antiga do Administrador', responsavelFiscalId: ids.admin });
    const editar = await admin.patch(`/api/interno/empresas/${antiga.id}`, { municipio: 'Imperatriz', responsavelFiscalId: ids.admin });
    expect(editar.status, JSON.stringify(editar.body)).toBe(200);
    expect((await admin.patch(`/api/interno/empresas/${antiga.id}`, { responsavelFiscalId: ids.ana })).status).toBe(200);
  });

  it('rotina atrasada: avisa a responsável, a Supervisora e a Gestora, e não o Administrador', async () => {
    await prisma.rotinaCompetencia.update({ where: { id: ids.rotina }, data: { status: 'EM_ANDAMENTO', prazoInterno: somarDias(hoje(), -2), vencimentoFiscal: somarDias(hoje(), 5) } });
    await executarAlertasDiarios();
    const avisados = await prisma.notificacao.findMany({ where: { tipo: 'ROTINA_ATRASADA' }, select: { usuarioId: true } });
    expect(avisados.map((n) => n.usuarioId).sort()).toEqual([ids.ana, ids.gestora, ids.silvia].sort());
  });

  it('em emergência, abre o mês da empresa pela ficha e marca um passo', async () => {
    const historico = await admin.get(`/api/interno/empresas/${ids.alfa}/historico`);
    expect(historico.body.map((h: { competencia: string }) => h.competencia)).toEqual(['11/2026']);
    const linha = await admin.get(`/api/interno/checklist-empresas/${ids.alfa}?competencia=2026-11`);
    expect(linha.status, JSON.stringify(linha.body)).toBe(200);
    const passo = await admin.put(`/api/interno/checklist-empresas/${ids.alfa}/BAIXAR_NOTAS`, { competencia: '2026-11', justificativa: 'Emergência: o fiscal está fora.' });
    expect(passo.status, JSON.stringify(passo.body)).toBe(200);
  });
});
