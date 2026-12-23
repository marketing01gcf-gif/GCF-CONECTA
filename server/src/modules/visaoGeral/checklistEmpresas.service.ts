import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { comTrava } from '../../lib/trava';
import { chaveCompetencia, type CompetenciaRef, type Regime, type StatusRotina } from '../../../../shared/dominio';
import { CODIGO_PARCELAMENTO } from '../../../../shared/documentosApuracao';
import { ETAPAS_APURACAO, STATUS_JA_ENTREGUE, mostrarProgressoApuracao } from '../../../../shared/apuracao';
import { andamentoParaCliente, ETAPA_NA_ROTINA, etapasDoMes, motivoNaoSeAplica, pedeLocal, rotuloEtapaChecklist, type AndamentoDoMes, type ChecklistDaEmpresa, type DocumentoQueFalta, type EtapaChecklist, type LocalApuracao, type NoPrazo, type RespostaChecklistEmpresas, type ResumoDasAtividades } from '../../../../shared/checklistEmpresa';
import { hoje, somarMeses } from '../../lib/datas';
import { filtroCarteiraRotina, filtroResponsavelRotina } from '../acesso/acesso.service';
import { motivoAtraso } from '../rotinas/atraso';
import { auditar } from '../auditoria/auditoria.service';
import { competenciaMaisRecente } from '../rotinas/competencias.service';
import { avisarInicio, iniciarApuracao } from '../rotinas/apuracao.service';
import { documentosDaRotina, termosGuardados } from '../rotinas/documentosPrevistos.service';

/**
 * D510 a D512 — checklist da apuração por empresa e mês (Minhas atividades).
 *
 * Entra a empresa ativa que tem rotina no mês e está na carteira de quem pede (`todas`: o Supervisor, D602). O "Finalizado" não é
 * gravado: sai dos documentos a cada consulta. Assim, cancelar uma entrega tira o "Finalizado" sozinho.
 * Os passos andam junto com a linha do tempo das rotinas do mês (D512): marcar aqui marca lá, e vice-versa.
 */

const SELECT_EMPRESA = { id: true, numero: true, razaoSocial: true, cnpj: true, regime: true, responsavelFiscalId: true } satisfies Prisma.EmpresaSelect;

const SELECT_ROTINA = {
  id: true,
  empresaId: true,
  status: true,
  etapasApuracao: true,
  responsavelId: true,
  rotinaEmpresaId: true,
  documentosDispensados: true,
  competencia: { select: { ano: true, mes: true } },
  tipoRotina: { select: { codigo: true, nome: true } },
  rotinaEmpresa: { select: { modalidade: true, descricao: true } },
  empresa: { select: SELECT_EMPRESA },
  entregas: {
    where: { canceladaEm: null, substituidaEm: null },
    select: { id: true, rotinaCompetenciaId: true, tipo: true, tipoNome: true, titulo: true, disponibilizadaEm: true, canceladaEm: true, substituidaEm: true, pagamentoStatus: true, vencimento: true, controlePagamento: true },
  },
} satisfies Prisma.RotinaCompetenciaSelect;

type Rotina = Prisma.RotinaCompetenciaGetPayload<{ select: typeof SELECT_ROTINA }>;

export const rotinasDoChecklist = (usuarioId: string, todas: boolean): Prisma.RotinaCompetenciaWhereInput => ({ AND: [{ empresa: { ativa: true } }, todas ? {} : filtroCarteiraRotina(usuarioId)] });

