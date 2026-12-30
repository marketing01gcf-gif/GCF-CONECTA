import type { Request } from 'express';
import ExcelJS from 'exceljs';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { lerMatriz } from '../../lib/planilha';
import { normalizarBusca } from '../../lib/texto';
import { cnpjValido, formatarCnpj, normalizarCnpj } from '../../../../shared/cnpj';
import { MENSAGEM_NUMERO_EMPRESA, REGEX_NUMERO_EMPRESA, REGIMES, UFS, normalizarNumeroEmpresa, regimeAtendido, type Regime } from '../../../../shared/dominio';
import { normalizarTelefone, telefoneValido } from '../../../../shared/telefone';
import { grupoPorExtenso, lerGrupoDaPlanilha } from '../../../../shared/grupo';
import { perfilQueNaoResponde } from '../acesso/capacidades';
import { auditar } from '../auditoria/auditoria.service';
import { montarBusca } from './empresas.service';
import { vincularSolicitacoesOrfas } from '../vinculos/vinculos.service';
import { emitir } from '../../lib/eventos';
import { avaliarConflitos, mensagemConflito, podeDividir, registrarMudancaEmpresa, type MudancaResponsavel, type PedidoDivisao } from './responsabilidade.service';
import { recalcularDatasRecomendadas } from '../preventivo/preventivo.service';
import { definirEmailsContato, emailsContatoDaEmpresa, MAX_EMAILS_CONTATO, normalizarEmailsContato } from './emailsContato.service';
import { acessosQueSeAbrem, auditarAcessos, mensagemDeAcesso, type AcessoAberto, type ConfirmacaoAcesso } from './acessoGrupo.service';
import type { PreferenciaEntrega } from '../../../../shared/dominio';
import { aplicarRotinasDaTributacao } from '../rotinas/tributacao.service';

/**
 * Importação em massa de empresas (CSV ou XLSX).
 * Fluxo sem estado: o arquivo é enviado para PRÉVIA (validação, nada é gravado)
 * e depois reenviado para CONFIRMAR (grava as linhas válidas; atualiza por CNPJ).
 */

export const COLUNAS = [
  // D260 — número interno da empresa no escritório (opcional; em branco = não altera)
  { chave: 'numero', titulo: 'numero', obrigatoria: false, exemplo: '' },
  { chave: 'cnpj', titulo: 'cnpj', obrigatoria: true, exemplo: '12.345.678/0001-95' },
  { chave: 'razaoSocial', titulo: 'razao_social', obrigatoria: true, exemplo: 'Empresa Exemplo Ltda' },
  { chave: 'nomeFantasia', titulo: 'nome_fantasia', obrigatoria: false, exemplo: 'Exemplo' },
  { chave: 'regime', titulo: 'regime', obrigatoria: true, exemplo: 'Simples Nacional' },
  { chave: 'uf', titulo: 'uf', obrigatoria: true, exemplo: 'MA' },
  { chave: 'municipio', titulo: 'municipio', obrigatoria: true, exemplo: 'São Luís' },
  { chave: 'inscricaoEstadual', titulo: 'inscricao_estadual', obrigatoria: false, exemplo: '' },
  { chave: 'inscricaoMunicipal', titulo: 'inscricao_municipal', obrigatoria: false, exemplo: '' },
  // D316 — telefone da empresa (opcional; em branco = não altera; inválido = aviso, e o resto da linha segue)
  { chave: 'telefone', titulo: 'telefone', obrigatoria: false, exemplo: '(98) 3222-0000' },
  { chave: 'responsavelEmail', titulo: 'responsavel_email', obrigatoria: false, exemplo: 'fiscal@gcf.com.br' },
  { chave: 'grupo', titulo: 'grupo', obrigatoria: false, exemplo: 'Grupo Exemplo' },
  { chave: 'ativa', titulo: 'ativa', obrigatoria: false, exemplo: 'sim' },
  // Bloco 6 — preferência de entrega (preencha no máximo UMA das três; em branco = não altera)
  { chave: 'preferenciaAteDia', titulo: 'receber_ate_dia', obrigatoria: false, exemplo: '' },
  { chave: 'preferenciaDiasAntes', titulo: 'receber_dias_antes_vencimento', obrigatoria: false, exemplo: '' },
  { chave: 'preferenciaPrimeiroDiaUtil', titulo: 'receber_primeiro_dia_util', obrigatoria: false, exemplo: '' },
  { chave: 'preferenciaObservacao', titulo: 'preferencia_observacao', obrigatoria: false, exemplo: '' },
  // 8.4 — e-mails de contato (opcional; vários separados por vírgula; em branco = não altera; preenchida = ACRESCENTA)
  { chave: 'emailsContato', titulo: 'emails_contato', obrigatoria: false, exemplo: '' },
] as const;

