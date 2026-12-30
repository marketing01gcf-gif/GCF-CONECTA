import cron from 'node-cron';
import { beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { tarefas } from '../src/jobs/agendador';
import { diasSemAlertaDepois, executarAlertasDiarios, executarAlertasDoDia, feriadosDoAlerta } from '../src/jobs/alertas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D610 — os alertas de prazos rodam às 9h15, só de segunda a sexta, no fuso de São Luís (pedido do T.I. de 30/12/2026).
 * Como não há rodada no sábado nem no domingo, a de sexta já traz o que seria avisado no fim de semana: ninguém é avisado
 * mais tarde do que a antecedência configurada, e nada é avisado duas vezes.
 *
 * D614 — a rodada também não acontece em feriado cadastrado em Configurações › Feriados (qualquer abrangência): a do dia útil
 * anterior já adianta, e a do dia útil seguinte avisa o que faltar.
 */
const iso = (d: Date) => d.toISOString().slice(0, 10);
const dia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);

describe('D610 — alertas de prazos: 9h15, de segunda a sexta', () => {
  it('o agendamento é 9h15, de segunda a sexta, no fuso de São Luís (UTC−3)', () => {
    const alertas = tarefas.find((t) => t.nome === 'alertas-diarios')!;
    // minuto 15, hora 9, qualquer dia do mês, qualquer mês, dias da semana 1 a 5 (segunda a sexta)
    expect(alertas.expressao).toBe('15 9 * * 1-5');
    expect(cron.validate(alertas.expressao)).toBe(true);
    expect(alertas.quando).toBe('De segunda a sexta, às 9h15');
    const fuso = new Intl.DateTimeFormat('en-US', { timeZone: env.TZ_APLICACAO, timeZoneName: 'longOffset' }).format(dia('2026-12-30'));
    expect(fuso).toContain('GMT-03:00');
  });

  it('só a sexta leva dias a mais (2); o sábado, se alguém executar à mão, 1', () => {
    // 07/12/2026 é segunda-feira
    const semana = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
    expect(semana.map((d) => diasSemAlertaDepois(dia(d)))).toEqual([0, 0, 0, 0, 2, 1, 0]);
  });

  describe('a rodada de sexta cobre o fim de semana', () => {
    let uResp: string;
    let sexta: Date;
    const avisos = () => prisma.notificacao.findMany({ where: { usuarioId: uResp, tipo: 'VENCIMENTO_PROXIMO' } });

    beforeAll(async () => {
      await limparBanco();
      await garantirCatalogoPadrao();
      await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
      const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
      const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
      uResp = (await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' })).id;
      await vincular(uResp, alfa, 'RESPONSAVEL');
      const admin: ClienteHttp = await logar('admin@gcf.test');
      const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
      await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id] });
      await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
      await prisma.rotinaCompetencia.updateMany({ where: { empresaId: alfa.id }, data: { status: 'EM_ANDAMENTO' } });
      // Antecedência de 1 dia: sem os dias a mais, a guia de segunda só seria avisada no domingo
      expect((await admin.put('/api/interno/configuracoes/alertas.diasAntecedencia', { valor: 1 })).status).toBe(200);

      // A próxima sexta-feira e a guia que vence na segunda seguinte
      sexta = somarDias(hoje(), 1);
      while (sexta.getUTCDay() !== 5) sexta = somarDias(sexta, 1);
      const rotina = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } });
      const ana = await logar('ana@gcf.test');
      const guia = await ana.upload(`/api/interno/rotinas/${rotina.id}/entregas`, { nome: 'guia.pdf', conteudo: Buffer.concat([PDF, Buffer.from('segunda')]) }, { tipo: 'GUIA', titulo: 'Guia que vence na segunda', vencimento: iso(somarDias(sexta, 3)) });
      expect(guia.status, JSON.stringify(guia.body)).toBe(201);
    });

    it('sem os dias a mais, a sexta não avisa a guia de segunda (era o que aconteceria com a rodada só nos dias úteis)', async () => {
      expect((await executarAlertasDiarios(sexta)).vencimentos).toBe(0);
      expect(await avisos()).toHaveLength(0);
    });

    it('com os dias a mais, a sexta avisa; a segunda não repete', async () => {
      const naSexta = await executarAlertasDiarios(sexta, { diasAMais: diasSemAlertaDepois(sexta) });
      expect(naSexta.vencimentos).toBe(1);
      const [aviso, ...outros] = await avisos();
      expect(outros).toHaveLength(0);
      expect(aviso.mensagem).toContain('Guia que vence na segunda');

      const segunda = somarDias(sexta, 3);
      expect((await executarAlertasDiarios(segunda, { diasAMais: diasSemAlertaDepois(segunda) })).vencimentos).toBe(0);
      expect(await avisos()).toHaveLength(1);
    });
  });
});

