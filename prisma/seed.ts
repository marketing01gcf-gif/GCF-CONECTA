/* eslint-disable no-console */
// Dados de DEMONSTRAÇÃO (fictícios) — somente para desenvolvimento e homologação.
// Uso: npm run seed   (apaga TODOS os dados do banco configurado em DATABASE_URL)
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { env } from '../server/src/config/env';
import { prisma } from '../server/src/lib/prisma';
import { calcularDigitosCnpj } from '../shared/cnpj';
import type { Regime, StatusRotina } from '../shared/dominio';
import { ETAPAS_APURACAO } from '../shared/apuracao';
import { gerarHashSenha } from '../server/src/modules/auth/senha';
import { garantirCatalogoPadrao } from '../server/src/modules/rotinas/catalogo';
import { montarBusca } from '../server/src/modules/empresas/empresas.service';
import { abrirCompetencia } from '../server/src/modules/rotinas/competencias.service';
import { transicionar } from '../server/src/modules/rotinas/rotinaStatus.service';
import { gravarArquivo } from '../server/src/modules/arquivos/arquivos.service';
import { garantirTiposDocumentoPadrao, NOME_OUTRO_DOCUMENTO } from '../server/src/modules/documentos/catalogo';
import { copiarPadroes } from '../server/src/modules/documentos/configuracao.service';
import { reavaliarRotina } from '../server/src/modules/documentos/documentos.service';
import { codigoLegivel, normalizarCodigo, sha256 } from '../server/src/lib/cripto';
import { formatarData, hoje, somarDias } from '../server/src/lib/datas';
import { pdfDemo, pdfDasSintetico, pdfSemTexto, aleatorio } from './seed-util';
import { garantirPadroesIniciais } from '../server/src/modules/lotes/padroes.service';
import { garantirTiposEntregaIniciais, listarTiposEntrega } from '../server/src/modules/entregas/tiposEntrega.service';
import { sugerirTipoEntrega, tiposOferecidos, tributacaoDaRotina } from '../shared/tiposEntrega';
import { importarDeFonteDocumentos, type ArquivoDoLote } from '../server/src/modules/lotes/lotes.service';
import { importarDemandasDeFonte, type LinhaDemandaBruta } from '../server/src/modules/demandas/demandas.service';
import { sincronizarDivergencias } from '../server/src/modules/divergencias/divergencias.service';
import { formatarCnpj } from '../shared/cnpj';
import { garantirFeriadosNacionais } from '../server/src/modules/preventivo/preventivo.service';
import { naoAtendeuRecomendada } from '../server/src/modules/preventivo/regras';

export const SENHA_DEMO = 'Gcf@2026Teste';
const rnd = aleatorio(2026);
const escolher = <T>(lista: readonly T[]) => lista[Math.floor(rnd() * lista.length)];

function cnpj(base8: string) {
  const base = `${base8}0001`;
  return base + calcularDigitosCnpj(base);
}

async function limpar() {
  await prisma.historicoPagamento.deleteMany();
  await prisma.pedidoCliente.deleteMany();
  await prisma.divergencia.deleteMany();
  await prisma.itemConferencia.deleteMany();
  await prisma.historicoResponsabilidade.deleteMany();
  await prisma.confirmacaoRecebimento.deleteMany();
  await prisma.arquivo.updateMany({ data: { substituiId: null } });
  await prisma.arquivo.deleteMany();
  await prisma.solicitacaoDocumento.deleteMany();
  await prisma.documentoExigido.deleteMany();
  await prisma.documentoPadraoRotina.deleteMany();
  await prisma.tipoDocumento.deleteMany();
  await prisma.alertaEnviado.deleteMany();
  await prisma.entrega.deleteMany();
  await prisma.loteDocumentos.deleteMany();
  await prisma.historicoStatus.deleteMany();
  await prisma.rotinaCompetencia.deleteMany();
  await prisma.competencia.deleteMany();
  await prisma.rotinaEmpresa.deleteMany();
  await prisma.padraoNomeDocumento.deleteMany();
  await prisma.tipoDocumentoEntrega.deleteMany();
  await prisma.tipoRotina.deleteMany();
  await prisma.notificacao.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.convite.deleteMany();
  await prisma.vinculoUsuarioEmpresa.deleteMany();
  await prisma.sessao.deleteMany();
  await prisma.tokenSenha.deleteMany();
  await prisma.tokenConfirmacaoEmail.deleteMany();
  await prisma.emailContatoEmpresa.deleteMany();
  await prisma.movimentoCompetencia.deleteMany();
  await prisma.competenciaMovimentoImportada.deleteMany();
  await prisma.empresa.deleteMany();
  await prisma.grupoEmpresarial.deleteMany();
  await prisma.usuario.deleteMany();
  await prisma.configuracao.deleteMany();
  await prisma.feriado.deleteMany();
  // Remove arquivos antigos do armazenamento — apenas se a pasta estiver dentro do projeto
  const raiz = path.resolve(process.cwd());
  if (env.STORAGE_DIR.startsWith(raiz + path.sep) && fs.existsSync(env.STORAGE_DIR)) fs.rmSync(env.STORAGE_DIR, { recursive: true, force: true });
}

let hashSenha = '';
async function usuario(email: string, nome: string, tipo: 'INTERNO' | 'EXTERNO', perfilInterno: string | null = null, telefone: string | null = null) {
  return prisma.usuario.create({
    // 8.4 — clientes de demonstração já com e-mail confirmado (exceto o "novo cliente", abaixo)
    data: { email, nome, telefone, senhaHash: hashSenha, tipo, perfilInterno, status: 'ATIVO', termoAceitoEm: new Date(), termoVersao: '2026-11', senhaAlteradaEm: new Date(), emailConfirmadoEm: tipo === 'EXTERNO' ? new Date() : null },
  });
}

async function empresa(dados: { numero?: string | null; razaoSocial: string; nomeFantasia?: string; cnpj: string; regime: Regime; municipio?: string; grupoId?: string; responsavelFiscalId: string }) {
  return prisma.empresa.create({
    data: {
      // D260 — número interno SINTÉTICO (opcional)
      numero: dados.numero ?? null,
      razaoSocial: dados.razaoSocial,
      nomeFantasia: dados.nomeFantasia ?? null,
      cnpj: dados.cnpj,
      regime: dados.regime,
      uf: 'MA',
      municipio: dados.municipio ?? 'São Luís',
      inscricaoEstadual: dados.regime === 'MEI' ? null : String(120000000 + Math.floor(rnd() * 9999999)),
      // Inscrição municipal sintética, tirada do próprio CNPJ (sem usar rnd(), para não mudar o resto do seed);
      // algumas ficam vazias de propósito, para a lista mostrar "—"
      inscricaoMunicipal: /[05]$/.test(dados.cnpj.slice(0, 8)) ? null : String((Number(dados.cnpj.slice(0, 8)) % 900000) + 100000),
      grupoId: dados.grupoId ?? null,
      responsavelFiscalId: dados.responsavelFiscalId,
      busca: montarBusca({ razaoSocial: dados.razaoSocial, nomeFantasia: dados.nomeFantasia, cnpj: dados.cnpj, numero: dados.numero ?? null }),
    },
  });
}

async function vinculo(usuarioId: string, e: { id: string; cnpj: string }, perfil: string, aprovadoPorId: string, status = 'APROVADO', origem = 'ESCRITORIO') {
  return prisma.vinculoUsuarioEmpresa.create({
    data: { usuarioId, empresaId: e.id, cnpj: e.cnpj, perfil, status, origem, aprovadoPorId: status === 'APROVADO' ? aprovadoPorId : null, aprovadoEm: status === 'APROVADO' ? new Date() : null },
  });
}

// ─────────── Avanço das rotinas (usando a máquina de estados real) ───────────

async function mover(rotinaId: string, para: StatusRotina, ator: 'SISTEMA' | 'INTERNO' | 'CLIENTE', usuarioId: string | null) {
  await prisma.$transaction((tx) => transicionar(tx, { rotinaId, para, ator, usuarioId }));
}

/** Empresas com usuários do cliente (para o rastreio "notificado"). Preenchido em main(). */
const empresasComCliente = new Set<string>();

