import { describe, expect, it } from 'vitest';
import { resumoEmpresa, statusPrincipal, type RotinaParaResumo } from './statusPrincipal';

const r = (o: Partial<RotinaParaResumo>): RotinaParaResumo => ({
  status: 'EM_ANDAMENTO',
  atraso: null,
  divergenciasAbertas: 0,
  divergenciaMaisGrave: null,
  prazoInterno: null,
  vencimentoFiscal: null,
  ...o,
});

describe('status principal da rotina (um só, o mais importante)', () => {
  it('prioridade: Atrasada > Divergência > Depende do cliente > Em andamento > Disponível > Concluída', () => {
    expect(statusPrincipal(r({ atraso: 'CLIENTE', status: 'AGUARDANDO_CLIENTE', divergenciasAbertas: 2, divergenciaMaisGrave: 'CRITICA' })).rotulo).toBe('Atrasada');
    expect(statusPrincipal(r({ status: 'AGUARDANDO_CLIENTE', divergenciasAbertas: 1, divergenciaMaisGrave: 'CRITICA' })).rotulo).toBe('Divergência crítica');
    expect(statusPrincipal(r({ status: 'AGUARDANDO_CLIENTE', divergenciasAbertas: 1, divergenciaMaisGrave: 'ATENCAO' })).rotulo).toBe('Divergência');
    expect(statusPrincipal(r({ status: 'AGUARDANDO_CLIENTE' })).rotulo).toBe('Depende do cliente');
    expect(statusPrincipal(r({ status: 'DOCUMENTOS_EM_ANALISE' })).rotulo).toBe('Em andamento');
    expect(statusPrincipal(r({ status: 'EM_ANDAMENTO' })).chave).toBe('EM_ANDAMENTO');
    expect(statusPrincipal(r({ status: 'PROGRAMADO' }))).toEqual({ chave: 'EM_ANDAMENTO', rotulo: 'Programada', cor: 'cinza' });
    expect(statusPrincipal(r({ status: 'DISPONIVEL' })).rotulo).toBe('Disponível');
    expect(statusPrincipal(r({ status: 'RECEBIMENTO_CONFIRMADO' })).rotulo).toBe('Concluída');
  });

  it('divergência só informativa não passa na frente (fica nos detalhes)', () => {
    expect(statusPrincipal(r({ status: 'AGUARDANDO_CLIENTE', divergenciasAbertas: 3, divergenciaMaisGrave: 'INFORMATIVA' })).rotulo).toBe('Depende do cliente');
    expect(statusPrincipal(r({ status: 'DISPONIVEL', divergenciasAbertas: 1, divergenciaMaisGrave: 'INFORMATIVA' })).rotulo).toBe('Disponível');
  });
});

describe('alerta resumido da empresa', () => {
  const hoje = '2026-12-07';

  it('"2 rotinas · 1 pendente do cliente · vence 10/12" (próximo vencimento das rotinas não concluídas)', () => {
    const x = resumoEmpresa(
      [
        r({ status: 'AGUARDANDO_CLIENTE', vencimentoFiscal: '2026-12-10T00:00:00.000Z', prazoInterno: '2026-12-08T00:00:00.000Z' }),
        r({ status: 'EM_ANDAMENTO', vencimentoFiscal: '2026-12-20T00:00:00.000Z' }),
      ],
      hoje,
    );
    expect(x.texto).toBe('2 rotinas · 1 pendente do cliente · vence 10/12');
    expect(x.pior.rotulo).toBe('Depende do cliente');
  });

  it('atrasadas e divergências entram no resumo; a cor vem do status mais grave', () => {
    const x = resumoEmpresa(
      [
        r({ status: 'AGUARDANDO_CLIENTE', atraso: 'CLIENTE', vencimentoFiscal: '2026-12-01T00:00:00.000Z' }),
        r({ status: 'EM_ANDAMENTO', divergenciasAbertas: 1, divergenciaMaisGrave: 'CRITICA', vencimentoFiscal: '2026-12-15T00:00:00.000Z' }),
        r({ status: 'DISPONIVEL', vencimentoFiscal: '2026-12-09T00:00:00.000Z' }),
      ],
      hoje,
    );
    expect(x.texto).toBe('3 rotinas · 1 atrasada · 1 com divergência · 1 pendente do cliente · vence 15/12');
    expect(x.pior.chave).toBe('ATRASADA');
    expect(x.atrasadas).toBe(1);
  });

  it('tudo concluído e uma rotina só (singular)', () => {
    expect(resumoEmpresa([r({ status: 'RECEBIMENTO_CONFIRMADO', vencimentoFiscal: '2026-12-20T00:00:00.000Z' })], hoje).texto).toBe('1 rotina · tudo concluído');
    expect(resumoEmpresa([r({ status: 'PROGRAMADO', prazoInterno: '2026-12-07T00:00:00.000Z' })], hoje).texto).toBe('1 rotina · vence 07/12');
  });
});
