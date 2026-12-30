import cron from 'node-cron';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { hoje, somarMeses } from '../lib/datas';
import { limparSessoesExpiradas } from '../modules/auth/sessao.service';
import { obterConfig } from '../modules/config/config.service';
import { abrirCompetencia } from '../modules/rotinas/competencias.service';
import { executarAlertasDoDia } from './alertas';
import { executarRetencao } from './retencao';
import { rotinaPausada } from './situacao';
import { erro } from '../lib/erros';
import { fazerBackup } from '../modules/sistema/backup.service';
import { limparErrosAntigos, registrarErro } from '../modules/sistema/erros.service';

/**
 * `manual` = botão "executar agora" do Administrador (o backup roda mesmo com BACKUP_AUTOMATICO desligado).
 * `quando` = o horário por extenso, para a tela; `expressao` é o que o relógio usa.
 * `pausadaPorPadrao` = a rotina nasce pausada e só roda depois que o Administrador ativar (D608).
 */
export type Tarefa = {
  nome: string;
  descricao: string;
  expressao: string;
  quando: string;
  observacao?: string;
  pausadaPorPadrao?: boolean;
  executar: (manual: boolean) => Promise<unknown>;
};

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
  {
    nome: 'alertas-diarios',
    descricao: 'Alertas de prazos, vencimentos e atrasos',
    // D610 — 9h15, só de segunda a sexta, no fuso de São Luís (TZ_APLICACAO)
    expressao: '15 9 * * 1-5',
    quando: 'De segunda a sexta, às 9h15',
    // D614 — nem em feriado cadastrado em Configurações › Feriados
    observacao: 'Não roda no sábado, no domingo nem em feriado cadastrado em Feriados. A rodada anterior já traz o que seria avisado nesses dias, e a seguinte avisa o que faltar.',
    executar: (manual) => executarAlertasDoDia(hoje(), { manual }),
  },
  { nome: 'abertura-competencia', descricao: 'Abertura automática da competência anterior (dia 1º)', expressao: '0 2 1 * *', quando: 'Dia 1º de cada mês, às 2h', executar: aberturaAutomatica },
  { nome: 'limpeza-sessoes', descricao: 'Remoção de sessões expiradas', expressao: '15 3 * * *', quando: 'Todo dia, às 3h15', executar: () => limparSessoesExpiradas() },
  {
    nome: 'retencao-arquivos',
    descricao: 'Política de retenção de arquivos',
    expressao: '30 3 2 * *',
    quando: 'Dia 2 de cada mês, às 3h30',
    // D609 — nasce pausada e, mesmo ativa, não apaga (ver retencao.ts). D616 — prazo de 6 anos confirmado pelo T.I.; a
    // cópia permanente (Dropbox) fica para depois do lançamento, e até lá a rotina continua pausada
    observacao: 'Pausada até existir a cópia permanente dos arquivos (Dropbox, depois do lançamento). O prazo de guarda é de 6 anos. Mesmo ativa, só conta os arquivos que passaram do prazo: não apaga nada.',
    pausadaPorPadrao: true,
    executar: () => executarRetencao(),
  },
  { nome: 'limpeza-erros', descricao: 'Remoção de registros de erro com mais de 90 dias', expressao: '20 3 * * *', quando: 'Todo dia, às 3h20', executar: () => limparErrosAntigos() },
  {
    nome: 'backup-diario',
    descricao: 'Backup do banco e dos arquivos (BACKUP_AUTOMATICO)',
    expressao: '30 1 * * *',
    quando: 'Todo dia, à 1h30',
    executar: async (manual) => {
      if (!env.BACKUP_AUTOMATICO && !manual) return { ignorado: 'backup automático desligado (BACKUP_AUTOMATICO=false)' };
      const r = await fazerBackup();
      return { pasta: r.pasta, bancoBytes: r.banco.bytes, arquivos: r.storage.arquivos, removidos: r.removidos.length };
    },
  },
];

async function executarComLog(t: Tarefa, manual = false) {
  const inicio = Date.now();
  try {
    const r = await t.executar(manual);
    console.info(`[job:${t.nome}] concluído em ${Date.now() - inicio} ms`, r ?? '');
    return r;
  } catch (err) {
    console.error(`[job:${t.nome}] falhou`, err);
    await registrarErro({ origem: 'ROTINA', mensagem: `Rotina "${t.descricao}" falhou: ${(err as Error)?.message ?? String(err)}`, detalhe: (err as Error)?.stack ?? null, rota: t.nome });
    throw err;
  }
}

/** D608 — a situação que o Administrador escolheu em Configurações; sem escolha, o padrão da rotina. */
export const estaPausada = (t: Pick<Tarefa, 'nome' | 'pausadaPorPadrao'>) => rotinaPausada(t.nome, !!t.pausadaPorPadrao);

/** A lista da tela Configurações › Rotinas automáticas. */
export async function listarTarefas() {
  return Promise.all(tarefas.map(async (t) => ({ nome: t.nome, descricao: t.descricao, expressao: t.expressao, quando: t.quando, observacao: t.observacao ?? null, pausada: await estaPausada(t) })));
}

/**
 * O que o relógio chama no horário. D608 — a rotina pausada não roda. Se não der para ler a situação (banco fora do ar),
 * o erro sobe e a rotina também não roda: na dúvida, o lado seguro.
 */
export async function executarAgendada(t: Tarefa) {
  const pausada = await estaPausada(t).catch((err) => {
    console.error(`[job:${t.nome}] não rodou: não foi possível ler se a rotina está pausada`, err);
    throw err;
  });
  if (pausada) {
    console.info(`[job:${t.nome}] pausada: não rodou`);
    return { pausada: true };
  }
  return executarComLog(t);
}

export function iniciarAgendador() {
  if (!env.JOBS_ATIVOS) {
    console.info('[jobs] desativados (JOBS_ATIVOS=false)');
    return;
  }
  for (const t of tarefas) {
    cron.schedule(t.expressao, () => void executarAgendada(t).catch(() => undefined), { timezone: env.TZ_APLICACAO, name: t.nome, noOverlap: true });
  }
  console.info(`[jobs] ${tarefas.length} tarefa(s) agendada(s) no fuso ${env.TZ_APLICACAO}`);
}

/** Execução manual (botão "executar agora" do administrador). D608 — a rotina pausada também não roda por aqui. */
export async function executarTarefa(nome: string) {
  const t = tarefas.find((x) => x.nome === nome);
  if (!t) throw new Error(`Tarefa ${nome} inexistente`);
  if (await estaPausada(t)) throw erro.conflito('Esta rotina está pausada. Ative-a em Configurações antes de executar.');
  return executarComLog(t, true);
}