/** D511 — quantos documentos da rotina o cliente já tem e quais faltam. "Pronto, falta publicar" ainda falta: o cliente não vê. */
async function documentosDoCliente(r: Rotina): Promise<{ anexados: number; faltam: Pick<DocumentoQueFalta, 'documento' | 'situacao'>[] }> {
  const termos = r.tipoRotina.codigo === CODIGO_PARCELAMENTO ? await termosGuardados(r.empresaId, [r.rotinaEmpresaId]) : new Map();
  const previstos = documentosDaRotina(r, termos);
  if (previstos.length > 0) {
    return {
      anexados: previstos.filter((d) => d.situacao === 'DISPONIVEL').length,
      faltam: previstos.flatMap((d) => (d.situacao === 'A_ENVIAR' || d.situacao === 'PREPARADO' || d.situacao === 'VENCIDA' ? [{ documento: d.nome, situacao: d.situacao }] : [])),
    };
  }
  // Rotina sem lista de documentos (criada pelo Administrador ou de mês anterior à lista): basta a entrega publicada
  if (r.entregas.some((e) => e.disponibilizadaEm) || (STATUS_JA_ENTREGUE as readonly string[]).includes(r.status)) return { anexados: 1, faltam: [] };
  return { anexados: 0, faltam: [{ documento: 'Entrega da rotina', situacao: r.entregas.length > 0 ? 'PREPARADO' : 'A_ENVIAR' }] };
}

/** As rotinas que contam para os passos: a já entregue sem nenhuma etapa marcada é anterior à linha do tempo (D504). */
const contaNosPassos = (r: { status: string; etapasApuracao: number }) => mostrarProgressoApuracao({ status: r.status, feitas: r.etapasApuracao });

/** A posição do passo na linha do tempo da rotina; -1 quando ele é só da empresa. */
const indiceNaRotina = (etapa: EtapaChecklist) => (ETAPA_NA_ROTINA[etapa] ? ETAPAS_APURACAO.indexOf(ETAPA_NA_ROTINA[etapa]) : -1);

/** O passo da empresa marcado que corresponde à etapa N da rotina. */
const marcadaDaRotina = <T extends { etapa: string }>(marcadas: T[], n: number) => marcadas.find((m) => indiceNaRotina(m.etapa as EtapaChecklist) === n);

/** D512 — o passo já está feito em todas as rotinas da empresa no mês, marcado dentro de cada uma. */
function feitoNasRotinas(rotinas: { status: string; etapasApuracao: number }[], etapa: EtapaChecklist) {
  const indice = indiceNaRotina(etapa);
  const contam = rotinas.filter(contaNosPassos);
  return indice >= 0 && contam.length > 0 && contam.every((r) => r.etapasApuracao > indice);
}

type Marcada = { etapa: string; apuradoEm: string | null; feitoEm: Date; feitoPor: { nome: string } | null };

async function montarChecklist(rotinas: Rotina[], marcadas: Marcada[], quem: { usuarioId: string; todas: boolean }): Promise<ChecklistDaEmpresa> {
  const { responsavelFiscalId, ...empresa } = rotinas[0].empresa;
  const { competencia } = rotinas[0];
  const codigos = rotinas.map((r) => r.tipoRotina.codigo);
  const etapas = etapasDoMes(empresa.regime, competencia, codigos).map((etapa) => {
    const rotulo = rotuloEtapaChecklist(etapa, empresa.regime, competencia, codigos);
    const motivo = motivoNaoSeAplica(etapa, empresa.regime, competencia, codigos);
    if (motivo) return { etapa, rotulo, situacao: 'NAO_SE_APLICA' as const, motivo, feitoEm: null, feitoPor: null, apuradoEm: null };
    const m = marcadas.find((x) => x.etapa === etapa);
    return { etapa, rotulo, situacao: m || feitoNasRotinas(rotinas, etapa) ? ('FEITA' as const) : ('A_FAZER' as const), motivo: null, feitoEm: m?.feitoEm ?? null, feitoPor: m?.feitoPor?.nome ?? null, apuradoEm: (m?.apuradoEm ?? null) as LocalApuracao | null };
  });
  const documentos: ChecklistDaEmpresa['documentos'] = { anexados: 0, total: 0, faltam: [], faltamDeOutroResponsavel: 0 };
  const minhas: ChecklistDaEmpresa['rotinas'] = [];
  for (const r of rotinas) {
    const { anexados, faltam } = await documentosDoCliente(r);
    documentos.anexados += anexados;
    documentos.total += anexados + faltam.length;
    if (quem.todas || r.responsavelId === quem.usuarioId || responsavelFiscalId === quem.usuarioId) {
      const rotina = r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome;
      minhas.push({ id: r.id, nome: rotina });
      documentos.faltam.push(...faltam.map((d) => ({ rotinaId: r.id, rotina, ...d })));
    } else documentos.faltamDeOutroResponsavel += faltam.length;
  }
  const finalizada = documentos.anexados === documentos.total;
  return {
    ...empresa,
    etapas,
    feitas: etapas.filter((e) => e.situacao === 'FEITA').length + (finalizada ? 1 : 0),
    total: etapas.filter((e) => e.situacao !== 'NAO_SE_APLICA').length + 1,
    finalizada,
    rotinas: minhas,
    documentos,
  };
}

