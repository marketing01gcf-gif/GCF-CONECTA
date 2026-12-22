import { describe, expect, it } from 'vitest';
import { ROTULO_STATUS_ROTINA, STATUS_ROTINA } from './dominio';
import { etapaDoCliente, listarTitulos, textoFaltamDocumentos, type EntradaEtapaDoCliente } from './etapaCliente';

/** Responsável da empresa: vê e envia documentos, vê guias. */
const responsavel = { veDocumentos: true, podeEnviarDocumentos: true, veEntregas: true };
/** Financeiro: não vê pedidos de documentos. */
const financeiro = { veDocumentos: false, podeEnviarDocumentos: false, veEntregas: true };
/** Administrativo: não vê guias. */
const administrativo = { veDocumentos: true, podeEnviarDocumentos: true, veEntregas: false };

const base = (e: Partial<EntradaEtapaDoCliente> & { status: string }): EntradaEtapaDoCliente => ({ documentosPendentes: [], ...responsavel, ...e });

const extrato = { titulo: 'Extrato bancário', obrigatorio: true };
const notas = { titulo: 'Notas fiscais de entrada', obrigatorio: true };
const faturamento = { titulo: 'Relatório de faturamento', obrigatorio: false };

describe('etapaDoCliente — os 4 passos na linguagem do cliente', () => {
  it('Aguardando cliente → "Enviar documentos", com o que falta e "Enviar agora"', () => {
    const e = etapaDoCliente(base({ status: 'AGUARDANDO_CLIENTE', documentosPendentes: [extrato, notas, faturamento] }));
    expect(e).toMatchObject({ etapa: 'ENVIAR_DOCUMENTOS', numero: 1, titulo: 'Enviar documentos', situacao: 'Aguardando seus documentos.', acao: 'ENVIAR_DOCUMENTOS', dependeDeVoce: true });
    // Só os obrigatórios entram no "faltam"
    expect(e.faltam).toEqual(['Extrato bancário', 'Notas fiscais de entrada']);
    expect(e.proximoPasso).toBe('Faltam 2 documentos: Extrato bancário e Notas fiscais de entrada.');
  });

  it('documento obrigatório pendente com a apuração já iniciada também é "Enviar documentos"', () => {
    const e = etapaDoCliente(base({ status: 'EM_ANDAMENTO', documentosPendentes: [extrato] }));
    expect(e.etapa).toBe('ENVIAR_DOCUMENTOS');
    expect(e.proximoPasso).toBe('Falta 1 documento: Extrato bancário.');
  });

  it('Aguardando cliente sem pedido em aberto: pede contato, sem botão de envio', () => {
    const e = etapaDoCliente(base({ status: 'AGUARDANDO_CLIENTE' }));
    expect(e.etapa).toBe('ENVIAR_DOCUMENTOS');
    expect(e.acao).toBeNull();
    expect(e.faltam).toEqual([]);
  });

  it('Financeiro (não vê pedidos de documentos): mesmo passo, sem a lista nem o botão', () => {
    const e = etapaDoCliente(base({ status: 'AGUARDANDO_CLIENTE', documentosPendentes: [extrato], ...financeiro }));
    expect(e.etapa).toBe('ENVIAR_DOCUMENTOS');
    expect(e.faltam).toEqual([]);
    expect(e.acao).toBeNull();
    expect(e.proximoPasso).not.toContain('Extrato');
  });

  it('Programado, Documentos em análise e Em andamento → "Escritório trabalhando"', () => {
    for (const status of ['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO']) {
      const e = etapaDoCliente(base({ status }));
      expect(e).toMatchObject({ etapa: 'ESCRITORIO_TRABALHANDO', numero: 2, titulo: 'Escritório trabalhando', acao: null, dependeDeVoce: false });
    }
    expect(etapaDoCliente(base({ status: 'DOCUMENTOS_EM_ANALISE' })).situacao).toBe('Recebemos seus documentos. O escritório está conferindo.');
  });

  it('só documento opcional pendente: escritório trabalhando, com o convite para enviar', () => {
    const e = etapaDoCliente(base({ status: 'PROGRAMADO', documentosPendentes: [faturamento] }));
    expect(e.etapa).toBe('ESCRITORIO_TRABALHANDO');
    expect(e.proximoPasso).toContain('Relatório de faturamento (opcional)');
    expect(e.acao).toBe('ENVIAR_DOCUMENTOS');
    // Quem não vê os pedidos não recebe o convite
    expect(etapaDoCliente(base({ status: 'PROGRAMADO', documentosPendentes: [faturamento], ...financeiro })).proximoPasso).not.toContain('faturamento');
  });

  it('Disponível → "Guia disponível" com baixar e confirmar', () => {
    const e = etapaDoCliente(base({ status: 'DISPONIVEL', etapaReal: 'ENVIADO', temGuia: true, podeConfirmar: true }));
    expect(e).toMatchObject({ etapa: 'GUIA_DISPONIVEL', numero: 3, titulo: 'Guia disponível', acao: 'BAIXAR', dependeDeVoce: true });
    expect(e.proximoPasso).toBe('Baixe a guia e confirme o recebimento.');
  });

  it('entrega que não é guia: "Documento disponível"', () => {
    const e = etapaDoCliente(base({ status: 'DISPONIVEL', etapaReal: 'ENVIADO', temGuia: false, podeConfirmar: true }));
    expect(e.etapa).toBe('GUIA_DISPONIVEL');
    expect(e.titulo).toBe('Documento disponível');
    expect(e.proximoPasso).toBe('Baixe o documento e confirme o recebimento.');
  });

  it('recebimento confirmado com pagamento pendente continua em "Guia disponível" (informar pagamento)', () => {
    const e = etapaDoCliente(base({ status: 'RECEBIMENTO_CONFIRMADO', etapaReal: 'PAGAMENTO_PENDENTE', temGuia: true, podeInformarPagamento: true }));
    expect(e.etapa).toBe('GUIA_DISPONIVEL');
    expect(e.proximoPasso).toBe('Pague a guia até o vencimento e informe o pagamento aqui no portal.');
    expect(e.dependeDeVoce).toBe(false);
  });

  it('D520 — guia vencida sem pagamento volta para o escritório: nada a baixar, e quem já pagou envia o comprovante', () => {
    const vencida = { status: 'DISPONIVEL', etapaReal: 'VISUALIZADO', temGuia: true, guiaVencida: true } as const;
    const e = etapaDoCliente(base({ ...vencida, podeInformarPagamento: true }));
    expect(e).toMatchObject({ etapa: 'ESCRITORIO_TRABALHANDO', acao: null, dependeDeVoce: false });
    expect(e.proximoPasso).toContain('com juros e novo vencimento. Se você já pagou, envie o comprovante');
    expect(etapaDoCliente(base(vencida)).proximoPasso).not.toContain('comprovante');
  });

  it('Administrativo (não vê guias): sabe que a guia saiu, sem "baixar"', () => {
    const e = etapaDoCliente(base({ status: 'DISPONIVEL', etapaReal: 'ENVIADO', temGuia: true, ...administrativo }));
    expect(e.etapa).toBe('GUIA_DISPONIVEL');
    expect(e.acao).toBeNull();
    expect(e.dependeDeVoce).toBe(false);
  });

  it('D357: guia paga → "Pago"; recebimento confirmado sem nada a pagar → "Recebimento confirmado"', () => {
    expect(etapaDoCliente(base({ status: 'RECEBIMENTO_CONFIRMADO', etapaReal: 'RECEBIDO' }))).toMatchObject({
      etapa: 'CONCLUIDO',
      numero: 4,
      titulo: 'Recebimento confirmado',
      situacao: 'Tudo certo nesta competência.',
      proximoPasso: 'Nada pendente com você.',
      acao: null,
      dependeDeVoce: false,
    });
    expect(etapaDoCliente(base({ status: 'RECEBIMENTO_CONFIRMADO', etapaReal: 'PAGO' }))).toMatchObject({
      etapa: 'CONCLUIDO',
      titulo: 'Pago',
      situacao: 'Recebimento confirmado e pagamento informado. Tudo certo nesta competência.',
    });
    // Pagou sem confirmar o recebimento: "Pago" (a confirmação continua possível)
    const pago = etapaDoCliente(base({ status: 'DISPONIVEL', etapaReal: 'PAGO', podeConfirmar: true }));
    expect(pago).toMatchObject({ etapa: 'CONCLUIDO', titulo: 'Pago', situacao: 'Pagamento informado. Tudo certo nesta competência.' });
    expect(pago.dependeDeVoce).toBe(false);
  });

  it('D357: "Pago" sem o comprovante (dados antigos) não diz "Tudo certo": diz o que falta', () => {
    const e = etapaDoCliente(base({ status: 'RECEBIMENTO_CONFIRMADO', etapaReal: 'PAGO', faltaComprovante: true, podeEnviarComprovante: true }));
    expect(e).toMatchObject({ etapa: 'CONCLUIDO', titulo: 'Pago', situacao: 'Recebimento confirmado e pagamento informado. Falta enviar o comprovante.', proximoPasso: 'Envie o comprovante do pagamento aqui no portal.' });
    // Quem não cuida do pagamento não recebe a ordem
    expect(etapaDoCliente(base({ status: 'DISPONIVEL', etapaReal: 'PAGO', faltaComprovante: true, ...administrativo })).proximoPasso).toBe('Quem cuida dos pagamentos na empresa pode enviar o comprovante pelo portal.');
  });

  it('nenhum texto de status interno aparece para o cliente, em nenhuma combinação', () => {
    const internos = (['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'] as const).map((s) => ROTULO_STATUS_ROTINA[s].toLowerCase());
    const etapasReais = [null, 'EM_PREPARACAO', 'ENVIADO', 'VISUALIZADO', 'RECEBIDO', 'PAGAMENTO_PENDENTE', 'PAGO'];
    const perfis = [responsavel, financeiro, administrativo];
    const pendencias = [[], [extrato], [faturamento], [extrato, notas, faturamento]];
    for (const status of STATUS_ROTINA)
      for (const etapaReal of etapasReais)
        for (const perfil of perfis)
          for (const documentosPendentes of pendencias)
            for (const flag of [false, true]) {
              const e = etapaDoCliente({ status, etapaReal, documentosPendentes, ...perfil, temGuia: flag, guiaVencida: flag, podeConfirmar: flag, podeInformarPagamento: !flag });
              const texto = `${e.titulo} ${e.situacao} ${e.proximoPasso}`.toLowerCase();
              for (const interno of internos) expect(texto).not.toContain(interno);
            }
  });

  it('listas de títulos curtas', () => {
    expect(listarTitulos(['A'])).toBe('A');
    expect(listarTitulos(['A', 'B'])).toBe('A e B');
    expect(listarTitulos(['A', 'B', 'C'])).toBe('A, B e C');
    expect(listarTitulos(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C e mais 2');
    expect(textoFaltamDocumentos([])).toBe('');
  });
});
