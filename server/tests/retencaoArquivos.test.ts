import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { executarAgendada, tarefas } from '../src/jobs/agendador';
import { BLOQUEIO_DA_RETENCAO, executarRetencao } from '../src/jobs/retencao';
import { storage } from '../src/modules/arquivos/storage.service';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D609 — retenção de arquivos (regra do T.I. de 30/12/2026): a rotina fica PAUSADA até o prazo ser definido, e nada é apagado
 * sem estar guardado em outro lugar. Como o portal ainda não tem esse outro lugar, a rotina só conta os arquivos antigos:
 * não apaga nem com a exclusão automática ligada, nem com o prazo em zero.
 */
describe('D609 — retenção de arquivos: pausada, e sem apagar nada', () => {
  let admin: ClienteHttp;
  let antigo: { id: string; chave: string };
  let recente: { id: string; chave: string };

  const retencao = () => tarefas.find((t) => t.nome === 'retencao-arquivos')!;
  const config = async (chave: string, valor: boolean | number) => expect((await admin.put(`/api/interno/configuracoes/${chave}`, { valor })).status, chave).toBe(200);
  const verificacoes = () => prisma.auditLog.findMany({ where: { acao: 'retencao.verificada' }, orderBy: { criadoEm: 'asc' } });
  const inteiro = async (a: { id: string; chave: string }) => {
    expect(await storage.existe(a.chave), 'o conteúdo continua no armazenamento').toBe(true);
    expect((await prisma.arquivo.findUniqueOrThrow({ where: { id: a.id } })).removidoEm, 'o arquivo não foi marcado como removido').toBeNull();
  };

  beforeAll(async () => {
    await limparBanco();
    await prisma.configuracao.deleteMany({ where: { chave: { startsWith: 'rotina.pausada:' } } });
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    admin = await logar('admin@gcf.test');
    const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa' });
    const competencia = await prisma.competencia.create({ data: { ano: 2026, mes: 11 } });
    const guardar = async (nome: string, criadoEm: Date) => {
      const conteudo = Buffer.concat([PDF, Buffer.from(nome)]);
      const chave = await storage.salvar(conteudo);
      const dados = { empresaId: alfa.id, competenciaId: competencia.id, origem: 'CLIENTE', nomeOriginal: nome, chaveArmazenamento: chave, mime: 'application/pdf', tamanho: conteudo.length };
      const a = await prisma.arquivo.create({ data: { ...dados, sha256: createHash('sha256').update(conteudo).digest('hex'), criadoEm } });
      return { id: a.id, chave };
    };
    const seteAnosAtras = new Date();
    seteAnosAtras.setFullYear(seteAnosAtras.getFullYear() - 7);
    antigo = await guardar('extrato-de-sete-anos.pdf', seteAnosAtras);
    recente = await guardar('extrato-deste-mes.pdf', new Date());
  });

  it('a rotina nasce pausada: não roda no horário nem pelo "Executar agora"', async () => {
    const linha = ((await admin.get('/api/interno/tarefas')).body as { nome: string; pausada: boolean; observacao: string | null }[]).find((t) => t.nome === 'retencao-arquivos')!;
    expect(linha.pausada).toBe(true);
    expect(linha.observacao).toMatch(/não apaga/);
    // D616 — o prazo (6 anos) e onde fica a cópia permanente (Dropbox, depois do lançamento)
    expect(linha.observacao).toMatch(/prazo de guarda é de 6 anos/);
    expect(linha.observacao).toMatch(/Dropbox, depois do lançamento/);

    expect(await executarAgendada(retencao())).toEqual({ pausada: true });
    const manual = await admin.post('/api/interno/tarefas/retencao-arquivos/executar');
    expect(manual.status).toBe(409);
    expect(await verificacoes()).toHaveLength(0);
  });

  it('ativada, com a exclusão automática ligada: só conta; o arquivo de sete anos continua inteiro', async () => {
    await config('retencao.exclusaoAutomatica', true);
    expect((await admin.put('/api/interno/tarefas/retencao-arquivos/situacao', { pausada: false })).status).toBe(200);

    const r = await admin.post('/api/interno/tarefas/retencao-arquivos/executar');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.resultado).toEqual({ vencidos: 1, removidos: 0, bloqueio: BLOQUEIO_DA_RETENCAO });
    await inteiro(antigo);
    await inteiro(recente);

    const [registro] = await verificacoes();
    expect(JSON.parse(registro.depois!)).toMatchObject({ anos: 6, vencidos: 1, removidos: 0, exclusaoAutomatica: true, bloqueio: BLOQUEIO_DA_RETENCAO });
    expect(await prisma.auditLog.count({ where: { acao: 'retencao.executada' } })).toBe(0);
  });

  it('prazo em zero anos, o pior caso: conta todos e continua sem apagar', async () => {
    await config('retencao.anosArquivos', 0);
    expect(await executarRetencao()).toEqual({ vencidos: 2, removidos: 0, bloqueio: BLOQUEIO_DA_RETENCAO });
    await inteiro(antigo);
    await inteiro(recente);
  });

  it('sem a exclusão automática, o resultado é só a contagem', async () => {
    await config('retencao.anosArquivos', 6);
    await config('retencao.exclusaoAutomatica', false);
    expect(await executarRetencao()).toEqual({ vencidos: 1, removidos: 0 });
    expect(await prisma.arquivo.count({ where: { removidoEm: { not: null } } })).toBe(0);
  });
});