/** D526 — o andamento do mês para o Início do cliente. Só a porcentagem e a frase saem daqui: nada do checklist vai junto. */
export async function andamentoDaEmpresa(empresaId: string, competenciaId: string): Promise<AndamentoDoMes | null> {
  const [rotinas, marcadas] = await Promise.all([
    prisma.rotinaCompetencia.findMany({ where: { empresaId, competenciaId }, select: SELECT_ROTINA }),
    prisma.checklistEmpresa.findMany({ where: { empresaId, competenciaId }, select: { etapa: true, apuradoEm: true, feitoEm: true, feitoPor: { select: { nome: true } } } }),
  ]);
  if (rotinas.length === 0) return null;
  const guiaPublicada = rotinas.some((r) => r.entregas.some((e) => e.tipo === 'GUIA' && e.disponibilizadaEm)); // D535
  return andamentoParaCliente(await montarChecklist(rotinas, marcadas, { usuarioId: '', todas: false }), guiaPublicada);
}

const entregue = (status: string) => (STATUS_JA_ENTREGUE as readonly string[]).includes(status);

/**
 * D516 — entregues no prazo interno (sem ele, o vencimento). A atrasada que está com a equipe conta como fora do prazo; a que
 * espera o cliente não conta, porque não depende de quem apura.
 */
function noPrazo(rotinas: { status: string; prazoInterno: Date | null; vencimentoFiscal: Date | null; disponibilizadoEm: Date | null }[]): NoPrazo {
  const dataHoje = hoje();
  const r: NoPrazo = { noPrazo: 0, total: 0 };
  for (const x of rotinas) {
    const prazo = x.prazoInterno ?? x.vencimentoFiscal;
    if (!prazo) continue;
    if (!entregue(x.status)) {
      if (motivoAtraso(x, dataHoje) === 'INTERNO') r.total++;
      continue;
    }
    if (!x.disponibilizadoEm) continue;
    r.total++;
    if (hoje(x.disponibilizadoEm).getTime() <= prazo.getTime()) r.noPrazo++;
  }
  return r;
}

async function resumoDasAtividades(carteira: Prisma.RotinaCompetenciaWhereInput, competencia: CompetenciaRef, finalizadas: Set<string>): Promise<ResumoDasAtividades> {
  const passada = somarMeses(competencia.ano, competencia.mes, -1);
  const [doMes, anteriores] = await Promise.all(
    [competencia, passada].map(({ ano, mes }) =>
      prisma.rotinaCompetencia.findMany({
        where: { AND: [carteira, { competencia: { ano, mes } }] },
        select: { empresaId: true, status: true, prazoInterno: true, vencimentoFiscal: true, disponibilizadoEm: true },
      }),
    ),
  );
  const conta = (...status: StatusRotina[]) => doMes.filter((r) => (status as string[]).includes(r.status)).length;
  const empresas = [...new Set(doMes.map((r) => r.empresaId))];
  const anterior = noPrazo(anteriores);
  return {
    total: doMes.length,
    entregues: doMes.filter((r) => entregue(r.status)).length,
    comEquipe: conta('DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'),
    comCliente: conta('AGUARDANDO_CLIENTE'),
    programadas: conta('PROGRAMADO'),
    empresas: empresas.length,
    finalizadas: empresas.filter((id) => finalizadas.has(id)).length,
    prazo: noPrazo(doMes),
    anterior: anterior.total > 0 ? { competencia: chaveCompetencia(passada), ...anterior } : null,
  };
}

