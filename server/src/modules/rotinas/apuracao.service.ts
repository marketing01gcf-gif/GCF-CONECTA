import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { emitir } from '../../lib/eventos';
import { ocultarCnpj } from '../../../../shared/cnpj';
import { rotuloCompetencia } from '../../../../shared/dominio';
import { CODIGO_PARCELAMENTO, ehDoTipo } from '../../../../shared/documentosApuracao';
import {
  ETAPAS_APURACAO,
  ETAPAS_POR_TIPO_DE_ROTINA,
  STATUS_JA_ENTREGUE,
  TOTAL_ETAPAS_APURACAO,
  apuracaoPorIniciar,
  progressoDaApuracao,
  type ArquivoConferido,
  type ConferenciaArquivos,
  type EtapaApuracao,
  type FiltroEtapaApuracao,
} from '../../../../shared/apuracao';
import { lerDocumento, type LeituraDocumento } from '../lotes/leituraDocumento';
import { lerConteudoGuardado } from '../lotes/lotes.service';
import { exigirOperacao } from './execucao.service';
import { transicionar } from './rotinaStatus.service';

/**
 * Etapas da apuração de cada rotina (D500 a D504): são 5, na ordem. Desde a D544, quem as marca e desfaz é a linha do tempo da
 * empresa (visaoGeral/checklistEmpresas.service.ts); aqui ficam a leitura dos arquivos, o início da apuração e os filtros.
 *
 * - `RotinaCompetencia.etapasApuracao` guarda quantas já foram marcadas (0 a 5); a seguinte só libera depois da anterior.
 *   O Parcelamento e o ISS pulam as que não valem para eles (D555).
 * - `EtapaApuracao` guarda quem marcou e quando. Desfazer não apaga: o registro fica, com o motivo e quem desfez.
 * - Marcar inicia a apuração, se ela ainda não começou (D540). Fora isso, não muda o status da rotina.
 * - Nunca sai nas respostas do cliente.
 */

// ─────────── Verificação dos arquivos (etapa 5) ───────────

/**
 * O que foi lido de cada arquivo, pela vida do processo: o arquivo gravado não muda (versão nova é outro registro), e a tela
 * da rotina recarrega a cada ação. Só os campos lidos ficam aqui, nunca o texto.
 */
const leituras = new Map<string, LeituraDocumento>();
const LIMITE_LEITURAS = 500;

async function leituraDoArquivo(a: { id: string; nomeOriginal: string; chaveArmazenamento: string }): Promise<LeituraDocumento | null> {
  const guardada = leituras.get(a.id);
  if (guardada) return guardada;
  const conteudo = await lerConteudoGuardado(a.chaveArmazenamento).catch(() => null);
  if (!conteudo) return null;
  const leitura = await lerDocumento(conteudo, a.nomeOriginal.split('.').pop()?.toLowerCase() ?? '');
  // Falha de leitura (ex.: tempo esgotado) pode ser passageira: não fica guardada
  if (!leitura.erro) {
    if (leituras.size >= LIMITE_LEITURAS) leituras.delete(leituras.keys().next().value!);
    leituras.set(a.id, leitura);
  }
  return leitura;
}

/**
 * Confere um arquivo com a rotina: o CNPJ da empresa e o mês de apuração. Função pura (os motivos saem sem CNPJ inteiro).
 * `semMes` (D411): o termo e o extrato do parcelamento falam do parcelamento inteiro. Só o CNPJ é conferido, e eles sozinhos não concluem.
 */
export function conferirComRotina(leitura: LeituraDocumento | null, rotina: { cnpj: string; ano: number; mes: number }, { semMes = false } = {}): Pick<ArquivoConferido, 'situacao' | 'motivos'> {
  if (!leitura) return { situacao: 'NAO_LIDO', motivos: ['o arquivo não pôde ser aberto'] };
  if (!leitura.textoDisponivel) return { situacao: 'NAO_LIDO', motivos: ['não dá para ler o conteúdo: só PDF com texto é conferido (imagem, PDF escaneado e planilha não)'] };
  const contradicoes: string[] = [];
  const faltas: string[] = [];

  if (leitura.cnpjs.length) {
    if (!leitura.cnpjs.includes(rotina.cnpj)) contradicoes.push(`traz o CNPJ ${leitura.cnpjs.map(ocultarCnpj).join(', ')}, e o da rotina é ${ocultarCnpj(rotina.cnpj)}`);
  } else if (!leitura.cnpjsBasicos.includes(rotina.cnpj.slice(0, 8))) faltas.push('não encontramos o CNPJ no documento');

  const periodo = leitura.periodo ?? leitura.periodoDaGuia ?? null;
  if (semMes) faltas.push('vale para o parcelamento inteiro: só o CNPJ é conferido');
  else if (!periodo) faltas.push('não encontramos o mês de apuração no documento');
  else if (periodo.ano !== rotina.ano || periodo.mes !== rotina.mes) contradicoes.push(`é de ${rotuloCompetencia(periodo)}, e a rotina é de ${rotuloCompetencia(rotina)}`);

  if (contradicoes.length) return { situacao: 'NAO_CONFERE', motivos: contradicoes };
  return faltas.length ? { situacao: 'INCOMPLETO', motivos: faltas } : { situacao: 'CONFERE', motivos: [] };
}

