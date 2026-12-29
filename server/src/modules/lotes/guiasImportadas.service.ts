import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import path from 'node:path';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../lib/erros';
import { ocultarCnpj } from '../../../../shared/cnpj';
import { rotuloCompetencia } from '../../../../shared/dominio';
import { nomeTipoEntrega } from '../../../../shared/tiposEntrega';
import { guiaComPagamento } from '../../../../shared/guias';
import { compararEmpresas } from '../../../../shared/ordem';
import { auditar } from '../auditoria/auditoria.service';
import { disponibilizarEntregas } from '../entregas/entregas.service';
import { exigirCnpjDaEmpresa } from '../isolamento/cnpjDocumento';
import { filtroResponsavelRotina, podeOperarRotina } from '../acesso/acesso.service';
import { filtroCarteiraRotina } from '../rotinas/painel.service';
import { lerConteudoGuardado } from './lotes.service';

/**
 * 8.8 — Conferência das guias importadas (automação de coleta / lote).
 *
 * Toda guia importada entra como "Aguardando conferência": não aparece ao cliente e não gera
 * notificação nem e-mail. Só depois do "Conferir e publicar" (equipe com `entrega.publicar`,
 * dentro da carteira) ela é disponibilizada — e a auditoria guarda quem conferiu e quando.
 * A publicação repete a checagem de isolamento: CNPJ do PDF diferente do da empresa → bloqueada.
 */

export type SituacaoCnpjGuia = 'CONFERE' | 'OUTRO_CNPJ' | 'SEM_CNPJ';

interface LeituraGravada {
  conferencia?: string | null;
  campos?: { cnpj?: string | null; vencimento?: string | null; valorCentavos?: number | null; periodo?: { ano: number; mes: number } | null };
}

const lerJson = (s: string | null): LeituraGravada => {
  if (!s) return {};
  try {
    return JSON.parse(s) as LeituraGravada;
  } catch {
    return {};
  }
};

/** Mascara qualquer sequência de 14 dígitos (CNPJ) no nome do arquivo. */
export const nomeComCnpjMascarado = (nome: string) => nome.replace(/\d{14}/g, (m) => ocultarCnpj(m).replace('/', '-'));

const ondeAguardando = (req: Request, extra: Prisma.EntregaWhereInput = {}): Prisma.EntregaWhereInput => ({
  AND: [
    { aguardandoConferencia: true, canceladaEm: null, disponibilizadaEm: null },
    req.auth!.capacidades.has('carteira.visualizarTudo') ? {} : { rotinaCompetencia: filtroCarteiraRotina(req.auth!.usuario.id) },
    extra,
  ],
});

const doResponsavel = (req: Request, responsavelId?: string): Prisma.EntregaWhereInput =>
  responsavelId && req.auth!.capacidades.has('carteira.visualizarTudo') ? { rotinaCompetencia: filtroResponsavelRotina(responsavelId) } : {};

export interface FiltrosGuiasImportadas {
  rotinaId?: string;
  loteId?: string;
  empresaId?: string;
  /** D317 — só as guias deste responsável (Administrador) */
  responsavelId?: string;
}

