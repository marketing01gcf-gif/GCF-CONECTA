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
  /** Autorizar empresa com responsável diferente do responsável do grupo, com motivo: Supervisor e Administrador (D612; antes, só o Administrador) */
  'responsabilidade.dividir',
  'empresa.visualizar',
  'empresa.gerenciar',
  'empresa.importar',
  /**
   * Rotinas e documentos exigidos de UMA empresa, na ficha dela (cadastro), e "Aplicar nas rotinas abertas" ao mudar
   * "Pedir documentos pelo portal": Administrador e, desde a D602, o Supervisor (na D353, só o Administrador)
   */
  'empresa.configurarRotinas',
  'grupo.gerenciar',
  /** Catálogos: tipos de rotina, tipos de documento e atribuição em lote (somente Administrador desde a D320) */
  'rotina.configurar',
  /** Abrir competência (somente Administrador desde a D320; a abertura automática continua) */
  'competencia.abrir',
  'rotina.alterarStatus',
  /** Voltar a rotina para uma situação anterior, com justificativa: Supervisor e Administrador (D545) */
  'rotina.reabrir',
  /** Mudar as datas da rotina no mês: Supervisor e Administrador (D545) */
  'rotina.editarDatas',
  'rotina.observar',
  /** D500 — marcar "Feito" na linha do tempo da apuração (o Fiscal, só na própria carteira) */
  'apuracao.marcar',
  /** D502 e D544 — desfazer o último passo feito, com motivo: Supervisor e Administrador */
  'apuracao.desfazer',
  /** D541 — concluir a verificação dos arquivos com justificativa, quando o sistema não lê o CNPJ ou o mês: Supervisor e Administrador */
  'apuracao.justificar',
  'documento.analisar',
  'documento.solicitar',
  'arquivo.baixar',
  'entrega.publicar',
  /** D528 — publicar, com justificativa, uma guia que já venceu: Supervisor e Administrador */
  'entrega.publicarVencida',
  'entrega.cancelar',
  /** D506 — cadastro "Tipos de entrega" (o que a equipe envia, por tributação): Administrador e Supervisor */
  'entrega.configurarTipos',
  /** Importar a situação das demandas do gestor atual e o "sem movimento" (planilhas): somente Administrador desde a D320 */
  'demanda.importar',
  /** Conferência: publicar as guias da automação e resolver os documentos não identificados. Supervisor e Administrador (D529) */
  'conferencia.operar',
  /** Importar documentos em lote (pasta, arquivos ou ZIP): Administrador e Supervisor desde a D522 */
  'lote.importar',
  /** Conferir comprovante, confirmar ou recusar a informação de pagamento (o Fiscal, só na própria carteira) */
  'pagamento.conferir',
  'vinculo.visualizar',
  'vinculo.aprovar',
  'vinculo.revogar',
  'convite.gerar',
  'usuario.visualizar',
  'usuario.gerenciar',
  /** D603 — adicionar usuário da equipe, só do perfil Fiscal (o Supervisor; o Administrador cria qualquer perfil) */
  'usuario.criarFiscal',
  /** D613 — gerar senha temporária, bloquear e desbloquear, só de usuário do perfil Fiscal (o Supervisor). Nunca vale para cliente nem para outro perfil */
  'usuario.gerenciarFiscal',
  /** Redefinir a senha de outra pessoa (senha temporária, troca obrigatória): só o Administrador desde a D601 */
  'usuario.redefinirSenha',
  'indicadores.visualizar',
  /** D601 — receber os avisos consolidados do escritório (rotinas atrasadas, empresa sem movimento). Só leitura */
  'aviso.escritorio',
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
  'rotina.observar',
  'apuracao.marcar',
  'documento.analisar',
  'documento.solicitar',
  'arquivo.baixar',
  'entrega.publicar',
  'entrega.cancelar',
  'pagamento.conferir',
  'calendario.visualizar',
];