/**
 * D521 — lê o documento que a pessoa acabou de escolher, para preencher a janela. Nada é gravado. O CNPJ de outra empresa só
 * avisa aqui: quem bloqueia é a publicação.
 */
export async function lerParaAnexar(req: Request, rotinaId: string, arquivo: { conteudo: Buffer; extensao: string }) {
  await exigirOperacao(req, rotinaId);
  const r = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, select: { empresa: { select: { cnpj: true } }, competencia: { select: { ano: true, mes: true } } } });
  const leitura = await lerDocumento(arquivo.conteudo, arquivo.extensao);
  const { situacao, motivos } = conferirComRotina(leitura, { cnpj: r.empresa.cnpj, ...r.competencia }, { semMes: leitura.documento !== 'GUIA' });
  return { vencimento: leitura.vencimento, valorCentavos: leitura.valorCentavos, documento: leitura.documento ?? null, avisos: situacao === 'NAO_CONFERE' ? motivos : [] };
}

/** D503 — conclui com pelo menos um arquivo conferido (CNPJ e mês) e nenhum que contradiga a rotina. */
export function resultadoDaConferencia(arquivos: ArquivoConferido[]): ConferenciaArquivos {
  const explicar = (a: ArquivoConferido) => `"${a.nome}": ${a.motivos.join('; ')}.`;
  if (arquivos.length === 0) return { ok: false, justificavel: false, arquivos, motivo: 'Falta anexar os arquivos.' };
  const divergentes = arquivos.filter((a) => a.situacao === 'NAO_CONFERE');
  if (divergentes.length) return { ok: false, justificavel: false, arquivos, motivo: `Há arquivo que não é desta rotina. ${divergentes.map(explicar).join(' ')}` };
  if (arquivos.some((a) => a.situacao === 'CONFERE')) return { ok: true, justificavel: false, arquivos, motivo: null };
  return { ok: false, justificavel: true, arquivos, motivo: `Não deu para confirmar o CNPJ e o mês da rotina. ${arquivos.map(explicar).join(' ')}` };
}

/** Lê os arquivos das entregas que valem (canceladas e substituídas ficam de fora) e confere com a rotina. */
export async function conferirArquivosDaRotina(rotinaId: string): Promise<ConferenciaArquivos> {
  const rotina = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, select: { empresa: { select: { cnpj: true } }, competencia: { select: { ano: true, mes: true } }, tipoRotina: { select: { codigo: true } } } });
  const arquivos = await prisma.arquivo.findMany({
    where: { removidoEm: null, entrega: { rotinaCompetenciaId: rotinaId, canceladaEm: null, substituidaEm: null } },
    select: { id: true, nomeOriginal: true, chaveArmazenamento: true, entrega: { select: { tipo: true, tipoNome: true, titulo: true } } },
    orderBy: { criadoEm: 'asc' },
  });
  const conferidos: ArquivoConferido[] = [];
  for (const a of arquivos) {
    const semMes = rotina.tipoRotina.codigo === CODIGO_PARCELAMENTO && !!a.entrega && (ehDoTipo('TERMO', a.entrega) || ehDoTipo('EXTRATO', a.entrega));
    conferidos.push({ id: a.id, nome: a.nomeOriginal, ...conferirComRotina(await leituraDoArquivo(a), { cnpj: rotina.empresa.cnpj, ...rotina.competencia }, { semMes }) });
  }
  return resultadoDaConferencia(conferidos);
}

// ─────────── Início da apuração ───────────

