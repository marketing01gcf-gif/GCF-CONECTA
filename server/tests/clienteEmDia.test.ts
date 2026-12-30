import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { canalEmail } from '../src/modules/notificacoes/canais';
import { avaliarClienteEmDia, clienteEnviouTudo, mesFechadoSemPendencia } from '../src/modules/notificacoes/clienteEmDia.service';
import { ClienteHttp, PDF, abrirEntregasDaRotina, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D615 — mensagem positiva ao cliente em dia (pedido do T.I. de 30/12/2026, textos aprovados por ele).
 * Dois momentos, cada um no máximo uma vez por empresa e por mês, disparados pelo que acontece:
 *  - "Enviou tudo": o cliente envia o último documento pedido do mês;
 *  - "Mês fechado": a última rotina do mês fica concluída e o último pagamento recebe a baixa da equipe.
 * Sino do portal e e-mail (quando o envio está ligado). Uma empresa nunca recebe a mensagem de outra.
 */
const iso = (d: Date) => d.toISOString().slice(0, 10);
const pdf = (texto: string) => Buffer.concat([PDF, Buffer.from(texto)]);

const TITULO_ENVIOU = 'Recebemos todos os documentos de 11/2026';
const TEXTO_ENVIOU = 'Obrigado! Você já enviou tudo o que pedimos para 11/2026. Agora é com a gente: avisamos quando as guias e os documentos do mês estiverem disponíveis.';
const TITULO_FECHADO = '11/2026 concluído, sem pendências';
const TEXTO_FECHADO = 'Tudo certo com 11/2026: documentos entregues, guias recebidas e pagamentos confirmados. Obrigado pela parceria!';

describe('D615 — mensagem positiva ao cliente em dia', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let competenciaId: string;
  let rotinaAlfa: string;
  let rotinaBeta: string;
  let sol: Record<'extratoAlfa' | 'interestaduaisAlfa' | 'faturamentoAlfa' | 'extratoBeta', string>;
  let ana: ClienteHttp;
  let respAlfa: ClienteHttp;
  let admAlfa: ClienteHttp;
  let finAlfa: ClienteHttp;
  let respBeta: ClienteHttp;
  const usuario: Record<string, string> = {};

  /** As mensagens positivas (tipo SISTEMA) que cada pessoa tem no sino, por e-mail de quem recebeu. */
  const positivas = async () => {
    const lista = await prisma.notificacao.findMany({ where: { tipo: 'SISTEMA' }, orderBy: { criadoEm: 'asc' }, include: { usuario: { select: { email: true } } } });
    return lista.map((n) => ({ para: n.usuario.email, titulo: n.titulo, mensagem: n.mensagem, empresaId: n.empresaId, link: n.link }));
  };
  const para = async (titulo: string) => (await positivas()).filter((n) => n.titulo.startsWith(titulo)).map((n) => n.para).sort();
  const enviar = (quem: ClienteHttp, empresa: { id: string }, solicitacaoId: string, nome: string) =>
    quem.upload(`/api/cliente/empresas/${empresa.id}/solicitacoes/${solicitacaoId}/arquivos`, { nome: `${nome}.pdf`, conteudo: pdf(nome) });
  const publicarGuia = async (rotinaId: string, titulo: string) => {
    const r = await ana.upload(`/api/interno/rotinas/${rotinaId}/entregas`, { nome: 'guia.pdf', conteudo: pdf(titulo) }, { tipo: 'GUIA', titulo, vencimento: iso(somarDias(hoje(), 10)) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as string;
  };
  const pagar = async (quem: ClienteHttp, empresa: { id: string }, guiaId: string) => {
    const r = await quem.upload(`/api/cliente/empresas/${empresa.id}/entregas/${guiaId}/pagamento`, { nome: 'comprovante.pdf', conteudo: pdf(`comprovante ${guiaId}`) }, { dataPagamento: iso(hoje()) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  const confirmarRecebimento = async (quem: ClienteHttp, empresa: { id: string }, rotinaId: string, guiaId: string) => {
    await abrirEntregasDaRotina(quem, empresa.id, rotinaId);
    expect((await quem.post(`/api/cliente/empresas/${empresa.id}/entregas/${guiaId}/confirmar`, {})).status).toBe(200);
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: uAna.id });
    for (const [email, empresa, perfil] of [
      ['resp@alfa.test', alfa, 'RESPONSAVEL'],
      ['adm@alfa.test', alfa, 'ADMINISTRATIVO'],
      ['fin@alfa.test', alfa, 'FINANCEIRO'],
      ['resp@beta.test', beta, 'RESPONSAVEL'],
    ] as const) {
      usuario[email] = (await criarUsuario({ email })).id;
      await vincular(usuario[email], empresa, perfil);
    }

    const admin = await logar('admin@gcf.test');
    // DAS: "Extratos bancários" obrigatório e "Relatório de faturamento" opcional. Na Alfa, mais um obrigatório.
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    const rotinaEmpresa = (await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: das.id })).body.id as string;
    const interestaduais = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nome: 'Relatório de operações interestaduais' } });
    expect((await admin.post(`/api/interno/rotinas-empresa/${rotinaEmpresa}/documentos`, { tipoDocumentoId: interestaduais.id, obrigatorio: true })).status).toBe(201);
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [beta.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });

    const daAlfa = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id }, include: { solicitacoes: true } });
    const daBeta = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: beta.id }, include: { solicitacoes: true } });
    rotinaAlfa = daAlfa.id;
    rotinaBeta = daBeta.id;
    competenciaId = daAlfa.competenciaId;
    const achar = (lista: { id: string; titulo: string }[], titulo: string) => lista.find((s) => s.titulo === titulo)!.id;
    sol = {
      extratoAlfa: achar(daAlfa.solicitacoes, 'Extratos bancários'),
      interestaduaisAlfa: achar(daAlfa.solicitacoes, 'Relatório de operações interestaduais'),
      faturamentoAlfa: achar(daAlfa.solicitacoes, 'Relatório de faturamento'),
      extratoBeta: achar(daBeta.solicitacoes, 'Extratos bancários'),
    };

    ana = await logar('ana@gcf.test');
    respAlfa = await logar('resp@alfa.test');
    admAlfa = await logar('adm@alfa.test');
    finAlfa = await logar('fin@alfa.test');
    respBeta = await logar('resp@beta.test');
  });

  afterAll(() => vi.restoreAllMocks());

  describe('"Enviou tudo": o cliente envia o último documento pedido do mês', () => {
    it('enquanto falta um obrigatório, nada sai', async () => {
      expect((await enviar(admAlfa, alfa, sol.extratoAlfa, 'extrato')).status).toBe(201);
      expect(await clienteEnviouTudo({ empresaId: alfa.id, competenciaId })).toBe(false);
      expect(await positivas()).toHaveLength(0);
    });

    it('o último obrigatório dispara a mensagem, com o texto aprovado, no sino e por e-mail', async () => {
      // E-mail ligado: sai o mesmo título e o mesmo texto (o envio é em segundo plano)
      vi.spyOn(canalEmail, 'ativo').mockReturnValue(true);
      const email = vi.spyOn(canalEmail, 'enviar').mockResolvedValue();

      expect((await enviar(admAlfa, alfa, sol.interestaduaisAlfa, 'interestaduais')).status).toBe(201);

      // Quem envia documentos na Alfa (Responsável e Administrativo). O Financeiro não vê documentos; a Beta não tem nada com isso.
      expect(await para(TITULO_ENVIOU)).toEqual(['adm@alfa.test', 'resp@alfa.test']);
      const [aviso] = await positivas();
      expect(aviso).toMatchObject({ titulo: `${TITULO_ENVIOU} — Empresa Alfa`, mensagem: TEXTO_ENVIOU, empresaId: alfa.id, link: `/empresas/${alfa.id}?competencia=2026-11` });

      // (a equipe também recebe o e-mail dela, "Novo documento": aqui interessam só os da mensagem positiva)
      const positivos = () => email.mock.calls.filter(([, msg]) => msg.tipo === 'SISTEMA');
      await vi.waitFor(() => expect(positivos()).toHaveLength(2));
      expect(positivos().map(([destino]) => destino.email).sort()).toEqual(['adm@alfa.test', 'resp@alfa.test']);
      expect(positivos()[0][1]).toMatchObject({ titulo: `${TITULO_ENVIOU} — Empresa Alfa`, mensagem: TEXTO_ENVIOU });
      vi.restoreAllMocks();
    });

    it('o opcional que o cliente não mandou não segura a mensagem', async () => {
      expect((await prisma.solicitacaoDocumento.findUniqueOrThrow({ where: { id: sol.faturamentoAlfa } })).status).toBe('PENDENTE');
    });

    it('o aviso é da Alfa: aparece no sino dela e nunca no de outra empresa', async () => {
      const daAlfa = await respAlfa.get(`/api/notificacoes?empresaId=${alfa.id}`);
      expect(JSON.stringify(daAlfa.body)).toContain(TITULO_ENVIOU);
      const daBeta = await respBeta.get(`/api/notificacoes?empresaId=${beta.id}`);
      expect(daBeta.status).toBe(200);
      expect(JSON.stringify(daBeta.body)).not.toContain(TITULO_ENVIOU);
      // Quem é da Beta nem consegue pedir os avisos da Alfa (404)
      expect((await respBeta.get(`/api/notificacoes?empresaId=${alfa.id}`)).status).toBe(404);
    });

    it('no máximo uma vez por empresa e por mês: complemento pedido e reenviado não repete', async () => {
      expect((await ana.post(`/api/interno/solicitacoes/${sol.extratoAlfa}/complemento`, { motivo: 'Falta a conta poupança' })).status).toBe(200);
      expect(await clienteEnviouTudo({ empresaId: alfa.id, competenciaId })).toBe(false);
      expect((await enviar(respAlfa, alfa, sol.extratoAlfa, 'extrato completo')).status).toBe(201);
      expect(await clienteEnviouTudo({ empresaId: alfa.id, competenciaId })).toBe(true);
      expect(await para(TITULO_ENVIOU)).toEqual(['adm@alfa.test', 'resp@alfa.test']);
    });
  });

  describe('"Mês fechado": a última rotina concluída e o último pagamento com a baixa da equipe', () => {
    let guiaAlfa: string;

    it('guia publicada e pagamento informado ainda não fecham o mês', async () => {
      for (const id of [sol.extratoAlfa, sol.interestaduaisAlfa]) expect((await ana.post(`/api/interno/solicitacoes/${id}/aceitar`)).status).toBe(200);
      expect((await ana.post(`/api/interno/rotinas/${rotinaAlfa}/status`, { para: 'EM_ANDAMENTO' })).status).toBe(200);
      guiaAlfa = await publicarGuia(rotinaAlfa, 'DAS 11/2026 da Alfa');
      await abrirEntregasDaRotina(finAlfa, alfa.id, rotinaAlfa);
      await pagar(finAlfa, alfa, guiaAlfa);
      expect(await mesFechadoSemPendencia({ empresaId: alfa.id, competenciaId })).toBe(false);
      expect(await para(TITULO_FECHADO)).toEqual([]);
    });

    it('o cliente confirma o recebimento, mas falta a baixa: nada sai', async () => {
      await confirmarRecebimento(respAlfa, alfa, rotinaAlfa, guiaAlfa);
      expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfa } })).status).toBe('RECEBIMENTO_CONFIRMADO');
      expect(await mesFechadoSemPendencia({ empresaId: alfa.id, competenciaId })).toBe(false);
      expect(await para(TITULO_FECHADO)).toEqual([]);
    });

    it('a baixa da equipe fecha o mês: a mensagem sai com o texto aprovado', async () => {
      expect((await ana.post(`/api/interno/entregas/${guiaAlfa}/pagamento/confirmar`)).body.status).toBe('CONFIRMADO');
      // Quem vê as guias na Alfa (Responsável e Financeiro). O Administrativo não vê guias nem pagamentos.
      expect(await para(TITULO_FECHADO)).toEqual(['fin@alfa.test', 'resp@alfa.test']);
      const aviso = (await positivas()).find((n) => n.titulo.startsWith(TITULO_FECHADO))!;
      expect(aviso).toMatchObject({ titulo: `${TITULO_FECHADO} — Empresa Alfa`, mensagem: TEXTO_FECHADO, empresaId: alfa.id, link: `/empresas/${alfa.id}?competencia=2026-11` });
    });

    it('não repete, e depois do mês fechado o "Enviou tudo" daquele mês não sai mais', async () => {
      expect(await avaliarClienteEmDia(rotinaAlfa)).toBeNull();
      expect(await avaliarClienteEmDia(rotinaAlfa, { documentoEnviado: true })).toBeNull();
      expect(await para(TITULO_FECHADO)).toEqual(['fin@alfa.test', 'resp@alfa.test']);
      expect(await para(TITULO_ENVIOU)).toEqual(['adm@alfa.test', 'resp@alfa.test']);
    });

    it('a Beta não recebeu nada da Alfa', async () => {
      expect((await positivas()).filter((n) => n.para === 'resp@beta.test' || n.empresaId === beta.id)).toEqual([]);
    });
  });

  describe('Beta: tudo concluído, mas com um documento obrigatório em aberto', () => {
    it('o mês não fecha enquanto o pedido depende do cliente', async () => {
      // A equipe começou a apuração sem o extrato (com justificativa), publicou a guia, o cliente pagou e confirmou, e a equipe deu baixa
      expect((await ana.post(`/api/interno/rotinas/${rotinaBeta}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Cliente avisou que envia o extrato depois' })).status).toBe(200);
      const guia = await publicarGuia(rotinaBeta, 'DAS 11/2026 da Beta');
      await confirmarRecebimento(respBeta, beta, rotinaBeta, guia);
      await pagar(respBeta, beta, guia);
      expect((await ana.post(`/api/interno/entregas/${guia}/pagamento/confirmar`)).body.status).toBe('CONFIRMADO');
      expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaBeta } })).status).toBe('RECEBIMENTO_CONFIRMADO');
      expect(await mesFechadoSemPendencia({ empresaId: beta.id, competenciaId })).toBe(false);
      expect((await positivas()).filter((n) => n.empresaId === beta.id)).toEqual([]);
    });

    it('o último documento chega e o mês fecha na mesma hora: sai uma mensagem só, a do mês fechado', async () => {
      expect((await enviar(respBeta, beta, sol.extratoBeta, 'extrato da beta')).status).toBe(201);
      const daBeta = (await positivas()).filter((n) => n.empresaId === beta.id);
      expect(daBeta).toHaveLength(1);
      expect(daBeta[0]).toMatchObject({ para: 'resp@beta.test', titulo: `${TITULO_FECHADO} — Empresa Beta`, mensagem: TEXTO_FECHADO });
      // E ninguém da Alfa recebeu a mensagem da Beta
      expect((await positivas()).filter((n) => n.empresaId === beta.id && n.para.endsWith('@alfa.test'))).toEqual([]);
    });
  });
});