type Chave = (typeof COLUNAS)[number]['chave'];
/** Linha "crua" de empresa, independente da origem (planilha, API externa...). */
export type LinhaBruta = Partial<Record<Chave, string>>;

/**
 * PONTO DE EXTENSÃO — fonte de empresas.
 * Hoje: planilha CSV/XLSX. Futuro: API do sistema contábil/ERP. Uma nova fonte
 * só precisa produzir LinhaBruta[]; validação, criação/atualização por CNPJ,
 * vínculo de solicitações pendentes e auditoria são reaproveitados.
 */
export interface FonteEmpresas {
  /** Identificação da origem (registrada na auditoria) */
  nome: string;
  ler(): Promise<LinhaBruta[]>;
}

export function fontePlanilha(conteudo: Buffer, nomeArquivo: string): FonteEmpresas {
  return { nome: `planilha:${nomeArquivo}`, ler: () => lerPlanilha(conteudo, nomeArquivo) };
}

interface GrupoDaLinha {
  id?: string;
  nome: string;
  numero: number | null;
  /** O grupo já existe sem número e a planilha trouxe um ("G54 - Nome"): a confirmação grava */
  gravarNumero?: boolean;
}

export interface LinhaValidada {
  linha: number;
  cnpj: string;
  razaoSocial: string;
  acao: 'CRIAR' | 'ATUALIZAR' | 'ERRO';
  erros: string[];
  avisos: string[];
  /** Conflito de responsabilidade de grupo (exige confirmação do Administrador) */
  conflito: string | null;
  /** D354 — quem passará a ver a empresa se a linha entrar no grupo (exige confirmação) */
  acessoGrupo: string | null;
  dados?: {
    /** D260 — número interno: ausente = não altera */
    numero?: string;
    cnpj: string;
    razaoSocial: string;
    nomeFantasia: string | null;
    regime: Regime;
    uf: string;
    municipio: string;
    inscricaoEstadual: string | null;
    inscricaoMunicipal: string | null;
    responsavelFiscalId: string | null;
    /** D314 — grupo já resolvido: `id` quando existe; sem `id`, é criado na confirmação. Ausente = não altera */
    grupo?: GrupoDaLinha;
    /** D316 — telefone (só os dígitos): ausente = não altera */
    telefone?: string;
    ativa: boolean;
    /** Preferência de entrega: ausente = não altera */
    preferencia?: { preferenciaEntregaTipo: PreferenciaEntrega; preferenciaEntregaValor: number | null };
    preferenciaObservacao?: string;
    /** 8.4 — e-mails de contato a acrescentar (ausente = não altera) */
    emailsContato?: string[];
  };
}

const SIM = ['sim', 's', 'x', 'true', '1'];

/** Colunas de preferência da planilha → tipo/valor (no máximo uma preenchida). */
function lerPreferencia(l: LinhaBruta, erros: string[]): { preferenciaEntregaTipo: PreferenciaEntrega; preferenciaEntregaValor: number | null } | undefined {
  const ateDia = (l.preferenciaAteDia ?? '').trim();
  const diasAntes = (l.preferenciaDiasAntes ?? '').trim();
  const primeiro = normalizarBusca(l.preferenciaPrimeiroDiaUtil ?? '');
  const marcadas = [ateDia, diasAntes, SIM.includes(primeiro) ? 'x' : ''].filter(Boolean).length;
  if (marcadas === 0) return undefined;
  if (marcadas > 1) {
    erros.push('Preferência de entrega: preencha só uma das colunas (receber_ate_dia, receber_dias_antes_vencimento ou receber_primeiro_dia_util)');
    return undefined;
  }
  if (ateDia) {
    const n = Number(ateDia);
    if (!Number.isInteger(n) || n < 1 || n > 31) erros.push(`receber_ate_dia inválido: "${ateDia}" (use um dia de 1 a 31)`);
    else return { preferenciaEntregaTipo: 'ATE_DIA', preferenciaEntregaValor: n };
    return undefined;
  }
  if (diasAntes) {
    const n = Number(diasAntes);
    if (!Number.isInteger(n) || n < 1 || n > 60) erros.push(`receber_dias_antes_vencimento inválido: "${diasAntes}" (use de 1 a 60)`);
    else return { preferenciaEntregaTipo: 'DIAS_ANTES', preferenciaEntregaValor: n };
    return undefined;
  }
  return { preferenciaEntregaTipo: 'PRIMEIRO_DIA_UTIL', preferenciaEntregaValor: null };
}

/** D560 — o que a prévia diz na linha com MEI (T.I., 29/12/2026) */
export const MENSAGEM_MEI_NAO_ATENDIDO = 'MEI: o GCF não atende esta tributação. A linha não será importada.';

