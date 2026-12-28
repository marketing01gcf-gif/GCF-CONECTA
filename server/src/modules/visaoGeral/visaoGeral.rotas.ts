import { Router, type Request } from 'express';
import { validar, z, zBoolQuery, zCompetencia, zId, zPaginacao } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { visaoGeral } from './visaoGeral.service';
import { reconciliacao } from './reconciliacao.service';
import { minhaCarteira } from './minhaCarteira.service';
import { vencimentos } from './vencimentos.service';
import { pendenciasDoMenu } from './pendenciasMenu.service';
import { checklistEmpresas, desfazerPasso, linhaDoTempoDaEmpresa, marcarPasso } from './checklistEmpresas.service';
import { ETAPAS_CHECKLIST, LOCAIS_APURACAO } from '../../../../shared/checklistEmpresa';
import { FAIXAS_VENCIMENTO } from '../rotinas/atraso';
import { documentosPorTributacao } from '../documentos/documentos.service';

/** Bloco 7 — visão geral da equipe (operação na carteira + gestão para Administrador/Gestor). */
export const rotasVisaoGeral = Router();

rotasVisaoGeral.get('/visao-geral', requireCap('painel.visualizar'), async (req, res) => {
  const f = validar(z.object({ competencia: zCompetencia.optional(), minhaCarteira: zBoolQuery, responsavelId: zId.optional() }), req.query);
  const caps = req.auth!.capacidades;
  // D317 — o filtro de responsável é só de quem vê o escritório todo; o Fiscal segue na própria carteira (D252)
  if (!caps.has('carteira.visualizarTudo')) f.responsavelId = undefined;
  res.json(await visaoGeral(req.auth!.usuario.id, { visualizaTudo: caps.has('carteira.visualizarTudo'), gestao: caps.has('indicadores.visualizar') }, f));
});

/**
 * "Minhas atividades — o que fazer hoje": só a carteira de quem pede (tela inicial do Fiscal; o Gestor não tem carteira, D324).
 * D602 — `todas=true` junta todas as carteiras, para quem trabalha em todas (Supervisor); do Fiscal, o pedido é ignorado.
 */
rotasVisaoGeral.get('/minha-carteira', requireCap('rotina.alterarStatus'), async (req, res) => {
  const { todas } = validar(z.object({ todas: zBoolQuery }), req.query);
  res.json(await minhaCarteira(req.auth!.usuario.id, !!todas && req.auth!.capacidades.has('carteira.visualizarTudo')));
});

/** D517 — os avisos do menu lateral da equipe. */
rotasVisaoGeral.get('/pendencias-menu', requireCap('painel.visualizar'), async (req, res) => {
  res.json(await pendenciasDoMenu(req));
});

/** D510 — checklist da apuração por empresa e mês, em Minhas atividades: a mesma carteira e o mesmo `todas` da rota acima. */
rotasVisaoGeral.get('/checklist-empresas', requireCap('apuracao.marcar'), async (req, res) => {
  const { todas, competencia, responsavelId } = validar(z.object({ competencia: zCompetencia.optional(), todas: zBoolQuery, responsavelId: zId.optional() }), req.query);
  res.json(await checklistEmpresas(req.auth!.usuario.id, !!todas && req.auth!.capacidades.has('carteira.visualizarTudo'), { competencia, responsavelId }));
});

/** D544 — a linha do tempo de uma empresa no mês, na janela dela e na página da rotina. A Gestora só consulta. */
rotasVisaoGeral.get('/checklist-empresas/:empresaId', requireCap('painel.visualizar'), async (req, res) => {
  const { empresaId, competencia } = validar(z.object({ empresaId: zId, competencia: zCompetencia }), { ...req.query, empresaId: req.params.empresaId });
  res.json(await linhaDoTempoDaEmpresa(req, empresaId, competencia));
});

const zPasso = z.object({ empresaId: zId, etapa: z.enum(ETAPAS_CHECKLIST), competencia: zCompetencia });
const daRota = (req: Request) => ({ ...req.body, empresaId: req.params.empresaId, etapa: req.params.etapa });

rotasVisaoGeral.put('/checklist-empresas/:empresaId/:etapa', requireCap('apuracao.marcar'), async (req, res) => {
  const { empresaId, etapa, competencia, ...d } = validar(
    // D540 e D541 — a justificativa: só quando falta documento do cliente ou o sistema não leu os arquivos
    zPasso.extend({ apuradoEm: z.enum(LOCAIS_APURACAO).optional(), justificativa: z.string().trim().min(5, 'Informe a justificativa (mínimo de 5 caracteres).').max(500).optional() }),
    daRota(req),
  );
  await marcarPasso(req, empresaId, etapa, competencia, d);
  res.json({ ok: true });
});

/** D544 — só o último passo feito, com motivo; o Fiscal não desfaz. */
rotasVisaoGeral.post('/checklist-empresas/:empresaId/:etapa/desfazer', requireCap('apuracao.desfazer'), async (req, res) => {
  const { empresaId, etapa, competencia, motivo } = validar(zPasso.extend({ motivo: z.string().trim().min(5, 'Informe o motivo (mínimo de 5 caracteres).').max(500) }), daRota(req));
  await desfazerPasso(req, empresaId, etapa, competencia, motivo);
  res.json({ ok: true });
});

/**
 * Aviso de vencimento (faixa "Atrasadas · Vencem hoje · Vencem nos próximos 3 dias") com a lista agrupada por empresa.
 * O Fiscal vê sempre a própria carteira (como na "Minha carteira"); Gestor e Administrador, o escritório todo
 * (Gestão do escritório) ou só a própria carteira, quando pedem.
 */
rotasVisaoGeral.get('/vencimentos', requireCap('painel.visualizar'), async (req, res) => {
  const f = validar(
    zPaginacao.extend({
      escopo: z.enum(['carteira', 'escritorio']).optional(),
      faixa: z.enum(FAIXAS_VENCIMENTO).optional(),
      responsavelId: zId.optional(),
    }),
    req.query,
  );
  const podeEscritorio = req.auth!.capacidades.has('indicadores.visualizar');
  const escopo = podeEscritorio && f.escopo !== 'carteira' ? 'escritorio' : 'carteira';
  res.json(await vencimentos(req.auth!.usuario.id, escopo, f));
});

/** Bloco 8.3 — reconciliação da competência (Gestão do escritório: sempre o escritório todo). */
rotasVisaoGeral.get('/visao-geral/reconciliacao', requireCap('indicadores.visualizar'), async (req, res) => {
  const f = validar(z.object({ competencia: zCompetencia.optional(), tipoRotinaId: zId.optional(), responsavelId: zId.optional() }), req.query);
  res.json(await reconciliacao(f));
});

/** D358 — "Documentos por tributação" (Gestão do escritório, só consulta): os mesmos números da Análise de documentos. */
rotasVisaoGeral.get('/visao-geral/documentos-por-tributacao', requireCap('indicadores.visualizar'), async (req, res) => {
  const f = validar(z.object({ competencia: zCompetencia.optional(), responsavelId: zId.optional() }), req.query);
  res.json(await documentosPorTributacao(req.auth!.usuario, true, f.competencia, f.responsavelId));
});