async function publicar(rotinaId: string, fiscalId: string, opcoes: { pronta?: boolean } = {}) {
  const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, include: { tipoRotina: true, rotinaEmpresa: true, competencia: true, empresa: true } });
  // D508 — de 11/2026 em diante, com o tipo da tributação ("Guia DAS"); as anteriores ficam com o tipo antigo ("Guia")
  const tipo =
    rc.competencia.ano * 12 + rc.competencia.mes >= 2026 * 12 + 11
      ? sugerirTipoEntrega(tiposOferecidos(await listarTiposEntrega(), tributacaoDaRotina({ codigoRotina: rc.tipoRotina.codigo, regime: rc.empresa.regime })), `${rc.tipoRotina.nome} ${rc.rotinaEmpresa.descricao ?? ''}`)
      : null;
  const comp = `${String(rc.competencia.mes).padStart(2, '0')}/${rc.competencia.ano}`;
  const valor = Math.round((150 + rnd() * 4800) * 100);
  const conteudo = pdfDemo(`${rc.tipoRotina.nome} — competência ${comp}`, [
    `Contribuinte: ${rc.empresa.razaoSocial}`,
    `CNPJ: ${rc.empresa.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')}`,
    `Valor: R$ ${(valor / 100).toFixed(2).replace('.', ',')}`,
    `Vencimento: ${formatarData(rc.vencimentoFiscal)}`,
  ]);
  await prisma.$transaction(async (tx) => {
    const e = await tx.entrega.create({
      data: {
        rotinaCompetenciaId: rc.id,
        empresaId: rc.empresaId,
        competenciaId: rc.competenciaId,
        tipo: 'GUIA',
        tipoEntregaId: tipo?.id ?? null,
        tipoNome: tipo?.nome ?? null,
        titulo: `${rc.tipoRotina.nome} ${comp}`,
        valorCentavos: valor,
        vencimento: rc.vencimentoFiscal,
        publicadoPorId: fiscalId,
        origem: 'MANUAL',
        conferencia: 'MANUAL',
        ...(opcoes.pronta ? {} : { disponibilizadaEm: new Date(), disponibilizadaPorId: fiscalId, notificadaEm: empresasComCliente.has(rc.empresaId) ? new Date() : null }),
      },
    });
    await gravarArquivo(
      { nomeOriginal: `${rc.tipoRotina.codigo.toLowerCase()}-${comp.replace('/', '-')}.pdf`, extensao: 'pdf', mime: 'application/pdf', tamanho: conteudo.length, sha256: crypto.createHash('sha256').update(conteudo).digest('hex'), conteudo },
      { empresaId: rc.empresaId, competenciaId: rc.competenciaId, rotinaCompetenciaId: rc.id, entregaId: e.id, origem: 'ESCRITORIO', enviadoPorId: fiscalId },
      tx,
    );
    if (!opcoes.pronta) await transicionar(tx, { rotinaId: rc.id, para: 'DISPONIVEL', ator: 'SISTEMA', usuarioId: fiscalId });
    await tx.rotinaCompetencia.update({ where: { id: rc.id }, data: { evidencia: 'IDENTIFICADA', evidenciaAtualizadaEm: new Date() } });
  });
}

async function confirmar(rotinaId: string, clienteId: string) {
  const entregas = await prisma.entrega.findMany({ where: { rotinaCompetenciaId: rotinaId, canceladaEm: null } });
  await prisma.$transaction(async (tx) => {
    for (const e of entregas) await tx.confirmacaoRecebimento.create({ data: { entregaId: e.id, usuarioId: clienteId, ip: '127.0.0.1', userAgent: 'seed' } });
    await transicionar(tx, { rotinaId, para: 'RECEBIMENTO_CONFIRMADO', ator: 'CLIENTE', usuarioId: clienteId });
  });
}

/** Simula o cliente enviando um arquivo para a solicitação. */
async function enviarDocumento(solicitacaoId: string, clienteId: string) {
  const s = await prisma.solicitacaoDocumento.findUniqueOrThrow({ where: { id: solicitacaoId }, include: { rotinaCompetencia: { include: { empresa: true, competencia: true } } } });
  const comp = `${String(s.rotinaCompetencia.competencia.mes).padStart(2, '0')}/${s.rotinaCompetencia.competencia.ano}`;
  const conteudo = pdfDemo(`${s.titulo} — ${comp}`, [`Empresa: ${s.rotinaCompetencia.empresa.razaoSocial}`, 'Arquivo enviado pelo cliente (demonstração).']);
  await prisma.$transaction(async (tx) => {
    await gravarArquivo(
      { nomeOriginal: `${s.titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${comp.replace('/', '-')}.pdf`, extensao: 'pdf', mime: 'application/pdf', tamanho: conteudo.length, sha256: crypto.createHash('sha256').update(conteudo).digest('hex'), conteudo },
      { empresaId: s.empresaId, competenciaId: s.competenciaId, rotinaCompetenciaId: s.rotinaCompetenciaId, solicitacaoId: s.id, tipoDocumentoId: s.tipoDocumentoId, origem: 'CLIENTE', enviadoPorId: clienteId },
      tx,
    );
    await tx.solicitacaoDocumento.update({ where: { id: s.id }, data: { status: 'EM_ANALISE', primeiroEnvioEm: new Date(), ultimoEnvioEm: new Date() } });
    await reavaliarRotina(tx, s.rotinaCompetenciaId, clienteId);
  });
}

async function aceitarDocumento(solicitacaoId: string, fiscalId: string, foraPortal = false) {
  await prisma.$transaction(async (tx) => {
    const s = await tx.solicitacaoDocumento.update({ where: { id: solicitacaoId }, data: { status: 'ACEITO', analisadoPorId: fiscalId, analisadoEm: new Date(), recebidoForaPortal: foraPortal } });
    await reavaliarRotina(tx, s.rotinaCompetenciaId, fiscalId);
  });
}

/** Cliente envia (e a equipe aceita) os documentos obrigatórios; uma parte "chega fora do portal". */
async function resolverDocumentos(rotinaId: string, fiscalId: string, clienteId: string | null, aceitar: boolean) {
  const sols = await prisma.solicitacaoDocumento.findMany({ where: { rotinaCompetenciaId: rotinaId } });
  for (const s of sols) {
    if (!s.obrigatorio && rnd() < 0.5) continue;
    if (clienteId && rnd() < 0.85) {
      await enviarDocumento(s.id, clienteId);
      if (aceitar) await aceitarDocumento(s.id, fiscalId);
    } else if (aceitar) {
      await aceitarDocumento(s.id, fiscalId, true);
    }
  }
}

/** Leva a rotina até o status desejado pelo caminho normal. */
async function avancarAte(rotinaId: string, alvo: StatusRotina, fiscalId: string, clienteId: string | null) {
  const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } });
  if (alvo === 'PROGRAMADO' || alvo === 'AGUARDANDO_CLIENTE') return;
  if (rc.status === 'AGUARDANDO_CLIENTE') {
    await resolverDocumentos(rotinaId, fiscalId, clienteId, alvo !== 'DOCUMENTOS_EM_ANALISE');
    if (alvo === 'DOCUMENTOS_EM_ANALISE') return;
  } else if (alvo === 'DOCUMENTOS_EM_ANALISE') return;
  await mover(rotinaId, 'EM_ANDAMENTO', 'INTERNO', fiscalId);
  if (alvo === 'EM_ANDAMENTO') return;
  await publicar(rotinaId, fiscalId);
  if (alvo === 'DISPONIVEL' || !clienteId) return;
  await confirmar(rotinaId, clienteId);
}

async function criarRotina(empresaId: string, tipoRotinaId: string, extra: { descricao?: string; responsavelId?: string } = {}) {
  return prisma.$transaction(async (tx) => {
    const re = await tx.rotinaEmpresa.create({ data: { empresaId, tipoRotinaId, ...extra } });
    await copiarPadroes(tx, re.id, tipoRotinaId);
    return re;
  });
}

/** Ajusta as datas das competências passadas para os indicadores ficarem realistas. */
async function retroagirDatas(competenciaId: string) {
  const rotinas = await prisma.rotinaCompetencia.findMany({ where: { competenciaId }, include: { competencia: true } });
  for (const r of rotinas) {
    const abertura = new Date(Date.UTC(r.competencia.ano, r.competencia.mes, 1, 11));
    const emAndamento = r.emAndamentoEm ? new Date(somarDias(r.inicioPrevisto!, Math.floor(rnd() * 3)).getTime() + 13 * 3600e3) : null;
    const disponivel = r.disponibilizadoEm ? new Date(somarDias(r.prazoInterno!, -Math.floor(rnd() * 4)).getTime() + 18 * 3600e3) : null;
    const confirmado = r.confirmadoEm && disponivel ? new Date(disponivel.getTime() + (6 + rnd() * 60) * 3600e3) : null;
    await prisma.rotinaCompetencia.update({ where: { id: r.id }, data: { emAndamentoEm: emAndamento, disponibilizadoEm: disponivel, confirmadoEm: confirmado } });
    const mapa: Record<string, Date | null> = { PROGRAMADO: abertura, EM_ANDAMENTO: emAndamento, DISPONIVEL: disponivel, RECEBIMENTO_CONFIRMADO: confirmado };
    for (const [para, data] of Object.entries(mapa)) {
      if (data) await prisma.historicoStatus.updateMany({ where: { rotinaCompetenciaId: r.id, para }, data: { criadoEm: data } });
    }
    if (disponivel) {
      await prisma.entrega.updateMany({ where: { rotinaCompetenciaId: r.id }, data: { publicadoEm: disponivel, disponibilizadaEm: disponivel } });
      await retroagirRastreio(r.id, r.empresaId, disponivel, confirmado);
      await prisma.rotinaCompetencia.update({ where: { id: r.id }, data: { evidenciaAtualizadaEm: disponivel } });
      await prisma.arquivo.updateMany({ where: { rotinaCompetenciaId: r.id, origem: 'ESCRITORIO' }, data: { criadoEm: disponivel } });
    }
    // Documentos: solicitados na abertura, enviados alguns dias depois, aceitos no dia seguinte
    const sols = await prisma.solicitacaoDocumento.findMany({ where: { rotinaCompetenciaId: r.id } });
    let ultimoEnvio: Date | null = null;
    for (const s of sols) {
      const envio = s.primeiroEnvioEm ? new Date(abertura.getTime() + (1 + rnd() * 9) * 24 * 3600e3) : null;
      const analise = s.analisadoEm ? new Date((envio ?? abertura).getTime() + (4 + rnd() * 30) * 3600e3) : null;
      await prisma.solicitacaoDocumento.update({ where: { id: s.id }, data: { criadoEm: abertura, primeiroEnvioEm: envio, ultimoEnvioEm: envio, analisadoEm: analise } });
      if (envio) {
        await prisma.arquivo.updateMany({ where: { solicitacaoId: s.id }, data: { criadoEm: envio } });
        if (s.obrigatorio && (!ultimoEnvio || envio > ultimoEnvio)) ultimoEnvio = envio;
      }
    }
    if (r.docsRecebidosEm || r.docsAceitosEm) {
      await prisma.rotinaCompetencia.update({
        where: { id: r.id },
        data: { docsRecebidosEm: r.docsRecebidosEm ? ultimoEnvio : null, docsAceitosEm: r.docsAceitosEm && ultimoEnvio ? new Date(ultimoEnvio.getTime() + 20 * 3600e3) : r.docsAceitosEm ? abertura : null },
      });
      await prisma.historicoStatus.updateMany({ where: { rotinaCompetenciaId: r.id, para: 'DOCUMENTOS_EM_ANALISE' }, data: { criadoEm: ultimoEnvio ?? abertura } });
    }
    await prisma.historicoStatus.updateMany({ where: { rotinaCompetenciaId: r.id, para: 'AGUARDANDO_CLIENTE', de: null }, data: { criadoEm: abertura } });
    if (confirmado) await prisma.confirmacaoRecebimento.updateMany({ where: { entrega: { rotinaCompetenciaId: r.id } }, data: { criadoEm: confirmado } });
  }
  await prisma.competencia.update({ where: { id: competenciaId }, data: { abertaEm: new Date(Date.UTC(rotinas[0]?.competencia.ano ?? 2026, rotinas[0]?.competencia.mes ?? 1, 1, 11)) } });
}

