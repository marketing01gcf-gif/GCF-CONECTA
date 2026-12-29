import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { comTrava } from '../../lib/trava';
import { chaveCompetencia, type CompetenciaRef, type StatusRotina } from '../../../../shared/dominio';
import { CODIGO_PARCELAMENTO } from '../../../../shared/documentosApuracao';
import { ETAPAS_APURACAO, STATUS_JA_ENTREGUE, apuracaoPorIniciar, etapasDaRotina, mostrarProgressoApuracao } from '../../../../shared/apuracao';
import { andamentoParaCliente, ETAPA_NA_ROTINA, ETAPAS_CHECKLIST, etapasDoMes, motivoNaoSeAplica, pedeLocal, rotuloEtapaChecklist, type AndamentoDoMes, type ChecklistDaEmpresa, type ConferenciaDoPasso, type DocumentoQueFalta, type EtapaChecklist, type EtapaDoChecklist, type LinhaDoTempoDaEmpresa, type LocalApuracao, type NoPrazo, type RespostaChecklistEmpresas, type ResumoDasAtividades } from '../../../../shared/checklistEmpresa';
import { hoje, somarMeses } from '../../lib/datas';
import { filtroCarteiraRotina, filtroResponsavelRotina } from '../acesso/acesso.service';
import { motivoAtraso } from '../rotinas/atraso';
import { auditar } from '../auditoria/auditoria.service';
import { competenciaMaisRecente } from '../rotinas/competencias.service';
import { avisarInicio, conferirArquivosDaRotina, iniciarApuracao } from '../rotinas/apuracao.service';
import { documentosDaRotina, termosGuardados } from '../rotinas/documentosPrevistos.service';
import { SOLICITACAO_PENDENTE } from '../rotinas/prazoCliente';

/**
 * D510 a D512 — checklist da apuração por empresa e mês (Minhas atividades).
 *
 * Entra a empresa ativa que tem rotina no mês e está na carteira de quem pede (`todas`: o Supervisor, D602). O "Finalizado" não é
 * gravado: sai dos passos e dos documentos a cada consulta. Assim, desfazer um passo ou cancelar uma entrega tira o "Finalizado" sozinho.
 * D544 — é a única linha do tempo da tela. As etapas de cada rotina (D500) continuam por trás, marcadas junto (D512), para os
 * filtros do Painel.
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

/** D555 — a etapa N existe no tipo desta rotina (o Parcelamento só tem a dos arquivos; o ISS não tem DIFAL). */
const valeNaRotina = (r: { tipoRotina: { codigo: string } }, n: number) => etapasDaRotina(r.tipoRotina.codigo).includes(ETAPAS_APURACAO[n]);

/** D512 — o passo já está feito em todas as rotinas da empresa no mês que têm essa etapa, marcado dentro de cada uma. */
function feitoNasRotinas(rotinas: RotinaDoPasso[], etapa: EtapaChecklist) {
  const indice = indiceNaRotina(etapa);
  const contam = rotinas.filter((r) => contaNosPassos(r) && valeNaRotina(r, indice));
  return indice >= 0 && contam.length > 0 && contam.every((r) => r.etapasApuracao > indice);
}

type Marcada = { etapa: string; apuradoEm: string | null; conferencia: string | null; justificativa: string | null; feitoEm: Date; feitoPor: { nome: string } | null };
const SELECT_MARCADA = { etapa: true, apuradoEm: true, conferencia: true, justificativa: true, feitoEm: true, feitoPor: { select: { nome: true } } } satisfies Prisma.ChecklistEmpresaSelect;

/** D544 — o passo dos arquivos só vale com a conferência do CNPJ e do mês; a marca de antes dela não conta. */
const vale = (m: { etapa: string; conferencia: string | null }) => m.etapa !== 'ENVIAR_ARQUIVOS' || m.conferencia !== null;

const nomeDaRotina = (r: Rotina) => (r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome);

