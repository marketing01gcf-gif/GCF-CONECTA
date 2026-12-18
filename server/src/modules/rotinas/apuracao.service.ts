import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { comTrava } from '../../lib/trava';
import { ocultarCnpj } from '../../../../shared/cnpj';
import { rotuloCompetencia } from '../../../../shared/dominio';
import {
  ETAPAS_APURACAO,
  ROTULO_ETAPA_APURACAO,
  STATUS_JA_ENTREGUE,
  TOTAL_ETAPAS_APURACAO,
  etapaAtualDaApuracao,
  type ArquivoConferido,
  type ConferenciaArquivos,
  type EtapaApuracao,
  type FiltroEtapaApuracao,
  type LinhaDoTempoApuracao,
} from '../../../../shared/apuracao';
import { auditar } from '../auditoria/auditoria.service';
import { lerDocumento, type LeituraDocumento } from '../lotes/leituraDocumento';
import { lerConteudoGuardado } from '../lotes/lotes.service';
import { exigirOperacao } from './execucao.service';

/**
 * Linha do tempo da apuração (D500 a D504) — 5 etapas que a equipe confirma, uma por vez, dentro da rotina.
 *
 * - `RotinaCompetencia.etapasApuracao` guarda quantas já foram marcadas (0 a 5); a seguinte só libera depois da anterior.
 * - `EtapaApuracao` guarda quem marcou e quando. Desfazer não apaga: o registro fica, com o motivo e quem desfez.
 * - Não muda o status da rotina e nunca sai nas respostas do cliente.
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

/** Confere um arquivo com a rotina: o CNPJ da empresa e o mês de apuração. Função pura (os motivos saem sem CNPJ inteiro). */
export function conferirComRotina(leitura: LeituraDocumento | null, rotina: { cnpj: string; ano: number; mes: number }): Pick<ArquivoConferido, 'situacao' | 'motivos'> {
  if (!leitura) return { situacao: 'NAO_LIDO', motivos: ['o arquivo não pôde ser aberto'] };
  if (!leitura.textoDisponivel) return { situacao: 'NAO_LIDO', motivos: ['não dá para ler o conteúdo: só PDF com texto é conferido (imagem, PDF escaneado e planilha não)'] };
  const contradicoes: string[] = [];
  const faltas: string[] = [];

  if (leitura.cnpjs.length) {
    if (!leitura.cnpjs.includes(rotina.cnpj)) contradicoes.push(`traz o CNPJ ${leitura.cnpjs.map(ocultarCnpj).join(', ')}, e o da rotina é ${ocultarCnpj(rotina.cnpj)}`);
  } else if (!leitura.cnpjsBasicos.includes(rotina.cnpj.slice(0, 8))) faltas.push('não encontramos o CNPJ no documento');

  const periodo = leitura.periodo ?? leitura.periodoDaGuia ?? null;
  if (!periodo) faltas.push('não encontramos o mês de apuração no documento');
  else if (periodo.ano !== rotina.ano || periodo.mes !== rotina.mes) contradicoes.push(`é de ${rotuloCompetencia(periodo)}, e a rotina é de ${rotuloCompetencia(rotina)}`);

  if (contradicoes.length) return { situacao: 'NAO_CONFERE', motivos: contradicoes };
  return faltas.length ? { situacao: 'INCOMPLETO', motivos: faltas } : { situacao: 'CONFERE', motivos: [] };
}

/** D503 — conclui com pelo menos um arquivo conferido (CNPJ e mês) e nenhum que contradiga a rotina. */
export function resultadoDaConferencia(arquivos: ArquivoConferido[]): ConferenciaArquivos {
  const explicar = (a: ArquivoConferido) => `"${a.nome}": ${a.motivos.join('; ')}.`;
  if (arquivos.length === 0) return { ok: false, arquivos, motivo: 'Anexe os arquivos da entrega (botão "Publicar entrega") para o sistema conferir o CNPJ e o mês.' };
  const divergentes = arquivos.filter((a) => a.situacao === 'NAO_CONFERE');
  if (divergentes.length) return { ok: false, arquivos, motivo: `Há arquivo que não é desta rotina. ${divergentes.map(explicar).join(' ')}` };
  if (arquivos.some((a) => a.situacao === 'CONFERE')) return { ok: true, arquivos, motivo: null };
  return { ok: false, arquivos, motivo: `Não deu para confirmar o CNPJ e o mês da rotina. ${arquivos.map(explicar).join(' ')}` };
}