export async function checklistEmpresas(usuarioId: string, todas: boolean, f: { competencia?: CompetenciaRef; responsavelId?: string }): Promise<RespostaChecklistEmpresas> {
  const carteira = rotinasDoChecklist(usuarioId, todas);
  const abertas = await prisma.competencia.findMany({ where: { rotinas: { some: carteira } }, orderBy: [{ ano: 'desc' }, { mes: 'desc' }], select: { ano: true, mes: true } });
  const competencias = abertas.map(chaveCompetencia);
  // Sem escolha, o mesmo mês com que o Painel abre
  const escolhida = f.competencia ?? (await competenciaMaisRecente(carteira));
  if (!escolhida) return { competencia: null, competencias, empresas: 0, finalizadas: 0, resumo: null, itens: [] };
  const { ano, mes } = escolhida;

  const visiveis = await prisma.empresa.findMany({ where: { competencias: { some: { AND: [carteira, { competencia: { ano, mes } }] } } }, select: { id: true } });
  const ids = visiveis.map((e) => e.id);
  // Todas as rotinas da empresa no mês, também as de outro responsável: "Finalizado" é da empresa inteira
  const [rotinas, marcadas] = await Promise.all([
    prisma.rotinaCompetencia.findMany({ where: { empresaId: { in: ids }, competencia: { ano, mes } }, select: SELECT_ROTINA, orderBy: [{ vencimentoFiscal: 'asc' }, { id: 'asc' }] }),
    prisma.checklistEmpresa.findMany({ where: { empresaId: { in: ids }, competencia: { ano, mes } }, select: { empresaId: true, etapa: true, apuradoEm: true, feitoEm: true, feitoPor: { select: { nome: true } } } }),
  ]);
  const checklists = await Promise.all(
    ids.map((id) =>
      montarChecklist(
        rotinas.filter((r) => r.empresaId === id),
        marcadas.filter((m) => m.empresaId === id),
        { usuarioId, todas },
      ),
    ),
  );
  return {
    competencia: chaveCompetencia(escolhida),
    competencias,
    empresas: checklists.length,
    finalizadas: checklists.filter((c) => c.finalizada).length,
    resumo: await resumoDasAtividades(
      f.responsavelId ? { AND: [carteira, filtroResponsavelRotina(f.responsavelId)] } : carteira,
      escolhida,
      new Set(checklists.filter((c) => c.finalizada).map((c) => c.id)),
    ),
    itens: checklists,
  };
}

/**
 * Marca ou desmarca um passo, menos o "Finalizado". Repetir o mesmo pedido não muda nada: vale quem marcou primeiro.
 * D513 — os passos de apuração só são marcados com o lugar; mandar outro lugar troca só o lugar, e continua quem marcou e quando.
 */
