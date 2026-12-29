// Etapa da rotina NA LINGUAGEM DO CLIENTE — FUNÇÃO ÚNICA usada por todas as telas do cliente
// (painel "Meu acompanhamento", detalhe da rotina, calendário e visão das empresas).
//
// O cliente nunca vê os status internos ("Programado", "Aguardando cliente", "Documentos em análise",
// "Em andamento"). Vê só 4 passos, com o que fazer agora:
//   1. Enviar documentos      — o escritório aguarda documentos obrigatórios da empresa
//   2. Escritório trabalhando — nada obrigatório pendente com o cliente; o escritório prepara a apuração
//   3. Guia disponível        — guia (ou documento) disponível; recebimento ou pagamento ainda em aberto
//   4. Pago / Recebimento confirmado (D357) — guia com pagamento informado, ou recebimento confirmado sem nada a pagar
//
// Regras, na ordem:
// - Disponível / Recebimento confirmado:
//     pago (todas as guias com pagamento informado) → "Pago";
//     recebimento confirmado sem pagamento pendente → "Recebimento confirmado";
//     senão → Guia disponível (inclui "pagamento pendente": baixar e informar o pagamento continuam ali).
// - Aguardando cliente, ou algum documento OBRIGATÓRIO ainda pendente (pendente ou complemento pedido)
//   → Enviar documentos (D37: a rotina só "espera o cliente" por documento obrigatório).
// - Demais (Programado, Documentos em análise, Em andamento) → Escritório trabalhando.
//
// O passo é o mesmo para todos os perfis da empresa; o texto e as ações respeitam o perfil: quem não vê
// os pedidos de documentos (Financeiro) não recebe a lista do que falta; quem não vê guias
// (Administrativo) não recebe "baixar".

export const ETAPAS_DO_CLIENTE = ['ENVIAR_DOCUMENTOS', 'ESCRITORIO_TRABALHANDO', 'GUIA_DISPONIVEL', 'CONCLUIDO'] as const;
export type EtapaDoCliente = (typeof ETAPAS_DO_CLIENTE)[number];

export const ROTULO_ETAPA_DO_CLIENTE: Record<EtapaDoCliente, string> = {
  ENVIAR_DOCUMENTOS: 'Enviar documentos',
  ESCRITORIO_TRABALHANDO: 'Escritório trabalhando',
  GUIA_DISPONIVEL: 'Guia disponível',
  CONCLUIDO: 'Pago ou confirmado',
};

/** D357 — nome do passo 4 em cada rotina: diz o que aconteceu, no lugar de "Concluído". */
export const ROTULO_PASSO_FINAL = { PAGO: 'Pago', RECEBIDO: 'Recebimento confirmado' } as const;

/** Passo 3 quando a entrega não é guia (recibo, cálculo, relatório...). */
export const ROTULO_DOCUMENTO_DISPONIVEL = 'Documento disponível';

/** O que o cliente lê no lugar de "Aguardando cliente". */
export const TEXTO_AGUARDANDO_DOCUMENTOS = 'Aguardando seus documentos';

export interface DocumentoPendenteCliente {
  titulo: string;
  obrigatorio: boolean;
}

export interface EntradaEtapaDoCliente {
  /** Status interno da rotina (decide o passo; nunca é exibido ao cliente) */
  status: string;
  /** Etapa real na visão do cliente (shared/etapa.ts): decide "pago" e "pagamento pendente" */
  etapaReal?: string | null;
  /** Documentos pedidos à empresa ainda não enviados (pendente ou complemento pedido) — de todos os perfis */
  documentosPendentes: readonly DocumentoPendenteCliente[];
  /** Há guia entre as entregas disponíveis; `false` = só recibo, cálculo, relatório... ("Documento disponível") */
  temGuia?: boolean;
  /** As guias válidas venceram sem pagamento informado (download bloqueado) */
  guiaVencida?: boolean;
  /** Perfil vê os pedidos de documentos (documento.visualizar) */
  veDocumentos: boolean;
  /** Perfil envia documentos (documento.enviar) */
  podeEnviarDocumentos: boolean;
  /** Perfil vê guias e entregas (entrega.visualizar) */
  veEntregas: boolean;
  /** Este perfil ainda tem o recebimento a confirmar (o botão em si só aparece depois de abrir/baixar o documento) */
  podeConfirmar?: boolean;
  /** Há guia esperando a informação de pagamento que este perfil pode dar */
  podeInformarPagamento?: boolean;
  /** D357 — pagamento informado em guia que ainda não tem o comprovante (dados antigos) */
  faltaComprovante?: boolean;
  /** Este perfil envia comprovantes (pagamento.informar) */
  podeEnviarComprovante?: boolean;
}