// O MEI continua aqui para a linha ser reconhecida e recusada com o motivo certo, e não como "regime inválido"
const MAPA_REGIME: Record<string, Regime> = {
  simples: 'SIMPLES_NACIONAL',
  'simples nacional': 'SIMPLES_NACIONAL',
  simples_nacional: 'SIMPLES_NACIONAL',
  sn: 'SIMPLES_NACIONAL',
  presumido: 'LUCRO_PRESUMIDO',
  'lucro presumido': 'LUCRO_PRESUMIDO',
  lucro_presumido: 'LUCRO_PRESUMIDO',
  lp: 'LUCRO_PRESUMIDO',
  real: 'LUCRO_REAL',
  'lucro real': 'LUCRO_REAL',
  lucro_real: 'LUCRO_REAL',
  lr: 'LUCRO_REAL',
  mei: 'MEI',
  microempreendedor: 'MEI',
  'microempreendedor individual': 'MEI',
};

function chaveDoCabecalho(h: string): Chave | null {
  const n = normalizarBusca(h).replace(/[\s-]+/g, '_');
  const achada = COLUNAS.find((c) => c.titulo === n || normalizarBusca(c.chave) === n.replace(/_/g, ''));
  if (achada) return achada.chave;
  const sinonimos: Record<string, Chave> = { razao: 'razaoSocial', fantasia: 'nomeFantasia', cidade: 'municipio', ie: 'inscricaoEstadual', im: 'inscricaoMunicipal', responsavel: 'responsavelEmail', regime_tributario: 'regime', fone: 'telefone', tel: 'telefone', celular: 'telefone', telefone_empresa: 'telefone', grupo_empresarial: 'grupo', numero_grupo: 'grupo' };
  return sinonimos[n] ?? null;
}

export async function lerPlanilha(conteudo: Buffer, nomeArquivo: string): Promise<LinhaBruta[]> {
  const matriz = await lerMatriz(conteudo, nomeArquivo);
  if (matriz.length < 2) throw erro.requisicao('A planilha não tem linhas de dados.');
  const cab = matriz[0].map(chaveDoCabecalho);
  const faltando = COLUNAS.filter((c) => c.obrigatoria && !cab.includes(c.chave)).map((c) => c.titulo);
  if (faltando.length) throw erro.requisicao(`Colunas obrigatórias ausentes: ${faltando.join(', ')}. Use o modelo de importação.`);
  if (matriz.length > 5001) throw erro.requisicao('Limite de 5.000 empresas por importação.');
  return matriz.slice(1).map((linha) => {
    const obj: LinhaBruta = {};
    cab.forEach((k, i) => {
      if (k) obj[k] = linha[i] ?? '';
    });
    return obj;
  });
}

/**
 * D314 — coluna "grupo" da planilha: nome exato de um grupo, número ("G54") ou os dois ("G54 - Grupo Exemplo").
 * O nome exato vem primeiro (há grupos cadastrados cujo nome termina em número). Número sozinho que não existe é erro:
 * criar um grupo sem saber o nome dele deixaria o cadastro errado. Grupo existente nunca é renomeado nem renumerado.
 */