export const CAPACIDADES_POR_PERFIL_INTERNO: Record<PerfilInterno, readonly CapacidadeInterna[]> = {
  /** D607 — pode tudo, para agir em emergência. Só não recebe os avisos do dia a dia do escritório: são do Supervisor e do Gestor. */
  ADMIN: CAPACIDADES_INTERNAS.filter((c) => c !== 'aviso.escritorio'),
  /**
   * D601 — a Gestora só consulta: vê o escritório todo (inclusive os arquivos) e não grava nada. Cadastro, carteiras,
   * senhas e acessos de clientes, que eram dela desde a D319, são só do Administrador. Nada aqui pode liberar escrita:
   * o teste permissoesPerfis varre todas as rotas e exige 403 para ela em cada uma.
   */
  GESTOR: [
    'interno.acessar',
    'painel.visualizar',
    'empresa.visualizar',
    'calendario.visualizar',
    'arquivo.baixar',
    'carteira.visualizarTudo',
    // Acessos de clientes e Usuários, só para consulta (o Fiscal vê quem acessa só na ficha da empresa)
    'vinculo.visualizar',
    'usuario.visualizar',
    'indicadores.visualizar',
    'aviso.escritorio',
    'auditoria.visualizar',
  ],
  /**
   * D602 — o Supervisor do fiscal faz tudo o que o Fiscal faz, em todas as carteiras; configura as rotinas das empresas;
   * vê a Gestão do escritório; e adiciona usuários do perfil Fiscal. Não cadastra empresas nem grupos e não mexe nas
   * configurações do sistema. Desde a D533, é ele quem distribui as empresas entre os fiscais.
   */
  SUPERVISOR: [
    ...OPERACAO_FISCAL,
    // D545 — eram também do Fiscal
    'rotina.reabrir',
    'rotina.editarDatas',
    'apuracao.desfazer',
    'apuracao.justificar',
    'entrega.publicarVencida',
    // D529 — era também do Fiscal
    'conferencia.operar',
    // D533 — distribui as empresas e os grupos entre os fiscais; importar e os tipos de entrega são só do Administrador
    'carteira.redistribuir',
    // D612 — ao distribuir, pode deixar uma empresa com fiscal diferente do fiscal do grupo, com motivo
    'responsabilidade.dividir',
    'carteira.visualizarTudo',
    'empresa.configurarRotinas',
    'usuario.visualizar',
    'usuario.criarFiscal',
    'usuario.gerenciarFiscal',
    'indicadores.visualizar',
    'aviso.escritorio',
  ],
  FISCAL: OPERACAO_FISCAL,
};

/** D319 — quem pode trabalhar nas rotinas: Fiscal, Supervisor e Administrador. */
export const PERFIS_QUE_OPERAM = (Object.keys(CAPACIDADES_POR_PERFIL_INTERNO) as PerfilInterno[]).filter((p) => CAPACIDADES_POR_PERFIL_INTERNO[p].includes('rotina.alterarStatus'));

/**
 * D324 e D607 — quem pode responder por empresa, grupo ou rotina: Fiscal e Supervisor. O Gestor só consulta, e o Administrador não tem
 * as telas do dia a dia no menu: a carteira no nome de um deles ficaria sem ninguém para tocar.
 */
export const PERFIS_QUE_RESPONDEM: PerfilInterno[] = PERFIS_QUE_OPERAM.filter((p) => p !== 'ADMIN');

/** O perfil, na frase que recusa a escolha (null: pode responder). */
export function perfilQueNaoResponde(perfil: string | null): 'Gestor' | 'Administrador' | null {
  if ((PERFIS_QUE_RESPONDEM as string[]).includes(perfil ?? '')) return null;
  return perfil === 'ADMIN' ? 'Administrador' : 'Gestor';
}

export function capacidadesDoPerfilExterno(perfil: string): readonly CapacidadeExterna[] {
  return CAPACIDADES_POR_PERFIL_EXTERNO[perfil as PerfilExterno] ?? [];
}

export function capacidadesDoPerfilInterno(perfil: string | null | undefined): readonly CapacidadeInterna[] {
  return perfil ? (CAPACIDADES_POR_PERFIL_INTERNO[perfil as PerfilInterno] ?? []) : [];
}
