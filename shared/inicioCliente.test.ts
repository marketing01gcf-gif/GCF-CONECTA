import { describe, expect, it } from 'vitest';
import { ETAPAS_DO_CLIENTE, type AcaoEtapaDoCliente, type EtapaDoCliente } from './etapaCliente';
import {
  acaoDaRotina,
  contarRotinasPorFiltro,
  FILTROS_GERAIS,
  FILTROS_POR_PASSO,
  guiasParaPagar,
  lerFiltroRotinas,
  outrosDocumentosPendentes,
  proximosPrazos,
  rotinasDoFiltro,
  type RotinaDoInicio,
} from './inicioCliente';

type Rotina = RotinaDoInicio & { id: string };
const rotina = (id: string, etapa: EtapaDoCliente, o: Partial<RotinaDoInicio> & { acao?: AcaoEtapaDoCliente } = {}): Rotina => {
  const { acao = null, ...resto } = o;
  return { id, etapaCliente: { etapa, acao }, atraso: null, dependeDoCliente: false, podeConfirmar: false, documentosEmAtraso: false, prazoEnvio: null, entregas: [], ...resto };
};
const ids = (lista: Rotina[]) => lista.map((r) => r.id);

describe('D400 — recortes das rotinas (cartões do Início e tela Rotinas)', () => {
  const rotinas = [
    rotina('sem-prazo', 'ENVIAR_DOCUMENTOS', { dependeDoCliente: true }),
    rotina('prazo-longe', 'ENVIAR_DOCUMENTOS', { dependeDoCliente: true, prazoEnvio: '2026-12-20T00:00:00.000Z' }),
    rotina('prazo-perto', 'ENVIAR_DOCUMENTOS', { dependeDoCliente: true, prazoEnvio: '2026-12-12T00:00:00.000Z' }),
    rotina('vencida', 'ENVIAR_DOCUMENTOS', { dependeDoCliente: true, documentosEmAtraso: true, atraso: 'CLIENTE', prazoEnvio: '2026-12-05T00:00:00.000Z' }),
    rotina('trabalhando', 'ESCRITORIO_TRABALHANDO'),
    rotina('trabalhando-atrasada', 'ESCRITORIO_TRABALHANDO', { atraso: 'INTERNO' }),
    rotina('falta-pagar', 'GUIA_DISPONIVEL'),
    rotina('paga', 'CONCLUIDO', { entregas: [{ pagamento: { status: 'COMPROVANTE_ANEXADO', controle: true } }] }),
    rotina('paga-sem-comprovante', 'CONCLUIDO', { entregas: [{ pagamento: { status: 'INFORMADO', controle: true } }] }),
    rotina('paga-guia-antiga-substituida', 'CONCLUIDO', { entregas: [{ substituida: true, pagamento: { status: 'INFORMADO', controle: true } }, { pagamento: { status: 'CONFERIDO', controle: true } }] }),
  ];

  it('o número de cada cartão ou filtro é sempre o tamanho da lista que ele abre', () => {
    const contagem = contarRotinasPorFiltro(rotinas);
    for (const f of [...FILTROS_GERAIS, ...FILTROS_POR_PASSO]) expect(contagem[f], f).toBe(rotinasDoFiltro(rotinas, f).length);
    expect(contagem.todas).toBe(rotinas.length);
    expect(ETAPAS_DO_CLIENTE.reduce((n, e) => n + contagem[e], 0)).toBe(rotinas.length);
  });

  it('"Depende de você": prazo vencido primeiro, depois o mais próximo, e sem prazo no fim', () => {
    expect(ids(rotinasDoFiltro(rotinas, 'depende'))).toEqual(['vencida', 'prazo-perto', 'prazo-longe', 'sem-prazo']);
  });

  it('"Em dia" não inclui rotina atrasada, guia por pagar nem pagamento sem comprovante', () => {
    expect(ids(rotinasDoFiltro(rotinas, 'em-dia'))).toEqual(['trabalhando', 'paga', 'paga-guia-antiga-substituida']);
    expect(ids(rotinasDoFiltro(rotinas, 'atrasadas'))).toEqual(['vencida', 'trabalhando-atrasada']);
  });

  it('?filtro= do endereço: aceita o nome do passo em minúsculas e ignora valor desconhecido', () => {
    expect(lerFiltroRotinas('depende')).toBe('depende');
    expect(lerFiltroRotinas('enviar-documentos')).toBe('ENVIAR_DOCUMENTOS');
    expect(lerFiltroRotinas('GUIA_DISPONIVEL')).toBe('GUIA_DISPONIVEL');
    for (const v of [null, undefined, '', 'inexistente', '__proto__']) expect(lerFiltroRotinas(v)).toBe('todas');
  });
});