function criarResolvedorDeGrupo(existentes: { id: string; nome: string; numero: number | null }[], linhas: LinhaBruta[]) {
  const grupos = existentes.map(({ id, nome, numero }) => ({ id, nome, numero }));
  const porNome = new Map(grupos.map((g) => [normalizarBusca(g.nome), g]));
  const porNumero = new Map(grupos.filter((g) => g.numero).map((g) => [g.numero!, g]));
  // Grupos que a própria planilha cria: "G60 - Novo" numa linha vale para "G60" e "Novo" nas outras
  const novos = new Map<string, number | null>();
  for (const l of linhas) {
    const { numero, nome } = lerGrupoDaPlanilha(l.grupo ?? '');
    if (!nome || porNome.has(normalizarBusca(nome)) || (numero && porNumero.has(numero))) continue;
    const chave = normalizarBusca(nome);
    novos.set(chave, novos.get(chave) ?? numero);
  }
  const nomeNovo = new Map<number, string>();
  for (const l of linhas) {
    const { numero, nome } = lerGrupoDaPlanilha(l.grupo ?? '');
    if (numero && nome && novos.get(normalizarBusca(nome)) === numero && !nomeNovo.has(numero)) nomeNovo.set(numero, nome);
  }
  /** Dois grupos da planilha não podem ficar com o mesmo número: vale o primeiro, o outro é erro na linha */
  const numeroDeOutro = (numero: number | null, nome: string) => {
    if (!numero) return false;
    const dono = nomeNovo.get(numero);
    if (!dono) nomeNovo.set(numero, nome);
    return !!dono && normalizarBusca(dono) !== normalizarBusca(nome);
  };
  const repetido = (texto: string) => `Número de grupo repetido na planilha: ${texto.trim().slice(0, 80)}`;

  return (texto: string, erros: string[], avisos: string[]): GrupoDaLinha | undefined => {
    const inteiro = porNome.get(normalizarBusca(texto));
    if (inteiro) return inteiro;
    const { numero, nome } = lerGrupoDaPlanilha(texto);
    if (!numero && !nome) return undefined;
    const doNumero = numero ? porNumero.get(numero) : undefined;
    if (doNumero) {
      if (nome && normalizarBusca(nome) !== normalizarBusca(doNumero.nome)) avisos.push(`O grupo G${numero} está cadastrado como "${doNumero.nome}": vale o cadastro`);
      return doNumero;
    }
    if (!nome) {
      const doMesmoArquivo = nomeNovo.get(numero!);
      if (doMesmoArquivo) return { nome: doMesmoArquivo, numero };
      erros.push(`Grupo G${numero} não cadastrado: informe também o nome (ex.: G${numero} - Grupo Exemplo)`);
      return undefined;
    }
    const doNome = porNome.get(normalizarBusca(nome));
    if (doNome) {
      if (numero && doNome.numero) {
        erros.push(`O grupo ${grupoPorExtenso(doNome)} já tem outro número: a planilha trouxe G${numero}`);
        return undefined;
      }
      if (numeroDeOutro(numero, nome)) {
        erros.push(repetido(texto));
        return undefined;
      }
      return { ...doNome, numero: numero ?? doNome.numero, gravarNumero: !!numero };
    }
    const numeroNovo = novos.get(normalizarBusca(nome)) ?? null;
    if ((numero && numeroNovo !== numero) || numeroDeOutro(numeroNovo, nome)) {
      erros.push(repetido(texto));
      return undefined;
    }
    return { nome, numero: numeroNovo };
  };
}

export interface ContextoImportacao {
  /** Usuário pode autorizar divisão de grupo (Administrador) */
  podeDividir: boolean;
}

/** D354 — acessos que as linhas válidas abririam; a `chave` é o número da linha. */
async function acessosDasLinhas(linhas: LinhaValidada[]): Promise<AcessoAberto[]> {
  const validas = linhas.filter((l) => l.dados);
  const atuais = new Map((await prisma.empresa.findMany({ where: { cnpj: { in: validas.map((l) => l.dados!.cnpj) } }, select: { id: true, cnpj: true, grupoId: true, ativa: true } })).map((e) => [e.cnpj, e]));
  return acessosQueSeAbrem(
    validas.map((l) => {
      const atual = atuais.get(l.dados!.cnpj);
      const grupo = l.dados!.grupo;
      return {
        empresaId: atual?.id ?? null,
        chave: String(l.linha),
        razaoSocial: l.razaoSocial,
        grupoAtualId: atual?.grupoId ?? null,
        ativaAntes: atual?.ativa ?? false,
        novoGrupoId: grupo ? (grupo.id ?? `novo:${normalizarBusca(grupo.nome)}`) : (atual?.grupoId ?? null),
        ativaDepois: l.dados!.ativa,
      };
    }),
  );
}

