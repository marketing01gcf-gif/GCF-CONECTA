import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { limparCacheConfig } from '../src/modules/config/config.service';
import { hoje, somarDias, somarMeses } from '../src/lib/datas';
import { avaliarRotina } from '../src/modules/divergencias/divergencias.service';
import { calcularDigitosCnpj, formatarCnpj } from '../../shared/cnpj';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('Bloco 3 — regras do motor de divergências (função pura)', () => {
  const d0 = new Date(Date.UTC(2026, 11, 1));
  const base = { id: 'r1', status: 'EM_ANDAMENTO', situacaoGestor: 'NAO_INFORMADO', evidencia: 'NAO_LOCALIZADA', dataRecomendada: null, prazoInterno: somarDias(d0, 10), vencimentoFiscal: somarDias(d0, 15), entregas: [] };

  it('concluído sem evidência: Atenção longe do prazo; Crítica perto ou vencido', () => {
    expect(avaliarRotina({ ...base, situacaoGestor: 'CONCLUIDO_INFORMADO' }, d0, 3)).toMatchObject([{ tipo: 'CONCLUIDO_SEM_EVIDENCIA', gravidade: 'ATENCAO' }]);
    expect(avaliarRotina({ ...base, situacaoGestor: 'CONCLUIDO_INFORMADO', prazoInterno: somarDias(d0, 2) }, d0, 3)[0].gravidade).toBe('CRITICA');
    // A data recomendada (Bloco 6) prevalece sobre o prazo interno
    expect(avaliarRotina({ ...base, situacaoGestor: 'CONCLUIDO_INFORMADO', dataRecomendada: somarDias(d0, 1) }, d0, 3)[0].gravidade).toBe('CRITICA');
  });

  it('evidência sem conclusão (Informativa) e entrega atrasada (Crítica)', () => {
    expect(avaliarRotina({ ...base, situacaoGestor: 'PENDENTE', evidencia: 'IDENTIFICADA' }, d0, 3)).toMatchObject([{ tipo: 'EVIDENCIA_SEM_CONCLUSAO', gravidade: 'INFORMATIVA' }]);
    expect(avaliarRotina({ ...base, prazoInterno: somarDias(d0, -1) }, d0, 3)).toMatchObject([{ tipo: 'ENTREGA_ATRASADA', gravidade: 'CRITICA' }]);
    const entregue = { id: 'e1', tipo: 'GUIA', disponibilizadaEm: d0, canceladaEm: null, vencimento: null };
    expect(avaliarRotina({ ...base, prazoInterno: somarDias(d0, -1), entregas: [entregue] }, d0, 3)).toEqual([]);
    // Sem informação do gestor atual e sem atraso: nada
    expect(avaliarRotina(base, d0, 3)).toEqual([]);
  });
});