/**
 * Rastreio da entrega (Bloco 2.4) coerente com as datas: notificado na disponibilização;
 * visualizado e baixado antes da confirmação; parte das não confirmadas já foi visualizada.
 */
async function retroagirRastreio(rotinaId: string, empresaId: string, disponivel: Date, confirmado: Date | null) {
  const entregas = await prisma.entrega.findMany({ where: { rotinaCompetenciaId: rotinaId, disponibilizadaEm: { not: null } } });
  const cliente = await prisma.vinculoUsuarioEmpresa.findFirst({ where: { empresaId, status: 'APROVADO' }, select: { usuarioId: true } });
  for (const e of entregas) {
    const notificada = empresasComCliente.has(empresaId) ? disponivel : null;
    let vis: Date | null = null;
    let baixou: Date | null = null;
    if (cliente && confirmado) {
      vis = new Date(disponivel.getTime() + (confirmado.getTime() - disponivel.getTime()) * 0.3);
      baixou = new Date(disponivel.getTime() + (confirmado.getTime() - disponivel.getTime()) * 0.6);
    } else if (cliente && rnd() < 0.5) {
      vis = new Date(Math.min(Date.now() - 600e3, disponivel.getTime() + (1 + rnd() * 20) * 3600e3));
      if (rnd() < 0.5) baixou = new Date(Math.min(Date.now() - 300e3, vis.getTime() + 300e3));
    }
    await prisma.entrega.update({
      where: { id: e.id },
      data: {
        notificadaEm: notificada,
        visualizadaEm: vis,
        visualizadaPorId: vis ? cliente!.usuarioId : null,
        baixadaEm: baixou,
        baixadaPorId: baixou ? cliente!.usuarioId : null,
        downloads: baixou ? 1 + Math.floor(rnd() * 2) : 0,
      },
    });
  }
}

/** Competência corrente: espalha os eventos pelos últimos dias (sem datas no futuro). */
async function retroagirAtual(competenciaId: string) {
  const agora = Date.now();
  const abertura = new Date(agora - 8 * 24 * 3600e3);
  const sols = await prisma.solicitacaoDocumento.findMany({ where: { rotinaCompetencia: { competenciaId } } });
  for (const s of sols) {
    const envio = s.primeiroEnvioEm ? new Date(abertura.getTime() + (1 + rnd() * 5) * 24 * 3600e3) : null;
    const analise = s.analisadoEm && envio ? new Date(envio.getTime() + (3 + rnd() * 20) * 3600e3) : s.analisadoEm;
    await prisma.solicitacaoDocumento.update({ where: { id: s.id }, data: { criadoEm: abertura, primeiroEnvioEm: envio, ultimoEnvioEm: envio, analisadoEm: analise } });
    if (envio) await prisma.arquivo.updateMany({ where: { solicitacaoId: s.id }, data: { criadoEm: envio } });
  }
  const rotinas = await prisma.rotinaCompetencia.findMany({ where: { competenciaId } });
  for (const r of rotinas) {
    const aceitos = r.docsAceitosEm ? new Date(abertura.getTime() + (5 + rnd()) * 24 * 3600e3) : null;
    const andamento = r.emAndamentoEm ? new Date((aceitos ?? abertura).getTime() + 6 * 3600e3) : null;
    const disponivel = r.disponibilizadoEm && andamento ? new Date(Math.min(agora - 3600e3, andamento.getTime() + (0.5 + rnd() * 1.5) * 24 * 3600e3)) : r.disponibilizadoEm;
    const confirmado = r.confirmadoEm && disponivel ? new Date(Math.min(agora - 600e3, disponivel.getTime() + (2 + rnd() * 20) * 3600e3)) : r.confirmadoEm;
    await prisma.rotinaCompetencia.update({
      where: { id: r.id },
      data: { docsRecebidosEm: r.docsRecebidosEm ? aceitos ?? r.docsRecebidosEm : null, docsAceitosEm: aceitos, emAndamentoEm: andamento, disponibilizadoEm: disponivel, confirmadoEm: confirmado },
    });
    await prisma.historicoStatus.updateMany({ where: { rotinaCompetenciaId: r.id, de: null }, data: { criadoEm: abertura } });
    // Documentos recebidos: transição registrada antes do início da apuração (ordem coerente no histórico)
    const docsEm = aceitos ? new Date(aceitos.getTime() - 2 * 3600e3) : null;
    if (docsEm) await prisma.historicoStatus.updateMany({ where: { rotinaCompetenciaId: r.id, para: 'DOCUMENTOS_EM_ANALISE' }, data: { criadoEm: docsEm } });
    if (andamento) await prisma.historicoStatus.updateMany({ where: { rotinaCompetenciaId: r.id, para: 'EM_ANDAMENTO' }, data: { criadoEm: andamento } });
    if (disponivel) {
      await prisma.historicoStatus.updateMany({ where: { rotinaCompetenciaId: r.id, para: 'DISPONIVEL' }, data: { criadoEm: disponivel } });
      await prisma.entrega.updateMany({ where: { rotinaCompetenciaId: r.id, disponibilizadaEm: { not: null } }, data: { publicadoEm: disponivel, disponibilizadaEm: disponivel } });
      await prisma.rotinaCompetencia.update({ where: { id: r.id }, data: { evidenciaAtualizadaEm: disponivel } });
      await retroagirRastreio(r.id, r.empresaId, disponivel, confirmado);
    }
    if (confirmado) {
      await prisma.historicoStatus.updateMany({ where: { rotinaCompetenciaId: r.id, para: 'RECEBIMENTO_CONFIRMADO' }, data: { criadoEm: confirmado } });
      await prisma.confirmacaoRecebimento.updateMany({ where: { entrega: { rotinaCompetenciaId: r.id } }, data: { criadoEm: confirmado } });
    }
  }
  await prisma.competencia.update({ where: { id: competenciaId }, data: { abertaEm: abertura } });
}

/**
 * Bloco 5 — pagamento de guias. Guias de competências passadas: pagas (a maioria confirmada pela equipe,
 * algumas só informadas pelo cliente). Casos de demonstração (os mais recentes de cada empresa):
 * - Alfa: guia VENCIDA sem pagamento → download bloqueado e "Solicitar nova guia";
 * - Beta: comprovante anexado pela cliente → Ana confere e confirma;
 * - Gama: guia vencida com pedido de NOVA GUIA aberto (Carlos) → Bruno vê o pedido na rotina;
 * - Delta: guia vencida SUBSTITUÍDA por uma guia atualizada (pedido atendido).
 * Guias da competência corrente (vencimento futuro) ficam "pagamento não informado" (pendentes de informação).
 */