/** Lista das guias aguardando conferência (respeita a carteira). CNPJ da guia sempre mascarado. */
export async function listarGuiasAguardando(req: Request, f: FiltrosGuiasImportadas) {
  const entregas = await prisma.entrega.findMany({
    where: ondeAguardando(req, {
      ...(f.rotinaId ? { rotinaCompetenciaId: f.rotinaId } : {}),
      ...(f.loteId ? { loteId: f.loteId } : {}),
      ...(f.empresaId ? { empresaId: f.empresaId } : {}),
      ...doResponsavel(req, f.responsavelId),
    }),
    include: {
      empresa: { select: { id: true, numero: true, razaoSocial: true, cnpj: true } },
      rotinaCompetencia: { select: { id: true, status: true, responsavelId: true, tipoRotina: { select: { nome: true } }, competencia: { select: { ano: true, mes: true } } } },
      arquivos: { select: { id: true, nomeOriginal: true, mime: true } },
      lote: { select: { id: true, nome: true, criadoEm: true } },
    },
    orderBy: { publicadoEm: 'asc' },
    take: 500,
  });
  entregas.sort((a, b) => compararEmpresas(a.empresa, b.empresa));
  const usuario = req.auth!.usuario;
  // D345 — guias válidas das rotinas da lista: o que a guia importada vai substituir e as guias já pagas, que ficam
  // guardadas (a importada entra ao lado delas, como complementar)
  const validas = await prisma.entrega.findMany({
    where: { rotinaCompetenciaId: { in: [...new Set(entregas.map((e) => e.rotinaCompetenciaId))] }, tipo: 'GUIA', canceladaEm: null, substituidaEm: null, disponibilizadaEm: { not: null } },
    select: { id: true, rotinaCompetenciaId: true, titulo: true, vencimento: true, pagamentoStatus: true, tipo: true },
  });
  const itens = [];
  for (const e of entregas) {
    const daRotina = validas.filter((v) => v.rotinaCompetenciaId === e.rotinaCompetenciaId);
    const alvo = e.substituiEntregaId ? daRotina.find((v) => v.id === e.substituiEntregaId) : undefined;
    const leitura = lerJson(e.leituraDocumento);
    const cnpjGuia = leitura.campos?.cnpj ?? null;
    const situacaoCnpj: SituacaoCnpjGuia = !cnpjGuia ? 'SEM_CNPJ' : cnpjGuia === e.empresa.cnpj ? 'CONFERE' : 'OUTRO_CNPJ';
    itens.push({
      id: e.id,
      titulo: e.titulo,
      tipo: e.tipo,
      tipoNome: nomeTipoEntrega(e),
      empresa: { id: e.empresa.id, numero: e.empresa.numero, razaoSocial: e.empresa.razaoSocial, cnpj: ocultarCnpj(e.empresa.cnpj) },
      cnpjGuia: cnpjGuia ? ocultarCnpj(cnpjGuia) : null,
      situacaoCnpj,
      competencia: rotuloCompetencia(e.rotinaCompetencia.competencia),
      vencimento: e.vencimento,
      valorCentavos: e.valorCentavos,
      sugestaoPendente: e.sugestaoPendente,
      conferencia: e.conferencia,
      origem: e.origem,
      importadaEm: e.publicadoEm,
      rotina: { id: e.rotinaCompetencia.id, nome: e.rotinaCompetencia.tipoRotina.nome, status: e.rotinaCompetencia.status },
      // O nome da automação traz o CNPJ (SN_DAS_<CNPJ>_<AAAA-MM>.pdf): também sai mascarado
      arquivos: e.arquivos.map((a) => ({ id: a.id, nome: nomeComCnpjMascarado(a.nomeOriginal), mime: a.mime })),
      lote: e.lote ? { id: e.lote.id, nome: e.lote.nome, criadoEm: e.lote.criadoEm } : null,
      /** D345 — guia que esta substitui ao ser publicada (só guia sem pagamento informado) */
      substituira: alvo && !guiaComPagamento(alvo) ? { id: alvo.id, titulo: alvo.titulo, vencimento: alvo.vencimento } : null,
      /** D345 — a importação sugeriu substituir uma guia que, depois, recebeu pagamento: a publicação fica recusada (409) */
      substituiGuiaPaga: !!alvo && guiaComPagamento(alvo),
      /** D345 — guias da rotina com pagamento informado: ficam guardadas, e esta entra ao lado delas */
      guiasPagas: daRotina.filter(guiaComPagamento).map((v) => ({ id: v.id, titulo: v.titulo, vencimento: v.vencimento })),
      podeOperar: await podeOperarRotina(usuario, { empresaId: e.empresaId, responsavelId: e.rotinaCompetencia.responsavelId }),
    });
  }
  return { itens, total: itens.length };
}

/** Quantas guias aguardam conferência (para o menu / Visão geral). */
export async function contarGuiasAguardando(req: Request, responsavelId?: string) {
  return prisma.entrega.count({ where: ondeAguardando(req, doResponsavel(req, responsavelId)) });
}

export interface ResultadoConferencia {
  publicadas: { entregaId: string; titulo: string; empresa: string }[];
  bloqueadas: { entregaId: string; titulo: string; empresa: string; motivo: string }[];
  ignoradas: { entregaId: string; titulo: string; empresa: string; motivo: string }[];
}

/**
 * "Conferir e publicar" — uma ou várias guias marcadas. Para cada uma:
 *  1. ainda aguardando conferência (duplo clique / outra pessoa: "já conferida");
 *  2. empresa na carteira de quem confere;
 *  3. isolamento: o PDF guardado é lido de novo; CNPJ de outra empresa → BLOQUEADA (e auditada);
 *  4. marca "conferida" (quem e quando) e disponibiliza (notifica o cliente) — se a disponibilização
 *     não acontecer (ex.: rotina aguardando o cliente), a marca é desfeita e o motivo volta na resposta.
 */
