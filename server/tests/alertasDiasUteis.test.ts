import cron from 'node-cron';
import { beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { tarefas } from '../src/jobs/agendador';
import { diasSemAlertaDepois, executarAlertasDiarios } from '../src/jobs/alertas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D610 — os alertas de prazos rodam às 9h15, só de segunda a sexta, no fuso de São Luís (pedido do T.I. de 30/12/2026).
 * Como não há rodada no sábado nem no domingo, a de sexta já traz o que seria avisado no fim de semana: ninguém é avisado
 * mais tarde do que a antecedência configurada, e nada é avisado duas vezes.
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