async function demonstrarPagamentos(p: { alfa: { id: string }; beta: { id: string }; gama: { id: string }; delta: { id: string }; respBeta: string; carlos: string }) {
  const dataHoje = hoje();
  const agora = Date.now();
  const vencidas = await prisma.entrega.findMany({
    where: { tipo: 'GUIA', disponibilizadaEm: { not: null }, canceladaEm: null, vencimento: { lt: dataHoje } },
    include: { rotinaCompetencia: { select: { responsavelId: true, empresa: { select: { responsavelFiscalId: true } } } } },
    orderBy: [{ vencimento: 'desc' }, { publicadoEm: 'desc' }],
  });
  const ultimaDa = (empresaId: string) => vencidas.find((e) => e.empresaId === empresaId) ?? null;
  const alfaVencida = ultimaDa(p.alfa.id);
  const betaComprovante = ultimaDa(p.beta.id);
  const gamaPedido = ultimaDa(p.gama.id);
  const deltaSubstituida = ultimaDa(p.delta.id);
  const especiais = new Set([alfaVencida, betaComprovante, gamaPedido, deltaSubstituida].filter((e) => !!e).map((e) => e!.id));
  const clienteDaEmpresa = new Map<string, string | null>();
  const clienteQuePaga = async (empresaId: string) => {
    if (!clienteDaEmpresa.has(empresaId)) {
      const v = await prisma.vinculoUsuarioEmpresa.findFirst({ where: { empresaId, status: 'APROVADO', perfil: { in: ['RESPONSAVEL', 'FINANCEIRO', 'ADMIN_GRUPO'] } }, orderBy: { perfil: 'asc' } });
      clienteDaEmpresa.set(empresaId, v?.usuarioId ?? null);
    }
    return clienteDaEmpresa.get(empresaId)!;
  };
  const momento = (base: Date, horas: number) => new Date(Math.min(agora - 3600e3, base.getTime() + horas * 3600e3));

  for (const e of vencidas) {
    if (especiais.has(e.id)) continue;
    const fiscal = e.rotinaCompetencia.responsavelId ?? e.rotinaCompetencia.empresa.responsavelFiscalId;
    const cliente = await clienteQuePaga(e.empresaId);
    const pago = somarDias(e.vencimento!, -Math.floor(rnd() * 4));
    const informado = momento(pago, 10 + rnd() * 30);
    // Sem cliente no portal: o escritório confirma pelo extrato do e-CAC
    const soInformado = !!cliente && rnd() < 0.12;
    const confirmado = soInformado ? null : momento(informado, 20 + rnd() * 40);
    await prisma.entrega.update({
      where: { id: e.id },
      data: {
        pagamentoStatus: soInformado ? 'INFORMADO' : 'CONFIRMADO',
        pagamentoData: pago,
        pagamentoInformadoEm: cliente ? informado : null,
        pagamentoInformadoPorId: cliente,
        pagamentoConfirmadoEm: confirmado,
        pagamentoConfirmadoPorId: confirmado ? fiscal : null,
      },
    });
    if (cliente) await prisma.historicoPagamento.create({ data: { entregaId: e.id, de: 'NAO_INFORMADO', para: 'INFORMADO', ator: 'CLIENTE', usuarioId: cliente, dataPagamento: pago, criadoEm: informado } });
    if (confirmado) await prisma.historicoPagamento.create({ data: { entregaId: e.id, de: cliente ? 'INFORMADO' : 'NAO_INFORMADO', para: 'CONFIRMADO', ator: 'INTERNO', usuarioId: fiscal, criadoEm: confirmado } });
  }

  // Beta: pagamento informado com comprovante (aguarda a conferência da Ana)
  if (betaComprovante) {
    const pago = somarDias(betaComprovante.vencimento!, -1);
    const informado = momento(pago, 26);
    const conteudo = pdfDemo('Comprovante de pagamento (DEMONSTRAÇÃO)', [
      'Documento fictício gerado pelo seed — não é um comprovante real.',
      `Guia: ${betaComprovante.titulo}`,
      `Pago em: ${formatarData(pago)}`,
      `Valor: R$ ${((betaComprovante.valorCentavos ?? 0) / 100).toFixed(2).replace('.', ',')}`,
    ]);
    const arquivo = await gravarArquivo(
      { nomeOriginal: 'comprovante-pagamento.pdf', extensao: 'pdf', mime: 'application/pdf', tamanho: conteudo.length, sha256: crypto.createHash('sha256').update(conteudo).digest('hex'), conteudo },
      { empresaId: betaComprovante.empresaId, competenciaId: betaComprovante.competenciaId, rotinaCompetenciaId: betaComprovante.rotinaCompetenciaId, comprovanteEntregaId: betaComprovante.id, origem: 'CLIENTE', enviadoPorId: p.respBeta },
    );
    await prisma.arquivo.update({ where: { id: arquivo.id }, data: { criadoEm: informado } });
    await prisma.entrega.update({
      where: { id: betaComprovante.id },
      data: { pagamentoStatus: 'COMPROVANTE_ANEXADO', pagamentoData: pago, pagamentoInformadoEm: informado, pagamentoInformadoPorId: p.respBeta },
    });
    await prisma.historicoPagamento.create({ data: { entregaId: betaComprovante.id, de: 'NAO_INFORMADO', para: 'COMPROVANTE_ANEXADO', ator: 'CLIENTE', usuarioId: p.respBeta, dataPagamento: pago, arquivoId: arquivo.id, criadoEm: informado } });
  }

  // Gama: guia vencida sem pagamento + pedido de nova guia aberto
  if (gamaPedido) {
    await prisma.pedidoCliente.create({
      data: {
        tipo: 'NOVA_GUIA',
        empresaId: gamaPedido.empresaId,
        rotinaCompetenciaId: gamaPedido.rotinaCompetenciaId,
        entregaId: gamaPedido.id,
        solicitadoPorId: p.carlos,
        mensagem: 'Não conseguimos pagar no vencimento. Podem emitir a guia atualizada para pagamento nesta semana?',
        chaveAberta: `NOVA_GUIA:${gamaPedido.id}`,
        criadoEm: new Date(agora - 20 * 3600e3),
      },
    });
  }

  // Delta: guia vencida substituída por uma guia atualizada (o pedido do cliente foi atendido)
  if (deltaSubstituida) {
    const fiscal = deltaSubstituida.rotinaCompetencia.responsavelId ?? deltaSubstituida.rotinaCompetencia.empresa.responsavelFiscalId;
    const disponivel = new Date(agora - 26 * 3600e3);
    const valor = Math.round((deltaSubstituida.valorCentavos ?? 100000) * 1.0233);
    const conteudo = pdfDemo(`${deltaSubstituida.titulo} — guia atualizada`, ['Guia recalculada com multa e juros (DEMONSTRAÇÃO).', `Valor: R$ ${(valor / 100).toFixed(2).replace('.', ',')}`, `Vencimento: ${formatarData(somarDias(dataHoje, 5))}`]);
    const nova = await prisma.entrega.create({
      data: {
        rotinaCompetenciaId: deltaSubstituida.rotinaCompetenciaId,
        empresaId: deltaSubstituida.empresaId,
        competenciaId: deltaSubstituida.competenciaId,
        tipo: 'GUIA',
        titulo: `${deltaSubstituida.titulo} (atualizada)`,
        valorCentavos: valor,
        vencimento: somarDias(dataHoje, 5),
        publicadoPorId: fiscal,
        publicadoEm: disponivel,
        origem: 'MANUAL',
        conferencia: 'MANUAL',
        disponibilizadaEm: disponivel,
        disponibilizadaPorId: fiscal,
        notificadaEm: disponivel,
        substituiEntregaId: deltaSubstituida.id,
      },
    });
    await gravarArquivo(
      { nomeOriginal: 'guia-atualizada.pdf', extensao: 'pdf', mime: 'application/pdf', tamanho: conteudo.length, sha256: crypto.createHash('sha256').update(conteudo).digest('hex'), conteudo },
      { empresaId: nova.empresaId, competenciaId: nova.competenciaId, rotinaCompetenciaId: nova.rotinaCompetenciaId, entregaId: nova.id, origem: 'ESCRITORIO', enviadoPorId: fiscal },
    );
    await prisma.entrega.update({ where: { id: deltaSubstituida.id }, data: { substituidaEm: disponivel, substituidaPorId: nova.id } });
    await prisma.pedidoCliente.create({
      data: {
        tipo: 'NOVA_GUIA',
        empresaId: deltaSubstituida.empresaId,
        rotinaCompetenciaId: deltaSubstituida.rotinaCompetenciaId,
        entregaId: deltaSubstituida.id,
        solicitadoPorId: p.carlos,
        status: 'ATENDIDO',
        atendidoEm: disponivel,
        atendidoPorId: fiscal,
        resposta: 'Nova guia disponibilizada.',
        criadoEm: new Date(disponivel.getTime() - 30 * 3600e3),
      },
    });
  }
  return { alfaVencida: alfaVencida?.titulo, betaComprovante: betaComprovante?.titulo, gamaPedido: gamaPedido?.titulo, deltaSubstituida: deltaSubstituida?.titulo };
}

/**
 * Bloco 6 — calendário preventivo. Força UM caso de "preferência não atendida" (DAS 10/2026 da Alfa:
 * recomendada até o dia 10 pela preferência, disponibilizada dois dias depois) e recalcula a marcação de
 * todas as rotinas a partir das datas retroagidas (o seed avança os status "agora", o que marcaria tudo).
 */
