// Valores de domínio compartilhados entre servidor e interface.
// O banco guarda estes valores como texto (portabilidade SQLite/PostgreSQL);
// a validação é feita pela aplicação.

export const TIPOS_USUARIO = ['INTERNO', 'EXTERNO'] as const;
export type TipoUsuario = (typeof TIPOS_USUARIO)[number];

/** Nome oficial do sistema (Bloco 8.7). Em títulos e no logotipo pode aparecer em maiúsculas ("GCF CONECTA"). */
export const NOME_SISTEMA = 'GCF Conecta';

// ─────────────── Login separado: cliente × equipe (Bloco 8.2) ───────────────

/** Contexto informado no login: a tela do cliente (/login) ou a da equipe (/equipe/login). */
export const CONTEXTOS_LOGIN = ['CLIENTE', 'EQUIPE'] as const;
export type ContextoLogin = (typeof CONTEXTOS_LOGIN)[number];

export const ROTA_LOGIN: Record<ContextoLogin, string> = { CLIENTE: '/login', EQUIPE: '/equipe/login' };

/** Título da tela de login da equipe. */
export const TITULO_LOGIN_EQUIPE = `${NOME_SISTEMA} — Equipe GCF`;

/** Usuário interno entra pela tela da equipe; cliente, pela tela do cliente. */
export function contextoDoTipo(tipo: TipoUsuario | string): ContextoLogin {
  return tipo === 'INTERNO' ? 'EQUIPE' : 'CLIENTE';
}

/** Tela de login certa para um endereço: a área interna (/interno... e /saude) leva ao login da equipe. */
export function rotaLoginPara(caminho: string): string {
  return /^\/(interno|saude)(\/|$|\?)/.test(caminho) ? ROTA_LOGIN.EQUIPE : ROTA_LOGIN.CLIENTE;
}

/**
 * Para onde ir depois de entrar: o endereço pedido (`voltar`) só se for um caminho do próprio site
 * (começa com uma barra, sem "//" nem "\", que levariam a outro domínio) e não for uma tela de login; senão, o início.
 */
export function destinoAposLogin(voltar: string | null | undefined): string {
  if (!voltar || !/^\/(?![/\\])/.test(voltar)) return '/';
  if (/^\/(equipe\/)?login(\/|\?|$)/.test(voltar)) return '/';
  return voltar;
}

/** Mensagem quando a senha confere mas a tela é a errada, indexada pelo contexto CERTO do usuário. */
export const MENSAGEM_CONTEXTO_LOGIN: Record<ContextoLogin, string> = {
  EQUIPE: 'Este acesso é da equipe GCF. Entre pelo login da equipe.',
  CLIENTE: 'Este acesso é de cliente. Entre pelo login do cliente.',
};

/** D600 — o perfil é um texto validado aqui (não há lista no banco): SUPERVISOR entrou sem migration. */
export const PERFIS_INTERNOS = ['ADMIN', 'GESTOR', 'SUPERVISOR', 'FISCAL'] as const;
export type PerfilInterno = (typeof PERFIS_INTERNOS)[number];

export const PERFIS_EXTERNOS = ['ADMIN_GRUPO', 'RESPONSAVEL', 'FINANCEIRO', 'ADMINISTRATIVO'] as const;
export type PerfilExterno = (typeof PERFIS_EXTERNOS)[number];

export const STATUS_USUARIO = ['ATIVO', 'BLOQUEADO', 'REVOGADO'] as const;
export type StatusUsuario = (typeof STATUS_USUARIO)[number];

/** D517 — quantas coisas pedem atenção em cada tela do menu da equipe. */
export interface PendenciasDoMenu {
  atrasadas: number;
  /** D520 — guias que venceram sem pagamento e voltaram para o fiscal reenviar */
  guiasVencidas: number;
  /** D520 — comprovantes recebidos, à espera da baixa */
  comprovantes: number;
  conferencia: number;
  documentos: number;
  acessos: number;
}

export const STATUS_VINCULO = ['SOLICITADO', 'APROVADO', 'RECUSADO', 'REVOGADO'] as const;
export type StatusVinculo = (typeof STATUS_VINCULO)[number];