export async function validarLinhas(linhas: LinhaBruta[], ctx: ContextoImportacao = { podeDividir: false }): Promise<LinhaValidada[]> {
  const equipe = await prisma.usuario.findMany({ where: { tipo: 'INTERNO', status: 'ATIVO' }, select: { id: true, email: true, perfilInterno: true } });
  const porEmail = new Map(equipe.map((u) => [u.email, u]));
  const cnpjs = linhas.map((l) => normalizarCnpj(l.cnpj ?? '')).filter(Boolean);
  const existentesLista = await prisma.empresa.findMany({ where: { cnpj: { in: cnpjs } }, select: { id: true, cnpj: true, responsavelFiscalId: true, grupoId: true } });
  const existentes = new Set(existentesLista.map((e) => e.cnpj));
  const vistos = new Map<string, number>();
  // D260 — número interno: único na planilha e no cadastro (o da própria empresa pode se repetir)
  const numeros = linhas.map((l) => normalizarNumeroEmpresa(l.numero)).filter((n): n is string => !!n);
  const donoDoNumero = new Map((await prisma.empresa.findMany({ where: { numero: { in: numeros } }, select: { numero: true, cnpj: true, razaoSocial: true } })).map((e) => [e.numero!, e]));
  const numerosVistos = new Map<string, number>();
  const gruposExistentes = await prisma.grupoEmpresarial.findMany({ select: { id: true, nome: true, numero: true, responsavelFiscalId: true } });
  const resolverGrupo = criarResolvedorDeGrupo(gruposExistentes, linhas);

  const validadas = linhas.map((l, i): LinhaValidada => {
    const linha = i + 2; // +1 cabeçalho, +1 base 1
    const erros: string[] = [];
    const avisos: string[] = [];
    const cnpj = normalizarCnpj(l.cnpj ?? '');
    if (!cnpj) erros.push('CNPJ não informado');
    else if (!cnpjValido(cnpj)) erros.push('CNPJ inválido (dígito verificador)');
    else if (vistos.has(cnpj)) erros.push(`CNPJ repetido na planilha (linha ${vistos.get(cnpj)})`);
    else vistos.set(cnpj, linha);

    const numero = normalizarNumeroEmpresa(l.numero);
    if (numero) {
      const dono = donoDoNumero.get(numero);
      if (!REGEX_NUMERO_EMPRESA.test(numero)) erros.push(MENSAGEM_NUMERO_EMPRESA);
      else if (numerosVistos.has(numero)) erros.push(`Número ${numero} repetido na planilha (linha ${numerosVistos.get(numero)})`);
      else if (dono && dono.cnpj !== cnpj) erros.push(`O número ${numero} já é da empresa ${dono.razaoSocial}`);
      numerosVistos.set(numero, numerosVistos.get(numero) ?? linha);
    }

    const razaoSocial = (l.razaoSocial ?? '').trim();
    if (razaoSocial.length < 2) erros.push('Razão social não informada');
    const regime = MAPA_REGIME[normalizarBusca(l.regime ?? '')] ?? ((REGIMES as readonly string[]).includes((l.regime ?? '').toUpperCase()) ? ((l.regime ?? '').toUpperCase() as Regime) : null);
    if (!regime) erros.push(`Regime inválido: "${l.regime ?? ''}" (use Simples Nacional, Lucro Presumido ou Lucro Real)`);
    // D560 — o GCF não atende MEI: a linha fica de fora, com o motivo, e as outras seguem
    else if (!regimeAtendido(regime)) erros.push(MENSAGEM_MEI_NAO_ATENDIDO);
    const uf = (l.uf ?? '').trim().toUpperCase();
    if (!(UFS as readonly string[]).includes(uf)) erros.push(`UF inválida: "${l.uf ?? ''}"`);
    const municipio = (l.municipio ?? '').trim();
    if (!municipio) erros.push('Município não informado');

    let responsavelFiscalId: string | null = null;
    const email = (l.responsavelEmail ?? '').trim().toLowerCase();
    if (email) {
      const pessoa = porEmail.get(email);
      const recusado = pessoa ? perfilQueNaoResponde(pessoa.perfilInterno) : null;
      // D324 e D607 — o Gestor e o Administrador não respondem por carteira: a linha entra, e o responsável fica como está
      if (!pessoa) avisos.push(`Responsável "${email}" não encontrado na equipe — ficará sem responsável`);
      else if (recusado) avisos.push(`"${email}" é do perfil ${recusado} e não pode ser responsável: informe um Fiscal`);
      else responsavelFiscalId = pessoa.id;
    }
    const ativaTexto = normalizarBusca(l.ativa ?? '');
    const ativa = !['nao', 'n', 'false', '0', 'inativa', 'inativo'].includes(ativaTexto);
    const preferencia = lerPreferencia(l, erros);
    const preferenciaObservacao = (l.preferenciaObservacao ?? '').trim().slice(0, 500) || undefined;
    // 8.4 — e-mails de contato: inválido = erro na linha (nada é gravado dessa linha)
    const contatos = normalizarEmailsContato(l.emailsContato ?? '');
    if (contatos.invalidos.length) erros.push(`E-mail(s) de contato inválido(s): ${contatos.invalidos.slice(0, 5).join(', ')}`);
    else if (contatos.emails.length > MAX_EMAILS_CONTATO) erros.push(`No máximo ${MAX_EMAILS_CONTATO} e-mails de contato por empresa`);

    // D316 — telefone fora do padrão não derruba a linha: avisa e deixa como está no cadastro
    const telefone = normalizarTelefone(l.telefone);
    const telefoneOk = !!telefone && telefoneValido(telefone);
    if ((l.telefone ?? '').trim() && !telefoneOk) avisos.push(`Telefone "${(l.telefone ?? '').trim().slice(0, 40)}" inválido: não será gravado (use DDD + número, ex.: (98) 3222-0000)`);
    const grupo = resolverGrupo(l.grupo ?? '', erros, avisos);

    const acao: LinhaValidada['acao'] = erros.length ? 'ERRO' : existentes.has(cnpj) ? 'ATUALIZAR' : 'CRIAR';
    return {
      linha,
      cnpj: cnpj ? formatarCnpj(cnpj) : '',
      razaoSocial,
      acao,
      erros,
      avisos,
      conflito: null,
      acessoGrupo: null,
      dados:
        acao === 'ERRO'
          ? undefined
          : {
              ...(numero ? { numero } : {}),
              cnpj,
              razaoSocial,
              nomeFantasia: (l.nomeFantasia ?? '').trim() || null,
              regime: regime!,
              uf,
              municipio,
              inscricaoEstadual: (l.inscricaoEstadual ?? '').trim() || null,
              inscricaoMunicipal: (l.inscricaoMunicipal ?? '').trim() || null,
              responsavelFiscalId,
              ...(telefoneOk ? { telefone: telefone! } : {}),
              ...(grupo ? { grupo } : {}),
              ativa,
              ...(preferencia ? { preferencia } : {}),
              ...(preferenciaObservacao ? { preferenciaObservacao } : {}),
              ...(contatos.emails.length ? { emailsContato: contatos.emails } : {}),
            },
    };
  });

  // 8.4 — e-mails de contato: a planilha acrescenta; a soma não pode passar do limite
  const contatosAtuais = await prisma.emailContatoEmpresa.findMany({ where: { empresa: { cnpj: { in: cnpjs } } }, select: { email: true, empresa: { select: { cnpj: true } } } });
  for (const v of validadas) {
    if (!v.dados?.emailsContato) continue;
    const atuais = contatosAtuais.filter((c) => c.empresa.cnpj === v.dados!.cnpj).map((c) => c.email);
    if (new Set([...atuais, ...v.dados.emailsContato]).size > MAX_EMAILS_CONTATO) {
      v.erros.push(`E-mails de contato: a empresa ficaria com mais de ${MAX_EMAILS_CONTATO} (remova alguns pela ficha)`);
      v.acao = 'ERRO';
      v.dados = undefined;
    }
  }

  // ── Responsabilidade por grupo (Bloco 1) ──
  // Responsável efetivo: o da planilha; sem ele, o atual (atualização) ou o do grupo (empresa nova).
  const grupoPorId = new Map(gruposExistentes.map((g) => [g.id, g]));
  const porCnpj = new Map(existentesLista.map((e) => [e.cnpj, e]));
  const mudancas: MudancaResponsavel[] = [];
  for (const v of validadas) {
    if (!v.dados) continue;
    const atual = porCnpj.get(v.dados.cnpj);
    const grupo = v.dados.grupo?.id ? grupoPorId.get(v.dados.grupo.id) : undefined;
    const novoGrupoId = v.dados.grupo ? (grupo?.id ?? null) : (atual?.grupoId ?? null);
    if (!atual && !v.dados.responsavelFiscalId && grupo?.responsavelFiscalId) v.dados.responsavelFiscalId = grupo.responsavelFiscalId;
    mudancas.push({
      empresaId: atual?.id ?? null,
      chave: String(v.linha),
      razaoSocial: v.razaoSocial,
      responsavelAtualId: atual?.responsavelFiscalId ?? null,
      grupoAtualId: atual?.grupoId ?? null,
      novoResponsavelId: v.dados.responsavelFiscalId ?? atual?.responsavelFiscalId ?? null,
      novoGrupoId,
    });
  }
  const conflitos = await avaliarConflitos(mudancas);
  for (const c of conflitos) {
    const v = validadas.find((x) => String(x.linha) === c.chave)!;
    const mensagem = mensagemConflito(c, `a empresa ${v.razaoSocial}`);
    v.conflito = mensagem;
    if (!ctx.podeDividir) {
      v.erros.push(`${mensagem} Somente o Supervisor ou o Administrador pode confirmar a divisão.`);
      v.acao = 'ERRO';
      v.dados = undefined;
    }
  }
  // ── Acesso de cliente por grupo (D354) ──
  const acessos = await acessosDasLinhas(validadas);
  for (const v of validadas) {
    const daLinha = acessos.filter((a) => a.chave === String(v.linha));
    if (daLinha.length) v.acessoGrupo = mensagemDeAcesso(daLinha);
  }
  return validadas;
}