async function demonstrarPreventivo(alfaId: string) {
  const das = await prisma.rotinaCompetencia.findFirstOrThrow({
    where: { empresaId: alfaId, competencia: { ano: 2026, mes: 10 }, tipoRotina: { codigo: 'SIMPLES_DAS' } },
  });
  if (das.disponibilizadoEm && das.dataRecomendada) {
    const disp = new Date(somarDias(das.dataRecomendada, 2).getTime() + 15 * 3600e3);
    const conf = das.confirmadoEm ? new Date(disp.getTime() + 20 * 3600e3) : null;
    await prisma.rotinaCompetencia.update({ where: { id: das.id }, data: { disponibilizadoEm: disp, confirmadoEm: conf, evidenciaAtualizadaEm: disp } });
    await prisma.entrega.updateMany({ where: { rotinaCompetenciaId: das.id, disponibilizadaEm: { not: null } }, data: { publicadoEm: disp, disponibilizadaEm: disp } });
    await prisma.historicoStatus.updateMany({ where: { rotinaCompetenciaId: das.id, para: 'DISPONIVEL' }, data: { criadoEm: disp } });
    if (conf) {
      await prisma.historicoStatus.updateMany({ where: { rotinaCompetenciaId: das.id, para: 'RECEBIMENTO_CONFIRMADO' }, data: { criadoEm: conf } });
      await prisma.confirmacaoRecebimento.updateMany({ where: { entrega: { rotinaCompetenciaId: das.id } }, data: { criadoEm: conf } });
    }
    await retroagirRastreio(das.id, das.empresaId, disp, conf);
  }
  const disponibilizadas = await prisma.rotinaCompetencia.findMany({
    where: { disponibilizadoEm: { not: null }, dataRecomendada: { not: null } },
    select: { id: true, disponibilizadoEm: true, dataRecomendada: true },
  });
  let naoAtendidas = 0;
  for (const r of disponibilizadas) {
    const naoAtendeu = naoAtendeuRecomendada(r.dataRecomendada, hoje(r.disponibilizadoEm!));
    if (naoAtendeu) naoAtendidas++;
    await prisma.rotinaCompetencia.update({ where: { id: r.id }, data: { recomendadaNaoAtendidaEm: naoAtendeu ? r.disponibilizadoEm : null } });
  }
  return { naoAtendidas };
}

/** Bloco 7 — o cliente envia um documento por conta própria (sem solicitação), aguardando análise da equipe. */
async function demonstrarEnvioAvulso(alfaId: string, clienteId: string) {
  const rc = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfaId, tipoRotina: { codigo: 'SIMPLES_DAS' }, competencia: { ano: 2026, mes: 11 } } });
  const outro = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nome: NOME_OUTRO_DOCUMENTO } });
  const titulo = 'Extrato da maquininha de cartão (novembro)';
  const conteudo = pdfDemo(`${titulo} — 11/2026`, ['Empresa: Empresa Alfa Comércio Ltda', 'Enviado pelo cliente sem solicitação do escritório (demonstração).']);
  const agora = new Date();
  await prisma.$transaction(async (tx) => {
    const sol = await tx.solicitacaoDocumento.create({
      data: { rotinaCompetenciaId: rc.id, empresaId: alfaId, competenciaId: rc.competenciaId, tipoDocumentoId: outro.id, titulo, obrigatorio: false, avulsa: true, origem: 'CLIENTE', status: 'EM_ANALISE', primeiroEnvioEm: agora, ultimoEnvioEm: agora, criadoPorId: clienteId },
    });
    await gravarArquivo(
      { nomeOriginal: 'extrato-maquininha-11-2026.pdf', extensao: 'pdf', mime: 'application/pdf', tamanho: conteudo.length, sha256: crypto.createHash('sha256').update(conteudo).digest('hex'), conteudo },
      { empresaId: alfaId, competenciaId: rc.competenciaId, rotinaCompetenciaId: rc.id, solicitacaoId: sol.id, tipoDocumentoId: outro.id, origem: 'CLIENTE', enviadoPorId: clienteId },
      tx,
    );
  });
}

/**
 * Ajustes do supervisor (itens 5 e 6) — pedido de documento criado pela EQUIPE, com o prazo que ela definiu:
 * aparece em "Pedidos do escritório" (Central), em "Próximos prazos" e no calendário do cliente.
 */
async function demonstrarPedidoDaEquipe(alfaId: string, fiscalId: string) {
  const rc = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfaId, tipoRotina: { codigo: 'SIMPLES_DAS' }, competencia: { ano: 2026, mes: 11 } } });
  const tipo = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nome: 'Notas fiscais de entrada (XML)' } });
  await prisma.solicitacaoDocumento.create({
    data: {
      rotinaCompetenciaId: rc.id,
      empresaId: alfaId,
      competenciaId: rc.competenciaId,
      tipoDocumentoId: tipo.id,
      titulo: 'Notas de compra de mercadorias (novembro)',
      instrucoes: 'Envie os XML das notas de compra do mês, para conferirmos o faturamento.',
      obrigatorio: false,
      avulsa: true,
      origem: 'ESCRITORIO',
      prazo: somarDias(hoje(), 5),
      criadoPorId: fiscalId,
    },
  });
}

const padariaId = (outras: { id: string; razaoSocial: string }[]) => outras.find((e) => e.razaoSocial.startsWith('Padaria'))!.id;

/**
 * Simula a planilha do gestor atual para 10/2026 e 11/2026:
 * - rotinas entregues: "concluído" (algumas de 11/2026 ainda "pendente" → evidência sem conclusão);
 * - rotinas sem documento: a maioria "pendente"; algumas "concluído" → concluído sem evidência
 *   (Atenção em 11/2026; Crítica em 10/2026, com a data de entrega vencida);
 * - linhas sem correspondência → área de conferência.
 */
async function demonstrarDemandas(alfa: { id: string; cnpj: string }, padariaId: string) {
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { competencia: { ano: 2026, mes: { in: [10, 11] } } },
    include: { empresa: true, tipoRotina: true, rotinaEmpresa: true, competencia: true, entregas: { where: { canceladaEm: null, disponibilizadaEm: { not: null } } } },
    orderBy: [{ competencia: { mes: 'asc' } }, { empresa: { razaoSocial: 'asc' } }],
  });
  const linhas: LinhaDemandaBruta[] = [];
  const contagem = { pendente11: 0, concluido11: 0, concluido10: 0 };
  for (const r of rotinas) {
    const entregue = r.entregas.length > 0;
    let status = 'pendente';
    if (entregue) {
      status = r.competencia.mes === 11 && contagem.pendente11++ < 3 ? 'pendente' : 'concluído';
    } else if (r.competencia.mes === 11 && r.evidencia !== 'IDENTIFICADA' && r.empresaId !== alfa.id && r.status !== 'PROGRAMADO' && contagem.concluido11++ < 3) {
      status = 'concluído';
    } else if (r.competencia.mes === 10 && contagem.concluido10++ < 2) {
      status = 'concluído';
    }
    linhas.push({
      cnpj: formatarCnpj(r.empresa.cnpj),
      competencia: `2026-${String(r.competencia.mes).padStart(2, '0')}`,
      rotina: r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.codigo,
      statusGestor: status,
      dataConclusao: status === 'concluído' ? `10/${String(r.competencia.mes + 1).padStart(2, '0')}/2026` : '',
      idExterno: `GA-${r.competencia.mes}-${r.id.slice(-6).toUpperCase()}`,
    });
  }
  const padaria = await prisma.empresa.findUniqueOrThrow({ where: { id: padariaId } });
  const desconhecido = '98765432' + '0001';
  linhas.push(
    { cnpj: formatarCnpj(desconhecido + calcularDigitosCnpj(desconhecido)), competencia: '2026-11', rotina: 'DAS', statusGestor: 'concluído', idExterno: 'GA-SEM-CADASTRO' },
    { cnpj: formatarCnpj(padaria.cnpj), competencia: '2026-11', rotina: 'ICMS', statusGestor: 'pendente', idExterno: 'GA-ICMS-PADARIA' },
    { cnpj: formatarCnpj(alfa.cnpj), competencia: '2026-12', rotina: 'DAS', statusGestor: 'pendente', idExterno: 'GA-ALFA-12' },
  );
  const r = await importarDemandasDeFonte(undefined, { nome: 'planilha:gestor-atual-demonstracao.xlsx', ler: async () => linhas });
  const geral = await sincronizarDivergencias();
  console.log('Demandas do gestor atual:', r.resultado, '| divergências (importação):', r.divergencias, '| reavaliação geral:', geral);
}

/**
 * Lote de demonstração enviado pelo Bruno (carteira dele), com um caso de cada resultado:
 * DAS conferido pelo conteúdo e recibo escaneado (só pelo nome) na mesma rotina, DAS de outro
 * período (incompatível), cópia do DAS ("Já importado"), documento sem padrão, inválido e de sistema.
 * 8.8: as guias identificadas ficam "Aguardando conferência" (tela Conferir guias), invisíveis ao cliente.
 * DAS SINTÉTICOS — sem valor fiscal.
 */