export const ORIGENS_VINCULO = ['CONVITE', 'CODIGO', 'SOLICITACAO', 'ESCRITORIO', 'EMAIL_CONTATO'] as const;
export type OrigemVinculo = (typeof ORIGENS_VINCULO)[number];

/**
 * D260 — número interno da empresa no escritório (ex.: 474). Opcional; único quando preenchido. Até 20 caracteres:
 * letras e números, podendo ter ponto, barra ou hífen depois do primeiro (sempre gravado em maiúsculas).
 */
export const REGEX_NUMERO_EMPRESA = /^[0-9A-Z][0-9A-Z./-]{0,19}$/;
export const MENSAGEM_NUMERO_EMPRESA = 'Número da empresa: use até 20 letras ou números (pode ter ponto, barra ou hífen).';

export function normalizarNumeroEmpresa(valor: string | null | undefined): string | null {
  const t = (valor ?? '').trim().toUpperCase();
  return t || null;
}

/** "474 · Razão social" (sem número, só a razão social). */
export function nomeComNumero(e: { razaoSocial: string; numero?: string | null }): string {
  return e.numero ? `${e.numero} · ${e.razaoSocial}` : e.razaoSocial;
}

export const REGIMES = ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL', 'MEI'] as const;
export type Regime = (typeof REGIMES)[number];

/**
 * D560 — o GCF não atende MEI (T.I., 29/12/2026): as telas da equipe e a importação só oferecem estas tributações.
 * O MEI continua em REGIMES: o servidor, os nomes, a linha do tempo e os tipos de entrega "para todas as tributações"
 * usam a lista inteira, e nada é apagado do banco.
 */
export const REGIMES_ATENDIDOS = ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'] as const satisfies readonly Regime[];

export const regimeAtendido = (regime: string): boolean => (REGIMES_ATENDIDOS as readonly string[]).includes(regime);

/**
 * As opções de um campo de tributação: as atendidas e, quando o valor atual não é uma delas (empresa MEI que já existe,
 * link antigo com `?regime=MEI`), ele também, para a tela continuar mostrando o que está gravado.
 */
export function regimesParaEscolher(atual?: string | null): readonly Regime[] {
  const fora = REGIMES.find((r) => r === atual && !regimeAtendido(r));
  return fora ? [...REGIMES_ATENDIDOS, fora] : REGIMES_ATENDIDOS;
}

export const STATUS_ROTINA = [
  'PROGRAMADO',
  'AGUARDANDO_CLIENTE',
  'DOCUMENTOS_EM_ANALISE',
  'EM_ANDAMENTO',
  'DISPONIVEL',
  'RECEBIMENTO_CONFIRMADO',
] as const;
export type StatusRotina = (typeof STATUS_ROTINA)[number];

/** Status considerados "concluídos" para o cliente */
export const STATUS_CONCLUIDOS: readonly StatusRotina[] = ['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'];

export const STATUS_SOLICITACAO = ['PENDENTE', 'EM_ANALISE', 'ACEITO', 'COMPLEMENTO_SOLICITADO'] as const;
export type StatusSolicitacao = (typeof STATUS_SOLICITACAO)[number];

/** EXTRATO, DECLARACAO e TERMO: D408 (documentos da apuração) */
export const TIPOS_ENTREGA = ['GUIA', 'EXTRATO', 'RECIBO', 'DECLARACAO', 'TERMO', 'CALCULO', 'RELATORIO', 'OUTRO'] as const;
export type TipoEntrega = (typeof TIPOS_ENTREGA)[number];

export const PERIODICIDADES = ['MENSAL', 'TRIMESTRAL', 'ANUAL'] as const;
export type Periodicidade = (typeof PERIODICIDADES)[number];

export const AJUSTES_DIA_UTIL = ['NENHUM', 'ANTECIPAR', 'POSTERGAR'] as const;
export type AjusteDiaUtil = (typeof AJUSTES_DIA_UTIL)[number];

/** Situação informada pelo gestor atual (sistema de tarefas do escritório) */
export const SITUACOES_GESTOR = ['NAO_INFORMADO', 'PENDENTE', 'CONCLUIDO_INFORMADO'] as const;
export type SituacaoGestor = (typeof SITUACOES_GESTOR)[number];