/** Lê os arquivos das entregas que valem (canceladas e substituídas ficam de fora) e confere com a rotina. */
async function conferirArquivosDaRotina(rotinaId: string): Promise<ConferenciaArquivos> {
  const rotina = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, select: { empresa: { select: { cnpj: true } }, competencia: { select: { ano: true, mes: true } } } });
  const arquivos = await prisma.arquivo.findMany({
    where: { removidoEm: null, entrega: { rotinaCompetenciaId: rotinaId, canceladaEm: null, substituidaEm: null } },
    select: { id: true, nomeOriginal: true, chaveArmazenamento: true },
    orderBy: { criadoEm: 'asc' },
  });
  const conferidos: ArquivoConferido[] = [];
  for (const a of arquivos) conferidos.push({ id: a.id, nome: a.nomeOriginal, ...conferirComRotina(await leituraDoArquivo(a), { cnpj: rotina.empresa.cnpj, ...rotina.competencia }) });
  return resultadoDaConferencia(conferidos);
}

// ─────────── Consulta ───────────

/** A linha do tempo da rotina, para a equipe. `permissoes`: o que quem pede pode fazer (a Gestora só vê). */
export async function linhaDoTempoDaRotina(rotina: { id: string; etapasApuracao: number }, permissoes: { podeMarcar: boolean; podeDesfazer: boolean }): Promise<LinhaDoTempoApuracao> {
  const registros = await prisma.etapaApuracao.findMany({
    where: { rotinaCompetenciaId: rotina.id, desfeitaEm: null },
    select: { etapa: true, concluidaEm: true, concluidaPor: { select: { nome: true } } },
  });
  const porEtapa = new Map(registros.map((r) => [r.etapa, r]));
  const feitas = rotina.etapasApuracao;
  return {
    feitas,
    total: TOTAL_ETAPAS_APURACAO,
    etapas: ETAPAS_APURACAO.map((etapa, i) => {
      const r = i < feitas ? porEtapa.get(etapa) : undefined;
      return {
        etapa,
        rotulo: ROTULO_ETAPA_APURACAO[etapa],
        situacao: i < feitas ? 'CONCLUIDA' : i === feitas ? 'ATUAL' : 'BLOQUEADA',
        concluidaEm: r?.concluidaEm ?? null,
        concluidaPor: r?.concluidaPor?.nome ?? null,
      };
    }),
    podeMarcar: permissoes.podeMarcar && feitas < TOTAL_ETAPAS_APURACAO,
    podeDesfazer: permissoes.podeDesfazer && feitas > 0,
    // Depois de concluída, continua conferindo: um arquivo anexado mais tarde aparece aqui se não for da rotina
    arquivos: feitas >= TOTAL_ETAPAS_APURACAO - 1 ? await conferirArquivosDaRotina(rotina.id) : null,
  };
}

// ─────────── Marcar e desfazer ───────────

/** "Feito": marca a etapa atual. Só a próxima da fila; as outras respondem com o motivo. */
export async function marcarEtapa(req: Request, rotinaId: string, etapa: EtapaApuracao) {
  const rc = await exigirOperacao(req, rotinaId);
  const usuarioId = req.auth!.usuario.id;
  const indice = ETAPAS_APURACAO.indexOf(etapa);
  return comTrava(`apuracao:${rotinaId}`, async () => {
    const { etapasApuracao: feitas } = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, select: { etapasApuracao: true } });
    if (indice < feitas) throw erro.conflito(await mensagemJaMarcada(rotinaId, etapa), 'ETAPA_JA_MARCADA');
    if (indice > feitas) throw erro.regra(`Antes, marque a etapa "${ROTULO_ETAPA_APURACAO[etapaAtualDaApuracao(feitas)!]}".`, 'ETAPA_BLOQUEADA');

    const conferencia = etapa === 'ARQUIVOS' ? await conferirArquivosDaRotina(rotinaId) : null;
    if (conferencia && !conferencia.ok) {
      await auditar({ req, acao: 'apuracao.arquivos_nao_conferem', entidade: 'RotinaCompetencia', entidadeId: rotinaId, empresaId: rc.empresaId, depois: { etapa, arquivos: conferencia.arquivos } });
      throw erro.regra(conferencia.motivo!, 'ARQUIVOS_NAO_CONFEREM');
    }

    await prisma.$transaction(async (tx) => {
      // Condicional: com duas instâncias do servidor, só uma das duas marca
      const r = await tx.rotinaCompetencia.updateMany({ where: { id: rotinaId, etapasApuracao: feitas }, data: { etapasApuracao: feitas + 1 } });
      if (r.count === 0) throw erro.conflito('A linha do tempo mudou agora há pouco. Atualize a página e tente de novo.');
      await tx.etapaApuracao.create({ data: { rotinaCompetenciaId: rotinaId, etapa, concluidaEm: new Date(), concluidaPorId: usuarioId, conferencia: conferencia ? JSON.stringify(conferencia.arquivos) : null } });
      await auditar(
        {
          req,
          acao: 'apuracao.etapa_concluida',
          entidade: 'RotinaCompetencia',
          entidadeId: rotinaId,
          empresaId: rc.empresaId,
          antes: { etapasConcluidas: feitas },
          depois: { etapa, etapasConcluidas: feitas + 1, ...(conferencia ? { arquivos: conferencia.arquivos } : {}) },
        },
        tx,
      );
    });
  });
}