async function demonstrarLote(brunoId: string) {
  const alvos = await prisma.rotinaCompetencia.findMany({
    where: { competencia: { ano: 2026, mes: 11 }, tipoRotina: { codigo: 'SIMPLES_DAS' }, evidencia: 'NAO_LOCALIZADA', responsavelId: brunoId },
    include: { empresa: true, competencia: true },
    orderBy: { empresa: { razaoSocial: 'asc' } },
    take: 3,
  });
  if (alvos.length < 3) return console.warn('Lote de demonstração: rotinas insuficientes na carteira do Bruno.');
  const [a, b, c] = alvos;
  const das = (r: (typeof alvos)[number], mes = 11) =>
    pdfDasSintetico({ cnpj: r.empresa.cnpj, razaoSocial: r.empresa.razaoSocial, ano: 2026, mes, vencimento: r.vencimentoFiscal ?? new Date(Date.UTC(2026, 11, 20)), valorCentavos: Math.round((300 + rnd() * 3000) * 100), numeroDocumento: `07.20.26${String(330 + mes)}.${String(Math.floor(rnd() * 9_000_000) + 1_000_000)}-${Math.floor(rnd() * 10)}` });
  const dasA = das(a);
  const pasta = (r: (typeof alvos)[number]) => `Fiscal/Simples Nacional/2026/11/${r.empresa.cnpj}`;
  const arquivos: ArquivoDoLote[] = [
    { caminho: `${pasta(a)}/SN_DAS_${a.empresa.cnpj}_2026-11.pdf`, conteudo: dasA },
    { caminho: `${pasta(a)}/SN_RECIBO_${a.empresa.cnpj}_2026-11.pdf`, conteudo: pdfSemTexto() },
    { caminho: `${pasta(b)}/SN_DAS_${b.empresa.cnpj}_2026-11.pdf`, conteudo: das(b, 10) },
    { caminho: `Fiscal/Copias/SN_DAS_${a.empresa.cnpj}_2026-11 (1).pdf`, conteudo: dasA },
    { caminho: `Fiscal/Digitalizados/guia do ${c.empresa.nomeFantasia ?? 'cliente'}.pdf`, conteudo: das(c) },
    { caminho: 'Fiscal/Simples Nacional/Thumbs.db', conteudo: Buffer.from('cache') },
    { caminho: 'Fiscal/Simples Nacional/atalho.lnk', conteudo: Buffer.from('L   ') },
  ];
  const r = await importarDeFonteDocumentos(brunoId, {
    nome: 'Fiscal (demonstração)',
    origem: 'WEB',
    async *listar() {
      for (const x of arquivos) yield x;
    },
  });
  console.log('Lote de documentos:', { total: r.lote.totalArquivos, identificados: r.lote.identificados, jaImportados: r.lote.jaImportados, semEmpresa: r.lote.semEmpresa, conferencia: r.lote.conferencia, duplicados: r.lote.duplicados, invalidos: r.lote.invalidos, ignorados: r.lote.ignorados });
}