export function resumir(linhas: LinhaValidada[]) {
  return {
    total: linhas.length,
    criar: linhas.filter((l) => l.acao === 'CRIAR').length,
    atualizar: linhas.filter((l) => l.acao === 'ATUALIZAR').length,
    erros: linhas.filter((l) => l.acao === 'ERRO').length,
  };
}

export async function previa(req: Request | undefined, conteudo: Buffer, nome: string) {
  const linhas = await validarLinhas(await lerPlanilha(conteudo, nome), { podeDividir: podeDividir(req) });
  // Conflitos ficam fora do "resumo" (compatibilidade do contrato da prévia)
  return { resumo: resumir(linhas), conflitos: linhas.filter((l) => l.conflito).length, podeConfirmarDivisao: podeDividir(req), acessos: linhas.filter((l) => l.acessoGrupo).length, linhas };
}

/** Grava as linhas válidas da planilha (cria ou atualiza por CNPJ). Linhas com erro são ignoradas. */
export async function confirmar(req: Request, conteudo: Buffer, nome: string, divisao: PedidoDivisao & ConfirmacaoAcesso = {}) {
  return importarDeFonte(req, fontePlanilha(conteudo, nome), divisao);
}

/**
 * Importa de qualquer fonte (planilha hoje; integrações no futuro).
 * Linhas com conflito de responsabilidade só são gravadas com a divisão confirmada
 * pelo Administrador (com motivo); sem confirmação, são ignoradas e listadas como erro.
 * D354 — o mesmo para as linhas que dariam a um cliente o acesso a uma empresa pelo grupo (`confirmarAcessoGrupo`).
 */