describe('D614 — os alertas pulam os feriados cadastrados em Configurações', () => {
  const feriado = (...dias: string[]) => new Map(dias.map((d) => [dia(d).getTime(), 'Feriado de teste'] as const));

  it('o aviso da tela diz que a rotina não roda em feriado cadastrado', () => {
    const alertas = tarefas.find((t) => t.nome === 'alertas-diarios')!;
    expect(alertas.observacao).toContain('nem em feriado cadastrado em Feriados');
  });

  it('os dias a mais contam os dias seguidos sem rodada: fim de semana e feriado', () => {
    // 07/12/2026 é segunda-feira. Sem feriado, nada muda (D610).
    expect(diasSemAlertaDepois(dia('2026-12-08'), feriado())).toBe(0);
    // véspera de feriado no meio da semana
    expect(diasSemAlertaDepois(dia('2026-12-08'), feriado('2026-12-09'))).toBe(1);
    // quinta com feriado na sexta: sexta, sábado e domingo
    expect(diasSemAlertaDepois(dia('2026-12-10'), feriado('2026-12-11'))).toBe(3);
    // sexta com feriado na segunda: sábado, domingo e segunda
    expect(diasSemAlertaDepois(dia('2026-12-11'), feriado('2026-12-14'))).toBe(3);
    // feriado que não vem logo em seguida não conta
    expect(diasSemAlertaDepois(dia('2026-12-08'), feriado('2026-12-10'))).toBe(0);
    // cadastro errado (um mês inteiro de feriados): há um teto
    const mes = feriado(...Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`));
    expect(diasSemAlertaDepois(dia('2026-12-31'), mes)).toBe(10);
  });

  describe('feriado na quinta-feira', () => {
    let uResp: string;
    let quarta: Date;
    let quinta: Date;
    let sexta: Date;
    let ana: ClienteHttp;
    let rotinaBeta: string;
    const avisos = () => prisma.notificacao.findMany({ where: { usuarioId: uResp, tipo: 'VENCIMENTO_PROXIMO' }, orderBy: { criadoEm: 'asc' } });
    const guia = (rotinaId: string, titulo: string, vencimento: Date) =>
      ana.upload(`/api/interno/rotinas/${rotinaId}/entregas`, { nome: 'guia.pdf', conteudo: Buffer.concat([PDF, Buffer.from(titulo)]) }, { tipo: 'GUIA', titulo, vencimento: iso(vencimento) });

    beforeAll(async () => {
      await limparBanco();
      await prisma.feriado.deleteMany();
      await garantirCatalogoPadrao();
      await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
      const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
      const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
      const beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: uAna.id });
      uResp = (await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' })).id;
      await vincular(uResp, alfa, 'RESPONSAVEL');
      await vincular(uResp, beta, 'RESPONSAVEL');
      const admin = await logar('admin@gcf.test');
      const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
      await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id, beta.id] });
      await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
      await prisma.rotinaCompetencia.updateMany({ data: { status: 'EM_ANDAMENTO' } });
      expect((await admin.put('/api/interno/configuracoes/alertas.diasAntecedencia', { valor: 1 })).status).toBe(200);

      // A próxima quarta-feira; a quinta é feriado, cadastrado pela tela de Configurações (municipal, de outra cidade:
      // vale qualquer feriado cadastrado)
      quarta = somarDias(hoje(), 1);
      while (quarta.getUTCDay() !== 3) quarta = somarDias(quarta, 1);
      quinta = somarDias(quarta, 1);
      sexta = somarDias(quarta, 2);
      const cadastro = await admin.post('/api/interno/feriados', { data: iso(quinta), nome: 'Aniversário da cidade', abrangencia: 'MUNICIPAL', uf: 'SP', municipio: 'Campinas' });
      expect(cadastro.status, JSON.stringify(cadastro.body)).toBe(201);

      ana = await logar('ana@gcf.test');
      const rotinaAlfa = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } });
      rotinaBeta = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: beta.id } })).id;
      // Com 1 dia de antecedência, a guia de sexta seria avisada na quinta, que é feriado
      expect((await guia(rotinaAlfa.id, 'Guia que vence na sexta', sexta)).status).toBe(201);
    });

    it('a véspera do feriado já avisa o que seria avisado no feriado', async () => {
      expect(diasSemAlertaDepois(quarta, await feriadosDoAlerta(quarta))).toBe(1);
      const r = await executarAlertasDoDia(quarta);
      expect(r).toMatchObject({ vencimentos: 1 });
      const [aviso, ...outros] = await avisos();
      expect(outros).toHaveLength(0);
      expect(aviso.mensagem).toContain('Guia que vence na sexta');
    });

    it('no feriado a rotina não roda, mesmo com algo novo para avisar', async () => {
      // guia publicada depois da rodada de quarta
      expect((await guia(rotinaBeta, 'Guia publicada no feriado', sexta)).status).toBe(201);
      const r = await executarAlertasDoDia(quinta);
      expect(r).toEqual({ ignorado: 'feriado cadastrado (Aniversário da cidade): os alertas saem no próximo dia útil' });
      expect(await avisos()).toHaveLength(1);
    });

    it('o dia útil seguinte avisa o que faltou, sem repetir', async () => {
      expect(await executarAlertasDoDia(sexta)).toMatchObject({ vencimentos: 1 });
      const todos = await avisos();
      expect(todos).toHaveLength(2);
      expect(todos[1].mensagem).toContain('Guia publicada no feriado');
      expect(todos[1].mensagem).not.toContain('Guia que vence na sexta');
    });

    it('o botão "Executar agora" do Administrador roda mesmo no feriado', async () => {
      const r = await executarAlertasDoDia(quinta, { manual: true });
      expect(r).toHaveProperty('vencimentos', 0);
      expect(await avisos()).toHaveLength(2);
    });
  });
});
