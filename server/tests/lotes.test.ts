import { beforeAll, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { prisma } from '../src/lib/prisma';
import { hoje, somarMeses } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { limparCacheConfig } from '../src/modules/config/config.service';
import { garantirPadroesIniciais } from '../src/modules/lotes/padroes.service';
import { analisarNomeECaminho, carregarPadroes, ehArquivoDeSistema } from '../src/modules/lotes/lotes.service';
import { conferirConteudo, lerCampos, lerDocumento } from '../src/modules/lotes/leituraDocumento';
import { pdfDasSintetico, pdfSemTexto } from '../../prisma/seed-util';
import { calcularDigitosCnpj } from '../../shared/cnpj';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

const comp = somarMeses(hoje().getUTCFullYear(), hoje().getUTCMonth() + 1, -1);
const AAAA_MM = `${comp.ano}-${String(comp.mes).padStart(2, '0')}`;
const vencimento = new Date(Date.UTC(comp.ano, comp.mes, 20));
const das = (cnpj: string, extra: Partial<Parameters<typeof pdfDasSintetico>[0]> = {}) =>
  pdfDasSintetico({ cnpj, razaoSocial: 'Empresa de Teste', ano: comp.ano, mes: comp.mes, vencimento, valorCentavos: 98765, numeroDocumento: '07.20.26314.5873691-2', ...extra });
const cnpjDe = (base8: string) => base8 + '0001' + calcularDigitosCnpj(base8 + '0001');

/** Envia vários arquivos (com o caminho relativo de cada um) para o lote. */
async function enviar(c: ClienteHttp, loteId: string, arquivos: { caminho: string; conteudo: Buffer }[]) {
  const t = await c.garantirCsrf();
  let r = c.agente.post(`/api/interno/lotes/${loteId}/arquivos`).set('X-CSRF-Token', t).field('caminhos', JSON.stringify(arquivos.map((a) => a.caminho)));
  for (const a of arquivos) r = r.attach('arquivo', a.conteudo, { filename: a.caminho.split('/').pop()!, contentType: 'application/octet-stream' });
  return r;
}

describe('Bloco 4 — leitura do documento e análise do nome (funções puras)', () => {
  it('lê CNPJ, período, vencimento, valor e número do DAS sintético', async () => {
    const l = await lerDocumento(das('12345678000195'), 'pdf');
    expect(l.textoDisponivel).toBe(true);
    expect(l.cnpjs).toEqual(['12345678000195']);
    expect(l.periodo).toEqual({ ano: comp.ano, mes: comp.mes });
    expect(l.vencimento).toBe(vencimento.toISOString().slice(0, 10));
    expect(l.valorCentavos).toBe(98765);
    expect(l.numeroDocumento).toBe('07.20.26314.5873691-2');
  });

  it('PDF sem texto: conferência apenas pelo nome; campos perto dos rótulos (não da composição)', async () => {
    const vazio = await lerDocumento(pdfSemTexto(), 'pdf');
    expect(vazio.textoDisponivel).toBe(false);
    expect(conferirConteudo(vazio, { cnpj: '12345678000195', ano: 2026, mes: 10 }).resultado).toBe('APENAS_NOME');
    const c = lerCampos('PA: 09/2026\nValor Total do Documento\n2.345,67\nComposição\nIRPJ 99,00 ICMS 1.000,00');
    expect(c.periodo).toEqual({ ano: 2026, mes: 9 });
    expect(c.valorCentavos).toBe(234567);
  });

  it('conferência do conteúdo: confirma, contradiz ou fica parcial', async () => {
    const l = await lerDocumento(das('12345678000195'), 'pdf');
    expect(conferirConteudo(l, { cnpj: '12345678000195', ano: comp.ano, mes: comp.mes })).toMatchObject({ resultado: 'CONTEUDO', contradicoes: [] });
    expect(conferirConteudo(l, { cnpj: '23456789000195', ano: comp.ano, mes: comp.mes }).contradicoes[0]).toContain('o nome do arquivo indica 23.***.***/****-95');
    const semPeriodo = { ...l, periodo: null };
    expect(conferirConteudo(semPeriodo, { cnpj: '12345678000195', ano: comp.ano, mes: comp.mes }).resultado).toBe('PARCIAL');
  });

  it('analisa prefixo, CNPJ e competência pelo nome e pela pasta', async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirPadroesIniciais();
    const padroes = await carregarPadroes();
    const a = analisarNomeECaminho('Fiscal/Simples Nacional/2026/10/12345678000195/SN_DAS_12345678000195_2026-10.pdf', padroes);
    expect(a).toMatchObject({ cnpj: '12345678000195', competencia: { ano: 2026, mes: 10 }, problemas: [] });
    expect(a.padrao?.prefixo).toBe('SN_DAS');
    // Só pela pasta
    expect(analisarNomeECaminho('2026/10/12345678000195/SN_DAS.pdf', padroes)).toMatchObject({ cnpj: '12345678000195', competencia: { ano: 2026, mes: 10 } });
    // Nome e pasta divergentes
    expect(analisarNomeECaminho('2026/09/SN_DAS_12345678000195_2026-10.pdf', padroes).problemas[0]).toContain('competência');
    // Prefixo mais longo vence (SN_EXTRATO, não SN_)
    expect(analisarNomeECaminho('SN_EXTRATO_12345678000195_10-2026.pdf', padroes).padrao?.tipoEntrega).toBe('RELATORIO');
    expect(ehArquivoDeSistema('pasta/Thumbs.db')).toBe(true);
    expect(ehArquivoDeSistema('__MACOSX/x.pdf')).toBe(true);
  });
});

