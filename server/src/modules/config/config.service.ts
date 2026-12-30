import { prisma } from '../../lib/prisma';

/** Configurações editáveis pelo administrador (com valores padrão). */
export const CONFIG_PADRAO = {
  /** Exige MFA (TOTP) para todos os usuários internos */
  'mfa.obrigatorioInternos': false,
  // D252: "carteira.fiscalVisualizaTodas" saiu — o Fiscal vê só a própria carteira (o registro antigo no banco é ignorado)
  /** Dias de antecedência para alertas de prazo e vencimento */
  'alertas.diasAntecedencia': 3,
  /** Abre automaticamente a competência anterior no dia 1º de cada mês */
  'competencia.aberturaAutomatica': false,
  /** Prazo de guarda dos arquivos (anos) */
  'retencao.anosArquivos': 6,
  /** Sem efeito desde a D609: a rotina de retenção só relata, com a opção ligada ou não (nada é apagado sem cópia em outro lugar) */
  'retencao.exclusaoAutomatica': false,
  /** Documentos identificados (conferidos pelo conteúdo) ficam visíveis ao cliente sem ação do fiscal */
  'entrega.disponibilizarAutomaticamente': false,
  /** Regra geral da data recomendada de entrega: dias antes do vencimento (Bloco 6) */
  'entrega.diasAntesVencimento': 4,
  /** 8.4 — aprova sozinho (perfil Responsável) o pedido de acesso de e-mail CONFIRMADO que está nos contatos da empresa */
  'vinculo.aprovarAutomaticoPorEmail': false,
  /** 8.11 — competências SEGUIDAS sem movimento para gerar o alerta interno */
  'alertas.semMovimento.meses': 3,
  /** 8.11 — além do responsável fiscal, avisar também os gestores */
  'alertas.semMovimento.notificarGestor': false,
} as const;

export type ChaveConfig = keyof typeof CONFIG_PADRAO;
type ValorConfig<K extends ChaveConfig> = (typeof CONFIG_PADRAO)[K] extends boolean ? boolean : number;

export const DESCRICAO_CONFIG: Record<ChaveConfig, string> = {
  'mfa.obrigatorioInternos': 'Exigir autenticação em dois fatores (MFA) para a equipe interna',
  'alertas.diasAntecedencia': 'Dias de antecedência para alertas de prazo e vencimento',
  'competencia.aberturaAutomatica': 'Abrir automaticamente a competência anterior no dia 1º de cada mês',
  'retencao.anosArquivos': 'Prazo de guarda dos arquivos (anos). Hoje só serve para contar os arquivos que passaram do prazo: nada é apagado',
  'retencao.exclusaoAutomatica': 'Sem efeito desde 30/12/2026: nenhum arquivo é apagado enquanto não houver outro lugar para guardá-lo. A rotina de retenção só conta os arquivos que passaram do prazo',
  'entrega.disponibilizarAutomaticamente': 'Sem efeito desde o 8.8: documentos importados (lote/automação) só chegam ao cliente pelo "Conferir e publicar" (tela Conferir guias)',
  'vinculo.aprovarAutomaticoPorEmail': 'Aprovar automaticamente, como Responsável, o pedido de acesso feito com e-mail confirmado que está entre os e-mails de contato da empresa',
  'alertas.semMovimento.meses': 'Alerta de empresa sem movimento: número de competências seguidas sem movimento (de 2 a 24; padrão 3). Só a equipe vê',
  'alertas.semMovimento.notificarGestor': 'Alerta de empresa sem movimento: avisar também os gestores (o responsável fiscal da empresa é sempre avisado)',
  'entrega.diasAntesVencimento': 'Data recomendada de entrega ao cliente: pelo menos N dias antes do vencimento (regra geral do escritório; a preferência da empresa pode antecipar)',
};

let cache: Map<string, unknown> | null = null;
let cacheEm = 0;
const TTL = 30_000;

async function carregar(): Promise<Map<string, unknown>> {
  if (cache && Date.now() - cacheEm < TTL) return cache;
  const linhas = await prisma.configuracao.findMany();
  cache = new Map(linhas.map((l) => [l.chave, JSON.parse(l.valor) as unknown]));
  cacheEm = Date.now();
  return cache;
}

export async function obterConfig<K extends ChaveConfig>(chave: K): Promise<ValorConfig<K>> {
  const mapa = await carregar();
  return (mapa.has(chave) ? mapa.get(chave) : CONFIG_PADRAO[chave]) as ValorConfig<K>;
}

export async function listarConfig() {
  const mapa = await carregar();
  return (Object.keys(CONFIG_PADRAO) as ChaveConfig[]).map((chave) => ({
    chave,
    descricao: DESCRICAO_CONFIG[chave],
    tipo: typeof CONFIG_PADRAO[chave],
    valor: mapa.has(chave) ? mapa.get(chave) : CONFIG_PADRAO[chave],
    padrao: CONFIG_PADRAO[chave],
  }));
}

export async function definirConfig(chave: ChaveConfig, valor: boolean | number, usuarioId: string) {
  const esperado = typeof CONFIG_PADRAO[chave];
  if (typeof valor !== esperado) throw new Error(`Valor inválido para ${chave}`);
  await prisma.configuracao.upsert({
    where: { chave },
    create: { chave, valor: JSON.stringify(valor), atualizadoPor: usuarioId },
    update: { valor: JSON.stringify(valor), atualizadoPor: usuarioId },
  });
  cache = null;
}

export function limparCacheConfig() {
  cache = null;
}
