import { beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { executarAgendada, tarefas, type Tarefa } from '../src/jobs/agendador';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D608 — Configurações › Rotinas automáticas: cada rotina tem a situação Ativa ou Pausada (pedido do T.I. de 30/12/2026).
 * Só o Administrador vê e muda; cada mudança fica na auditoria; a rotina pausada não roda no horário nem pelo "Executar agora".
 */
type Linha = { nome: string; descricao: string; expressao: string; quando: string; pausada: boolean };

describe('D608 — rotinas automáticas: Ativa ou Pausada', () => {
  let admin: ClienteHttp;
  const lista = async () => (await admin.get('/api/interno/tarefas')).body as Linha[];
  const pausada = async (nome: string) => (await lista()).find((t) => t.nome === nome)!.pausada;
  const mudar = (quem: ClienteHttp, nome: string, valor: unknown) => quem.put(`/api/interno/tarefas/${nome}/situacao`, { pausada: valor });
  const naAuditoria = (acao: string, nome: string) => prisma.auditLog.findMany({ where: { acao, entidade: 'Tarefa', entidadeId: nome }, orderBy: { criadoEm: 'asc' } });
  /** Uma rotina de mentira com o nome de uma de verdade: mostra se o relógio chamaria ou não o trabalho dela. */
  const comNome = (nome: string): Tarefa & { executar: ReturnType<typeof vi.fn> } => ({ ...tarefas.find((t) => t.nome === nome)!, executar: vi.fn(async () => ({ rodou: true })) });

  beforeAll(async () => {
    await limparBanco();
    await prisma.configuracao.deleteMany({ where: { chave: { startsWith: 'rotina.pausada:' } } });
    await criarUsuario({ email: 'admin@gcf.test', nome: 'Administrador', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestora@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    await criarUsuario({ email: 'supervisora@gcf.test', tipo: 'INTERNO', perfilInterno: 'SUPERVISOR' });
    await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa' });
    await vincular((await criarUsuario({ email: 'resp@alfa.test' })).id, alfa, 'RESPONSAVEL');
    admin = await logar('admin@gcf.test');
  });

  it('a lista traz, para cada rotina, a situação e o horário por extenso', async () => {
    const linhas = await lista();
    expect(linhas.map((t) => t.nome)).toEqual(tarefas.map((t) => t.nome));
    for (const t of linhas) {
      expect(typeof t.pausada, t.nome).toBe('boolean');
      expect(t.quando, t.nome).toMatch(/\d/);
    }
  });

  it('o Administrador pausa e ativa, e cada mudança fica na auditoria com quem fez', async () => {
    expect(await pausada('limpeza-sessoes')).toBe(false);

    const pausar = await mudar(admin, 'limpeza-sessoes', true);
    expect(pausar.status, JSON.stringify(pausar.body)).toBe(200);
    expect((pausar.body as Linha[]).find((t) => t.nome === 'limpeza-sessoes')!.pausada).toBe(true);
    expect(await pausada('limpeza-sessoes')).toBe(true);
    // As outras não mudam
    expect(await pausada('limpeza-erros')).toBe(false);

    const [registro] = await naAuditoria('tarefa.pausada', 'limpeza-sessoes');
    expect(registro.usuarioEmail).toBe('admin@gcf.test');
    expect(JSON.parse(registro.antes!)).toEqual({ pausada: false });
    expect(JSON.parse(registro.depois!)).toEqual({ pausada: true });

    expect((await mudar(admin, 'limpeza-sessoes', false)).status).toBe(200);
    expect(await pausada('limpeza-sessoes')).toBe(false);
    expect(await naAuditoria('tarefa.ativada', 'limpeza-sessoes')).toHaveLength(1);
  });

  it('gravar de novo a mesma situação não cria outra linha na auditoria', async () => {
    expect((await mudar(admin, 'limpeza-erros', true)).status).toBe(200);
    expect((await mudar(admin, 'limpeza-erros', true)).status).toBe(200);
    expect(await naAuditoria('tarefa.pausada', 'limpeza-erros')).toHaveLength(1);
    expect((await mudar(admin, 'limpeza-erros', false)).status).toBe(200);
  });

  it('rotina pausada não roda: nem no horário, nem pelo "Executar agora"', async () => {
    expect((await mudar(admin, 'limpeza-sessoes', true)).status).toBe(200);

    const noHorario = comNome('limpeza-sessoes');
    expect(await executarAgendada(noHorario)).toEqual({ pausada: true });
    expect(noHorario.executar).not.toHaveBeenCalled();

    const manual = await admin.post('/api/interno/tarefas/limpeza-sessoes/executar');
    expect(manual.status).toBe(409);
    expect(manual.body.erro).toMatch(/pausada/);
    expect(await naAuditoria('tarefa.executada_manualmente', 'limpeza-sessoes')).toHaveLength(0);

    // Ativa de novo: volta a rodar dos dois jeitos
    expect((await mudar(admin, 'limpeza-sessoes', false)).status).toBe(200);
    const depois = comNome('limpeza-sessoes');
    expect(await executarAgendada(depois)).toEqual({ rodou: true });
    expect(depois.executar).toHaveBeenCalledTimes(1);
    expect((await admin.post('/api/interno/tarefas/limpeza-sessoes/executar')).status).toBe(200);
    expect(await naAuditoria('tarefa.executada_manualmente', 'limpeza-sessoes')).toHaveLength(1);
  });

  it('rotina que não existe: 404; valor que não é sim ou não: 400', async () => {
    expect((await mudar(admin, 'nao-existe', true)).status).toBe(404);
    expect((await mudar(admin, 'limpeza-sessoes', 'sim')).status).toBe(400);
    expect(await pausada('limpeza-sessoes')).toBe(false);
  });

  it('Gestor, Supervisor, Fiscal e cliente não veem a lista, não mudam a situação e não executam', async () => {
    for (const email of ['gestora@gcf.test', 'supervisora@gcf.test', 'ana@gcf.test', 'resp@alfa.test']) {
      const quem = await logar(email);
      expect((await quem.get('/api/interno/tarefas')).status, email).toBe(403);
      expect((await mudar(quem, 'backup-diario', true)).status, email).toBe(403);
      expect((await quem.post('/api/interno/tarefas/backup-diario/executar')).status, email).toBe(403);
    }
    expect(await pausada('backup-diario')).toBe(false);
    expect(await naAuditoria('tarefa.pausada', 'backup-diario')).toHaveLength(0);
  });
});