export async function marcarChecklist(req: Request, empresaId: string, etapa: EtapaChecklist, competencia: CompetenciaRef, feito: boolean, local?: LocalApuracao) {
  const apuradoEm = pedeLocal(etapa) && feito ? (local ?? null) : null;
  const { ano, mes } = competencia;
  const carteira = rotinasDoChecklist(req.auth!.usuario.id, req.auth!.capacidades.has('carteira.visualizarTudo'));
  // Empresa de outra carteira, ou sem rotina no mês, não existe para quem pede (D252)
  const rotina = await prisma.rotinaCompetencia.findFirst({
    where: { AND: [carteira, { empresaId, competencia: { ano, mes } }] },
    select: { competenciaId: true, empresa: { select: { regime: true } } },
  });
  if (!rotina) throw erro.naoEncontrado('Empresa não encontrada neste mês.');
  const doMes = await prisma.rotinaCompetencia.findMany({ where: { empresaId, competencia: { ano, mes } }, select: { tipoRotina: { select: { codigo: true } } } });
  const motivo = motivoNaoSeAplica(etapa, rotina.empresa.regime, competencia, doMes.map((r) => r.tipoRotina.codigo));
  if (motivo) throw erro.regra(`${motivo}.`, 'ETAPA_NAO_SE_APLICA');
  if (pedeLocal(etapa) && feito && !apuradoEm) throw erro.regra('Escolha onde foi apurado.', 'FALTA_ONDE_APUROU');
  const { competenciaId } = rotina;
  const iniciadas: { id: string; de: string }[] = [];

  await comTrava(`checklist:${empresaId}:${competenciaId}`, () =>
    prisma.$transaction(async (tx) => {
      const marcadas = await tx.checklistEmpresa.findMany({ where: { empresaId, competenciaId } });
      const atual = marcadas.find((m) => m.etapa === etapa);
      const rotinas = await tx.rotinaCompetencia.findMany({ where: { empresaId, competenciaId }, select: { id: true, status: true, etapasApuracao: true } });
      const trocaDeLugar = !!apuradoEm && !!atual && atual.apuradoEm !== apuradoEm;
      // Marcada só dentro das rotinas, a apuração ainda não tem lugar: a escolha entra aqui
      const faltaLugar = !!apuradoEm && !atual;
      if (!trocaDeLugar && !faltaLugar && feito === (!!atual || feitoNasRotinas(rotinas, etapa))) return;

      if (trocaDeLugar) await tx.checklistEmpresa.update({ where: { id: atual.id }, data: { apuradoEm } });
      else if (feito) {
        marcadas.push(await tx.checklistEmpresa.create({ data: { empresaId, competenciaId, etapa, apuradoEm, feitoPorId: req.auth!.usuario.id } }));
        const minhas = await tx.rotinaCompetencia.findMany({ where: { AND: [carteira, { empresaId, competenciaId }] }, select: { id: true, status: true, etapasApuracao: true } });
        for (const r of minhas.filter(contaNosPassos)) {
          if (!(await avancarRotina(req, tx, r, empresaId, marcadas))) continue;
          // D540 — a 1ª etapa inicia a apuração; a que espera documento do cliente só inicia na própria rotina, com justificativa
          const de = r.status === 'AGUARDANDO_CLIENTE' ? null : await iniciarApuracao(tx, req, r.id, r.status);
          if (de) iniciadas.push({ id: r.id, de });
        }
      } else {
        await voltarRotinas(req, tx, rotinas, empresaId, etapa, marcadas);
        if (atual) await tx.checklistEmpresa.delete({ where: { id: atual.id } });
      }
      await auditar(
        {
          req,
          acao: trocaDeLugar ? 'checklist.local_alterado' : feito ? 'checklist.passo_marcado' : 'checklist.passo_desmarcado',
          entidade: 'Empresa',
          entidadeId: empresaId,
          empresaId,
          antes: atual ? { feitoEm: atual.feitoEm, feitoPorId: atual.feitoPorId, apuradoEm: atual.apuradoEm ?? undefined } : undefined,
          depois: { etapa, competencia: chaveCompetencia(competencia), feito, apuradoEm: apuradoEm ?? undefined },
        },
        tx,
      );
    }),
  );
  for (const r of iniciadas) avisarInicio(req, r.id, empresaId, r.de);
}

type PassoMarcado = { etapa: string; feitoEm: Date; feitoPorId: string | null };
type RotinaDoPasso = { id: string; status: string; etapasApuracao: number };

/** Troca quantas etapas a rotina tem; condicional, para não passar por cima de quem marcou na rotina ao mesmo tempo. */
async function gravarEtapas(tx: Prisma.TransactionClient, r: RotinaDoPasso, feitas: number) {
  const { count } = await tx.rotinaCompetencia.updateMany({ where: { id: r.id, etapasApuracao: r.etapasApuracao }, data: { etapasApuracao: feitas } });
  if (count === 0) throw erro.conflito('Uma rotina desta empresa mudou agora há pouco. Tente de novo.');
}