export async function importarDeFonte(req: Request | undefined, fonte: FonteEmpresas, divisao: PedidoDivisao & ConfirmacaoAcesso = {}) {
  const linhas = await validarLinhas(await fonte.ler(), { podeDividir: podeDividir(req) });
  const comConflito = linhas.filter((l) => l.conflito && l.dados);
  let motivoDivisao: string | null = null;
  if (comConflito.length > 0 && divisao.confirmarDivisao) {
    motivoDivisao = divisao.motivoDivisao?.trim() ?? '';
    if (motivoDivisao.length < 10) throw erro.requisicao('Informe o motivo da divisão do grupo (mínimo de 10 caracteres).');
  } else {
    for (const l of comConflito) {
      l.erros.push('Conflito de responsabilidade não confirmado: linha ignorada.');
      l.acao = 'ERRO';
      l.dados = undefined;
    }
  }
  // Recalculado sem as linhas ignoradas acima: é o acesso que esta importação abre de fato
  const acessos = await acessosDasLinhas(linhas);
  if (!divisao.confirmarAcessoGrupo) {
    const aIgnorar = new Set(acessos.map((a) => a.chave));
    for (const l of linhas.filter((x) => x.dados && aIgnorar.has(String(x.linha)))) {
      l.erros.push(`${mensagemDeAcesso(acessos.filter((a) => a.chave === String(l.linha)))} Acesso não confirmado: linha ignorada.`);
      l.acao = 'ERRO';
      l.dados = undefined;
    }
  }
  const nome = fonte.nome;
  const validas = linhas.filter((l) => l.dados);
  /** Grupos criados nesta importação, para as linhas seguintes do mesmo grupo */
  const gruposNovos = new Map<string, string>();

  let criadas = 0;
  let atualizadas = 0;
  const comPreferencia = new Set<string>();
  for (const l of validas) {
    const { grupo, preferencia, preferenciaObservacao, emailsContato, ...d } = l.dados!;
    let grupoId: string | null | undefined = undefined;
    if (grupo?.id) {
      grupoId = grupo.id;
      if (grupo.gravarNumero) await prisma.grupoEmpresarial.update({ where: { id: grupo.id }, data: { numero: grupo.numero } });
    } else if (grupo) {
      const chave = normalizarBusca(grupo.nome);
      if (!gruposNovos.has(chave)) gruposNovos.set(chave, (await prisma.grupoEmpresarial.create({ data: { nome: grupo.nome, numero: grupo.numero } })).id);
      grupoId = gruposNovos.get(chave);
    }
    const existente = await prisma.empresa.findUnique({ where: { cnpj: d.cnpj }, select: { id: true, responsavelFiscalId: true, numero: true } });
    const dados = {
      ...d,
      // D260 — a busca inclui o número; sem número na planilha, vale o que a empresa já tem
      busca: montarBusca({ ...d, numero: d.numero ?? existente?.numero ?? null }),
      ...(grupoId !== undefined ? { grupoId } : {}),
      ...(preferencia ?? {}),
      ...(preferenciaObservacao ? { preferenciaEntregaObservacao: preferenciaObservacao } : {}),
      ...(preferencia || preferenciaObservacao ? { preferenciaAtualizadaEm: new Date() } : {}),
    };
    if (preferencia || preferenciaObservacao) comPreferencia.add(d.cnpj);
    const motivoLinha = l.conflito ? motivoDivisao : null;
    if (existente) {
      // Atualização não apaga responsável existente quando a planilha não informa
      const { responsavelFiscalId, ...resto } = dados;
      await prisma.$transaction(async (tx) => {
        await tx.empresa.update({ where: { id: existente.id }, data: { ...resto, ...(responsavelFiscalId ? { responsavelFiscalId } : {}) } });
        await registrarMudancaEmpresa(tx, req, { empresaId: existente.id, anteriorId: existente.responsavelFiscalId, origem: 'IMPORTACAO', motivoDivisao: motivoLinha });
        // 8.4 — a planilha ACRESCENTA e-mails de contato (não remove os já cadastrados; remover é pela ficha)
        if (emailsContato?.length) await definirEmailsContato(req, existente.id, [...(await emailsContatoDaEmpresa(existente.id, tx)), ...emailsContato], tx);
      });
      atualizadas++;
    } else {
      const e = await prisma.$transaction(async (tx) => {
        const nova = await tx.empresa.create({ data: dados });
        await registrarMudancaEmpresa(tx, req, { empresaId: nova.id, anteriorId: null, origem: 'IMPORTACAO', motivoDivisao: motivoLinha });
        if (emailsContato?.length) await definirEmailsContato(req, nova.id, emailsContato, tx);
        // D409 — a empresa nova já chega com as rotinas da tributação; ICMS, ISS e parcelamentos são marcados na ficha
        await aplicarRotinasDaTributacao(tx, nova, {});
        return nova;
      });
      await vincularSolicitacoesOrfas(e.id, e.cnpj);
      criadas++;
    }
  }
  if (divisao.confirmarAcessoGrupo && acessos.length) {
    const idPorCnpj = new Map((await prisma.empresa.findMany({ where: { cnpj: { in: validas.map((l) => l.dados!.cnpj) } }, select: { id: true, cnpj: true } })).map((e) => [e.cnpj, e.id]));
    await auditarAcessos(req, acessos, undefined, (chave) => idPorCnpj.get(validas.find((l) => String(l.linha) === chave)?.dados?.cnpj ?? '') ?? null);
  }
  // Preferência de entrega mudou → recalcula a data recomendada das rotinas ainda não disponibilizadas
  for (const e of await prisma.empresa.findMany({ where: { cnpj: { in: [...comPreferencia] } }, select: { id: true } })) await recalcularDatasRecomendadas({ empresaId: e.id });
  const resultado = { ...resumir(linhas), conflitos: comConflito.length, criadas, atualizadas, ignoradas: linhas.length - validas.length, divisoesAutorizadas: motivoDivisao ? comConflito.length : 0 };
  await auditar({ req, acao: 'empresa.importacao', entidade: 'Empresa', depois: { origem: nome, ...resultado, motivoDivisao } });
  emitir('empresa.importada', { criadas, atualizadas, origem: nome });
  return { resultado, erros: linhas.filter((l) => l.acao === 'ERRO') };
}