/**
 * D540 — marcar a etapa inicia a apuração, se ela ainda não começou. Com documento do cliente pendente, a regra da máquina de
 * estados continua: só com justificativa. Devolve o status anterior quando mudou.
 */
export async function iniciarApuracao(tx: Prisma.TransactionClient, req: Request, rotinaId: string, status: string, justificativa?: string | null) {
  if (!apuracaoPorIniciar(status)) return null;
  await transicionar(tx, { rotinaId, para: 'EM_ANDAMENTO', ator: 'INTERNO', usuarioId: req.auth!.usuario.id, justificativa, req });
  return status;
}

export const avisarInicio = (req: Request, rotinaId: string, empresaId: string, de: string | null) => {
  if (de) emitir('rotina.statusAlterado', { rotinaId, empresaId, de, para: 'EM_ANDAMENTO', ator: 'INTERNO', usuarioId: req.auth!.usuario.id });
};

// ─────────── Filtros (Painel e Minhas atividades) ───────────

/** Rotina que entra na contagem das etapas: com etapa marcada ou ainda não entregue (a mesma regra de `mostrarProgressoApuracao`). */
const COM_PROGRESSO: Prisma.RotinaCompetenciaWhereInput = { OR: [{ etapasApuracao: { gt: 0 } }, { status: { notIn: [...STATUS_JA_ENTREGUE] } }] };

/** A mesma regra filtra o Painel e conta a seção "Apurações em andamento" de Minhas atividades. */
export function filtroEtapaApuracao(f: FiltroEtapaApuracao): Prisma.RotinaCompetenciaWhereInput {
  if (f === 'CONCLUIDA') return { etapasApuracao: TOTAL_ETAPAS_APURACAO };
  // Iniciada (status "Em andamento" ou alguma etapa marcada) e com etapa por marcar
  if (f === 'EM_CURSO') return { etapasApuracao: { lt: TOTAL_ETAPAS_APURACAO }, OR: [{ status: 'EM_ANDAMENTO' }, { etapasApuracao: { gt: 0 } }] };
  return { AND: [estaNaEtapa(f), COM_PROGRESSO] };
}

/** D555 — a rotina está na etapa: a posição dela na lista completa ou, no tipo que pula etapas, também as posições das puladas antes. */
function estaNaEtapa(etapa: EtapaApuracao): Prisma.RotinaCompetenciaWhereInput {
  const posicao = (e: EtapaApuracao) => ETAPAS_APURACAO.indexOf(e);
  const comLista = Object.entries(ETAPAS_POR_TIPO_DE_ROTINA).flatMap(([codigo, etapas]) => {
    if (!etapas.includes(etapa)) return [];
    const anterior = etapas[etapas.indexOf(etapa) - 1];
    return [{ tipoRotina: { codigo }, etapasApuracao: { gte: anterior ? posicao(anterior) + 1 : 0, lte: posicao(etapa) } }];
  });
  return { OR: [{ tipoRotina: { codigo: { notIn: Object.keys(ETAPAS_POR_TIPO_DE_ROTINA) } }, etapasApuracao: posicao(etapa) }, ...comLista] };
}

/** Quantas rotinas do recorte estão em cada etapa, para as opções do filtro do Painel. */
export async function contarPorEtapaApuracao(base: Prisma.RotinaCompetenciaWhereInput): Promise<Partial<Record<FiltroEtapaApuracao, number>>> {
  const [grupos, tipos, emCurso] = await Promise.all([
    prisma.rotinaCompetencia.groupBy({ by: ['tipoRotinaId', 'etapasApuracao'], where: { AND: [base, COM_PROGRESSO] }, _count: { _all: true } }),
    prisma.tipoRotina.findMany({ select: { id: true, codigo: true } }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, filtroEtapaApuracao('EM_CURSO')] } }),
  ]);
  const codigoDe = new Map(tipos.map((t) => [t.id, t.codigo]));
  const quantas: Partial<Record<FiltroEtapaApuracao, number>> = { ...Object.fromEntries(ETAPAS_APURACAO.map((e) => [e, 0])), CONCLUIDA: 0, EM_CURSO: emCurso };
  for (const g of grupos) {
    const { atual } = progressoDaApuracao({ codigo: codigoDe.get(g.tipoRotinaId) ?? '', feitas: g.etapasApuracao });
    quantas[atual ?? 'CONCLUIDA']! += g._count._all;
  }
  return quantas;
}
