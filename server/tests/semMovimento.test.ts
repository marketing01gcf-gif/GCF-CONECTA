import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { avaliarAlertasSemMovimento, calcularSequencias } from '../src/modules/movimento/semMovimento.service';
import { limparCacheConfig } from '../src/modules/config/config.service';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';
import { calcularDigitosCnpj } from '../../shared/cnpj';

/**
 * 8.11 — Alerta de empresa sem movimento (dados sintéticos). Formato do arquivo da automação:
 * UTF-8 com BOM, ";", cabeçalho cnpj;razao_social;competencia;situacao (CNPJ 14 dígitos sem máscara, AAAA-MM, SEM_MOVIMENTO).
 */
const csv = (linhas: string[], cab = 'cnpj;razao_social;competencia;situacao') => Buffer.from('﻿' + [cab, ...linhas].join('\r\n') + '\r\n', 'utf8');
const linha = (e: { cnpj: string; razaoSocial: string }, competencia: string) => `${e.cnpj};${e.razaoSocial.toUpperCase()};${competencia};SEM_MOVIMENTO`;

describe('8.11 — empresa sem movimento', () => {
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let cliente: ClienteHttp;
  const ids: Record<string, string> = {};
  let A: { id: string; cnpj: string; razaoSocial: string };
  let B: { id: string; cnpj: string; razaoSocial: string };
  let C: { id: string; cnpj: string; razaoSocial: string };
  let D: { id: string; cnpj: string; razaoSocial: string };

  const importar = async (conteudo: Buffer, etapa: 'previa' | 'confirmar' = 'confirmar', quem: ClienteHttp = admin) =>
    quem.upload(`/api/interno/movimento/importacao/${etapa}`, { nome: 'sem_movimento.csv', conteudo });
  const avisos = (usuarioId: string) => prisma.notificacao.count({ where: { usuarioId, titulo: { startsWith: 'Empresa sem movimento' } } });
  const situacao = async (empresaId: string) => (await admin.get(`/api/interno/empresas/${empresaId}/movimento`)).body;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    ids.gestor = (await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' })).id;
    ids.ana = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.bruno = (await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    A = await criarEmpresa({ razaoSocial: 'Comercial Alfa Ltda', responsavelFiscalId: ids.ana });
    B = await criarEmpresa({ razaoSocial: 'Comercial Beta Ltda', responsavelFiscalId: ids.ana });
    C = await criarEmpresa({ razaoSocial: 'Comercial Gama Ltda', responsavelFiscalId: ids.bruno });
    D = await criarEmpresa({ razaoSocial: 'Comercial Delta Ltda', responsavelFiscalId: ids.bruno });
    const u = await criarUsuario({ email: 'resp@alfa.test' });
    await vincular(u.id, A, 'RESPONSAVEL');
    ids.cliente = u.id;
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
    cliente = await logar('resp@alfa.test');

    // Rotina DAS da Alfa em 2026-07 (para a marcação manual e o filtro do painel)
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    for (const e of [A.id, B.id]) await admin.post(`/api/interno/empresas/${e}/rotinas`, { tipoRotinaId: das.id });
    for (const c of ['2026-05', '2026-07']) expect((await admin.post('/api/interno/competencias/abrir', { competencia: c })).status).toBe(200);
    const rotina = async (empresaId: string, mes: number) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, competencia: { ano: 2026, mes } } })).id;
    ids.rotinaA07 = await rotina(A.id, 7);
    ids.rotinaA05 = await rotina(A.id, 5);
  });

  it('formato do arquivo: cabeçalho exigido; linha inválida = erro; empresa inexistente vai para o relatório; CNPJ mascarado; prévia não grava', async () => {
    expect((await importar(csv([linha(A, '2026-04')], 'cnpj;competencia'), 'previa')).status).toBe(400);
    const fora = '998877660001' + calcularDigitosCnpj('998877660001');
    const r = await importar(
      csv([
        linha(A, '2026-04'),
        `12.345.678/0001-95;COM MASCARA;2026-04;SEM_MOVIMENTO`,
        `${B.cnpj};X;04/2026;SEM_MOVIMENTO`,
        `${B.cnpj};X;2026-04;COM_MOVIMENTO`,
        `${fora};EMPRESA FORA LTDA;2026-04;SEM_MOVIMENTO`,
        linha(A, '2026-04'),
      ]),
      'previa',
    );
    expect(r.status).toBe(200);
    const acoes = r.body.linhas.map((l: { acao: string }) => l.acao);
    expect(acoes).toEqual(['MARCAR', 'ERRO', 'ERRO', 'ERRO', 'SEM_EMPRESA', 'ERRO']);
    expect(r.body.linhas[1].erros[0]).toContain('14 dígitos, sem máscara');
    expect(r.body.linhas[4].cnpj).toBe(`99.***.***/****-${fora.slice(12)}`);
    expect(r.body.linhas[4].razaoSocial).toBe('EMPRESA FORA LTDA');
    expect(r.body.linhas[5].erros[0]).toContain('Linha repetida');
    // Nenhum CNPJ completo na resposta
    expect(JSON.stringify(r.body)).not.toMatch(/\d{14}/);
    expect(await prisma.movimentoCompetencia.count()).toBe(0);
    expect(await prisma.empresa.count({ where: { cnpj: fora } })).toBe(0);
  });

  it('sequência de 2 competências: sem alerta', async () => {
    const r = await importar(csv([linha(A, '2026-04'), linha(A, '2026-05'), linha(C, '2026-04')]));
    expect(r.status).toBe(200);
    expect(r.body.resultado.marcadas).toBe(3);
    const s = await situacao(A.id);
    expect(s.sequencia.meses).toBe(2);
    expect(s.alerta).toBe(false);
    // Gama: 04 marcada, 05 coberta pelo arquivo sem ela = teve movimento → sequência zerada
    expect((await calcularSequencias([C.id])).get(C.id)).toBeUndefined();
    expect(await avisos(ids.ana)).toBe(0);
  });

  it('sequência de 3: alerta, avisa o responsável fiscal UMA vez (reimportar e o job diário não repetem); gestor só com a configuração', async () => {
    const arquivo = csv([linha(A, '2026-06'), linha(B, '2026-06')]);
    const r = await importar(arquivo);
    expect(r.body.alertas.notificadas).toBe(1);
    const s = await situacao(A.id);
    expect(s.alerta).toBe(true);
    expect(s.sequencia).toMatchObject({ meses: 3, desde: '2026-04', ate: '2026-06' });
    expect(await avisos(ids.ana)).toBe(1);
    expect(await avisos(ids.gestor)).toBe(0);

    // Idempotente: "Já importado", nada muda, sem novo aviso
    const de_novo = await importar(arquivo);
    expect(de_novo.body.resultado).toMatchObject({ marcar: 0, jaImportadas: 2, marcadas: 0 });
    expect(await prisma.movimentoCompetencia.count({ where: { empresaId: A.id } })).toBe(3);
    await avaliarAlertasSemMovimento();
    expect(await avisos(ids.ana)).toBe(1);

    // Com "alertas.semMovimento.notificarGestor" ligada, os gestores também recebem
    expect((await admin.put('/api/interno/configuracoes/alertas.semMovimento.notificarGestor', { valor: true })).status).toBe(200);
    limparCacheConfig();
    try {
      await importar(csv([linha(D, '2026-04'), linha(D, '2026-05'), linha(D, '2026-06')]));
      expect(await avisos(ids.bruno)).toBe(1);
      expect(await avisos(ids.gestor)).toBe(1);
    } finally {
      await admin.put('/api/interno/configuracoes/alertas.semMovimento.notificarGestor', { valor: false });
      limparCacheConfig();
    }
  });

  it('número de meses configurável (padrão 3)', async () => {
    expect((await admin.put('/api/interno/configuracoes/alertas.semMovimento.meses', { valor: 4 })).status).toBe(200);
    limparCacheConfig();
    try {
      expect((await situacao(A.id)).alerta).toBe(false);
    } finally {
      await admin.put('/api/interno/configuracoes/alertas.semMovimento.meses', { valor: 3 });
      limparCacheConfig();
    }
    expect((await situacao(A.id)).alerta).toBe(true);
  });

  it('Visão geral (gestão), painel com filtro "Sem movimento há 3+ meses" e ficha mostram o alerta', async () => {
    const vg = await gestor.get('/api/interno/visao-geral?competencia=2026-07');
    expect(vg.body.gestao.semMovimento.meses).toBe(3);
    expect(vg.body.gestao.semMovimento.empresas.map((e: { id: string }) => e.id).sort()).toEqual([A.id, D.id].sort());

    const p = await gestor.get('/api/interno/painel?competencia=2026-07&semMovimento=true');
    expect(p.body.itens.map((i: { empresa: { id: string } }) => i.empresa.id)).toEqual([A.id]);
    expect(p.body.itens[0].semMovimento).toMatchObject({ meses: 3 });
    expect(p.body.resumo.semMovimento).toBe(1);
    const todos = await gestor.get('/api/interno/painel?competencia=2026-07');
    expect(todos.body.itens.find((i: { empresa: { id: string } }) => i.empresa.id === B.id).semMovimento).toBeNull();
  });

  it('um mês com movimento zera a sequência (arquivo da competência seguinte sem a empresa)', async () => {
    await importar(csv([linha(B, '2026-07')]));
    expect((await situacao(A.id)).alerta).toBe(false);
    expect((await situacao(A.id)).sequencia).toBeNull();
    expect((await situacao(B.id)).sequencia).toMatchObject({ meses: 2, desde: '2026-06', ate: '2026-07' });
  });

  it('marcação manual na rotina: com motivo, auditada, só na carteira; prevalece sobre o arquivo; sem repetir aviso da mesma sequência', async () => {
    // Bruno não tem a Alfa na carteira; motivo é obrigatório
    // D252: rotina de outra carteira não existe para o Fiscal (404)
    expect((await bruno.post(`/api/interno/rotinas/${ids.rotinaA07}/movimento`, { semMovimento: true, motivo: 'Cliente informou.' })).status).toBe(404);
    expect((await ana.post(`/api/interno/rotinas/${ids.rotinaA07}/movimento`, { semMovimento: true, motivo: '' })).status).toBe(400);

    const r = await ana.post(`/api/interno/rotinas/${ids.rotinaA07}/movimento`, { semMovimento: true, motivo: 'Cliente informou que não faturou em julho.' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ competencia: '2026-07', semMovimento: true, origem: 'MANUAL', alteradoPor: 'Ana' });
    expect(r.body.alerta).toMatchObject({ meses: 4, desde: '2026-04' });
    // Mesma sequência (começa em 04/2026): não avisa de novo
    expect(await avisos(ids.ana)).toBe(1);
    // Duplo clique: não grava/audita outra vez
    await ana.post(`/api/interno/rotinas/${ids.rotinaA07}/movimento`, { semMovimento: true, motivo: 'Cliente informou que não faturou em julho.' });
    expect(await prisma.auditLog.count({ where: { acao: 'movimento.marcado_sem_movimento', empresaId: A.id } })).toBe(1);

    // Desmarcar maio (teve movimento): a sequência passa a ser 06–07 (2) → sem alerta
    const d = await ana.post(`/api/interno/rotinas/${ids.rotinaA05}/movimento`, { semMovimento: false, motivo: 'Houve nota fiscal em maio.' });
    expect(d.status).toBe(200);
    expect((await situacao(A.id)).sequencia).toMatchObject({ meses: 2, desde: '2026-06' });
    expect(await prisma.auditLog.count({ where: { acao: 'movimento.desmarcado', empresaId: A.id } })).toBe(1);

    // Reimportar o arquivo que marcava maio não desfaz a decisão da equipe
    const re = await importar(csv([linha(A, '2026-05')]));
    expect(re.body.resultado.manuaisMantidas).toBe(1);
    expect((await prisma.movimentoCompetencia.findFirstOrThrow({ where: { empresaId: A.id, competencia: '2026-05' } })).semMovimento).toBe(false);
  });

  it('cliente nunca vê: sem aviso, sem campo na API do cliente e sem acesso às rotas', async () => {
    expect(await prisma.notificacao.count({ where: { usuarioId: ids.cliente, titulo: { contains: 'movimento' } } })).toBe(0);
    const respostas = [
      await cliente.get(`/api/cliente/empresas/${A.id}`),
      await cliente.get(`/api/cliente/empresas/${A.id}/dashboard`),
      await cliente.get(`/api/cliente/empresas/${A.id}/rotinas/${ids.rotinaA07}`),
      await cliente.get(`/api/notificacoes?empresaId=${A.id}`),
    ];
    for (const r of respostas) {
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.body)).not.toMatch(/semMovimento|sem movimento|movimento/i);
    }
    expect((await cliente.get(`/api/interno/empresas/${A.id}/movimento`)).status).toBe(403);
    expect((await cliente.upload('/api/interno/movimento/importacao/previa', { nome: 'sem_movimento.csv', conteudo: csv([linha(A, '2026-07')]) })).status).toBe(403);
    // Só o Administrador importa (D320): nem o Fiscal, nem o Gestor
    expect((await importar(csv([linha(A, '2026-07')]), 'previa', ana)).status).toBe(403);
    expect((await importar(csv([linha(A, '2026-07')]), 'previa', gestor)).status).toBe(403);
  });
});
