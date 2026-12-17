import type { PerfilExterno, PerfilInterno } from '../../../../shared/dominio';

/**
 * Mapa de capabilities. Toda rota verifica, NO SERVIDOR, a capability exigida.
 * Clientes: capabilities são avaliadas POR EMPRESA (perfil do vínculo).
 * Equipe: capabilities do perfil interno (+ restrição de carteira para o Fiscal).
 */
export const CAPACIDADES_EXTERNAS = [
  'empresa.visualizar',
  'rotina.visualizar',
  'documento.visualizar',
  'documento.enviar',
  'entrega.visualizar',
  'entrega.confirmar',
  /** Informar o pagamento de uma guia e anexar o comprovante */
  'pagamento.informar',
  'calendario.visualizar',
] as const;

export const CAPACIDADES_INTERNAS = [
  'interno.acessar',
  'painel.visualizar',
  'carteira.visualizarTudo',
  'carteira.redistribuir',
  /** Autorizar empresa com responsável diferente do responsável do grupo (somente Administrador) */
  'responsabilidade.dividir',
  'empresa.visualizar',
  'empresa.gerenciar',
  'empresa.importar',
  /**
   * Rotinas e documentos exigidos de UMA empresa, na ficha dela (cadastro), e "Aplicar nas rotinas abertas" ao mudar
   * "Pedir documentos pelo portal": somente Administrador desde a D353 (antes, também o Gestor — D319/D323)
   */
  'empresa.configurarRotinas',
  'grupo.gerenciar',
  /** Catálogos: tipos de rotina, tipos de documento e atribuição em lote (somente Administrador desde a D320) */
  'rotina.configurar',
  /** Abrir competência (somente Administrador desde a D320; a abertura automática continua) */
  'competencia.abrir',
  'rotina.alterarStatus',
  'rotina.reabrir',
  'rotina.observar',
  'documento.analisar',
  'documento.solicitar',
  'arquivo.baixar',
  'entrega.publicar',
  'entrega.cancelar',
  /** Importar a situação das demandas do gestor atual e o "sem movimento" (planilhas): somente Administrador desde a D320 */
  'demanda.importar',
  /** Resolver divergências (o Fiscal, só na própria carteira) */
  'divergencia.resolver',
  /** Operar a área de conferência: vincular, descartar, reprocessar (o Fiscal, só na própria carteira) */
  'conferencia.operar',
  /** Importar documentos em lote (pasta, arquivos ou ZIP) */
  'lote.importar',
  /** Conferir comprovante, confirmar ou recusar a informação de pagamento (o Fiscal, só na própria carteira) */
  'pagamento.conferir',
  'vinculo.visualizar',
  'vinculo.aprovar',
  'vinculo.revogar',
  'convite.gerar',
  'usuario.visualizar',
  'usuario.gerenciar',
  /** Redefinir a senha de outra pessoa (senha temporária, troca obrigatória). Gestor: só Fiscais e clientes */
  'usuario.redefinirSenha',
  'indicadores.visualizar',
  'auditoria.visualizar',
  'calendario.visualizar',
  'config.gerenciar',
  /** Página /saude e aviso do envio de e-mails (somente Administrador) */
  'sistema.saude',
] as const;

export type CapacidadeExterna = (typeof CAPACIDADES_EXTERNAS)[number];
export type CapacidadeInterna = (typeof CAPACIDADES_INTERNAS)[number];
export type Capacidade = CapacidadeExterna | CapacidadeInterna;

const CLIENTE_COMPLETO: CapacidadeExterna[] = [...CAPACIDADES_EXTERNAS];

export const CAPACIDADES_POR_PERFIL_EXTERNO: Record<PerfilExterno, readonly CapacidadeExterna[]> = {
  ADMIN_GRUPO: CLIENTE_COMPLETO,
  RESPONSAVEL: CLIENTE_COMPLETO,
  FINANCEIRO: ['empresa.visualizar', 'rotina.visualizar', 'entrega.visualizar', 'entrega.confirmar', 'pagamento.informar', 'calendario.visualizar'],
  ADMINISTRATIVO: ['empresa.visualizar', 'rotina.visualizar', 'documento.visualizar', 'documento.enviar', 'calendario.visualizar'],
};

const OPERACAO_FISCAL: CapacidadeInterna[] = [
  'interno.acessar',
  'painel.visualizar',
  'empresa.visualizar',
  'rotina.alterarStatus',
  'rotina.reabrir',
  'rotina.observar',
  'documento.analisar',
  'documento.solicitar',
  'arquivo.baixar',
  'entrega.publicar',
  'entrega.cancelar',
  'divergencia.resolver',
  'conferencia.operar',
  'lote.importar',
  'pagamento.conferir',
  'calendario.visualizar',
];

export const CAPACIDADES_POR_PERFIL_INTERNO: Record<PerfilInterno, readonly CapacidadeInterna[]> = {
  ADMIN: [...CAPACIDADES_INTERNAS],
  /**
   * D319 — o Gestor acompanha a equipe e o escritório e decide: vê tudo (inclusive os arquivos), cadastra empresas e
   * grupos e distribui as carteiras. NÃO opera: nada de OPERACAO_FISCAL entra aqui por atacado.
   */
  GESTOR: [
    'interno.acessar',
    'painel.visualizar',
    'empresa.visualizar',
    'calendario.visualizar',
    'arquivo.baixar',
    'carteira.visualizarTudo',
    'carteira.redistribuir',
    'empresa.gerenciar',
    'empresa.importar',
    // D353 — sem 'empresa.configurarRotinas': o Gestor só consulta as rotinas da empresa (criar, remover, mudar datas e
    // "Aplicar nas rotinas abertas" mudam a etapa das rotinas e são só do Administrador)
    'grupo.gerenciar',
    // Acessos de clientes e Usuários: Gestor e Administrador (o Fiscal vê quem acessa só na ficha da empresa)
    'vinculo.visualizar',
    'vinculo.revogar',
    'usuario.visualizar',
    'usuario.redefinirSenha',
    'indicadores.visualizar',
    'auditoria.visualizar',
  ],
  FISCAL: OPERACAO_FISCAL,
};

/** D319 — quem trabalha nas rotinas e, por isso, pode responder por uma carteira (D324): Fiscal e Administrador. */
export const PERFIS_QUE_OPERAM = (Object.keys(CAPACIDADES_POR_PERFIL_INTERNO) as PerfilInterno[]).filter((p) => CAPACIDADES_POR_PERFIL_INTERNO[p].includes('rotina.alterarStatus'));

export function capacidadesDoPerfilExterno(perfil: string): readonly CapacidadeExterna[] {
  return CAPACIDADES_POR_PERFIL_EXTERNO[perfil as PerfilExterno] ?? [];
}

export function capacidadesDoPerfilInterno(perfil: string | null | undefined): readonly CapacidadeInterna[] {
  return perfil ? (CAPACIDADES_POR_PERFIL_INTERNO[perfil as PerfilInterno] ?? []) : [];
}
