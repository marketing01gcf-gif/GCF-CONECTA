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

describe('resumo da empresa (etiquetas e próximo vencimento, D328)', () => {
  const hoje = '2026-12-07';

  it('conta cada situação e traz o vencimento mais próximo das rotinas em aberto', () => {
    const x = resumoEmpresa(
      [
        r({ status: 'AGUARDANDO_CLIENTE', vencimentoFiscal: '2026-12-10T00:00:00.000Z', prazoInterno: '2026-12-08T00:00:00.000Z' }),
        r({ status: 'EM_ANDAMENTO', vencimentoFiscal: '2026-12-20T00:00:00.000Z' }),
      ],
      hoje,
    );
    expect(x).toEqual({ abertas: 2, atrasadas: 0, comDivergencia: 0, doCliente: 1, proximoVencimento: '2026-12-10', dias: 3 });
  });

  it('rotina atrasada conta também como "do cliente"; o vencimento que já passou aparece com os dias negativos', () => {
    const x = resumoEmpresa(
      [
        r({ status: 'AGUARDANDO_CLIENTE', atraso: 'CLIENTE', vencimentoFiscal: '2026-12-04T00:00:00.000Z' }),
        r({ status: 'EM_ANDAMENTO', divergenciasAbertas: 1, divergenciaMaisGrave: 'CRITICA', vencimentoFiscal: '2026-12-15T00:00:00.000Z' }),
        r({ status: 'DISPONIVEL', vencimentoFiscal: '2026-12-01T00:00:00.000Z' }),
      ],
      hoje,
    );
    expect(x).toEqual({ abertas: 2, atrasadas: 1, comDivergencia: 1, doCliente: 1, proximoVencimento: '2026-12-04', dias: -3 });
  });

  it('divergência só informativa não vira etiqueta', () => {
    expect(resumoEmpresa([r({ divergenciasAbertas: 2, divergenciaMaisGrave: 'INFORMATIVA' })], hoje).comDivergencia).toBe(0);
  });

  it('tudo concluído: sem data; sem vencimento fiscal, vale o prazo interno', () => {
    expect(resumoEmpresa([r({ status: 'RECEBIMENTO_CONFIRMADO', vencimentoFiscal: '2026-12-20T00:00:00.000Z' })], hoje)).toMatchObject({ abertas: 0, proximoVencimento: null, dias: null });
    expect(resumoEmpresa([r({ status: 'PROGRAMADO', prazoInterno: '2026-12-07T00:00:00.000Z' })], hoje)).toMatchObject({ abertas: 1, proximoVencimento: '2026-12-07', dias: 0 });
  });
});
