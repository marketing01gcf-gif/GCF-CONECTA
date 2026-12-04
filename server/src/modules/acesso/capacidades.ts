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
  'grupo.gerenciar',
  'rotina.configurar',
  'competencia.abrir',
  'rotina.alterarStatus',
  'rotina.reabrir',
  'rotina.observar',
  'documento.analisar',
  'documento.solicitar',
  'arquivo.baixar',
  'entrega.publicar',
  'entrega.cancelar',
  /** Importar a situação das demandas do gestor atual (planilha) */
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
  GESTOR: [
    ...OPERACAO_FISCAL,
    'carteira.visualizarTudo',
    'carteira.redistribuir',
    'empresa.gerenciar',
    'empresa.importar',
    'demanda.importar',
    'grupo.gerenciar',
    'rotina.configurar',
    'competencia.abrir',
    // Acessos de clientes e Usuários: Gestor e Administrador (o Fiscal vê quem acessa só na ficha da empresa)
    'vinculo.visualizar',
    'vinculo.revogar',
    'usuario.visualizar',
    'usuario.redefinirSenha',
    'indicadores.visualizar',
    'auditoria.visualizar',
  ],
  // 'carteira.visualizarTudo' do Fiscal depende da configuração "carteira.fiscalVisualizaTodas"
  FISCAL: OPERACAO_FISCAL,
};

export function capacidadesDoPerfilExterno(perfil: string): readonly CapacidadeExterna[] {
  return CAPACIDADES_POR_PERFIL_EXTERNO[perfil as PerfilExterno] ?? [];
}

export function capacidadesDoPerfilInterno(perfil: string | null | undefined): readonly CapacidadeInterna[] {
  return perfil ? (CAPACIDADES_POR_PERFIL_INTERNO[perfil as PerfilInterno] ?? []) : [];
}