export type AcaoEtapaDoCliente = 'ENVIAR_DOCUMENTOS' | 'BAIXAR' | null;

export interface EtapaDoClienteInfo {
  etapa: EtapaDoCliente;
  /** Posição do passo (1 a 4) */
  numero: number;
  /** Nome do passo ("Enviar documentos", "Escritório trabalhando", "Guia disponível", "Pago" ou "Recebimento confirmado") */
  titulo: string;
  /** Situação em uma frase, na linguagem do cliente */
  situacao: string;
  /** O que fazer agora */
  proximoPasso: string;
  /** Títulos dos documentos que faltam (passo 1; vazio para quem não vê os pedidos de documentos) */
  faltam: string[];
  /** Ação principal do passo: enviar os documentos ou baixar a guia */
  acao: AcaoEtapaDoCliente;
  /** Entra no "Depende de você" */
  dependeDeVoce: boolean;
}

/** "A", "A e B", "A, B e C", "A, B, C e mais 2" */
export function listarTitulos(titulos: readonly string[], maximo = 3): string {
  if (titulos.length <= 1) return titulos[0] ?? '';
  if (titulos.length > maximo) return `${titulos.slice(0, maximo).join(', ')} e mais ${titulos.length - maximo}`;
  return `${titulos.slice(0, -1).join(', ')} e ${titulos[titulos.length - 1]}`;
}

/** D554 — quanto falta do cliente, para a equipe: "Faltam 2 obrigatórios (e 1 opcional)". Vazio quando não falta nada. */
export function textoFaltamPedidos({ obrigatorios, opcionais }: { obrigatorios: number; opcionais: number }): string {
  const falta = (n: number) => (n === 1 ? 'Falta' : 'Faltam');
  const rotuloOpcionais = `${opcionais} ${opcionais === 1 ? 'opcional' : 'opcionais'}`;
  if (obrigatorios === 0) return opcionais === 0 ? '' : `${falta(opcionais)} só ${rotuloOpcionais}`;
  return `${falta(obrigatorios)} ${obrigatorios} ${obrigatorios === 1 ? 'obrigatório' : 'obrigatórios'}${opcionais > 0 ? ` (e ${rotuloOpcionais})` : ''}`;
}

/** "Falta 1 documento: Extratos bancários." / "Faltam 2 documentos: Extratos bancários e Notas fiscais." */
export function textoFaltamDocumentos(titulos: readonly string[]): string {
  if (titulos.length === 0) return '';
  return `${titulos.length === 1 ? 'Falta 1 documento' : `Faltam ${titulos.length} documentos`}: ${listarTitulos(titulos)}.`;
}

function passo(e: Omit<EtapaDoClienteInfo, 'numero'>): EtapaDoClienteInfo {
  return { ...e, numero: ETAPAS_DO_CLIENTE.indexOf(e.etapa) + 1 };
}