export async function conferirEPublicar(req: Request, entregaIds: string[]): Promise<ResultadoConferencia> {
  const ids = [...new Set(entregaIds)].slice(0, 200);
  const usuario = req.auth!.usuario;
  const resultado: ResultadoConferencia = { publicadas: [], bloqueadas: [], ignoradas: [] };
  const entregas = await prisma.entrega.findMany({
    where: { id: { in: ids } },
    include: {
      empresa: { select: { id: true, razaoSocial: true, cnpj: true } },
      rotinaCompetencia: { select: { id: true, responsavelId: true } },
      arquivos: { select: { nomeOriginal: true, chaveArmazenamento: true } },
    },
  });
  for (const id of ids) {
    if (!entregas.some((e) => e.id === id)) resultado.ignoradas.push({ entregaId: id, titulo: '—', empresa: '—', motivo: 'Guia não encontrada.' });
  }

  const porRotina = new Map<string, typeof entregas>();
  for (const e of entregas) porRotina.set(e.rotinaCompetenciaId, [...(porRotina.get(e.rotinaCompetenciaId) ?? []), e]);

  for (const [rotinaId, grupo] of porRotina) {
    const liberadas: typeof entregas = [];
    for (const e of grupo) {
      const base = { entregaId: e.id, titulo: e.titulo, empresa: e.empresa.razaoSocial };
      // D252: fora da carteira, a guia "não existe" — nem título nem empresa na resposta (como no isolamento entre empresas)
      if (!(await podeOperarRotina(usuario, { empresaId: e.empresaId, responsavelId: e.rotinaCompetencia.responsavelId }))) {
        resultado.ignoradas.push({ entregaId: e.id, titulo: '—', empresa: '—', motivo: 'Guia não encontrada.' });
        continue;
      }
      if (e.canceladaEm) {
        resultado.ignoradas.push({ ...base, motivo: 'A guia foi cancelada.' });
        continue;
      }
      if (!e.aguardandoConferencia || e.disponibilizadaEm) {
        resultado.ignoradas.push({ ...base, motivo: e.disponibilizadaEm ? 'Já conferida e publicada.' : 'Esta guia não está aguardando conferência.' });
        continue;
      }
      // Isolamento: a mesma checagem da publicação manual, sobre o PDF guardado
      try {
        const arquivos = [];
        for (const a of e.arquivos) {
          arquivos.push({ nome: a.nomeOriginal, conteudo: await lerConteudoGuardado(a.chaveArmazenamento), extensao: path.extname(a.nomeOriginal).slice(1).toLowerCase() || 'pdf' });
        }
        await exigirCnpjDaEmpresa(req, e.empresa, arquivos, { acao: 'guia.conferir_publicar', rotinaId });
      } catch (err) {
        if (err instanceof AppError && err.codigo === 'CNPJ_DE_OUTRA_EMPRESA') {
          resultado.bloqueadas.push({ ...base, motivo: err.message });
          continue;
        }
        resultado.ignoradas.push({ ...base, motivo: 'Não foi possível ler o arquivo guardado da guia. Confira o arquivo antes de publicar.' });
        continue;
      }
      liberadas.push(e);
    }
    if (liberadas.length === 0) continue;

    // Marca "conferida" — só quem ainda encontra a guia aguardando (duplo clique e duas pessoas não duplicam)
    const agora = new Date();
    const marcadas: typeof entregas = [];
    for (const e of liberadas) {
      const r = await prisma.entrega.updateMany({
        where: { id: e.id, aguardandoConferencia: true, canceladaEm: null, disponibilizadaEm: null },
        data: { aguardandoConferencia: false, conferidaEm: agora, conferidaPorId: usuario.id },
      });
      if (r.count === 1) marcadas.push(e);
      else resultado.ignoradas.push({ entregaId: e.id, titulo: e.titulo, empresa: e.empresa.razaoSocial, motivo: 'Já conferida por outra pessoa.' });
    }
    if (marcadas.length === 0) continue;

    const r = await disponibilizarEntregas(req, { entregaIds: marcadas.map((e) => e.id) }, { confirmarSugestoes: true });
    for (const e of marcadas) {
      const falha = r.ignoradas.find((i) => i.entregaId === e.id);
      if (falha) {
        // Não saiu para o cliente: volta a aguardar conferência
        await prisma.entrega.updateMany({ where: { id: e.id, disponibilizadaEm: null }, data: { aguardandoConferencia: true, conferidaEm: null, conferidaPorId: null } });
        resultado.ignoradas.push({ entregaId: e.id, titulo: e.titulo, empresa: e.empresa.razaoSocial, motivo: falha.motivo });
        continue;
      }
      await auditar({
        req,
        acao: 'entrega.conferida',
        entidade: 'Entrega',
        entidadeId: e.id,
        empresaId: e.empresaId,
        depois: { titulo: e.titulo, conferidaEm: agora.toISOString(), conferidaPor: usuario.nome, origem: e.origem, loteId: e.loteId },
      });
      resultado.publicadas.push({ entregaId: e.id, titulo: e.titulo, empresa: e.empresa.razaoSocial });
    }
  }
  return resultado;
}