describe('Bloco 4 — importação de documentos em lote, conferência e disponibilização', () => {
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let loteId = '';
  const cnpj = { alfa: cnpjDe('11111111'), beta: cnpjDe('22222222'), gama: cnpjDe('33333333'), delta: cnpjDe('44444444'), novo: cnpjDe('55555555') };
  const ids = {} as Record<'alfa' | 'beta' | 'gama' | 'delta' | 'dasAlfa' | 'dasBeta' | 'dasGama' | 'dasDelta', string>;
  const resultados: Record<string, { resultado: string; mensagem: string; itemId?: string; entregaId?: string; conferencia?: string; empresa?: string }> = {};

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirPadroesIniciais();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uBruno = await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    ids.alfa = (await criarEmpresa({ razaoSocial: 'Empresa Alfa', cnpj: cnpj.alfa, responsavelFiscalId: uAna.id })).id;
    ids.beta = (await criarEmpresa({ razaoSocial: 'Empresa Beta', cnpj: cnpj.beta, responsavelFiscalId: uBruno.id })).id;
    ids.gama = (await criarEmpresa({ razaoSocial: 'Empresa Gama', cnpj: cnpj.gama, responsavelFiscalId: uAna.id })).id;
    ids.delta = (await criarEmpresa({ razaoSocial: 'Empresa Delta', cnpj: cnpj.delta, responsavelFiscalId: uBruno.id })).id;
    const cli = await criarUsuario({ email: 'cliente@beta.test' });
    await vincular(cli.id, { id: ids.beta, cnpj: cnpj.beta });
    const admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [ids.alfa, ids.beta, ids.gama, ids.delta] });
    await admin.post('/api/interno/competencias/abrir', { competencia: AAAA_MM });
    for (const k of ['alfa', 'beta', 'gama', 'delta'] as const) {
      const key = `das${k[0].toUpperCase()}${k.slice(1)}` as 'dasAlfa' | 'dasBeta' | 'dasGama' | 'dasDelta';
      ids[key] = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids[k] } })).id;
    }
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
  });

  it('o lote identifica, confere e manda o resto para a conferência — nada é ignorado em silêncio', async () => {
    const criado = await ana.post('/api/interno/lotes', { nome: 'Fiscal' });
    expect(criado.status).toBe(201);
    loteId = criado.body.id;
    const [mm, aaaa] = [String(comp.mes).padStart(2, '0'), String(comp.ano)];
    const arquivos = [
      { chave: 'conteudo', caminho: `Fiscal/Simples Nacional/${aaaa}/${mm}/${cnpj.alfa}/SN_DAS_${cnpj.alfa}_${AAAA_MM}.pdf`, conteudo: das(cnpj.alfa) },
      { chave: 'nome', caminho: `Fiscal/SN_RECIBO_${cnpj.beta}_${AAAA_MM}.pdf`, conteudo: pdfSemTexto() },
      { chave: 'incompativel', caminho: `Fiscal/SN_DAS_${cnpj.gama}_${AAAA_MM}.pdf`, conteudo: das(cnpj.gama, { mes: comp.mes === 1 ? 2 : comp.mes - 1 }) },
      { chave: 'duplicado', caminho: `Outra pasta/copia do das.pdf`, conteudo: das(cnpj.alfa) },
      { chave: 'invalido', caminho: 'Fiscal/programa.exe', conteudo: Buffer.from('MZ binário') },
      { chave: 'sistema', caminho: 'Fiscal/Thumbs.db', conteudo: Buffer.from('x') },
      { chave: 'semPadrao', caminho: 'Fiscal/documento qualquer.pdf', conteudo: das(cnpj.alfa, { valorCentavos: 11111 }) },
      { chave: 'semEmpresa', caminho: `Fiscal/SN_DAS_${cnpj.novo}_${AAAA_MM}.pdf`, conteudo: das(cnpj.novo) },
    ];
    const r = await enviar(ana, loteId, arquivos);
    expect(r.status).toBe(200);
    arquivos.forEach((a, i) => (resultados[a.chave] = r.body.resultados[i]));

    expect(resultados.conteudo).toMatchObject({ resultado: 'IDENTIFICADO', conferencia: 'CONTEUDO', empresa: 'Empresa Alfa' });
    expect(resultados.nome).toMatchObject({ resultado: 'IDENTIFICADO', conferencia: 'APENAS_NOME' });
    expect(resultados.incompativel.resultado).toBe('INCOMPATIVEL');
    expect(resultados.incompativel.mensagem).toContain('O documento é do período');
    // 8.8: mesmo conteúdo, e o nome não aponta outra empresa/competência → "Já importado" (não vai para a conferência)
    expect(resultados.duplicado.resultado).toBe('JA_IMPORTADO');
    expect(resultados.duplicado.mensagem).toContain('Já importado');
    expect(resultados.invalido.resultado).toBe('INVALIDO');
    expect(resultados.sistema.resultado).toBe('IGNORADO');
    expect(resultados.semPadrao).toMatchObject({ resultado: 'CONFERENCIA' });
    expect(resultados.semPadrao.mensagem).toContain('prefixo');
    expect(resultados.semEmpresa).toMatchObject({ resultado: 'SEM_EMPRESA' });
    expect(resultados.semEmpresa.mensagem).toContain('Empresa não cadastrada');
    // CNPJ mascarado na mensagem do relatório
    expect(resultados.semEmpresa.mensagem).toContain('55.***.***/****-');
    expect(resultados.semEmpresa.mensagem).not.toContain(cnpj.novo.slice(2, 8));

    const lote = (await ana.post(`/api/interno/lotes/${loteId}/concluir`)).body;
    expect(lote).toMatchObject({ status: 'CONCLUIDO', totalArquivos: 8, identificados: 2, conferencia: 2, duplicados: 0, jaImportados: 1, semEmpresa: 1, invalidos: 1, ignorados: 1 });
    // Nenhuma empresa foi criada pela importação
    expect(await prisma.empresa.count({ where: { cnpj: cnpj.novo } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { acao: 'lote.concluido', entidadeId: loteId } })).toBe(1);
  });

  it('entrega identificada fica aguardando conferência, com valor/vencimento sugeridos e invisível ao cliente', async () => {
    const e = await prisma.entrega.findUniqueOrThrow({ where: { id: resultados.conteudo.entregaId! }, include: { arquivos: true } });
    expect(e).toMatchObject({ origem: 'LOTE', conferencia: 'CONTEUDO', tipo: 'GUIA', titulo: `DAS ${String(comp.mes).padStart(2, '0')}/${comp.ano}`, valorCentavos: 98765, sugestaoPendente: true, disponibilizadaEm: null, loteId, aguardandoConferencia: true, conferidaEm: null });
    expect(e.vencimento?.toISOString().slice(0, 10)).toBe(vencimento.toISOString().slice(0, 10));
    expect(JSON.parse(e.leituraDocumento!).campos.numeroDocumento).toBe('07.20.26314.5873691-2');
    expect(e.arquivos).toHaveLength(1);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.dasAlfa } })).evidencia).toBe('IDENTIFICADA');
    // Duplicado não criou segunda entrega
    expect(await prisma.entrega.count({ where: { rotinaCompetenciaId: ids.dasAlfa } })).toBe(1);
  });

  it('documento incompatível: conferência, evidência DIVERGENTE e divergência DOCUMENTO_INCOMPATIVEL', async () => {
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.dasGama } });
    expect(rc.evidencia).toBe('DIVERGENTE');
    const d = await prisma.divergencia.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.dasGama, status: 'ABERTA' } });
    expect(d).toMatchObject({ tipo: 'DOCUMENTO_INCOMPATIVEL', gravidade: 'ATENCAO', referencia: resultados.incompativel.itemId });
  });

  it('documento sem padrão sugere a empresa pelo conteúdo; o arquivo pode ser visto pela equipe', async () => {
    const item = await prisma.itemConferencia.findUniqueOrThrow({ where: { id: resultados.semPadrao.itemId! } });
    expect(item).toMatchObject({ origem: 'DOCUMENTO', motivo: 'NAO_IDENTIFICADO', empresaId: ids.alfa, nomeArquivo: 'documento qualquer.pdf' });
    expect(item.chaveArmazenamento).toBeTruthy();
    const arq = await ana.get(`/api/interno/conferencia/${item.id}/arquivo?inline=1`);
    expect(arq.status).toBe(200);
    expect(arq.headers['content-type']).toContain('application/pdf');
    expect(arq.headers['content-disposition']).toContain('inline');
    const cliente = await logar('cliente@beta.test');
    expect((await cliente.get(`/api/interno/conferencia/${item.id}/arquivo`)).status).toBe(403);
    expect((await cliente.get('/api/interno/lotes')).status).toBe(403);
  });

  it('vincular manualmente cria a entrega pronta (só na carteira); o conteúdo passa para a entrega', async () => {
    const id = resultados.semPadrao.itemId!;
    // D252: item de lote de outro Fiscal (sem empresa reconhecida) não existe para o Bruno (404)
    expect((await bruno.post(`/api/interno/conferencia/${id}/vincular`, { rotinaCompetenciaId: ids.dasAlfa })).status).toBe(404);
    const r = await ana.post(`/api/interno/conferencia/${id}/vincular`, { rotinaCompetenciaId: ids.dasAlfa, tipo: 'RELATORIO', titulo: 'Extrato do Simples Nacional' });
    expect(r.status).toBe(200);
    const item = await prisma.itemConferencia.findUniqueOrThrow({ where: { id } });
    expect(item).toMatchObject({ status: 'VINCULADO', chaveArmazenamento: null, rotinaCompetenciaId: ids.dasAlfa });
    const e = await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.dasAlfa, origem: 'CONFERENCIA' }, include: { arquivos: true } });
    expect(e).toMatchObject({ tipo: 'RELATORIO', titulo: 'Extrato do Simples Nacional', valorCentavos: 11111, sugestaoPendente: true, disponibilizadaEm: null, aguardandoConferencia: true });
    expect(e.arquivos[0].sha256).toBe(item.sha256);
  });

  it('reprocessar depois de cadastrar a empresa identifica o documento', async () => {
    const id = resultados.semEmpresa.itemId!;
    expect((await ana.post(`/api/interno/conferencia/${id}/reprocessar`)).body.resolvido).toBe(false);
    const admin = await logar('admin@gcf.test');
    const nova = await admin.post('/api/interno/empresas', { razaoSocial: 'Empresa Nova', cnpj: cnpj.novo, regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', responsavelFiscalId: (await prisma.usuario.findUniqueOrThrow({ where: { email: 'ana@gcf.test' } })).id });
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post(`/api/interno/empresas/${nova.body.id}/rotinas`, { tipoRotinaId: tipo.id });
    await admin.post('/api/interno/competencias/abrir', { competencia: AAAA_MM, empresaIds: [nova.body.id] });
    const r = await ana.post(`/api/interno/conferencia/${id}/reprocessar`);
    expect(r.body).toMatchObject({ resolvido: true });
    const e = await prisma.entrega.findFirstOrThrow({ where: { empresaId: nova.body.id } });
    expect(e).toMatchObject({ origem: 'LOTE', conferencia: 'CONTEUDO', aguardandoConferencia: true });
    expect((await prisma.itemConferencia.findUniqueOrThrow({ where: { id } })).status).toBe('REPROCESSADO');
  });

  it('descartar o incompatível encerra a divergência e volta a evidência para "não localizada"', async () => {
    const id = resultados.incompativel.itemId!;
    expect((await ana.post(`/api/interno/conferencia/${id}/reprocessar`)).body.resolvido).toBe(false);
    expect((await ana.post(`/api/interno/conferencia/${id}/descartar`, { motivo: 'Guia de outro mês salva na pasta errada' })).status).toBe(200);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.dasGama } })).evidencia).toBe('NAO_LOCALIZADA');
    const d = await prisma.divergencia.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.dasGama, tipo: 'DOCUMENTO_INCOMPATIVEL' } });
    expect(d).toMatchObject({ status: 'RESOLVIDA', resolucao: 'AUTOMATICA' });
  });

  it('ZIP: processa as entradas; ZIP dentro do ZIP é inválido', async () => {
    const lote = (await bruno.post('/api/interno/lotes', { nome: 'pacote.zip' })).body;
    const zip = new JSZip();
    zip.file(`Fiscal/SN_DAS_${cnpj.delta}_${AAAA_MM}.pdf`, das(cnpj.delta));
    zip.file('Fiscal/interno.zip', Buffer.from('PK\x03\x04qualquer'));
    zip.file('__MACOSX/._lixo', 'x');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    const r = await bruno.upload(`/api/interno/lotes/${lote.id}/zip`, { nome: 'pacote.zip', conteudo: buf });
    expect(r.status).toBe(200);
    expect(r.body.resultados.map((x: { resultado: string }) => x.resultado).sort()).toEqual(['IDENTIFICADO', 'IGNORADO', 'INVALIDO']);
    expect(r.body.lote).toMatchObject({ identificados: 1, invalidos: 1, ignorados: 1 });
    // Lote de outra pessoa não recebe arquivos de terceiros
    expect((await enviar(ana, lote.id, [{ caminho: 'x.pdf', conteudo: das(cnpj.alfa) }])).status).toBe(404);
  });

  it('8.8: mesmo com a disponibilização automática ligada, nada importado é publicado sem o "Conferir e publicar"', async () => {
    await prisma.configuracao.create({ data: { chave: 'entrega.disponibilizarAutomaticamente', valor: 'true' } });
    limparCacheConfig();
    const lote = (await bruno.post('/api/interno/lotes', {})).body;
    const r = await enviar(bruno, lote.id, [
      { caminho: `SN_DAS_${cnpj.beta}_${AAAA_MM}.pdf`, conteudo: das(cnpj.beta) },
      { caminho: `SN_EXTRATO_${cnpj.beta}_${AAAA_MM}.pdf`, conteudo: pdfSemTexto().subarray(0) },
    ]);
    expect(r.body.resultados[0]).toMatchObject({ resultado: 'IDENTIFICADO', conferencia: 'CONTEUDO', disponibilizada: false });
    // PDF sem texto é idêntico ao recibo enviado antes, para a mesma empresa e competência → "Já importado"; nada de entrega nova
    expect(r.body.resultados[1].resultado).toBe('JA_IMPORTADO');
    const guia = await prisma.entrega.findUniqueOrThrow({ where: { id: r.body.resultados[0].entregaId } });
    expect(guia).toMatchObject({ disponibilizadaEm: null, aguardandoConferencia: true });
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.dasBeta } })).status).not.toBe('DISPONIVEL');
    expect(await prisma.notificacao.count({ where: { tipo: 'ENTREGA_DISPONIVEL' } })).toBe(0);
    // O "Disponibilizar" comum também recusa a guia que aguarda conferência
    const d = await bruno.post('/api/interno/entregas/disponibilizar', { entregaIds: [guia.id], confirmarSugestoes: true });
    expect(d.body.disponibilizadas).toBe(0);
    expect(d.body.ignoradas[0].motivo).toContain('Conferir e publicar');
    await prisma.configuracao.delete({ where: { chave: 'entrega.disponibilizarAutomaticamente' } });
    limparCacheConfig();
  });

  it('painel: filtros "documento não localizado" e "com divergência"; padrões editáveis só pelo Administrador', async () => {
    const p = await ana.get(`/api/interno/painel?competencia=${AAAA_MM}&documentoNaoLocalizado=true&minhaCarteira=false`);
    expect(p.body.itens.map((i: { empresa: { razaoSocial: string } }) => i.empresa.razaoSocial)).toEqual(['Empresa Gama']);
    expect(p.body.resumo.documentoNaoLocalizado).toBe(1);
    const padroes = await ana.get('/api/interno/padroes-documento');
    expect(padroes.body.map((x: { prefixo: string }) => x.prefixo)).toContain('SN_DAS');
    expect((await ana.post('/api/interno/padroes-documento', { prefixo: 'X_Y', tipoRotinaId: padroes.body[0].tipoRotinaId, tipoEntrega: 'GUIA' })).status).toBe(403);
    const admin = await logar('admin@gcf.test');
    const criado = await admin.post('/api/interno/padroes-documento', { prefixo: 'sn das2', tipoRotinaId: padroes.body[0].tipoRotinaId, tipoEntrega: 'GUIA', titulo: 'DAS {competencia}' });
    expect(criado.status).toBe(201);
    expect(criado.body.prefixo).toBe('SN_DAS2');
  });
});