describe('D402 — ação principal da rotina', () => {
  const guia = (podeConfirmar: boolean) => rotina('g', 'GUIA_DISPONIVEL', { acao: 'BAIXAR', dependeDoCliente: true, podeConfirmar });

  it('"Confirmar recebimento" só depois de abrir a guia; antes, a ação é abrir', () => {
    expect(acaoDaRotina(guia(false), true)).toBe('ABRIR');
    expect(acaoDaRotina(guia(true), true)).toBe('CONFIRMAR');
  });

  it('"Enviar agora" só para quem envia documentos', () => {
    const r = rotina('d', 'ENVIAR_DOCUMENTOS', { acao: 'ENVIAR_DOCUMENTOS', dependeDoCliente: true });
    expect(acaoDaRotina(r, true)).toBe('ENVIAR');
    expect(acaoDaRotina(r, false)).toBe('DETALHES');
  });
});

describe('D400 — avisos e totais do Início', () => {
  it('outros documentos a enviar: os de outra competência e os opcionais, que não estão no "Depende de você"', () => {
    const espera = rotina('espera', 'ENVIAR_DOCUMENTOS', { dependeDoCliente: true, documentosPendentes: 2 });
    const comOpcional = rotina('opcional', 'ESCRITORIO_TRABALHANDO', { documentosPendentes: 1 });
    const total = (documentosPendentes: number, complementosSolicitados: number) => ({ pendencias: { documentosPendentes, complementosSolicitados } });
    expect(outrosDocumentosPendentes({ rotinas: [espera], painel: total(2, 0) })).toBe(0);
    expect(outrosDocumentosPendentes({ rotinas: [espera], painel: total(3, 1) })).toBe(2); // de outra competência
    expect(outrosDocumentosPendentes({ rotinas: [espera, comOpcional], painel: total(2, 1) })).toBe(1); // complemento de um envio avulso
    expect(outrosDocumentosPendentes({ rotinas: [espera, comOpcional], painel: { pendencias: null } })).toBe(0); // o perfil não vê pedidos
  });

  it('guias para pagar: vencidas primeiro, e o total não depende do corte da lista', () => {
    const r = guiasParaPagar({ pagamentos: [{ id: 'a' }, { id: 'b', vencida: true }, { id: 'c' }], resumo: { pagamentosPendentes: 60, guiasVencidas: 1 } });
    expect(r.guias.map((g) => g.id)).toEqual(['b', 'a', 'c']);
    expect(r).toMatchObject({ total: 61, vencidas: 1 });
    expect(guiasParaPagar({ resumo: {} })).toEqual({ guias: [], total: 0, vencidas: 0 });
  });

  it('próximos prazos: o número é o tamanho da lista, e conta os vencidos', () => {
    expect(proximosPrazos({ prazos: [{ atrasado: true, concluido: false }, { atrasado: false, concluido: false }] })).toMatchObject({ total: 2, vencidos: 1 });
    expect(proximosPrazos(undefined)).toEqual({ prazos: [], total: 0, vencidos: 0 });
  });
});