export function etapaDoCliente(r: EntradaEtapaDoCliente): EtapaDoClienteInfo {
  const obrigatorios = r.documentosPendentes.filter((d) => d.obrigatorio);

  // ── 3 e 4: guia (ou documento) disponível ──
  if (r.status === 'DISPONIVEL' || r.status === 'RECEBIMENTO_CONFIRMADO') {
    const pago = r.etapaReal === 'PAGO';
    const pagamentoPendente = r.etapaReal === 'PAGAMENTO_PENDENTE';
    if (pago || (r.status === 'RECEBIMENTO_CONFIRMADO' && !pagamentoPendente)) {
      // Dados antigos: pagamento informado sem comprovante (hoje ele é obrigatório, D348). Não dá para dizer "tudo certo"
      const semComprovante = pago && !!r.faltaComprovante;
      const fim = semComprovante ? 'Falta enviar o comprovante.' : 'Tudo certo nesta competência.';
      return passo({
        etapa: 'CONCLUIDO',
        titulo: pago ? ROTULO_PASSO_FINAL.PAGO : ROTULO_PASSO_FINAL.RECEBIDO,
        situacao: !pago ? fim : r.status === 'RECEBIMENTO_CONFIRMADO' ? `Recebimento confirmado e pagamento informado. ${fim}` : `Pagamento informado. ${fim}`,
        proximoPasso: semComprovante
          ? r.podeEnviarComprovante
            ? 'Envie o comprovante do pagamento aqui no portal.'
            : 'Quem cuida dos pagamentos na empresa pode enviar o comprovante pelo portal.'
          : r.podeConfirmar
            ? 'Nada pendente. Se quiser, confirme também o recebimento.'
            : 'Nada pendente com você.',
        faltam: [],
        acao: null,
        dependeDeVoce: false,
      });
    }
    // D520 — a guia venceu sem pagamento: saiu da página do cliente e voltou para o escritório reenviar
    if (r.guiaVencida)
      return passo({
        etapa: 'ESCRITORIO_TRABALHANDO',
        titulo: ROTULO_ETAPA_DO_CLIENTE.ESCRITORIO_TRABALHANDO,
        situacao: 'A guia venceu sem pagamento informado.',
        proximoPasso: !r.veEntregas
          ? 'Nada a fazer agora.'
          : r.podeInformarPagamento
            ? 'O escritório vai enviar outra guia, com juros e novo vencimento. Se você já pagou, envie o comprovante.'
            : 'O escritório vai enviar outra guia, com juros e novo vencimento.',
        faltam: [],
        acao: null,
        dependeDeVoce: false,
      });
    const guia = r.temGuia !== false;
    const oDoc = guia ? 'a guia' : 'o documento';
    const situacao = pagamentoPendente ? 'Você confirmou o recebimento. Falta enviar o comprovante de pagamento da guia.' : `${guia ? 'A guia' : 'O documento'} está disponível para você.`;
    const proximoPasso = !r.veEntregas
      ? `Quem recebe as guias na empresa já pode baixar ${oDoc} no portal.`
      : r.podeConfirmar && r.podeInformarPagamento
        ? 'Baixe a guia, confirme o recebimento e, depois de pagar, envie o comprovante.'
        : r.podeConfirmar
          ? `Baixe ${oDoc} e confirme o recebimento.`
          : r.podeInformarPagamento
            ? 'Pague a guia até o vencimento e envie o comprovante aqui no portal.'
            : `Baixe ${oDoc}.`;
    return passo({
      etapa: 'GUIA_DISPONIVEL',
      titulo: guia ? ROTULO_ETAPA_DO_CLIENTE.GUIA_DISPONIVEL : ROTULO_DOCUMENTO_DISPONIVEL,
      situacao,
      proximoPasso,
      faltam: [],
      acao: r.veEntregas ? 'BAIXAR' : null,
      dependeDeVoce: !!r.podeConfirmar,
    });
  }

  // ── 1: o escritório aguarda documentos da empresa ──
  if (r.status === 'AGUARDANDO_CLIENTE' || obrigatorios.length > 0) {
    const faltam = r.veDocumentos ? (obrigatorios.length > 0 ? obrigatorios : r.documentosPendentes).map((d) => d.titulo) : [];
    const proximoPasso = !r.veDocumentos
      ? 'O escritório aguarda documentos da empresa. Quem cuida do envio vê o que falta no Início.'
      : faltam.length === 0
        ? 'O escritório precisa de documentos ou informações da empresa. Veja o recado do escritório ou fale com a equipe.'
        : `${textoFaltamDocumentos(faltam)}${r.podeEnviarDocumentos ? '' : ' Quem cuida do envio na empresa pode enviá-los pelo portal.'}`;
    return passo({
      etapa: 'ENVIAR_DOCUMENTOS',
      titulo: ROTULO_ETAPA_DO_CLIENTE.ENVIAR_DOCUMENTOS,
      situacao: `${TEXTO_AGUARDANDO_DOCUMENTOS}.`,
      proximoPasso,
      faltam,
      acao: faltam.length > 0 && r.podeEnviarDocumentos ? 'ENVIAR_DOCUMENTOS' : null,
      dependeDeVoce: true,
    });
  }

  // ── 2: o escritório está trabalhando ──
  const opcionais = r.veDocumentos ? r.documentosPendentes.map((d) => d.titulo) : [];
  const situacao =
    r.status === 'DOCUMENTOS_EM_ANALISE'
      ? 'Recebemos seus documentos. O escritório está conferindo.'
      : r.status === 'PROGRAMADO'
        ? 'O escritório vai preparar a apuração desta competência.'
        : 'O escritório está preparando a apuração.';
  return passo({
    etapa: 'ESCRITORIO_TRABALHANDO',
    titulo: ROTULO_ETAPA_DO_CLIENTE.ESCRITORIO_TRABALHANDO,
    situacao,
    proximoPasso:
      opcionais.length > 0
        ? `Nada obrigatório pendente com você. Se tiver, envie também: ${listarTitulos(opcionais)} (opcional).`
        : r.veEntregas
          ? 'Nada a fazer agora. Você será avisado quando a guia estiver disponível.'
          : 'Nada a fazer agora.',
    faltam: [],
    acao: opcionais.length > 0 && r.podeEnviarDocumentos ? 'ENVIAR_DOCUMENTOS' : null,
    dependeDeVoce: false,
  });
}