/** Evidência: documento correspondente à rotina */
export const EVIDENCIAS = ['NAO_LOCALIZADA', 'EM_CONFERENCIA', 'IDENTIFICADA', 'DIVERGENTE'] as const;
export type Evidencia = (typeof EVIDENCIAS)[number];

export const ORIGENS_ENTREGA = ['MANUAL', 'LOTE', 'CONFERENCIA'] as const;
export type OrigemEntrega = (typeof ORIGENS_ENTREGA)[number];

// Rótulos com o vocabulário do documento do projeto (Bloco 8.7); os códigos internos não mudam.
export const ROTULO_SITUACAO_GESTOR: Record<SituacaoGestor, string> = {
  NAO_INFORMADO: 'Não informado',
  PENDENTE: 'Pendente',
  CONCLUIDO_INFORMADO: 'Informado pelo fiscal',
};

/** Evidência = o documento correspondente à rotina (as telas mostram "Documento: Não localizado"). */
export const ROTULO_EVIDENCIA: Record<Evidencia, string> = {
  NAO_LOCALIZADA: 'Não localizado',
  EM_CONFERENCIA: 'Em conferência',
  IDENTIFICADA: 'Identificado',
  DIVERGENTE: 'Não confere',
};

// ─────────────── Pagamento de guias ───────────────

export const STATUS_PAGAMENTO = ['NAO_INFORMADO', 'INFORMADO', 'COMPROVANTE_ANEXADO', 'CONFERIDO', 'CONFIRMADO'] as const;
export type StatusPagamento = (typeof STATUS_PAGAMENTO)[number];

export const ROTULO_STATUS_PAGAMENTO: Record<StatusPagamento, string> = {
  NAO_INFORMADO: 'Pagamento não informado',
  INFORMADO: 'Pagamento informado',
  COMPROVANTE_ANEXADO: 'Comprovante anexado',
  CONFERIDO: 'Pagamento conferido',
  CONFIRMADO: 'Pagamento verificado',
};

/**
 * Guia vencida sem nenhuma informação de pagamento. Falta de informação não é prova de não pagamento:
 * por isso "Vencido sem informação", e não "inadimplente" (D126).
 */
export const ROTULO_VENCIDO_SEM_INFORMACAO = 'Vencido sem informação';

/** Rótulo do pagamento de uma guia, considerando o vencimento. */
export function rotuloPagamento(status: string | null | undefined, vencida?: boolean): string | null {
  if (!status) return null;
  if (status === 'NAO_INFORMADO' && vencida) return ROTULO_VENCIDO_SEM_INFORMACAO;
  return ROTULO_STATUS_PAGAMENTO[status as StatusPagamento] ?? status;
}

/** Mensagem exibida ao cliente quando a guia venceu sem pagamento informado (download bloqueado). */
export const MENSAGEM_GUIA_VENCIDA =
  'Esta guia venceu e não deve mais ser usada. O escritório vai enviar outra, com juros e novo vencimento.';

// ─────────────── Área de conferência ───────────────

export const ORIGENS_CONFERENCIA = ['DEMANDA', 'DOCUMENTO'] as const;
export type OrigemConferencia = (typeof ORIGENS_CONFERENCIA)[number];
export const MOTIVOS_CONFERENCIA = ['SEM_CORRESPONDENCIA', 'NAO_IDENTIFICADO', 'INVALIDO', 'DUPLICADO', 'INCOMPATIVEL'] as const;
export type MotivoConferencia = (typeof MOTIVOS_CONFERENCIA)[number];
export const STATUS_CONFERENCIA = ['PENDENTE', 'VINCULADO', 'DESCARTADO', 'REPROCESSADO'] as const;
export type StatusConferencia = (typeof STATUS_CONFERENCIA)[number];