async function mensagemJaMarcada(rotinaId: string, etapa: EtapaApuracao) {
  const r = await prisma.etapaApuracao.findFirst({ where: { rotinaCompetenciaId: rotinaId, etapa, desfeitaEm: null }, select: { concluidaPor: { select: { nome: true } } } });
  return `A etapa "${ROTULO_ETAPA_APURACAO[etapa]}" já foi marcada${r?.concluidaPor ? ` por ${r.concluidaPor.nome}` : ''}.`;
}

/** D502 — desfaz só a última etapa marcada, com motivo. A permissão (Supervisor ou Administrador) é da rota. */
export async function desfazerEtapa(req: Request, rotinaId: string, etapa: EtapaApuracao, motivo: string) {
  const rc = await exigirOperacao(req, rotinaId);
  return comTrava(`apuracao:${rotinaId}`, async () => {
    const { etapasApuracao: feitas } = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, select: { etapasApuracao: true } });
    const ultima = ETAPAS_APURACAO[feitas - 1];
    if (!ultima) throw erro.regra('Nenhuma etapa marcada para desfazer.', 'NADA_A_DESFAZER');
    if (etapa !== ultima) throw erro.conflito(`Só dá para desfazer a última etapa marcada, que agora é "${ROTULO_ETAPA_APURACAO[ultima]}".`, 'NAO_E_A_ULTIMA');
    await prisma.$transaction(async (tx) => {
      const r = await tx.rotinaCompetencia.updateMany({ where: { id: rotinaId, etapasApuracao: feitas }, data: { etapasApuracao: feitas - 1 } });
      if (r.count === 0) throw erro.conflito('A linha do tempo mudou agora há pouco. Atualize a página e tente de novo.');
      await tx.etapaApuracao.updateMany({ where: { rotinaCompetenciaId: rotinaId, etapa, desfeitaEm: null }, data: { desfeitaEm: new Date(), desfeitaPorId: req.auth!.usuario.id, motivoDesfazer: motivo } });
      await auditar(
        {
          req,
          acao: 'apuracao.etapa_desfeita',
          entidade: 'RotinaCompetencia',
          entidadeId: rotinaId,
          empresaId: rc.empresaId,
          antes: { etapa, etapasConcluidas: feitas },
          depois: { etapasConcluidas: feitas - 1, motivo },
        },
        tx,
      );
    });
  });
}

// ─────────── Filtros (Painel e Minhas atividades) ───────────

/** Rotina que entra na contagem das etapas: com etapa marcada ou ainda não entregue (a mesma regra de `mostrarProgressoApuracao`). */
const COM_PROGRESSO: Prisma.RotinaCompetenciaWhereInput = { OR: [{ etapasApuracao: { gt: 0 } }, { status: { notIn: [...STATUS_JA_ENTREGUE] } }] };

/** A mesma regra filtra o Painel e conta a seção "Apurações em andamento" de Minhas atividades. */
export function filtroEtapaApuracao(f: FiltroEtapaApuracao): Prisma.RotinaCompetenciaWhereInput {
  if (f === 'CONCLUIDA') return { etapasApuracao: TOTAL_ETAPAS_APURACAO };
  // Iniciada (status "Em andamento" ou alguma etapa marcada) e com etapa por marcar
  if (f === 'EM_CURSO') return { etapasApuracao: { lt: TOTAL_ETAPAS_APURACAO }, OR: [{ status: 'EM_ANDAMENTO' }, { etapasApuracao: { gt: 0 } }] };
  return { AND: [{ etapasApuracao: ETAPAS_APURACAO.indexOf(f) }, COM_PROGRESSO] };
}

/** Quantas rotinas do recorte estão em cada etapa, para as opções do filtro do Painel. */
export async function contarPorEtapaApuracao(base: Prisma.RotinaCompetenciaWhereInput): Promise<Partial<Record<FiltroEtapaApuracao, number>>> {
  const [grupos, emCurso] = await Promise.all([
    prisma.rotinaCompetencia.groupBy({ by: ['etapasApuracao'], where: { AND: [base, COM_PROGRESSO] }, _count: { _all: true } }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, filtroEtapaApuracao('EM_CURSO')] } }),
  ]);
  const quantas = (feitas: number) => grupos.find((g) => g.etapasApuracao === feitas)?._count._all ?? 0;
  return { ...Object.fromEntries(ETAPAS_APURACAO.map((e, i) => [e, quantas(i)])), CONCLUIDA: quantas(TOTAL_ETAPAS_APURACAO), EM_CURSO: emCurso };
}
