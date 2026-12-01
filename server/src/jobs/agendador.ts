import cron from 'node-cron';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { hoje, somarMeses } from '../lib/datas';
import { limparSessoesExpiradas } from '../modules/auth/sessao.service';
import { obterConfig } from '../modules/config/config.service';
import { abrirCompetencia } from '../modules/rotinas/competencias.service';
import { executarAlertasDiarios } from './alertas';
import { executarRetencao } from './retencao';

type Tarefa = { nome: string; descricao: string; expressao: string; executar: () => Promise<unknown> };

/** Abre a competência do mês anterior no dia 1º (se habilitado nas configurações). */
async function aberturaAutomatica() {
  if (!(await obterConfig('competencia.aberturaAutomatica'))) return { ignorado: 'abertura automática desligada' };
  const d = hoje();
  const anterior = somarMeses(d.getUTCFullYear(), d.getUTCMonth() + 1, -1);
  const admin = await prisma.usuario.findFirst({ where: { tipo: 'INTERNO', perfilInterno: 'ADMIN', status: 'ATIVO' }, select: { id: true } });
  const { criadasIds: _ids, ...r } = await abrirCompetencia(null, anterior, admin?.id ?? null);
  return r;
}

/** Rotinas automáticas. Ligue/desligue com JOBS_ATIVOS (apenas UMA instância deve executá-las). */
export const tarefas: Tarefa[] = [
  { nome: 'alertas-diarios', descricao: 'Alertas de prazos, vencimentos e atrasos', expressao: '0 7 * * *', executar: () => executarAlertasDiarios() },
  { nome: 'abertura-competencia', descricao: 'Abertura automática da competência anterior (dia 1º)', expressao: '0 2 1 * *', executar: aberturaAutomatica },
  { nome: 'limpeza-sessoes', descricao: 'Remoção de sessões expiradas', expressao: '15 3 * * *', executar: limparSessoesExpiradas },
  { nome: 'retencao-arquivos', descricao: 'Política de retenção de arquivos', expressao: '30 3 2 * *', executar: () => executarRetencao() },
];

async function executarComLog(t: Tarefa) {
  const inicio = Date.now();
  try {
    const r = await t.executar();
    console.info(`[job:${t.nome}] concluído em ${Date.now() - inicio} ms`, r ?? '');
    return r;
  } catch (err) {
    console.error(`[job:${t.nome}] falhou`, err);
    throw err;
  }
}

export function iniciarAgendador() {
  if (!env.JOBS_ATIVOS) {
    console.info('[jobs] desativados (JOBS_ATIVOS=false)');
    return;
  }
  for (const t of tarefas) {
    cron.schedule(t.expressao, () => void executarComLog(t).catch(() => undefined), { timezone: env.TZ_APLICACAO, name: t.nome, noOverlap: true });
  }
  console.info(`[jobs] ${tarefas.length} tarefa(s) agendada(s) no fuso ${env.TZ_APLICACAO}`);
}

/** Execução manual (botão "executar agora" do administrador). */
export async function executarTarefa(nome: string) {
  const t = tarefas.find((x) => x.nome === nome);
  if (!t) throw new Error(`Tarefa ${nome} inexistente`);
  return executarComLog(t);
}