export const ROTULO_ORIGEM_CONFERENCIA: Record<OrigemConferencia, string> = { DEMANDA: 'Demanda do gestor atual', DOCUMENTO: 'Documento do lote' };
export const ROTULO_MOTIVO_CONFERENCIA: Record<MotivoConferencia, string> = {
  SEM_CORRESPONDENCIA: 'Sem correspondência',
  NAO_IDENTIFICADO: 'Não identificado',
  INVALIDO: 'Inválido',
  DUPLICADO: 'Duplicado',
  INCOMPATIVEL: 'Incompatível',
};
export const ROTULO_STATUS_CONFERENCIA: Record<StatusConferencia, string> = { PENDENTE: 'Pendente', VINCULADO: 'Vinculado', DESCARTADO: 'Descartado', REPROCESSADO: 'Reprocessado' };

export const ORIGENS_ARQUIVO = ['CLIENTE', 'ESCRITORIO'] as const;
export type OrigemArquivo = (typeof ORIGENS_ARQUIVO)[number];

/** Motivo do atraso (indicador calculado — "atrasada" NÃO é status) */
export type MotivoAtraso = 'CLIENTE' | 'INTERNO';

export const UFS = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA',
  'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
] as const;

// ─────────────── Rótulos em português ───────────────

export const ROTULO_PERFIL_INTERNO: Record<PerfilInterno, string> = {
  ADMIN: 'Administrador do sistema',
  GESTOR: 'Gestor (só consulta)',
  SUPERVISOR: 'Supervisor do fiscal',
  FISCAL: 'Fiscal',
};

export const ROTULO_PERFIL_EXTERNO: Record<PerfilExterno, string> = {
  ADMIN_GRUPO: 'Administrador do grupo',
  RESPONSAVEL: 'Responsável da empresa',
  FINANCEIRO: 'Financeiro',
  ADMINISTRATIVO: 'Administrativo',
};

export const ROTULO_STATUS_USUARIO: Record<StatusUsuario, string> = {
  ATIVO: 'Ativo',
  BLOQUEADO: 'Bloqueado',
  REVOGADO: 'Revogado',
};

export const ROTULO_STATUS_VINCULO: Record<StatusVinculo, string> = {
  SOLICITADO: 'Em análise',
  APROVADO: 'Aprovado',
  RECUSADO: 'Recusado',
  REVOGADO: 'Revogado',
};

export const ROTULO_ORIGEM_VINCULO: Record<OrigemVinculo, string> = {
  CONVITE: 'Convite',
  CODIGO: 'Código de convite',
  SOLICITACAO: 'Solicitação',
  ESCRITORIO: 'Cadastrado pelo escritório',
  EMAIL_CONTATO: 'Aprovado pelo e-mail de contato',
};

export const ROTULO_REGIME: Record<Regime, string> = {
  SIMPLES_NACIONAL: 'Simples Nacional',
  LUCRO_PRESUMIDO: 'Lucro Presumido',
  LUCRO_REAL: 'Lucro Real',
  MEI: 'MEI',
};

/** Rótulo do status interno — somente telas da equipe (o cliente vê shared/etapaCliente.ts). */
export const ROTULO_STATUS_ROTINA: Record<StatusRotina, string> = {
  PROGRAMADO: 'Programado',
  AGUARDANDO_CLIENTE: 'Aguardando cliente',
  DOCUMENTOS_EM_ANALISE: 'Documentos em análise',
  EM_ANDAMENTO: 'Em andamento',
  DISPONIVEL: 'Guia disponível',
  RECEBIMENTO_CONFIRMADO: 'Recebimento confirmado',
};

/**
 * Descrição longa de cada status (vocabulário da equipe). O cliente NÃO vê status internos nem estes textos:
 * vê os 4 passos de shared/etapaCliente.ts (Enviar documentos, Escritório trabalhando, Guia disponível, Pago ou confirmado).
 */
export const DESCRICAO_STATUS_ROTINA: Record<StatusRotina, string> = {
  PROGRAMADO: 'Rotina programada para esta competência.',
  AGUARDANDO_CLIENTE: 'Precisamos de documentos ou informações da sua empresa.',
  DOCUMENTOS_EM_ANALISE: 'Documentos recebidos — em análise pela equipe fiscal.',
  EM_ANDAMENTO: 'A equipe está executando a apuração.',
  DISPONIVEL: 'Guia, cálculo ou entrega disponível para você.',
  RECEBIMENTO_CONFIRMADO: 'Você confirmou o recebimento.',
};