describe('Bloco 3 — importação de demandas, divergências e conferência', () => {
  const comp = somarMeses(hoje().getUTCFullYear(), hoje().getUTCMonth() + 1, -1);
  const competencia = `${comp.ano}-${String(comp.mes).padStart(2, '0')}`;
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  const ids = {} as Record<'alfa' | 'beta' | 'anaId' | 'brunoId' | 'dasAlfa' | 'dasBeta' | 'pgfnAlfa' | 'estadualAlfa', string>;
  let cnpjAlfa = '';
  let cnpjBeta = '';
  const cnpjDesconhecido = (() => {
    const base = '987654320001';
    return base + calcularDigitosCnpj(base);
  })();

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', nome: 'Gestora', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    ids.anaId = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.brunoId = (await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: ids.anaId });
    const beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: ids.brunoId });
    ids.alfa = alfa.id;
    ids.beta = beta.id;
    cnpjAlfa = formatarCnpj(alfa.cnpj);
    cnpjBeta = formatarCnpj(beta.cnpj);
    const cli = await criarUsuario({ email: 'cliente@alfa.test' });
    await vincular(cli.id, alfa);

    admin = await logar('admin@gcf.test');
    const tipos = Object.fromEntries((await prisma.tipoRotina.findMany()).map((t) => [t.codigo, t.id]));
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipos.SIMPLES_DAS, empresaIds: [alfa.id, beta.id] });
    await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: tipos.PARCELAMENTO, descricao: 'PGFN' });
    await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: tipos.PARCELAMENTO, descricao: 'Estadual' });
    await admin.post('/api/interno/competencias/abrir', { competencia });
    const rc = await prisma.rotinaCompetencia.findMany({ include: { rotinaEmpresa: true, tipoRotina: true } });
    ids.dasAlfa = rc.find((r) => r.empresaId === alfa.id && r.tipoRotina.codigo === 'SIMPLES_DAS')!.id;
    ids.dasBeta = rc.find((r) => r.empresaId === beta.id && r.tipoRotina.codigo === 'SIMPLES_DAS')!.id;
    ids.pgfnAlfa = rc.find((r) => r.rotinaEmpresa.descricao === 'PGFN')!.id;
    ids.estadualAlfa = rc.find((r) => r.rotinaEmpresa.descricao === 'Estadual')!.id;
    // Prazos longe (ajustados nos testes conforme a regra testada)
    await prisma.rotinaCompetencia.updateMany({ data: { prazoInterno: somarDias(hoje(), 20) } });
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
  });

  const planilha = () =>
    Buffer.from(
      [
        'cnpj;competencia;rotina;responsavel_email;status_gestor;data_conclusao;id_externo',
        `${cnpjAlfa};${competencia};SIMPLES_DAS;;concluído;10/${String(comp.mes).padStart(2, '0')}/${comp.ano};T-1`,
        `${cnpjAlfa};${competencia};Parcelamento;;pendente;;`,
        `${cnpjAlfa};${competencia};Parcelamento — PGFN;;pendente;;`,
        `${formatarCnpj(cnpjDesconhecido)};${competencia};DAS;;concluído;;`,
        `${cnpjBeta};${competencia};ISS;;pendente;;`,
        `${cnpjBeta};2030-01;DAS;;pendente;;`,
        `12.345.678/0001-01;${competencia};DAS;;pendente;;`,
        `${cnpjBeta};${competencia};DAS;;talvez;;`,
        `${cnpjAlfa};${competencia};Simples Nacional / DAS;;concluído;;`,
        `${cnpjBeta};${competencia};DAS;ana@gcf.test;pendente;;`,
      ].join('\r\n'),
      'utf8',
    );

  it('modelo disponível; o Fiscal não importa demandas', async () => {
    expect((await admin.get('/api/interno/demandas/importacao/modelo?formato=xlsx')).headers['content-type']).toContain('spreadsheetml');
    expect((await admin.get('/api/interno/demandas/importacao/modelo?formato=csv')).text).toContain('status_gestor');
    expect((await ana.upload('/api/interno/demandas/importacao/previa', { nome: 'd.csv', conteudo: planilha() })).status).toBe(403);
  });

  it('prévia: correspondência, conferência e erros — sem gravar nada', async () => {
    const r = await admin.upload('/api/interno/demandas/importacao/previa', { nome: 'demandas.csv', conteudo: planilha() });
    expect(r.status).toBe(200);
    expect(r.body.resumo).toEqual({ total: 10, atualizar: 3, semMudanca: 0, conferencia: 4, descartadas: 0, erros: 3 });
    const por = (n: number) => r.body.linhas.find((l: { linha: number }) => l.linha === n);
    expect(por(2).acao).toBe('ATUALIZAR');
    expect(por(3).conferencia).toContain('mais de uma rotina Parcelamento');
    expect(por(4).acao).toBe('ATUALIZAR');
    expect(por(5).conferencia).toContain('Empresa não cadastrada');
    expect(por(6).conferencia).toContain('não está configurada');
    expect(por(7).conferencia).toContain('não aberta');
    expect(por(8).erros[0]).toContain('CNPJ inválido');
    expect(por(9).erros[0]).toContain('Status inválido');
    expect(por(10).erros[0]).toContain('Linha repetida');
    expect(por(11).avisos.join(' ')).toContain('No gestor atual o responsável é Ana');
    expect(await prisma.itemConferencia.count()).toBe(0);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.dasAlfa } })).situacaoGestor).toBe('NAO_INFORMADO');
  });

  it('confirmação: atualiza a situação do gestor, envia o resto à conferência e abre a divergência', async () => {
    const r = await admin.upload('/api/interno/demandas/importacao/confirmar', { nome: 'demandas.csv', conteudo: planilha() });
    expect(r.status).toBe(200);
    expect(r.body.resultado).toMatchObject({ atualizadas: 3, conferencia: 4, novasNaConferencia: 4, erros: 3 });
    const das = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.dasAlfa } });
    expect(das).toMatchObject({ situacaoGestor: 'CONCLUIDO_INFORMADO', situacaoGestorOrigem: 'planilha:demandas.csv', idExternoGestor: 'T-1', status: 'PROGRAMADO' });
    expect(das.situacaoGestorData).not.toBeNull();
    expect(await prisma.itemConferencia.count({ where: { status: 'PENDENTE', origem: 'DEMANDA' } })).toBe(4);
    const div = await prisma.divergencia.findMany({ where: { status: 'ABERTA' } });
    expect(div).toHaveLength(1);
    expect(div[0]).toMatchObject({ rotinaCompetenciaId: ids.dasAlfa, tipo: 'CONCLUIDO_SEM_EVIDENCIA', gravidade: 'ATENCAO' });
    expect(div[0].mensagem).toContain('o gestor anterior informa que a apuração foi concluída, porém não foi localizado o documento correspondente');
    expect(await prisma.auditLog.count({ where: { acao: 'demanda.importacao' } })).toBe(1);
  });

  it('reimportar é idempotente: não duplica rotinas, itens de conferência nem divergências', async () => {
    const r = await admin.upload('/api/interno/demandas/importacao/confirmar', { nome: 'demandas.csv', conteudo: planilha() });
    expect(r.body.resultado).toMatchObject({ atualizadas: 0, semMudanca: 3, conferencia: 4, novasNaConferencia: 0 });
    expect(await prisma.itemConferencia.count()).toBe(4);
    expect((await prisma.itemConferencia.findFirstOrThrow()).ocorrencias).toBe(2);
    expect(await prisma.divergencia.count()).toBe(1);
  });

  it('prazo próximo: a divergência passa a Crítica e o fiscal é avisado uma única vez', async () => {
    await ana.patch(`/api/interno/rotinas/${ids.dasAlfa}`, { prazoInterno: iso(somarDias(hoje(), 1)) });
    const d = await prisma.divergencia.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.dasAlfa, status: 'ABERTA' } });
    expect(d.gravidade).toBe('CRITICA');
    const avisos = await prisma.notificacao.findMany({ where: { tipo: 'DIVERGENCIA_CRITICA' } });
    expect(avisos.map((n) => n.usuarioId)).toEqual([ids.anaId]);
    expect(avisos[0].mensagem).toContain('Empresa Alfa');
    await ana.patch(`/api/interno/rotinas/${ids.dasAlfa}`, { observacoesInternas: 'x', prazoInterno: iso(somarDias(hoje(), 1)) });
    expect(await prisma.notificacao.count({ where: { tipo: 'DIVERGENCIA_CRITICA' } })).toBe(1);
  });

  it('documento identificado fecha automaticamente "concluído sem evidência"', async () => {
    await ana.post(`/api/interno/rotinas/${ids.dasAlfa}/status`, { para: 'EM_ANDAMENTO' });
    expect((await ana.upload(`/api/interno/rotinas/${ids.dasAlfa}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS' })).status).toBe(201);
    const d = await prisma.divergencia.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.dasAlfa } });
    expect(d).toMatchObject({ status: 'RESOLVIDA', resolucao: 'AUTOMATICA', chaveAberta: null });
    expect(d.conclusao).toContain('Resolvida automaticamente');
  });

  it('evidência sem conclusão no gestor (Informativa) fecha quando o gestor informa concluído', async () => {
    await bruno.upload(`/api/interno/rotinas/${ids.dasBeta}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS', prontaParaEnvio: 'true' });
    const aberta = await prisma.divergencia.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.dasBeta, status: 'ABERTA' } });
    expect(aberta).toMatchObject({ tipo: 'EVIDENCIA_SEM_CONCLUSAO', gravidade: 'INFORMATIVA' });
    const csv = Buffer.from(`cnpj;competencia;rotina;status_gestor\r\n${cnpjBeta};${competencia};DAS;concluído\r\n`, 'utf8');
    await admin.upload('/api/interno/demandas/importacao/confirmar', { nome: 'beta.csv', conteudo: csv });
    expect((await prisma.divergencia.findUniqueOrThrow({ where: { id: aberta.id } })).resolucao).toBe('AUTOMATICA');
  });

  it('entrega atrasada: Crítica; resolução manual exige conclusão, só na carteira, e não reabre', async () => {
    await ana.patch(`/api/interno/rotinas/${ids.pgfnAlfa}`, { prazoInterno: iso(somarDias(hoje(), -2)) });
    const d = await prisma.divergencia.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.pgfnAlfa, tipo: 'ENTREGA_ATRASADA', status: 'ABERTA' } });
    expect(d.gravidade).toBe('CRITICA');
    // D252: divergência de outra carteira não existe para o Fiscal (404)
    expect((await bruno.post(`/api/interno/divergencias/${d.id}/resolver`, { conclusao: 'Tentativa de outra carteira' })).status).toBe(404);
    expect((await ana.post(`/api/interno/divergencias/${d.id}/resolver`, { conclusao: 'curta' })).status).toBe(400);
    expect((await ana.post(`/api/interno/divergencias/${d.id}/resolver`, { conclusao: 'Cliente pediu para segurar a parcela até a renegociação.' })).status).toBe(200);
    const resolvida = await prisma.divergencia.findUniqueOrThrow({ where: { id: d.id } });
    expect(resolvida).toMatchObject({ status: 'RESOLVIDA', resolucao: 'MANUAL', resolvidaPorId: ids.anaId });
    expect(await prisma.auditLog.count({ where: { acao: 'divergencia.resolvida', entidadeId: d.id } })).toBe(1);
    // Nova avaliação: a decisão do fiscal prevalece (não reabre)
    await ana.patch(`/api/interno/rotinas/${ids.pgfnAlfa}`, { prazoInterno: iso(somarDias(hoje(), -3)) });
    expect(await prisma.divergencia.count({ where: { rotinaCompetenciaId: ids.pgfnAlfa, tipo: 'ENTREGA_ATRASADA', status: 'ABERTA' } })).toBe(0);
  });

  it('tela de divergências: filtros, resumo por gravidade, carteira e isolamento', async () => {
    await ana.patch(`/api/interno/rotinas/${ids.estadualAlfa}`, { prazoInterno: iso(somarDias(hoje(), -1)) });
    const todas = await admin.get('/api/interno/divergencias');
    expect(todas.status).toBe(200);
    expect(todas.body.resumo.porGravidade).toMatchObject({ CRITICA: 1 });
    const daAna = await ana.get('/api/interno/divergencias?minhaCarteira=true&gravidade=CRITICA');
    expect(daAna.body.itens.map((i: { rotina: { id: string } }) => i.rotina.id)).toEqual([ids.estadualAlfa]);
    expect(daAna.body.itens[0].responsavel.nome).toBe('Ana');
    const doBruno = await bruno.get('/api/interno/divergencias?minhaCarteira=true');
    expect(doBruno.body.itens).toHaveLength(0);
    const resolvidas = await admin.get('/api/interno/divergencias?status=RESOLVIDA');
    expect(resolvidas.body.total).toBe(3);
    expect(resolvidas.body.itens.some((i: { resolucao: string; resolvidaPor: string }) => i.resolucao === 'MANUAL' && i.resolvidaPor === 'Ana')).toBe(true);
    const cliente = await logar('cliente@alfa.test');
    expect((await cliente.get('/api/interno/divergencias')).status).toBe(403);
    expect((await cliente.get('/api/interno/conferencia')).status).toBe(403);
    // D252: o Fiscal só enxerga a própria carteira, mesmo sem marcar o filtro (e mesmo pedindo "minhaCarteira=false")
    expect((await bruno.get('/api/interno/divergencias')).body.itens).toHaveLength(0);
    expect((await bruno.get('/api/interno/divergencias?minhaCarteira=false')).body.itens).toHaveLength(0);
  });

  describe('área de conferência', () => {
    const item = (trecho: string) => prisma.itemConferencia.findFirstOrThrow({ where: { mensagem: { contains: trecho } } });

    it('lista os pendentes; o fiscal vê só os da carteira (sem empresa: Administrador)', async () => {
      const todos = await admin.get('/api/interno/conferencia');
      expect(todos.body.total).toBe(4);
      expect(todos.body.itens.map((i: { mensagem: string }) => i.mensagem).join(' | ')).toContain('Empresa não cadastrada');
      const doBruno = await bruno.get('/api/interno/conferencia?minhaCarteira=true');
      const titulos = doBruno.body.itens.map((i: { mensagem: string }) => i.mensagem).join(' | ');
      // D252: linha da importação sem empresa reconhecida não é de nenhuma carteira — o Fiscal não vê
      expect(titulos).not.toContain('Empresa não cadastrada');
      expect(titulos).toContain('não está configurada');
      expect(titulos).not.toContain('mais de uma rotina');
    });

    it('descartar exige motivo; a linha descartada aparece como tal ao reimportar', async () => {
      const desconhecida = await item('Empresa não cadastrada');
      // D252: o Fiscal não opera item sem empresa que não veio de um lote dele (404); o Gestor não opera a Conferência (403); o Administrador descarta (D320)
      expect((await bruno.post(`/api/interno/conferencia/${desconhecida.id}/descartar`, { motivo: 'Empresa encerrada, fora da carteira' })).status).toBe(404);
      expect((await gestor.post(`/api/interno/conferencia/${desconhecida.id}/descartar`, { motivo: 'Empresa encerrada, fora da carteira' })).status).toBe(403);
      expect((await admin.post(`/api/interno/conferencia/${desconhecida.id}/descartar`, { motivo: 'x' })).status).toBe(400);
      expect((await admin.post(`/api/interno/conferencia/${desconhecida.id}/descartar`, { motivo: 'Empresa encerrada, fora da carteira' })).status).toBe(200);
      const previa = await admin.upload('/api/interno/demandas/importacao/previa', { nome: 'demandas.csv', conteudo: planilha() });
      expect(previa.body.resumo.descartadas).toBe(1);
      expect(await prisma.auditLog.count({ where: { acao: 'conferencia.descartado' } })).toBe(1);
    });

    it('vincular manualmente aplica a situação; só na carteira; a reimportação usa o vínculo', async () => {
      const ambigua = await item('mais de uma rotina');
      // D252: item de outra carteira não existe para o Fiscal (404)
      expect((await bruno.post(`/api/interno/conferencia/${ambigua.id}/vincular`, { rotinaCompetenciaId: ids.estadualAlfa })).status).toBe(404);
      const r = await ana.post(`/api/interno/conferencia/${ambigua.id}/vincular`, { rotinaCompetenciaId: ids.estadualAlfa });
      expect(r.status).toBe(200);
      expect(r.body.resolucao).toContain('Vinculada a Empresa Alfa');
      expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.estadualAlfa } })).situacaoGestor).toBe('PENDENTE');
      const previa = await admin.upload('/api/interno/demandas/importacao/previa', { nome: 'demandas.csv', conteudo: planilha() });
      const linha3 = previa.body.linhas.find((l: { linha: number }) => l.linha === 3);
      expect(linha3.acao).toBe('SEM_MUDANCA');
      expect(linha3.avisos.join(' ')).toContain('vinculada manualmente');
    });

    it('reprocessar depois de corrigir o cadastro resolve o item', async () => {
      const iss = await item('não está configurada');
      const semCadastro = await admin.post(`/api/interno/conferencia/${iss.id}/reprocessar`);
      expect(semCadastro.body.resolvido).toBe(false);
      const tipos = Object.fromEntries((await prisma.tipoRotina.findMany()).map((t) => [t.codigo, t.id]));
      await admin.post(`/api/interno/empresas/${ids.beta}/rotinas`, { tipoRotinaId: tipos.ISS });
      await admin.post('/api/interno/competencias/abrir', { competencia, empresaIds: [ids.beta] });
      const r = await admin.post(`/api/interno/conferencia/${iss.id}/reprocessar`);
      expect(r.body).toMatchObject({ resolvido: true });
      expect((await prisma.itemConferencia.findUniqueOrThrow({ where: { id: iss.id } })).status).toBe('REPROCESSADO');
      const issBeta = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.beta, tipoRotina: { codigo: 'ISS' } } });
      expect(issBeta.situacaoGestor).toBe('PENDENTE');
    });
  });
});