/**
 * D512 — leva a rotina até onde o checklist já chegou, na ordem dela. A última etapa fica de fora: só conclui na própria
 * rotina, com os arquivos conferidos (D503). Devolve se avançou. O registro usa a hora e a pessoa do passo, e é por essa hora que se sabe a origem.
 */
async function avancarRotina(req: Request, tx: Prisma.TransactionClient, r: RotinaDoPasso, empresaId: string, marcadas: PassoMarcado[]) {
  const novas: PassoMarcado[] = [];
  for (let n = r.etapasApuracao; n < ETAPAS_APURACAO.length - 1; n++) {
    const passo = marcadaDaRotina(marcadas, n);
    if (!passo) break;
    novas.push(passo);
  }
  if (novas.length === 0) return false;
  const feitas = r.etapasApuracao + novas.length;
  await gravarEtapas(tx, r, feitas);
  await tx.etapaApuracao.createMany({ data: novas.map((p, i) => ({ rotinaCompetenciaId: r.id, etapa: ETAPAS_APURACAO[r.etapasApuracao + i], concluidaEm: p.feitoEm, concluidaPorId: p.feitoPorId })) });
  await auditar({ req, acao: 'apuracao.etapa_concluida', entidade: 'RotinaCompetencia', entidadeId: r.id, empresaId, antes: { etapasConcluidas: r.etapasApuracao }, depois: { etapasConcluidas: feitas, origem: 'checklist da empresa' } }, tx);
  return true;
}

/** D512 — desfaz nas rotinas só o que o checklist marcou. O que foi marcado dentro da rotina continua com a regra da D502. */
async function voltarRotinas(req: Request, tx: Prisma.TransactionClient, rotinas: RotinaDoPasso[], empresaId: string, etapa: EtapaChecklist, marcadas: PassoMarcado[]) {
  const recusar = () => erro.conflito('Este passo já foi marcado dentro da rotina. Só o Supervisor ou o Administrador desfaz, na própria rotina.', 'MARCADO_NA_ROTINA');
  if (feitoNasRotinas(rotinas, etapa) && !marcadas.some((m) => m.etapa === etapa)) throw recusar();
  const indice = indiceNaRotina(etapa);
  if (indice < 0) return;
  const adiantadas = rotinas.filter((r) => r.etapasApuracao > indice);
  let voltaram = 0;
  for (const r of adiantadas) {
    const registros = await tx.etapaApuracao.findMany({ where: { rotinaCompetenciaId: r.id, desfeitaEm: null } });
    const doChecklist = (n: number) => {
      const passo = marcadaDaRotina(marcadas, n);
      return !!passo && registros.some((x) => x.etapa === ETAPAS_APURACAO[n] && x.concluidaEm.getTime() === passo.feitoEm.getTime());
    };
    if (!doChecklist(indice)) continue;
    for (let n = indice + 1; n < r.etapasApuracao; n++) if (!doChecklist(n)) throw recusar();
    await gravarEtapas(tx, r, indice);
    await tx.etapaApuracao.updateMany({
      where: { rotinaCompetenciaId: r.id, desfeitaEm: null, etapa: { in: ETAPAS_APURACAO.slice(indice) } },
      data: { desfeitaEm: new Date(), desfeitaPorId: req.auth!.usuario.id, motivoDesfazer: 'Desmarcado no checklist da empresa' },
    });
    await auditar({ req, acao: 'apuracao.etapa_desfeita', entidade: 'RotinaCompetencia', entidadeId: r.id, empresaId, antes: { etapasConcluidas: r.etapasApuracao }, depois: { etapasConcluidas: indice, origem: 'checklist da empresa' } }, tx);
    voltaram++;
  }
  // Todas marcadas uma a uma nas rotinas: tirar a marca daqui não mudaria nada na tela
  if (voltaram === 0 && feitoNasRotinas(rotinas, etapa)) throw recusar();
}