/** Tipo de documento do envio avulso do cliente: não pode ser renomeado nem inativado */
export const NOME_OUTRO_DOCUMENTO = 'Outro documento';

/** Situação do documento pedido nas telas da EQUIPE. O cliente tem os nomes dele (ROTULO_SITUACAO_DOCUMENTO_CLIENTE). */
export const ROTULO_STATUS_SOLICITACAO: Record<StatusSolicitacao, string> = {
  PENDENTE: 'Pendente',
  EM_ANALISE: 'Em análise',
  ACEITO: 'Recebido',
  COMPLEMENTO_SOLICITADO: 'Complemento solicitado',
};

/**
 * D344 — situação do documento nas telas do CLIENTE (Início, Documentos e rotina): os mesmos nomes em todas
 * (antes eram "Recebido" numa e "Aceito" ou "Recusado" noutra, achado A-7 da auditoria de 10/12).
 */
export const ROTULO_SITUACAO_DOCUMENTO_CLIENTE: Record<StatusSolicitacao, string> = {
  PENDENTE: 'Pendente',
  EM_ANALISE: 'Em análise',
  ACEITO: 'Aceito',
  COMPLEMENTO_SOLICITADO: 'Complemento pedido',
};

export const ROTULO_TIPO_ENTREGA: Record<TipoEntrega, string> = {
  GUIA: 'Guia',
  EXTRATO: 'Extrato',
  RECIBO: 'Recibo',
  DECLARACAO: 'Declaração',
  TERMO: 'Termo de parcelamento',
  CALCULO: 'Cálculo',
  RELATORIO: 'Relatório',
  OUTRO: 'Outro',
};

export const ROTULO_PERIODICIDADE: Record<Periodicidade, string> = {
  MENSAL: 'Mensal',
  TRIMESTRAL: 'Trimestral',
  ANUAL: 'Anual',
};

export const ROTULO_AJUSTE_DIA_UTIL: Record<AjusteDiaUtil, string> = {
  NENHUM: 'Sem ajuste',
  ANTECIPAR: 'Antecipar para o dia útil anterior',
  POSTERGAR: 'Postergar para o próximo dia útil',
};

/** Versão vigente do termo de uso / política de privacidade */
export const TERMO_VERSAO_ATUAL = '2026-11';

/** Política de senha forte (validada no servidor e na interface) */
export function problemasSenha(senha: string): string[] {
  const problemas: string[] = [];
  if (senha.length < 10) problemas.push('ter pelo menos 10 caracteres');
  if (!/[a-z]/.test(senha)) problemas.push('ter uma letra minúscula');
  if (!/[A-Z]/.test(senha)) problemas.push('ter uma letra maiúscula');
  if (!/[0-9]/.test(senha)) problemas.push('ter um número');
  if (senha.length > 128) problemas.push('ter no máximo 128 caracteres');
  return problemas;
}

// ─────────────── Competência (mm/aaaa) ───────────────

export interface CompetenciaRef {
  ano: number;
  mes: number;
}

/** "2026-11" → { ano: 2026, mes: 11 } */
export function parseCompetencia(valor: string): CompetenciaRef | null {
  const m = /^(\d{4})-(\d{2})$/.exec(valor) ?? /^(\d{2})\/(\d{4})$/.exec(valor);
  if (!m) return null;
  const [ano, mes] = valor.includes('/') ? [Number(m[2]), Number(m[1])] : [Number(m[1]), Number(m[2])];
  if (mes < 1 || mes > 12 || ano < 2000 || ano > 2100) return null;
  return { ano, mes };
}

/** { ano: 2026, mes: 11 } → "2026-11" (chave usada na API) */
export function chaveCompetencia(c: CompetenciaRef): string {
  return `${c.ano}-${String(c.mes).padStart(2, '0')}`;
}

/** { ano: 2026, mes: 11 } → "11/2026" (exibição) */
export function rotuloCompetencia(c: CompetenciaRef): string {
  return `${String(c.mes).padStart(2, '0')}/${c.ano}`;
}

// ─────────────── Calendário preventivo (Bloco 6) ───────────────

