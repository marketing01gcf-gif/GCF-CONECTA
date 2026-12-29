import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { executarAlertasDiarios } from '../src/jobs/alertas';
import { dataDia } from '../src/lib/datas';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

const OFX = Buffer.from('OFXHEADER:100\nDATA:OFXSGML\n<OFX><BANKMSGSRSV1></BANKMSGSRSV1></OFX>');

/**
 * Exemplo da especificação: a Empresa Alfa precisa enviar extratos bancários e
 * relatório de operações interestaduais; se enviar só o extrato, o relatório
 * continua destacado como pendente.
 */
describe('Documentos: solicitação, envio, análise e efeitos na rotina', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let admin: ClienteHttp;
  let fiscal: ClienteHttp;
  let resp: ClienteHttp;
  let rotinaId: string;
  let solExtrato: string;
  let solRelatorio: string;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const f = await criarUsuario({ email: 'fiscal@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: f.id });
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta' });
    for (const [email, perfil] of [['resp@alfa.test', 'RESPONSAVEL'], ['fin@alfa.test', 'FINANCEIRO'], ['adm@alfa.test', 'ADMINISTRATIVO']] as const) {
      const u = await criarUsuario({ email });
      await vincular(u.id, alfa, perfil);
    }
    const ub = await criarUsuario({ email: 'resp@beta.test' });
    await vincular(ub.id, beta, 'RESPONSAVEL');

    admin = await logar('admin@gcf.test');
    fiscal = await logar('fiscal@gcf.test');
    resp = await logar('resp@alfa.test');

    // Rotina de DAS da Alfa com os dois documentos obrigatórios
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    const r = await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: das.id });
    const re = r.body.id as string;
    // Os documentos padrão do DAS foram copiados (extratos obrigatório, faturamento opcional)
    const exigidos = await admin.get(`/api/interno/rotinas-empresa/${re}/documentos`);
    expect(exigidos.body.map((d: { tipoDocumento: { nome: string } }) => d.tipoDocumento.nome).sort()).toEqual(['Extratos bancários', 'Relatório de faturamento']);
    const relatorio = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nome: 'Relatório de operações interestaduais' } });
    await admin.post(`/api/interno/rotinas-empresa/${re}/documentos`, { tipoDocumentoId: relatorio.id, obrigatorio: true, instrucoes: 'Compras de outros estados' });
    // Beta: mesma rotina
    await admin.post(`/api/interno/rotinas-empresa/lote`, { tipoRotinaId: das.id, empresaIds: [beta.id] });

    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    const rc = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id }, include: { solicitacoes: true } });
    rotinaId = rc.id;
    solExtrato = rc.solicitacoes.find((s) => s.titulo === 'Extratos bancários')!.id;
    solRelatorio = rc.solicitacoes.find((s) => s.titulo === 'Relatório de operações interestaduais')!.id;
  });

  it('abertura: rotina com documento obrigatório começa AGUARDANDO_CLIENTE e o cliente é avisado', async () => {
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, include: { solicitacoes: true } });
    expect(rc.status).toBe('AGUARDANDO_CLIENTE');
    expect(rc.solicitacoes).toHaveLength(3);
    expect(rc.solicitacoes.every((s) => s.status === 'PENDENTE')).toBe(true);
    // Notificações do cliente: por empresa aberta (isolamento entre empresas)
    const n = await resp.get(`/api/notificacoes?empresaId=${alfa.id}`);
    expect(n.body.itens.find((x: { tipo: string }) => x.tipo === 'DOCUMENTO_SOLICITADO').mensagem).toContain('Extratos bancários');
  });

  it('Central de Documentos lista as solicitações; Financeiro não tem acesso a documentos', async () => {
    const c = await resp.get(`/api/cliente/empresas/${alfa.id}/documentos`);
    expect(c.status).toBe(200);
    expect(c.body.solicitacoes).toHaveLength(3);
    const fin = await logar('fin@alfa.test');
    expect((await fin.get(`/api/cliente/empresas/${alfa.id}/documentos`)).status).toBe(403);
    expect((await fin.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${solExtrato}/arquivos`, { nome: 'extrato.pdf', conteudo: PDF })).status).toBe(403);
  });

  it('envia só o extrato: solicitação EM_ANALISE e o relatório continua pendente (rotina aguardando)', async () => {
    const adm = await logar('adm@alfa.test');
    const r = await adm.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${solExtrato}/arquivos`, { nome: 'extrato-banco.ofx', conteudo: OFX });
    expect(r.status).toBe(201);
    expect((await prisma.solicitacaoDocumento.findUniqueOrThrow({ where: { id: solExtrato } })).status).toBe('EM_ANALISE');
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).status).toBe('AGUARDANDO_CLIENTE');
    const d = await resp.get(`/api/cliente/empresas/${alfa.id}/dashboard`);
    expect(d.body.rotinas[0].documentosPendentes).toBe(2); // relatório (obrigatório) + faturamento (opcional)
    // D554 — a equipe sabe quantos dos dois são opcionais
    const painel = (await fiscal.get('/api/interno/painel?competencia=2026-11')).body.itens as { id: string }[];
    expect(painel.find((l) => l.id === rotinaId)).toMatchObject({ documentosPendentes: 2, documentosOpcionaisPendentes: 1, documentosEmAnalise: 1 });
    const det = await resp.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaId}`);
    expect(det.body.solicitacoes.find((s: { id: string }) => s.id === solRelatorio).status).toBe('PENDENTE');
    // A equipe foi avisada do novo arquivo
    const nf = await fiscal.get('/api/notificacoes');
    expect(nf.body.itens.some((x: { tipo: string }) => x.tipo === 'ARQUIVO_RECEBIDO')).toBe(true);
  });

  it('enviando o relatório (última obrigatória), a rotina vai para DOCUMENTOS_EM_ANALISE', async () => {
    const r = await resp.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${solRelatorio}/arquivos`, { nome: 'interestaduais.pdf', conteudo: PDF });
    expect(r.status).toBe(201);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).status).toBe('DOCUMENTOS_EM_ANALISE');
    const hist = await prisma.historicoStatus.findFirst({ where: { rotinaCompetenciaId: rotinaId, para: 'DOCUMENTOS_EM_ANALISE' } });
    expect(hist?.ator).toBe('SISTEMA');
  });

  it('fila de análise mostra os arquivos novos', async () => {
    const f = await fiscal.get('/api/interno/documentos/fila');
    expect(f.status).toBe(200);
    expect(f.body.itens.map((i: { id: string }) => i.id).sort()).toEqual([solExtrato, solRelatorio].sort());
    const p = await fiscal.get('/api/interno/painel?novosArquivos=true');
    expect(p.body.itens).toHaveLength(1);
    expect(p.body.itens[0].documentosEmAnalise).toBe(2);
  });

  it('complemento exige motivo, volta a rotina para AGUARDANDO_CLIENTE e avisa o cliente', async () => {
    expect((await fiscal.post(`/api/interno/solicitacoes/${solExtrato}/complemento`, { motivo: '' })).status).toBe(400);
    const r = await fiscal.post(`/api/interno/solicitacoes/${solExtrato}/complemento`, { motivo: 'Falta o extrato da conta poupança' });
    expect(r.status).toBe(200);
    expect((await prisma.solicitacaoDocumento.findUniqueOrThrow({ where: { id: solExtrato } })).status).toBe('COMPLEMENTO_SOLICITADO');
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).status).toBe('AGUARDANDO_CLIENTE');
    const c = await resp.get(`/api/cliente/empresas/${alfa.id}/documentos`);
    expect(c.body.solicitacoes.find((s: { id: string }) => s.id === solExtrato).motivoRecusa).toBe('Falta o extrato da conta poupança');
    // Notificações do cliente: por empresa aberta (isolamento entre empresas)
    const n = await resp.get(`/api/notificacoes?empresaId=${alfa.id}`);
    expect(n.body.itens.some((x: { tipo: string }) => x.tipo === 'COMPLEMENTO_SOLICITADO')).toBe(true);
  });

  it('cliente substitui o arquivo (versionamento) e a rotina volta para análise', async () => {
    const anterior = await prisma.arquivo.findFirstOrThrow({ where: { solicitacaoId: solExtrato } });
    const r = await resp.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${solExtrato}/arquivos`, { nome: 'extratos-completos.pdf', conteudo: PDF }, { substituiArquivoId: anterior.id });
    expect(r.status).toBe(201);
    const novo = await prisma.arquivo.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(novo.substituiId).toBe(anterior.id);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).status).toBe('DOCUMENTOS_EM_ANALISE');
    // Não é possível substituir de novo a mesma versão antiga
    const r2 = await resp.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${solExtrato}/arquivos`, { nome: 'x.pdf', conteudo: PDF }, { substituiArquivoId: anterior.id });
    expect(r2.status).toBe(422);
  });

  it('aceitar todas as obrigatórias registra a documentação completa; aceito não recebe novo envio', async () => {
    expect((await fiscal.post(`/api/interno/solicitacoes/${solExtrato}/aceitar`)).status).toBe(200);
    expect((await fiscal.post(`/api/interno/solicitacoes/${solRelatorio}/aceitar`)).status).toBe(200);
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } });
    expect(rc.docsAceitosEm).not.toBeNull();
    const r = await resp.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${solExtrato}/arquivos`, { nome: 'outro.pdf', conteudo: PDF });
    expect(r.status).toBe(422);
    // D344 — "Meus envios › Aceitos" mostra a data do aceite; quem não foi aceito vem sem ela
    const c = await resp.get(`/api/cliente/empresas/${alfa.id}/documentos`);
    const aceito = c.body.solicitacoes.find((s: { id: string }) => s.id === solExtrato);
    const sol = await prisma.solicitacaoDocumento.findUniqueOrThrow({ where: { id: solExtrato } });
    expect(aceito.status).toBe('ACEITO');
    expect(aceito.aceitoEm).toBe(sol.analisadoEm!.toISOString());
    expect(c.body.solicitacoes.filter((s: { status: string }) => s.status !== 'ACEITO').every((s: { aceitoEm: unknown }) => s.aceitoEm === null)).toBe(true);
  });

  it('envio avulso ("outro documento") entra na fila de análise', async () => {
    const r = await resp.upload(`/api/cliente/empresas/${alfa.id}/documentos/avulso`, { nome: 'contrato.pdf', conteudo: PDF }, { rotinaCompetenciaId: rotinaId, descricao: 'Contrato de locação' });
    expect(r.status).toBe(201);
    const f = await fiscal.get('/api/interno/documentos/fila');
    expect(f.body.itens.some((i: { titulo: string; avulsa: boolean }) => i.titulo === 'Contrato de locação' && i.avulsa)).toBe(true);
  });

  it('solicitação avulsa obrigatória criada pelo fiscal faz a rotina voltar a aguardar o cliente', async () => {
    await fiscal.post(`/api/interno/rotinas/${rotinaId}/status`, { para: 'EM_ANDAMENTO' });
    const outro = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nome: 'Comprovantes de pagamento' } });
    const r = await fiscal.post(`/api/interno/rotinas/${rotinaId}/solicitacoes`, { tipoDocumentoId: outro.id, obrigatorio: true });
    expect(r.status).toBe(201);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).status).toBe('AGUARDANDO_CLIENTE');
  });

  it('isolamento: usuário da Alfa não envia nem lê documentos da Beta (URL ou corpo)', async () => {
    const rcBeta = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: beta.id }, include: { solicitacoes: true } });
    const solBeta = rcBeta.solicitacoes[0].id;
    expect((await resp.get(`/api/cliente/empresas/${beta.id}/documentos`)).status).toBe(404);
    expect((await resp.upload(`/api/cliente/empresas/${beta.id}/solicitacoes/${solBeta}/arquivos`, { nome: 'x.pdf', conteudo: PDF })).status).toBe(404);
    expect((await resp.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${solBeta}/arquivos`, { nome: 'x.pdf', conteudo: PDF })).status).toBe(404);
    expect((await resp.upload(`/api/cliente/empresas/${alfa.id}/documentos/avulso`, { nome: 'x.pdf', conteudo: PDF }, { rotinaCompetenciaId: rcBeta.id, descricao: 'tentativa' })).status).toBe(404);
    expect(await prisma.arquivo.count({ where: { empresaId: beta.id } })).toBe(0);
    // Arquivo enviado pela Beta não é baixado pela Alfa
    const respBeta = await logar('resp@beta.test');
    const up = await respBeta.upload(`/api/cliente/empresas/${beta.id}/solicitacoes/${solBeta}/arquivos`, { nome: 'beta.pdf', conteudo: PDF });
    expect(up.status).toBe(201);
    expect((await resp.get(`/api/cliente/empresas/${alfa.id}/arquivos/${up.body.id}`)).status).toBe(404);
    expect((await resp.get(`/api/cliente/empresas/${beta.id}/arquivos/${up.body.id}`)).status).toBe(404);
    // e a própria Beta consegue
    expect((await respBeta.get(`/api/cliente/empresas/${beta.id}/arquivos/${up.body.id}`)).status).toBe(200);
  });

  it('alertas diários notificam uma única vez por evento', async () => {
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } });
    const dia = new Date(rc.inicioPrevisto!.getTime() - 24 * 3600e3);
    const r1 = await executarAlertasDiarios(dia);
    expect(r1.prazosDocumentos).toBeGreaterThanOrEqual(1);
    const r2 = await executarAlertasDiarios(dia);
    expect(r2.prazosDocumentos).toBe(0);
    // Atrasadas: simula uma data depois do vencimento
    const r3 = await executarAlertasDiarios(dataDia(2027, 1, 15));
    expect(r3.atrasadas).toBeGreaterThanOrEqual(1);
    expect((await executarAlertasDiarios(dataDia(2027, 1, 16))).atrasadas).toBe(0);
  });
});