export async function gerarModelo(formato: 'xlsx' | 'csv'): Promise<Buffer> {
  if (formato === 'csv') {
    const cab = COLUNAS.map((c) => c.titulo).join(';');
    const ex = COLUNAS.map((c) => c.exemplo).join(';');
    return Buffer.from('﻿' + cab + '\r\n' + ex + '\r\n', 'utf8');
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Empresas');
  ws.columns = COLUNAS.map((c) => ({ header: c.titulo, key: c.chave, width: Math.max(14, c.titulo.length + 4) }));
  ws.addRow(Object.fromEntries(COLUNAS.map((c) => [c.chave, c.exemplo])));
  ws.getRow(1).font = { bold: true };
  ws.getColumn('cnpj').numFmt = '@';
  const instr = wb.addWorksheet('Instruções');
  instr.addRows([
    ['Instruções de preenchimento'],
    [''],
    ['• Colunas obrigatórias: cnpj, razao_social, regime, uf, municipio.'],
    ['• regime: Simples Nacional, Lucro Presumido ou Lucro Real. O GCF não atende MEI: a linha com MEI fica de fora, e as outras seguem. A empresa nova já recebe as rotinas dessa tributação; ICMS, ISS e parcelamentos são marcados depois, na ficha.'],
    ['• responsavel_email: e-mail de um usuário da equipe GCF (opcional).'],
    ['• telefone: telefone da empresa com DDD, fixo ou celular (opcional). Em branco = não altera; fora do padrão, a linha entra sem o telefone e a prévia avisa.'],
    ['• grupo: número ou nome do grupo empresarial. "G54" usa o grupo já cadastrado com esse número; um nome novo ("Grupo Exemplo") ou "G54 - Grupo Exemplo" cria o grupo, se ele não existir.'],
    ['• ativa: sim/não (padrão: sim).'],
    ['• Preferência de entrega (opcional, no máximo uma): receber_ate_dia (1 a 31), receber_dias_antes_vencimento (1 a 60) ou receber_primeiro_dia_util (sim). Em branco = não altera a preferência atual.'],
    ['• preferencia_observacao: observação livre sobre a preferência de entrega.'],
    ['• emails_contato: e-mails que a empresa usa com o escritório (opcional; vários separados por vírgula). Acrescenta à lista da empresa; em branco = não altera. Não recebem nada do portal: só servem para reconhecer pedidos de acesso.'],
    ['• Empresas com CNPJ já cadastrado são ATUALIZADAS.'],
  ]);
  instr.getColumn(1).width = 90;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