async function main() {
  if (env.producao && !process.argv.includes('--forcar')) {
    console.error('Seed bloqueado em produção (NODE_ENV=production). Use --forcar somente em homologação.');
    process.exit(1);
  }
  console.log('Limpando banco...');
  await limpar();
  await garantirCatalogoPadrao();
  await garantirTiposDocumentoPadrao();
  await garantirTiposEntregaIniciais();
  hashSenha = await gerarHashSenha(SENHA_DEMO);

  // ─── Equipe GCF ───
  const admin = await usuario('admin@gcf.local', 'Administrador GCF', 'INTERNO', 'ADMIN', '98999990000');
  const gestor = await usuario('gestor@gcf.local', 'Gabriela Gestora', 'INTERNO', 'GESTOR', '98999990001');
  // D602 — Supervisor do fiscal: trabalha em todas as carteiras, sem ser responsável por nenhuma
  const supervisor = await usuario('supervisor@gcf.local', 'Sílvia Supervisora', 'INTERNO', 'SUPERVISOR', '98999990004');
  const ana = await usuario('fiscal1@gcf.local', 'Ana Fiscal', 'INTERNO', 'FISCAL', '98999990002');
  const bruno = await usuario('fiscal2@gcf.local', 'Bruno Fiscal', 'INTERNO', 'FISCAL', '98999990003');
  const fiscais = [ana, bruno];

  // ─── Grupo empresarial do documento ───
  const grupo = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Exemplo Participações', numero: 12 } });
  const alfa = await empresa({ numero: '474', razaoSocial: 'Empresa Alfa Comércio Ltda', nomeFantasia: 'Alfa', cnpj: cnpj('12345678'), regime: 'SIMPLES_NACIONAL', grupoId: grupo.id, responsavelFiscalId: ana.id });
  const beta = await empresa({ numero: '514', razaoSocial: 'Empresa Beta Serviços Ltda', nomeFantasia: 'Beta', cnpj: cnpj('23456789'), regime: 'SIMPLES_NACIONAL', grupoId: grupo.id, responsavelFiscalId: ana.id });
  const gama = await empresa({ numero: '521', razaoSocial: 'Empresa Gama Indústria Ltda', nomeFantasia: 'Gama', cnpj: cnpj('34567890'), regime: 'LUCRO_PRESUMIDO', grupoId: grupo.id, responsavelFiscalId: bruno.id, municipio: 'São José de Ribamar' });
  const delta = await empresa({ numero: '533', razaoSocial: 'Empresa Delta Distribuidora Ltda', nomeFantasia: 'Delta', cnpj: cnpj('45678901'), regime: 'SIMPLES_NACIONAL', grupoId: grupo.id, responsavelFiscalId: bruno.id });

  // Bloco 1 — responsável do grupo: Ana. Gama e Delta seguem com o Bruno como EXCEÇÃO autorizada
  // pelo Administrador (o grupo aparece como "dividido" no painel do administrador).
  await prisma.grupoEmpresarial.update({ where: { id: grupo.id }, data: { responsavelFiscalId: ana.id } });
  await prisma.historicoResponsabilidade.create({ data: { alvo: 'GRUPO', grupoId: grupo.id, novoId: ana.id, alteradoPorId: admin.id, origem: 'GRUPO' } });
  const motivoExcecao = 'Bruno acompanha as operações de indústria e distribuição do grupo desde a implantação.';
  for (const e of [gama, delta]) {
    await prisma.empresa.update({
      where: { id: e.id },
      data: { responsavelExcecao: true, responsavelExcecaoMotivo: motivoExcecao, responsavelExcecaoPorId: admin.id, responsavelExcecaoEm: new Date() },
    });
    await prisma.historicoResponsabilidade.create({
      data: { alvo: 'EMPRESA', empresaId: e.id, grupoId: grupo.id, anteriorId: ana.id, novoId: bruno.id, alteradoPorId: admin.id, origem: 'FICHA', motivo: motivoExcecao, divisaoAutorizada: true },
    });
  }

  // ─── Outras ~20 empresas da carteira ───
  const nomes = [
    ['Padaria Pão da Ilha Ltda', 'Pão da Ilha', 'SIMPLES_NACIONAL'],
    ['Auto Peças Ribamar Ltda', 'Ribamar Peças', 'SIMPLES_NACIONAL'],
    ['Clínica Bem Viver Ltda', 'Bem Viver', 'LUCRO_PRESUMIDO'],
    ['Construtora Lençóis Ltda', 'Lençóis Construções', 'LUCRO_REAL'],
    ['Farmácia São Francisco Ltda', 'Farmácia SF', 'SIMPLES_NACIONAL'],
    ['Maria José Costura MEI', null, 'MEI'],
    ['Restaurante Sabor do Reviver Ltda', 'Sabor do Reviver', 'SIMPLES_NACIONAL'],
    ['Transportes Itaqui Ltda', 'Itaqui Log', 'LUCRO_PRESUMIDO'],
    ['Escola Pequeno Príncipe Ltda', 'Pequeno Príncipe', 'SIMPLES_NACIONAL'],
    ['Tech Maranhão Sistemas Ltda', 'TechMA', 'SIMPLES_NACIONAL'],
    ['João Pedro Eletricista MEI', null, 'MEI'],
    ['Atacadão do Norte Ltda', 'Atacadão Norte', 'LUCRO_REAL'],
    ['Ótica Visão Clara Ltda', 'Visão Clara', 'SIMPLES_NACIONAL'],
    ['Pousada Barreirinhas Ltda', 'Pousada Lençóis', 'SIMPLES_NACIONAL'],
    ['Laboratório Análise Certa Ltda', 'Análise Certa', 'LUCRO_PRESUMIDO'],
    ['Pet Shop Amigo Fiel Ltda', 'Amigo Fiel', 'SIMPLES_NACIONAL'],
    ['Distribuidora de Bebidas Calhau Ltda', 'Calhau Bebidas', 'SIMPLES_NACIONAL'],
    ['Consultoria Fiscal Parceira Ltda', 'Parceira', 'LUCRO_PRESUMIDO'],
    ['Academia Corpo em Forma Ltda', 'Corpo em Forma', 'SIMPLES_NACIONAL'],
    ['Gráfica Ilha Bela Ltda', 'Ilha Bela', 'SIMPLES_NACIONAL'],
  ] as const;
  const municipios = ['São Luís', 'São Luís', 'São Luís', 'Imperatriz', 'São José de Ribamar', 'Paço do Lumiar', 'Caxias', 'Timon', 'Bacabal', 'Balsas', 'Açailândia', 'Santa Inês'];
  const outras = [];
  for (let i = 0; i < nomes.length; i++) {
    const [razaoSocial, nomeFantasia, regime] = nomes[i];
    outras.push(
      await empresa({
        // Números sintéticos em sequência; os dois MEI ficam sem número (a lista mostra "—")
        numero: regime === 'MEI' ? null : String(601 + i * 7),
        razaoSocial,
        nomeFantasia: nomeFantasia ?? undefined,
        cnpj: cnpj(String(56000000 + i * 1379).padStart(8, '0')),
        regime: regime as Regime,
        municipio: escolher(municipios),
        responsavelFiscalId: fiscais[i % 2].id,
      }),
    );
  }
  // Segundo grupo (sintético) para a lista de Empresas mostrar o agrupamento: Clínica Bem Viver e Laboratório
  // Análise Certa, as duas da Ana (o grupo segue o mesmo responsável, sem exceção)
  const grupoSaude = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Saúde Integrada', numero: 54, responsavelFiscalId: ana.id } });
  await prisma.empresa.updateMany({ where: { id: { in: [outras[2].id, outras[14].id] } }, data: { grupoId: grupoSaude.id } });
  await prisma.historicoResponsabilidade.create({ data: { alvo: 'GRUPO', grupoId: grupoSaude.id, novoId: ana.id, alteradoPorId: admin.id, origem: 'GRUPO' } });

  // ─── Clientes e vínculos (cada CNPJ com seu perfil) ───
  const carlos = await usuario('grupo@cliente.local', 'Carlos Almeida (Adm. do grupo)', 'EXTERNO', null, '98988880000');
  await vinculo(carlos.id, alfa, 'ADMIN_GRUPO', admin.id);
  const respAlfa = await usuario('responsavel@alfa.local', 'Renata Responsável (Alfa)', 'EXTERNO', null, '98988880001');
  await vinculo(respAlfa.id, alfa, 'RESPONSAVEL', admin.id);
  const finAlfa = await usuario('financeiro@alfa.local', 'Fábio Financeiro', 'EXTERNO', null, '98988880002');
  await vinculo(finAlfa.id, alfa, 'FINANCEIRO', admin.id);
  await vinculo(finAlfa.id, beta, 'FINANCEIRO', admin.id);
  const admAlfa = await usuario('administrativo@alfa.local', 'Amanda Administrativo', 'EXTERNO', null, '98988880003');
  await vinculo(admAlfa.id, alfa, 'ADMINISTRATIVO', admin.id);
  const respBeta = await usuario('responsavel@beta.local', 'Bianca Responsável (Beta)', 'EXTERNO', null, '98988880004');
  await vinculo(respBeta.id, beta, 'RESPONSAVEL', admin.id);
  const novo = await usuario('novo@cliente.local', 'Nelson Novo Cliente', 'EXTERNO', null, '98988880005');
  await vinculo(novo.id, gama, 'RESPONSAVEL', admin.id, 'SOLICITADO', 'SOLICITACAO');
  // 8.4 — e-mails de contato (dados sintéticos): o pedido do Nelson aparece como "e-mail confere com o cadastro";
  // o e-mail dele ainda não foi confirmado (a aprovação automática, se ligada, exige confirmação)
  await prisma.usuario.update({ where: { id: novo.id }, data: { emailConfirmadoEm: null } });
  await prisma.emailContatoEmpresa.createMany({
    data: [
      { empresaId: gama.id, email: 'novo@cliente.local', criadoPorId: admin.id },
      { empresaId: gama.id, email: 'contato@gama.local', criadoPorId: admin.id },
      { empresaId: alfa.id, email: 'responsavel@alfa.local', criadoPorId: admin.id },
      { empresaId: alfa.id, email: 'financeiro@alfa.local', criadoPorId: admin.id },
    ],
  });
  const clientesOutras: Record<string, string> = {};
  for (const [i, e] of outras.slice(0, 8).entries()) {
    const u = await usuario(`cliente${i + 1}@cliente.local`, `Cliente ${e.nomeFantasia ?? e.razaoSocial}`, 'EXTERNO');
    await vinculo(u.id, e, 'RESPONSAVEL', admin.id);
    clientesOutras[e.id] = u.id;
  }
  // Convite pendente para a Delta (código exibido no final)
  const codigoDelta = `GCF-${codigoLegivel(8)}`;
  await prisma.convite.create({
    data: { empresaId: delta.id, perfil: 'RESPONSAVEL', codigoHash: sha256(normalizarCodigo(codigoDelta)), codigoFinal: codigoDelta.slice(-4), validoAte: somarDias(new Date(), 30), criadoPorId: admin.id },
  });

  for (const v of await prisma.vinculoUsuarioEmpresa.findMany({ where: { status: 'APROVADO' }, select: { empresaId: true } })) if (v.empresaId) empresasComCliente.add(v.empresaId);
  for (const e of [alfa, beta, gama, delta]) empresasComCliente.add(e.id); // Administrador do grupo vê todas

  // ─── Rotinas aplicáveis a cada empresa ───
  const tipos = Object.fromEntries((await prisma.tipoRotina.findMany()).map((t) => [t.codigo, t]));
  const todas = [alfa, beta, gama, delta, ...outras];
  for (const e of todas) {
    if (e.regime === 'SIMPLES_NACIONAL' || e.regime === 'MEI') await criarRotina(e.id, tipos.SIMPLES_DAS.id);
    if (e.regime === 'LUCRO_PRESUMIDO' || e.regime === 'LUCRO_REAL') {
      await criarRotina(e.id, tipos.ICMS.id);
      await criarRotina(e.id, tipos.ISS.id);
    }
  }
  await criarRotina(alfa.id, tipos.PARCELAMENTO.id, { descricao: 'PGFN' });
  await criarRotina(alfa.id, tipos.DIFAL.id);
  await criarRotina(delta.id, tipos.DIFAL.id);
  await criarRotina(beta.id, tipos.ISS.id, { responsavelId: bruno.id });
  for (const e of outras.filter((_, i) => i % 5 === 0)) await criarRotina(e.id, tipos.PARCELAMENTO.id, { descricao: 'Receita Federal' });
  // Exemplo do documento: o DAS da Alfa exige extratos bancários E relatório de operações interestaduais
  const dasAlfa = await prisma.rotinaEmpresa.findFirstOrThrow({ where: { empresaId: alfa.id, tipoRotinaId: tipos.SIMPLES_DAS.id } });
  const relatorio = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nome: 'Relatório de operações interestaduais' } });
  await prisma.documentoExigido.create({ data: { rotinaEmpresaId: dasAlfa.id, tipoDocumentoId: relatorio.id, obrigatorio: true, instrucoes: 'Compras e vendas com outros estados no mês, com CFOP.' } });

  // ─── Bloco 6: feriados nacionais (com os móveis) e preferências de recebimento, ANTES de abrir as competências ───
  await garantirFeriadosNacionais([2026, 2027], { forcar: true });
  await prisma.empresa.update({
    where: { id: alfa.id },
    data: { preferenciaEntregaTipo: 'ATE_DIA', preferenciaEntregaValor: 10, preferenciaEntregaObservacao: 'O financeiro programa os pagamentos no dia 10; enviar as guias até essa data.', preferenciaAtualizadaEm: new Date() },
  });
  await prisma.empresa.update({
    where: { id: beta.id },
    data: { preferenciaEntregaTipo: 'DIAS_ANTES', preferenciaEntregaValor: 7, preferenciaEntregaObservacao: 'Prefere receber com uma semana de antecedência.', preferenciaAtualizadaEm: new Date() },
  });
  await prisma.empresa.update({ where: { id: padariaId(outras) }, data: { preferenciaEntregaTipo: 'PRIMEIRO_DIA_UTIL', preferenciaAtualizadaEm: new Date() } });

  // ─── Competências: 09/2026 e 10/2026 (passadas) e 11/2026 (atual) ───
  const clienteDe = (empresaId: string) =>
    ({ [alfa.id]: respAlfa.id, [beta.id]: respBeta.id, [gama.id]: carlos.id, [delta.id]: carlos.id })[empresaId] ?? clientesOutras[empresaId] ?? null;
  const fiscalDe = (r: { responsavelId: string | null }) => r.responsavelId ?? ana.id;

  for (const [ano, mes] of [[2026, 9], [2026, 10], [2026, 11]] as const) {
    console.log(`Abrindo competência ${String(mes).padStart(2, '0')}/${ano}...`);
    const { competencia } = await abrirCompetencia(null, { ano, mes }, admin.id);
    const rotinas = await prisma.rotinaCompetencia.findMany({ where: { competenciaId: competencia.id } });
    for (const r of rotinas) {
      if (mes === 11 && r.empresaId === alfa.id) continue; // a Alfa de 11/2026 é montada abaixo (exemplo do documento)
      const cliente = clienteDe(r.empresaId);
      const sorte = rnd();
      let alvo: StatusRotina;
      if (mes === 9) alvo = cliente ? 'RECEBIMENTO_CONFIRMADO' : 'DISPONIVEL';
      else if (mes === 10)
        alvo = sorte < 0.68 && cliente ? 'RECEBIMENTO_CONFIRMADO' : sorte < 0.8 ? 'DISPONIVEL' : sorte < 0.9 ? 'EM_ANDAMENTO' : 'AGUARDANDO_CLIENTE';
      else
        alvo =
          sorte < 0.3 ? 'AGUARDANDO_CLIENTE' : sorte < 0.45 ? 'DOCUMENTOS_EM_ANALISE' : sorte < 0.7 ? 'EM_ANDAMENTO' : sorte < 0.9 || !cliente ? 'DISPONIVEL' : 'RECEBIMENTO_CONFIRMADO';
      await avancarAte(r.id, alvo, fiscalDe(r), cliente);
      // Algumas rotinas aguardando o cliente já têm envio parcial
      const atual = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: r.id }, include: { solicitacoes: { where: { obrigatorio: true } } } });
      if (mes === 11 && cliente && atual.status === 'AGUARDANDO_CLIENTE' && atual.solicitacoes.length > 1 && rnd() < 0.5) await enviarDocumento(atual.solicitacoes[0].id, cliente);
    }
    if (mes !== 11) await retroagirDatas(competencia.id);
  }

  // Exemplo do documento (Alfa, 11/2026): enviou o extrato, o relatório interestadual continua pendente.
  const dasAlfa11 = await prisma.rotinaCompetencia.findFirstOrThrow({
    where: { empresaId: alfa.id, competencia: { ano: 2026, mes: 11 }, tipoRotina: { codigo: 'SIMPLES_DAS' } },
    include: { solicitacoes: true },
  });
  await enviarDocumento(dasAlfa11.solicitacoes.find((s) => s.titulo === 'Extratos bancários')!.id, admAlfa.id);
  await prisma.rotinaCompetencia.update({ where: { id: dasAlfa11.id }, data: { observacoesCliente: 'Recebemos os extratos. Falta o relatório de operações interestaduais.', observacoesInternas: 'Cliente costuma atrasar o relatório; ligar se não chegar até o dia 07.' } });
  const parcelamentoAlfa = await prisma.rotinaCompetencia.findFirstOrThrow({
    where: { empresaId: alfa.id, competencia: { ano: 2026, mes: 11 }, tipoRotina: { codigo: 'PARCELAMENTO' } },
  });
  // Parcelamento da Alfa: guia disponível aguardando confirmação (demonstra o botão "Confirmar recebimento").
  if (parcelamentoAlfa.status === 'PROGRAMADO') await mover(parcelamentoAlfa.id, 'EM_ANDAMENTO', 'INTERNO', ana.id);
  if (parcelamentoAlfa.status !== 'DISPONIVEL') await publicar(parcelamentoAlfa.id, ana.id);
  // Bloco 2.3 — documentos "prontos para envio" (identificados, ainda não visíveis ao cliente)
  // (uma delas ainda "Programada": ao disponibilizar, o sistema avança Programado → Em andamento → Disponível)
  const emApuracao = await prisma.rotinaCompetencia.findMany({
    where: { competenciaId: dasAlfa11.competenciaId, status: 'EM_ANDAMENTO', NOT: { id: parcelamentoAlfa.id } },
    orderBy: { empresa: { razaoSocial: 'asc' } },
    take: 4,
  });
  const programada = await prisma.rotinaCompetencia.findFirst({ where: { competenciaId: dasAlfa11.competenciaId, status: 'PROGRAMADO' }, orderBy: { empresa: { razaoSocial: 'asc' } } });
  for (const r of [...emApuracao, ...(programada ? [programada] : [])]) await publicar(r.id, fiscalDe(r), { pronta: true });

  await retroagirAtual(dasAlfa11.competenciaId);

  // ─── Bloco 6: "preferência não atendida" coerente com as datas retroagidas ───
  console.log('Calendário preventivo (demonstração):', await demonstrarPreventivo(alfa.id));
  // As competências passadas foram abertas "hoje": o recálculo da data recomendada reavaliou divergências
  // de atraso que o próprio seed resolveu em seguida. Descarta esse ruído; a sincronização do Bloco 3 (abaixo)
  // abre as divergências e os avisos reais do cenário de demonstração.
  await prisma.divergencia.deleteMany();
  await prisma.notificacao.deleteMany({ where: { tipo: 'DIVERGENCIA_CRITICA' } });
  await prisma.alertaEnviado.deleteMany({ where: { chave: { startsWith: 'divergencia-critica:' } } });

  // ─── Bloco 5: pagamento de guias (antes da sincronização de divergências) ───
  const pagamentosDemo = await demonstrarPagamentos({ alfa, beta, gama, delta, respBeta: respBeta.id, carlos: carlos.id });
  console.log('Pagamentos (demonstração):', pagamentosDemo);

  // ─── Bloco 3: situação informada pelo GESTOR ATUAL (importação de demandas) e divergências ───
  await demonstrarDemandas(alfa, padariaId(outras));

  // ─── Bloco 4: lote de documentos (padrões de nome + identificação + conferência) ───
  await garantirPadroesIniciais();
  await demonstrarLote(bruno.id);

  // ─── Bloco 7: envio avulso do cliente (painel do cliente e visão geral da equipe) ───
  await demonstrarEnvioAvulso(alfa.id, respAlfa.id);
  await demonstrarPedidoDaEquipe(alfa.id, ana.id);

  // ─── 8.11: empresas sem movimento (dados sintéticos, como se viessem do sem_movimento.csv) ───
  // uma em alerta (3 competências seguidas) e outra com 2 (abaixo do alerta); o aviso sai na próxima avaliação
  const [semMov3, semMov2] = [outras[outras.length - 1], outras[outras.length - 2]];
  for (const c of ['2026-09', '2026-10', '2026-11']) await prisma.competenciaMovimentoImportada.create({ data: { competencia: c, importadaPorId: admin.id, arquivo: 'sem_movimento.csv' } });
  await prisma.movimentoCompetencia.createMany({
    data: [
      ...['2026-09', '2026-10', '2026-11'].map((c) => ({ empresaId: semMov3.id, competencia: c, semMovimento: true, origem: 'IMPORTACAO', alteradoPorId: admin.id })),
      ...['2026-10', '2026-11'].map((c) => ({ empresaId: semMov2.id, competencia: c, semMovimento: true, origem: 'IMPORTACAO', alteradoPorId: admin.id })),
    ],
  });
  console.log(`Sem movimento (demonstração): ${semMov3.razaoSocial} em alerta (3 meses); ${semMov2.razaoSocial} com 2 meses.`);

  // D263 — Construtora Lençóis (cliente4@cliente.local) NÃO recebe pedidos de documentos pelo portal (o escritório
  // recebe por outro canal). Desligada no FIM do seed (o sorteio do resto da demonstração fica igual) e aplicada às
  // rotinas em aberto, como a tela faz com "Aplicar também nelas": os pedidos automáticos pendentes viram
  // "recebido fora do portal" e o cliente sai de "Enviar documentos".
  const semPedidosPeloPortal = outras[3];
  await prisma.empresa.update({ where: { id: semPedidosPeloPortal.id }, data: { pedirDocumentosPortal: false } });
  const abertasSemPortal = await prisma.rotinaCompetencia.findMany({ where: { empresaId: semPedidosPeloPortal.id, status: { notIn: ['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'] } }, select: { id: true } });
  for (const r of abertasSemPortal) {
    await prisma.$transaction(async (tx) => {
      const n = await tx.solicitacaoDocumento.updateMany({
        where: { rotinaCompetenciaId: r.id, documentoExigidoId: { not: null }, status: { in: ['PENDENTE', 'COMPLEMENTO_SOLICITADO'] } },
        data: { status: 'ACEITO', recebidoForaPortal: true, analisadoPorId: null, analisadoEm: new Date(), motivoRecusa: null },
      });
      if (n.count) await reavaliarRotina(tx, r.id, admin.id);
    });
  }
  console.log(`Pedir documentos pelo portal (demonstração): desligado na ${semPedidosPeloPortal.razaoSocial}.`);

  // D500 — linha do tempo da apuração: as rotinas em andamento já com algumas etapas marcadas pelo responsável (0 a 4)
  const comEtapas = await prisma.rotinaCompetencia.findMany({
    where: { status: 'EM_ANDAMENTO' },
    select: { id: true, responsavelId: true, empresa: { select: { responsavelFiscalId: true } } },
    orderBy: [{ empresa: { razaoSocial: 'asc' } }, { tipoRotina: { ordem: 'asc' } }, { competencia: { ano: 'asc' } }, { competencia: { mes: 'asc' } }],
  });
  for (const [i, r] of comEtapas.entries()) {
    const feitas = [2, 3, 1, 4, 0][i % 5];
    const concluidaPorId = r.responsavelId ?? r.empresa.responsavelFiscalId;
    await prisma.etapaApuracao.createMany({ data: ETAPAS_APURACAO.slice(0, feitas).map((etapa, n) => ({ rotinaCompetenciaId: r.id, etapa, concluidaPorId, concluidaEm: new Date(somarDias(hoje(), n - feitas).getTime() + (12 + n) * 3_600_000) })) });
    await prisma.rotinaCompetencia.update({ where: { id: r.id }, data: { etapasApuracao: feitas } });
  }

  await prisma.auditLog.deleteMany(); // a auditoria começa limpa no ambiente de demonstração

  const resumo = await prisma.rotinaCompetencia.groupBy({ by: ['status'], _count: { _all: true } });
  console.log('\nRotinas por status:', Object.fromEntries(resumo.map((r) => [r.status, r._count._all])));
  console.log(`\nEmpresas: ${await prisma.empresa.count()} | Usuários: ${await prisma.usuario.count()}`);
  console.log(`\nSenha de TODOS os usuários de demonstração: ${SENHA_DEMO}`);
  console.table([
    { perfil: 'Administrador do sistema', email: admin.email },
    { perfil: 'Gestor (só consulta)', email: gestor.email },
    { perfil: 'Supervisor do fiscal (todas as carteiras)', email: supervisor.email },
    { perfil: 'Fiscal (carteira: Alfa, Beta...)', email: ana.email },
    { perfil: 'Fiscal (carteira: Gama, Delta...)', email: bruno.email },
    { perfil: 'Cliente — Administrador do grupo', email: carlos.email },
    { perfil: 'Cliente — Responsável (Alfa)', email: respAlfa.email },
    { perfil: 'Cliente — Financeiro (Alfa e Beta)', email: finAlfa.email },
    { perfil: 'Cliente — Administrativo (Alfa)', email: admAlfa.email },
    { perfil: 'Cliente — Responsável (Beta)', email: respBeta.email },
    { perfil: 'Cliente — sem acesso (solicitação pendente)', email: novo.email },
  ]);
  console.log(`Código de convite para a Delta (CNPJ ${delta.cnpj}): ${codigoDelta}\n`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