/** Preferência individual de entrega da empresa (antecipa a data recomendada; nunca atrasa). */
export const PREFERENCIAS_ENTREGA = ['ATE_DIA', 'DIAS_ANTES', 'PRIMEIRO_DIA_UTIL'] as const;
export type PreferenciaEntrega = (typeof PREFERENCIAS_ENTREGA)[number];

export const ROTULO_PREFERENCIA_ENTREGA: Record<PreferenciaEntrega, string> = {
  ATE_DIA: 'Receber até o dia X do mês do vencimento',
  DIAS_ANTES: 'Receber N dias antes do vencimento',
  PRIMEIRO_DIA_UTIL: 'Receber no primeiro dia útil após a apuração',
};

/** Texto curto da preferência (ex.: "até o dia 10", "7 dias antes do vencimento"). */
export function descreverPreferencia(tipo: string | null | undefined, valor: number | null | undefined): string | null {
  if (tipo === 'ATE_DIA' && valor) return `até o dia ${valor}`;
  if (tipo === 'DIAS_ANTES' && valor) return `${valor} dia(s) antes do vencimento`;
  if (tipo === 'PRIMEIRO_DIA_UTIL') return 'no primeiro dia útil após a apuração';
  return null;
}

/**
 * Alerta de preferência da empresa (texto do documento do projeto):
 * "Empresa ABC possui preferência cadastrada para recebimento das guias até o dia 15. A guia da
 * competência X ainda não foi disponibilizada. Atenção ao prazo personalizado."
 * Usa o nome fantasia quando houver; não repete "Empresa" se o nome já começa assim.
 */
export function textoAlertaPreferencia(
  empresa: { razaoSocial: string; nomeFantasia?: string | null },
  tipo: string | null | undefined,
  valor: number | null | undefined,
  competencia: string,
): string | null {
  const preferencia = descreverPreferencia(tipo, valor);
  if (!preferencia) return null;
  const nome = (empresa.nomeFantasia || empresa.razaoSocial).trim();
  const sujeito = /^empresa\s/i.test(nome) ? nome : `Empresa ${nome}`;
  return `${sujeito} possui preferência cadastrada para recebimento das guias ${preferencia}. A guia da competência ${competencia} ainda não foi disponibilizada. Atenção ao prazo personalizado.`;
}

export const ORIGENS_DATA_RECOMENDADA = ['REGRA_GERAL', 'PREFERENCIA'] as const;
export const ROTULO_ORIGEM_DATA_RECOMENDADA: Record<(typeof ORIGENS_DATA_RECOMENDADA)[number], string> = {
  REGRA_GERAL: 'regra geral do escritório',
  PREFERENCIA: 'preferência da empresa',
};

export const ABRANGENCIAS_FERIADO = ['NACIONAL', 'ESTADUAL', 'MUNICIPAL'] as const;
export type AbrangenciaFeriado = (typeof ABRANGENCIAS_FERIADO)[number];
export const ROTULO_ABRANGENCIA_FERIADO: Record<AbrangenciaFeriado, string> = { NACIONAL: 'Nacional', ESTADUAL: 'Estadual', MUNICIPAL: 'Municipal' };

/** Alerta de conferência quando o vencimento cai em fim de semana ou feriado (sem ajuste automático). */
export interface AlertaVencimento {
  tipo: 'FIM_DE_SEMANA' | 'FERIADO';
  mensagem: string;
}

// ─────────────── Reconciliação da competência (Bloco 8.3) ───────────────

/**
 * Categorias da reconciliação, NA ORDEM DE PRECEDÊNCIA: cada empresa esperada entra em uma só,
 * a primeira que se aplica. "Não classificadas" é a sobra — o que não fecha a soma.
 */
export const CATEGORIAS_RECONCILIACAO = ['AGUARDANDO_DOCUMENTO', 'IDENTIFICADO', 'SEM_EVIDENCIA', 'NAO_CLASSIFICADA'] as const;
export type CategoriaReconciliacao = (typeof CATEGORIAS_RECONCILIACAO)[number];
/** Filtro do painel aberto pela reconciliação: uma categoria ou todas as empresas esperadas. */
export const FILTROS_RECONCILIACAO = ['ESPERADAS', ...CATEGORIAS_RECONCILIACAO] as const;
export type FiltroReconciliacao = (typeof FILTROS_RECONCILIACAO)[number];