type Quem = { usuarioId: string; todas: boolean };
/** O Fiscal só abre as rotinas dele: as de outro responsável, na mesma empresa, entram sem nome (D252). */
const podeAbrir = (r: Rotina, quem: Quem) => quem.todas || r.responsavelId === quem.usuarioId || r.empresa.responsavelFiscalId === quem.usuarioId;

/** Os passos da empresa no mês, com a situação de cada um. O "Finalizado" não entra: sai deles e dos documentos. */
function passosDaEmpresa(rotinas: Rotina[], marcadas: Marcada[]): EtapaDoChecklist[] {
  const { competencia, empresa } = rotinas[0];
  const codigos = rotinas.map((r) => r.tipoRotina.codigo);
  return etapasDoMes(empresa.regime, competencia, codigos).map((etapa) => {
    const rotulo = rotuloEtapaChecklist(etapa, empresa.regime, competencia, codigos);
    const motivo = motivoNaoSeAplica(etapa, empresa.regime, competencia, codigos);
    if (motivo) return { etapa, rotulo, situacao: 'NAO_SE_APLICA', motivo, feitoEm: null, feitoPor: null, apuradoEm: null, justificativa: null };
    const m = marcadas.find((x) => x.etapa === etapa && vale(x));
    return { etapa, rotulo, situacao: m || feitoNasRotinas(rotinas, etapa) ? 'FEITA' : 'A_FAZER', motivo: null, feitoEm: m?.feitoEm ?? null, feitoPor: m?.feitoPor?.nome ?? null, apuradoEm: (m?.apuradoEm ?? null) as LocalApuracao | null, justificativa: m?.justificativa ?? null };
  });
}

