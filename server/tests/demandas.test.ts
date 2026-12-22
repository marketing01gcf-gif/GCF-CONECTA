import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { limparCacheConfig } from '../src/modules/config/config.service';
import { hoje, somarDias, somarMeses } from '../src/lib/datas';
import { calcularDigitosCnpj, formatarCnpj } from '../../shared/cnpj';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

describe('Bloco 3 — importação de demandas e conferência', () => {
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

  it('confirmação: atualiza a situação do gestor, envia o resto à conferência', async () => {
    const r = await admin.upload('/api/interno/demandas/importacao/confirmar', { nome: 'demandas.csv', conteudo: planilha() });
    expect(r.status).toBe(200);
    expect(r.body.resultado).toMatchObject({ atualizadas: 3, conferencia: 4, novasNaConferencia: 4, erros: 3 });
    const das = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.dasAlfa } });
    expect(das).toMatchObject({ situacaoGestor: 'CONCLUIDO_INFORMADO', situacaoGestorOrigem: 'planilha:demandas.csv', idExternoGestor: 'T-1', status: 'PROGRAMADO' });
    expect(das.situacaoGestorData).not.toBeNull();
    expect(await prisma.itemConferencia.count({ where: { status: 'PENDENTE', origem: 'DEMANDA' } })).toBe(4);
    expect(await prisma.auditLog.count({ where: { acao: 'demanda.importacao' } })).toBe(1);
  });

  it('reimportar é idempotente: não duplica rotinas nem itens de conferência', async () => {
    const r = await admin.upload('/api/interno/demandas/importacao/confirmar', { nome: 'demandas.csv', conteudo: planilha() });
    expect(r.body.resultado).toMatchObject({ atualizadas: 0, semMudanca: 3, conferencia: 4, novasNaConferencia: 0 });
    expect(await prisma.itemConferencia.count()).toBe(4);
    expect((await prisma.itemConferencia.findFirstOrThrow()).ocorrencias).toBe(2);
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