export const ROTULO_RECONCILIACAO: Record<FiltroReconciliacao, string> = {
  ESPERADAS: 'Empresas esperadas',
  AGUARDANDO_DOCUMENTO: 'Aguardando documento',
  IDENTIFICADO: 'Documentos identificados',
  SEM_EVIDENCIA: 'Sem evidência de apuração',
  NAO_CLASSIFICADA: 'Não classificadas',
};

export const DESCRICAO_RECONCILIACAO: Record<FiltroReconciliacao, string> = {
  ESPERADAS: 'Empresas ativas com a rotina na competência.',
  AGUARDANDO_DOCUMENTO: 'Rotina aguardando o cliente ou com documento obrigatório do cliente pendente.',
  IDENTIFICADO: 'Documento da apuração identificado (evidência).',
  SEM_EVIDENCIA: 'Documento não localizado e nenhum documento do cliente pendente.',
  NAO_CLASSIFICADA: 'Não se encaixa em nenhuma das regras acima: confira a rotina.',
};

/** Rotina padrão da reconciliação (Simples Nacional / DAS). */
export const TIPO_ROTINA_RECONCILIACAO_PADRAO = 'SIMPLES_DAS';

export interface RotinaReconciliacao {
  status: string;
  evidencia: string;
  /** Documentos obrigatórios do cliente pendentes (pendente ou complemento solicitado) */
  documentosPendentes: number;
}

/** Categoria de UMA rotina, pela precedência: aguardando documento > identificado > sem evidência. */
export function classificarRotinaReconciliacao(r: RotinaReconciliacao): CategoriaReconciliacao {
  if (r.status === 'AGUARDANDO_CLIENTE' || r.documentosPendentes > 0) return 'AGUARDANDO_DOCUMENTO';
  if (r.evidencia === 'IDENTIFICADA') return 'IDENTIFICADO';
  if (r.evidencia === 'NAO_LOCALIZADA') return 'SEM_EVIDENCIA';
  return 'NAO_CLASSIFICADA';
}

/** Categoria da EMPRESA: a de maior precedência entre as suas rotinas do tipo na competência. */
export function classificarEmpresaReconciliacao(categorias: readonly CategoriaReconciliacao[]): CategoriaReconciliacao {
  let melhor: CategoriaReconciliacao = 'NAO_CLASSIFICADA';
  for (const c of categorias) if (CATEGORIAS_RECONCILIACAO.indexOf(c) < CATEGORIAS_RECONCILIACAO.indexOf(melhor)) melhor = c;
  return melhor;
}

/** Por que a rotina ficou fora das regras (lista de "Não classificadas"). */
export function motivoNaoClassificada(r: RotinaReconciliacao): string {
  if (r.evidencia === 'EM_CONFERENCIA') return 'Documento na área de conferência, ainda não identificado.';
  if (r.evidencia === 'DIVERGENTE') return 'Documento que não confere com a rotina: veja a área de conferência.';
  return `Documento "${ROTULO_EVIDENCIA[r.evidencia as Evidencia] ?? r.evidencia}" fora das regras da reconciliação.`;
}

// ─────────────── Documento novo para o cliente (Bloco 8.6) ───────────────

/**
 * "Novo": documento disponibilizado que o cliente ainda não abriu — nem visualizou (detalhe da rotina ou
 * pré-visualização) nem baixou. Usa o rastreio que já existe (visualizadaEm/baixadaEm, por entrega).
 * Documento substituído não é novo (fica no histórico).
 */
export function documentoNovo(e: { visualizadaEm: Date | string | null; baixadaEm: Date | string | null; substituidaEm: Date | string | null }): boolean {
  return !e.visualizadaEm && !e.baixadaEm && !e.substituidaEm;
}

/** "1 documento novo" / "3 documentos novos" */
export const textoDocumentosNovos = (n: number) => `${n} ${n === 1 ? 'documento novo' : 'documentos novos'}`;