async function montarChecklist(rotinas: Rotina[], marcadas: Marcada[], quem: Quem): Promise<ChecklistDaEmpresa> {
  const { responsavelFiscalId: _, ...empresa } = rotinas[0].empresa;
  const etapas = passosDaEmpresa(rotinas, marcadas);
  const documentos: ChecklistDaEmpresa['documentos'] = { anexados: 0, total: 0, faltam: [], faltamDeOutroResponsavel: 0 };
  const minhas: ChecklistDaEmpresa['rotinas'] = [];
  for (const r of rotinas) {
    const { anexados, faltam } = await documentosDoCliente(r);
    documentos.anexados += anexados;
    documentos.total += anexados + faltam.length;
    if (podeAbrir(r, quem)) {
      const rotina = nomeDaRotina(r);
      minhas.push({ id: r.id, nome: rotina });
      documentos.faltam.push(...faltam.map((d) => ({ rotinaId: r.id, rotina, ...d })));
    } else documentos.faltamDeOutroResponsavel += faltam.length;
  }
  const finalizada = documentos.anexados === documentos.total && etapas.every((e) => e.situacao !== 'A_FAZER');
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

/**
 * D544 — o passo dos arquivos: em todas as rotinas do mês, ao menos um arquivo confere o CNPJ e o mês e nenhum contradiz. A rotina
 * sem nada a enviar ("Não há neste mês") não segura as outras.
 */
async function conferirArquivos(rotinas: Rotina[], quem: Quem): Promise<ConferenciaDoPasso> {
  const partes: (ConferenciaDoPasso['rotinas'][number] & { justificavel: boolean })[] = [];
  for (const r of rotinas) {
    const { ok, motivo, justificavel, arquivos } = await conferirArquivosDaRotina(r.id);
    if (arquivos.length === 0 && (await documentosDoCliente(r)).faltam.length === 0) continue;
    if (podeAbrir(r, quem)) partes.push({ nome: nomeDaRotina(r), ok, justificavel, arquivos, motivo });
    else partes.push({ nome: 'Rotina de outro responsável', ok, justificavel, arquivos: [], motivo: ok ? null : 'Os arquivos ainda não foram conferidos.' });
  }
  const pendentes = partes.filter((p) => !p.ok);
  return {
    ok: pendentes.length === 0,
    justificavel: pendentes.length > 0 && pendentes.every((p) => p.justificavel),
    motivo: pendentes.map((p) => (partes.length > 1 ? `${p.nome}: ${p.motivo}` : p.motivo)).join(' ') || null,
    rotinas: partes.map(({ justificavel: _, ...p }) => p),
  };
}

/** As rotinas de uma empresa no mês, para quem pede. De outra carteira, ou sem rotina no mês, não existe (D252). */
async function rotinasDaEmpresa(req: Request, empresaId: string, { ano, mes }: CompetenciaRef): Promise<{ rotinas: Rotina[]; competenciaId: string; carteira: Prisma.RotinaCompetenciaWhereInput; quem: Quem }> {
  const quem = { usuarioId: req.auth!.usuario.id, todas: req.auth!.capacidades.has('carteira.visualizarTudo') };
  const carteira = quem.todas ? {} : filtroCarteiraRotina(quem.usuarioId);
  const minha = await prisma.rotinaCompetencia.findFirst({ where: { AND: [carteira, { empresaId, competencia: { ano, mes } }] }, select: { competenciaId: true } });
  if (!minha) throw erro.naoEncontrado('Empresa não encontrada neste mês.');
  return { competenciaId: minha.competenciaId, carteira, quem, rotinas: await prisma.rotinaCompetencia.findMany({ where: { empresaId, competenciaId: minha.competenciaId }, select: SELECT_ROTINA }) };
}

/**
 * D540 e D547 — falta documento do cliente: a rotina espera por ele, ou há pedido obrigatório em aberto, mesmo com a guia já
 * publicada. A justificativa vale para os pedidos que já existiam: passo marcado depois do pedido quer dizer que ela já foi dada.
 */
async function faltaDocumentoDoCliente(tx: Prisma.TransactionClient, carteira: Prisma.RotinaCompetenciaWhereInput, doMes: { empresaId: string; competenciaId: string }): Promise<boolean> {
  const ultimo = await tx.checklistEmpresa.findFirst({ where: doMes, orderBy: { feitoEm: 'desc' }, select: { feitoEm: true } });
  const emAberto = { obrigatorio: true, status: { in: SOLICITACAO_PENDENTE }, ...(ultimo && { criadoEm: { gt: ultimo.feitoEm } }) };
  return (await tx.rotinaCompetencia.count({ where: { AND: [carteira, doMes, { OR: [{ status: 'AGUARDANDO_CLIENTE' }, { solicitacoes: { some: emAberto } }] }] } })) > 0;
}

/** D544 — a linha do tempo de uma empresa, com o que o sistema leu nos arquivos. */
export async function linhaDoTempoDaEmpresa(req: Request, empresaId: string, competencia: CompetenciaRef): Promise<LinhaDoTempoDaEmpresa> {
  const { rotinas, competenciaId, carteira, quem } = await rotinasDaEmpresa(req, empresaId, competencia);
  const doMes = { empresaId, competenciaId };
  const marcadas = await prisma.checklistEmpresa.findMany({ where: doMes, select: SELECT_MARCADA });
  return { ...(await montarChecklist(rotinas, marcadas, quem)), arquivos: await conferirArquivos(rotinas, quem), esperaCliente: await faltaDocumentoDoCliente(prisma, carteira, doMes) };
}

/** D526 — o andamento do mês para o Início do cliente. Só a porcentagem e a frase saem daqui: nada do checklist vai junto. */
export async function andamentoDaEmpresa(empresaId: string, competenciaId: string): Promise<AndamentoDoMes | null> {
  const [rotinas, marcadas] = await Promise.all([
    prisma.rotinaCompetencia.findMany({ where: { empresaId, competenciaId }, select: SELECT_ROTINA }),
    prisma.checklistEmpresa.findMany({ where: { empresaId, competenciaId }, select: SELECT_MARCADA }),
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
    prisma.checklistEmpresa.findMany({ where: { empresaId: { in: ids }, competencia: { ano, mes } }, select: { empresaId: true, ...SELECT_MARCADA } }),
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

type PassoMarcado = { id: string; etapa: string; feitoEm: Date; feitoPorId: string | null; conferencia: string | null; justificativa: string | null };
type RotinaDoPasso = { id: string; status: string; etapasApuracao: number; tipoRotina: { codigo: string } };
const SELECT_DO_PASSO = { id: true, status: true, etapasApuracao: true, tipoRotina: { select: { codigo: true } } } satisfies Prisma.RotinaCompetenciaSelect;

/**
 * Marca um passo, menos o "Finalizado". Repetir o mesmo pedido não muda nada: vale quem marcou primeiro.
 * D513 — os passos de apuração só são marcados com o lugar; mandar outro lugar troca só o lugar, e continua quem marcou e quando.
 * D544 — o passo dos arquivos confere o CNPJ e o mês; e o passo marcado inicia a apuração das rotinas que ainda não começaram (D540).
 */
export async function marcarPasso(req: Request, empresaId: string, etapa: EtapaChecklist, competencia: CompetenciaRef, { apuradoEm: local, justificativa }: { apuradoEm?: LocalApuracao; justificativa?: string }) {
  const { rotinas: doMes, competenciaId, carteira, quem } = await rotinasDaEmpresa(req, empresaId, competencia);
  const { regime } = doMes[0].empresa;
  const codigos = doMes.map((r) => r.tipoRotina.codigo);
  const motivo = motivoNaoSeAplica(etapa, regime, competencia, codigos);
  if (motivo) throw erro.regra(`${motivo}.`, 'ETAPA_NAO_SE_APLICA');
  const apuradoEm = pedeLocal(etapa) ? (local ?? null) : null;
  if (pedeLocal(etapa) && !apuradoEm) throw erro.regra('Escolha onde foi apurado.', 'FALTA_ONDE_APUROU');
  const naoSeAplica = (n: number) => ETAPAS_CHECKLIST.some((e) => indiceNaRotina(e) === n && motivoNaoSeAplica(e, regime, competencia, codigos));

  const conferencia = etapa === 'ENVIAR_ARQUIVOS' ? await conferirArquivos(doMes, quem) : null;
  // D541 — só o que o sistema não leu; arquivo de outra empresa ou de outro mês nunca passa
  const justificada = !!conferencia?.justificavel && !!justificativa && req.auth!.capacidades.has('apuracao.justificar');
  if (conferencia && !conferencia.ok && !justificada) {
    await auditar({ req, acao: 'checklist.arquivos_nao_conferem', entidade: 'Empresa', entidadeId: empresaId, empresaId, depois: { etapa, competencia: chaveCompetencia(competencia), rotinas: conferencia.rotinas } });
    throw erro.regra(conferencia.motivo!, 'ARQUIVOS_NAO_CONFEREM');
  }

  const iniciadas: { id: string; de: string }[] = [];
  await comTrava(`checklist:${empresaId}:${competenciaId}`, () =>
    prisma.$transaction(async (tx) => {
      const gravadas = await tx.checklistEmpresa.findMany({ where: { empresaId, competenciaId } });
      const marcadas: PassoMarcado[] = gravadas.filter(vale);
      const atual = gravadas.find((m) => m.etapa === etapa && vale(m));
      const rotinas = await tx.rotinaCompetencia.findMany({ where: { empresaId, competenciaId }, select: SELECT_DO_PASSO });
      const trocaDeLugar = !!apuradoEm && !!atual && atual.apuradoEm !== apuradoEm;
      // Marcada só dentro das rotinas, a apuração ainda não tem lugar: a escolha entra aqui
      const faltaLugar = !!apuradoEm && !atual;
      if (!trocaDeLugar && !faltaLugar && (!!atual || feitoNasRotinas(rotinas, etapa))) return;

      if (trocaDeLugar) await tx.checklistEmpresa.update({ where: { id: atual.id }, data: { apuradoEm } });
      else {
        if (!justificativa && (await faltaDocumentoDoCliente(tx, carteira, { empresaId, competenciaId }))) throw erro.regra('Ainda falta documento do cliente. Para iniciar a apuração assim mesmo, informe a justificativa.', 'FALTA_JUSTIFICATIVA');
        await tx.checklistEmpresa.deleteMany({ where: { empresaId, competenciaId, etapa } }); // a marca de antes da conferência (D544)
        marcadas.push(
          await tx.checklistEmpresa.create({
            data: { empresaId, competenciaId, etapa, apuradoEm, feitoPorId: quem.usuarioId, conferencia: conferencia && JSON.stringify(conferencia.rotinas), justificativa: justificada ? justificativa : null },
          }),
        );
        const minhas = await tx.rotinaCompetencia.findMany({ where: { AND: [carteira, { empresaId, competenciaId }] }, select: SELECT_DO_PASSO });
        for (const r of minhas.filter(contaNosPassos)) {
          await avancarRotina(req, tx, r, empresaId, marcadas, naoSeAplica);
          if (!apuracaoPorIniciar(r.status)) continue;
          const de = await iniciarApuracao(tx, req, r.id, r.status, justificativa);
          if (de) iniciadas.push({ id: r.id, de });
        }
      }
      await auditar(
        {
          req,
          acao: trocaDeLugar ? 'checklist.local_alterado' : 'checklist.passo_marcado',
          entidade: 'Empresa',
          entidadeId: empresaId,
          empresaId,
          antes: atual ? { feitoEm: atual.feitoEm, feitoPorId: atual.feitoPorId, apuradoEm: atual.apuradoEm ?? undefined } : undefined,
          depois: { etapa, competencia: chaveCompetencia(competencia), apuradoEm: apuradoEm ?? undefined, justificativa, ...(conferencia && { rotinas: conferencia.rotinas }), ...(justificada && { semConferencia: true }) },
        },
        tx,
      );
    }),
  );
  for (const r of iniciadas) avisarInicio(req, r.id, empresaId, r.de);
}

/** Troca quantas etapas a rotina tem; condicional, para não passar por cima de quem marcou na rotina ao mesmo tempo. */
async function gravarEtapas(tx: Prisma.TransactionClient, r: RotinaDoPasso, feitas: number) {
  const { count } = await tx.rotinaCompetencia.updateMany({ where: { id: r.id, etapasApuracao: r.etapasApuracao }, data: { etapasApuracao: feitas } });
  if (count === 0) throw erro.conflito('Uma rotina desta empresa mudou agora há pouco. Tente de novo.');
}

/**
 * D512 — leva a rotina até onde a linha do tempo da empresa já chegou, na ordem dela, passando pelas etapas que não se aplicam à
 * empresa (D544) e pelas que o tipo da rotina não tem (D555). O registro usa a hora e a pessoa do passo.
 */
async function avancarRotina(req: Request, tx: Prisma.TransactionClient, r: RotinaDoPasso, empresaId: string, marcadas: PassoMarcado[], naoSeAplica: (n: number) => boolean) {
  const novas: { n: number; passo: PassoMarcado }[] = [];
  let feitas = r.etapasApuracao;
  for (; feitas < ETAPAS_APURACAO.length; feitas++) {
    if (!valeNaRotina(r, feitas)) continue;
    const passo = marcadaDaRotina(marcadas, feitas);
    if (passo) novas.push({ n: feitas, passo });
    else if (!naoSeAplica(feitas)) break;
  }
  if (feitas === r.etapasApuracao) return;
  await gravarEtapas(tx, r, feitas);
  await tx.etapaApuracao.createMany({
    data: novas.map(({ n, passo: p }) => ({ rotinaCompetenciaId: r.id, etapa: ETAPAS_APURACAO[n], concluidaEm: p.feitoEm, concluidaPorId: p.feitoPorId, conferencia: p.conferencia, justificativa: p.justificativa })),
  });
  await auditar({ req, acao: 'apuracao.etapa_concluida', entidade: 'RotinaCompetencia', entidadeId: r.id, empresaId, antes: { etapasConcluidas: r.etapasApuracao }, depois: { etapasConcluidas: feitas, origem: 'linha do tempo da empresa' } }, tx);
}

/**
 * D544 — desfaz só o último passo feito, com motivo. A permissão (Supervisor ou Administrador) é da rota. As etapas das rotinas
 * voltam junto; a situação da rotina não muda (para isso existe "Reabrir").
 */
export async function desfazerPasso(req: Request, empresaId: string, etapa: EtapaChecklist, competencia: CompetenciaRef, motivo: string) {
  const { competenciaId } = await rotinasDaEmpresa(req, empresaId, competencia);
  await comTrava(`checklist:${empresaId}:${competenciaId}`, () =>
    prisma.$transaction(async (tx) => {
      const onde = { empresaId, competenciaId };
      const rotinas = await tx.rotinaCompetencia.findMany({ where: onde, select: SELECT_ROTINA });
      const passos = passosDaEmpresa(rotinas, await tx.checklistEmpresa.findMany({ where: onde, select: SELECT_MARCADA })).filter((p) => p.situacao === 'FEITA');
      const ultimo = passos[passos.length - 1];
      if (!ultimo) throw erro.regra('Nenhum passo feito para desfazer.', 'NADA_A_DESFAZER');
      if (ultimo.etapa !== etapa) throw erro.conflito(`Só dá para desfazer o último passo feito, que agora é "${ultimo.rotulo}".`, 'NAO_E_O_ULTIMO');

      const indice = indiceNaRotina(etapa);
      if (indice >= 0) {
        const registros = await tx.etapaApuracao.findMany({ where: { rotinaCompetenciaId: { in: rotinas.map((r) => r.id) }, desfeitaEm: null }, orderBy: { concluidaEm: 'desc' } });
        // Na rotina, o DIFAL vem depois da apuração; na empresa, antes. O que continua feito aqui não pode sumir por ter sido marcado só lá
        for (const p of passos.filter((x) => !x.feitoEm && indiceNaRotina(x.etapa) > indice)) {
          const r = registros.find((x) => x.etapa === ETAPA_NA_ROTINA[p.etapa]);
          if (r) await tx.checklistEmpresa.create({ data: { ...onde, etapa: p.etapa, feitoEm: r.concluidaEm, feitoPorId: r.concluidaPorId } });
        }
        for (const r of rotinas.filter((x) => x.etapasApuracao > indice)) {
          await gravarEtapas(tx, r, indice);
          await tx.etapaApuracao.updateMany({
            where: { rotinaCompetenciaId: r.id, desfeitaEm: null, etapa: { in: ETAPAS_APURACAO.slice(indice) } },
            data: { desfeitaEm: new Date(), desfeitaPorId: req.auth!.usuario.id, motivoDesfazer: motivo },
          });
          await auditar({ req, acao: 'apuracao.etapa_desfeita', entidade: 'RotinaCompetencia', entidadeId: r.id, empresaId, antes: { etapasConcluidas: r.etapasApuracao }, depois: { etapasConcluidas: indice, motivo, origem: 'linha do tempo da empresa' } }, tx);
        }
      }
      await tx.checklistEmpresa.deleteMany({ where: { ...onde, etapa } });
      await auditar(
        {
          req,
          acao: 'checklist.passo_desmarcado',
          entidade: 'Empresa',
          entidadeId: empresaId,
          empresaId,
          antes: { feitoEm: ultimo.feitoEm, feitoPor: ultimo.feitoPor, apuradoEm: ultimo.apuradoEm ?? undefined },
          depois: { etapa, competencia: chaveCompetencia(competencia), motivo },
        },
        tx,
      );
    }),
  );
}
