import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { ROTULO_MODALIDADE, documentoDoTipo, guiasQuePodemSerTrocadas } from '@shared/documentosApuracao';
import { MOTIVOS } from '@shared/motivos';
import { ROTULO_TRIBUTACAO_ENTREGA, sugerirTipoEntrega, tiposOferecidos, tributacaoDaRotina } from '@shared/tiposEntrega';
import { api, ErroApi, mensagemErro } from '../lib/api';
import { formatarData, formatarMoeda, hojeIso, parseMoeda } from '../lib/formato';
import type { DocumentoDaApuracao } from '../lib/tiposRotinas';
import type { DetalheInterno, Transicao } from '../lib/detalheInterno';
import { AreaUpload, ListaArquivosSelecionados } from './arquivos';
import { GUIA_VENCIDA_PUBLICADA, guardadosAEsperaDaGuia, guiaASubstituirPadrao, OpcaoSubstituirGuia, useGuiaVencida, VaoJuntoComAGuia, type GuiaValida } from './entregas';
import { OpcoesEquipe, useEquipe } from './opcoesEquipe';
import { OpcoesTipoEntrega, useTiposEntrega } from './tiposEntrega';
import { CampoMotivo } from './motivo';
import { Alerta, Botao, Campo, CampoSelect, Carregando, Modal, useToast } from './ui';

/** Janelas da rotina, abertas de dentro da janela da empresa (D519 e D549). */

/** Reabrir ou voltar etapa, com o motivo: Supervisor e Administrador (D545). */
export function ModalVoltarEtapa({ rotinaId, opcoes, aoFechar, aoConcluir }: { rotinaId: string; opcoes: Transicao[]; aoFechar: () => void; aoConcluir: (d: DetalheInterno) => void }) {
  const [para, setPara] = useState(opcoes.length === 1 ? opcoes[0].para : '');
  const [justificativa, setJustificativa] = useState('');
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post<DetalheInterno>(`/interno/rotinas/${rotinaId}/status`, { para, justificativa }),
    onSuccess: (d) => {
      toast('sucesso', `A rotina voltou para "${opcoes.find((t) => t.para === para)?.rotulo}".`);
      aoConcluir(d);
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Reabrir ou voltar etapa"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={!para || justificativa.trim().length < 5} onClick={() => m.mutate()}>
            Confirmar
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <CampoSelect rotulo="Voltar para" value={para} onChange={(e) => setPara(e.target.value as Transicao['para'])}>
          {opcoes.length > 1 && <option value="">Selecione...</option>}
          {opcoes.map((t) => (
            <option key={t.para} value={t.para}>
              {t.rotulo}
            </option>
          ))}
        </CampoSelect>
        <CampoMotivo opcoes={MOTIVOS.VOLTAR_ETAPA} valor={justificativa} aoMudar={setJustificativa} ajuda="Fica no histórico e na auditoria, e o cliente não vê." />
      </div>
    </Modal>
  );
}

/** As datas da rotina neste mês: Supervisor e Administrador (D545). */
export function ModalDatas({ rotina: r, aoFechar, aoConcluir }: { rotina: DetalheInterno; aoFechar: () => void; aoConcluir: (d: DetalheInterno) => void }) {
  const [f, setF] = useState({ inicioPrevisto: r.inicioPrevisto?.slice(0, 10) ?? '', prazoInterno: r.prazoInterno?.slice(0, 10) ?? '', vencimentoFiscal: r.vencimentoFiscal?.slice(0, 10) ?? '' });
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.patch<DetalheInterno>(`/interno/rotinas/${r.id}`, { inicioPrevisto: f.inicioPrevisto || null, prazoInterno: f.prazoInterno || null, vencimentoFiscal: f.vencimentoFiscal || null }),
    onSuccess: (d) => {
      toast('sucesso', 'Datas atualizadas.');
      aoConcluir(d);
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Editar datas deste mês"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} onClick={() => m.mutate()}>
            Salvar
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <Campo rotulo="Prazo para o cliente enviar os documentos" type="date" value={f.inicioPrevisto} onChange={(e) => setF({ ...f, inicioPrevisto: e.target.value })} />
        <Campo rotulo="Prazo interno" type="date" value={f.prazoInterno} onChange={(e) => setF({ ...f, prazoInterno: e.target.value })} />
        <Campo rotulo="Vencimento" type="date" value={f.vencimentoFiscal} onChange={(e) => setF({ ...f, vencimentoFiscal: e.target.value })} />
        <p className="text-xs text-texto-secundario">Muda só este mês. Para mudar sempre, edite a rotina na ficha da empresa.</p>
      </div>
    </Modal>
  );
}

/** Quem responde pela rotina neste mês: Supervisor e Administrador (D533). */
export function ModalResponsavel({ rotina: r, aoFechar, aoConcluir }: { rotina: DetalheInterno; aoFechar: () => void; aoConcluir: () => void }) {
  const equipe = useEquipe();
  const toast = useToast();
  const [responsavelId, setResponsavelId] = useState(r.responsavel?.id ?? '');
  const m = useMutation({
    mutationFn: () => api.patch(`/interno/rotinas/${r.id}/responsavel`, { responsavelId: responsavelId || null }),
    onSuccess: () => {
      toast('sucesso', 'Responsável atualizado.');
      aoConcluir();
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Trocar responsável da rotina"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={responsavelId === (r.responsavel?.id ?? '')} onClick={() => m.mutate()}>
            Salvar
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <CampoSelect rotulo="Responsável" value={responsavelId} onChange={(e) => setResponsavelId(e.target.value)}>
          <option value="">{r.empresa.responsavelFiscal ? `O da empresa (${r.empresa.responsavelFiscal.nome})` : 'Sem responsável'}</option>
          <OpcoesEquipe equipe={equipe.data} atual={r.responsavel} />
        </CampoSelect>
        <p className="text-xs text-texto-secundario">Muda só esta rotina, neste mês. Para passar a empresa inteira, use a Distribuição.</p>
      </div>
    </Modal>
  );
}

type DocumentoLido = { vencimento: string | null; valorCentavos: number | null; documento: string | null; avisos: string[] };
const semLeitura: DocumentoLido = { vencimento: null, valorCentavos: null, documento: null, avisos: [] };

/**
 * Publicar um documento (D521): a pessoa só escolhe o arquivo. O tipo, o nome, o valor e o vencimento saem dele; aparece um campo
 * só para o que não deu para ler, e "Alterar" abre todos.
 */
export function ModalPublicar({
  rotina,
  documento,
  guiasValidas,
  reenviar,
  titulo = 'Publicar entrega',
  aoFechar,
  aoConcluir,
}: {
  rotina: DetalheInterno;
  documento: DocumentoDaApuracao | null;
  guiasValidas: GuiaValida[];
  /** D520 — a guia que venceu sem pagamento: a nova entra no lugar dela */
  reenviar?: GuiaValida;
  titulo?: string;
  aoFechar: () => void;
  aoConcluir: () => void;
}) {
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [alterar, setAlterar] = useState(false);
  const leitura = useMutation({
    mutationFn: (arquivo: File) => {
      const dados = new FormData();
      dados.append('arquivo', arquivo);
      return api.form<DocumentoLido>(`/interno/rotinas/${rotina.id}/ler-documento`, dados);
    },
  });
  const lido = leitura.data ?? semLeitura;
  // O primeiro arquivo é o que diz o valor e o vencimento
  const escolher = (lista: File[]) => {
    if (lista[0] !== arquivos[0]) {
      if (lista[0]) leitura.mutate(lista[0]);
      else leitura.reset();
    }
    setArquivos(lista);
  };

  // D507 e D537 — os tipos seguem a tributação da empresa (ou a lista do parcelamento) e a competência da rotina; a guia parecida com a rotina já vem escolhida
  const tributacao = tributacaoDaRotina({ codigoRotina: rotina.tipoRotina.codigo, regime: rotina.empresa.regime });
  const cadastro = useTiposEntrega();
  const tipos = tiposOferecidos(cadastro.data ?? [], tributacao, rotina.competencia);
  const modalidade = rotina.rotinaEmpresa.modalidade ? ROTULO_MODALIDADE[rotina.rotinaEmpresa.modalidade] : '';
  // Aberta pela lista da apuração, vale o documento daquela linha (D412); senão, o que o arquivo diz que é
  const procurado = documento?.tipo ?? (reenviar ? 'GUIA' : lido.documento);
  const sugerido =
    tipos.find((t) => reenviar?.tipoNome === t.nome) ??
    (procurado && procurado !== 'GUIA'
      ? (tipos.find((t) => documentoDoTipo({ tipo: t.natureza, nome: t.nome }) === procurado) ?? null)
      : sugerirTipoEntrega(tipos, `${rotina.tipoRotina.nome} ${rotina.rotinaEmpresa.descricao ?? ''} ${modalidade}`));
  const [f, setF] = useState<{ tipoId?: string; titulo?: string; valor?: string; vencimento?: string }>({});
  const tipo = f.tipoId ? (tipos.find((t) => t.id === f.tipoId) ?? null) : sugerido;
  const ehGuia = tipo?.natureza === 'GUIA';
  const entregando = tipo ? documentoDoTipo({ tipo: tipo.natureza, nome: tipo.nome }) : (documento?.tipo ?? 'GUIA');
  // O termo é um só para o parcelamento inteiro: sem o mês no nome
  const nomePadrao = documento?.nome ?? (ehGuia ? rotina.tipoRotina.nome : (tipo?.nome ?? rotina.tipoRotina.nome));
  const nome = f.titulo ?? reenviar?.titulo ?? (entregando === 'TERMO' ? nomePadrao : `${nomePadrao} ${rotina.competenciaRotulo}`);
  // Bloco 5.4: nova guia na mesma rotina substitui a anterior (marcado por padrão); D345: nunca uma guia paga.
  // Guias de nomes diferentes convivem (a de PIS e a de COFINS, na mesma rotina): aí a substituição não vem marcada
  const [escolhaSubstituir, setEscolhaSubstituir] = useState<string | null | undefined>(reenviar?.id);
  const substitui = escolhaSubstituir !== undefined ? escolhaSubstituir : guiaASubstituirPadrao(guiasQuePodemSerTrocadas(guiasValidas, tipo?.nome));
  const vencida = ehGuia ? guiasValidas.find((g) => g.id === substitui && g.vencida) : undefined;
  // Só a guia tem valor e vencimento. Sem ler a data, vale a da rotina, à vista para conferir — se ainda não passou (D527);
  // a guia reenviada tem a data dela (D520)
  const vencimentoDaRotina = rotina.vencimentoFiscal?.slice(0, 10) ?? '';
  const rotinaVencida = !!vencimentoDaRotina && vencimentoDaRotina < hojeIso();
  const valor = f.valor ?? (ehGuia && lido.valorCentavos !== null ? (lido.valorCentavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '');
  const vencimento = f.vencimento ?? (ehGuia ? (lido.vencimento ?? (vencida || rotinaVencida ? '' : vencimentoDaRotina)) : '');
  const vencimentoPassado = ehGuia && !!vencimento && vencimento < hojeIso();
  // D539 — o arquivo que o servidor já recusou na leitura (ex.: PDF corrompido) seria recusado também ao publicar
  const recusado = leitura.error instanceof ErroApi && leitura.error.status === 400;
  const pronto = arquivos.length > 0 && !recusado && !leitura.isPending && !cadastro.isLoading;
  const pedir = {
    tipo: alterar || !sugerido,
    valor: alterar || (ehGuia && lido.valorCentavos === null),
    vencimento: alterar || (ehGuia && (!lido.vencimento || lido.vencimento < hojeIso())),
  };
  const naoLidos = ehGuia ? [lido.valorCentavos === null && 'o valor', !lido.vencimento && 'o vencimento'].filter(Boolean) : [];
  const trocado = documento && lido.documento && lido.documento !== documento.tipo ? ROTULO_LIDO[lido.documento] : null;
  // D412 — o extrato, o recibo e a declaração esperam a guia: publicados antes, a rotina já passaria para "Guia disponível"
  const faltaGuia = rotina.documentosDaApuracao.some((d) => d.tipo === 'GUIA' && (d.situacao === 'A_ENVIAR' || d.situacao === 'PREPARADO'));
  // D542 — sem escolha na tela: o que chega antes da guia fica guardado e sai junto com ela; a guia sai na hora
  const guardar = faltaGuia && !ehGuia;
  const vaoJunto = ehGuia ? guardadosAEsperaDaGuia(rotina.entregas, guiasValidas) : [];
  // D527 — guia vencida não aparece para o cliente: publicar exige data de hoje em diante
  const exigeVencimento = !!vencida || (ehGuia && rotinaVencida);
  const faltaVencimentoNovo = (exigeVencimento && !vencimento) || vencimentoPassado;
  // D528 — quem pode, publica a vencida com justificativa; a que substitui uma guia vencida precisa mesmo da data nova
  const publicaVencida = vencimentoPassado && !vencida;
  const excecao = useGuiaVencida(publicaVencida);
  const impedido = publicaVencida ? excecao.impede : faltaVencimentoNovo;
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const toast = useToast();

  async function enviar() {
    if (!tipo) return;
    setErro(null);
    setEnviando(true);
    try {
      const dados = new FormData();
      dados.append('tipoEntregaId', tipo.id);
      dados.append('titulo', nome);
      const centavos = parseMoeda(valor);
      if (centavos !== null) dados.append('valorCentavos', String(centavos));
      if (vencimento) dados.append('vencimento', vencimento);
      if (guardar) dados.append('prontaParaEnvio', 'true');
      if (excecao.justificativa) dados.append('justificativa', excecao.justificativa);
      if (ehGuia && substitui) dados.append('substituiEntregaId', substitui);
      for (const a of arquivos) dados.append('arquivo', a);
      await api.form(`/interno/rotinas/${rotina.id}/entregas`, dados);
      toast('sucesso', guardar ? 'Documento guardado. Ele sai junto com a guia.' : publicaVencida ? GUIA_VENCIDA_PUBLICADA : 'Entrega publicada. O cliente foi notificado.');
      aoConcluir();
      aoFechar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={titulo}
      largura="lg"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao variante="sucesso" icone={<Send className="h-4 w-4" />} carregando={enviando} disabled={!pronto || !tipo || impedido || nome.trim().length < 2} onClick={enviar}>
            {guardar ? 'Guardar até a guia sair' : 'Publicar para o cliente'}
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
        {cadastro.error && <Alerta tipo="erro">{mensagemErro(cadastro.error)}</Alerta>}
        {vencida && (
          <p className="text-sm text-texto-secundario">
            Venceu em {formatarData(vencida.vencimento)}
            {vencida.valorCentavos ? `, no valor de ${formatarMoeda(vencida.valorCentavos)}` : ''}. Anexe a guia nova, já com juros.
          </p>
        )}
        <AreaUpload multiplo compacto aoSelecionar={(l) => escolher([...arquivos, ...l].slice(0, 10))} texto={arquivos.length > 0 ? 'Anexar mais um arquivo' : 'Arraste o documento'} />
        <ListaArquivosSelecionados arquivos={arquivos} aoRemover={(i) => escolher(arquivos.filter((_, j) => j !== i))} />
        {recusado && <Alerta tipo="erro">{mensagemErro(leitura.error)} Remova o arquivo e anexe outro.</Alerta>}
        {leitura.isPending && <Carregando linhas={2} />}
        {pronto && (
          <>
            <div className="flex items-start justify-between gap-3 rounded-lg border border-borda bg-superficie-elevada px-4 py-2" data-testid="dados-do-documento">
              <div className="min-w-0 py-1">
                <p className="font-medium break-words text-texto">{nome}</p>
                {ehGuia && (
                  <p className="text-sm text-texto-secundario">
                    {[parseMoeda(valor) !== null && formatarMoeda(parseMoeda(valor)), vencimento && `vence ${formatarData(vencimento)}`].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
              {!alterar && (
                <Botao tamanho="sm" variante="fantasma" className="min-h-11 shrink-0 sm:min-h-8" onClick={() => setAlterar(true)}>
                  Alterar
                </Botao>
              )}
            </div>
            {trocado && <Alerta tipo="aviso">Este arquivo parece ser {trocado}. Confira antes de publicar.</Alerta>}
            {lido.avisos.length > 0 && <Alerta tipo="aviso">Confira o arquivo: {lido.avisos.join('; ')}.</Alerta>}
            {naoLidos.length > 0 && <p className="text-sm text-atencao">Não deu para ler {naoLidos.join(' e ')} no arquivo. Confira abaixo.</p>}
            <div className="grid gap-3 empty:hidden sm:grid-cols-2">
              {pedir.tipo && (
                <CampoSelect rotulo="Tipo" value={tipo?.id ?? ''} onChange={(e) => setF({ ...f, tipoId: e.target.value })}>
                  {!tipo && <option value="">— Escolha o tipo —</option>}
                  <OpcoesTipoEntrega tipos={tipos} grupo={ROTULO_TRIBUTACAO_ENTREGA[tributacao]} />
                </CampoSelect>
              )}
              {alterar && <Campo rotulo="Título" value={nome} onChange={(e) => setF({ ...f, titulo: e.target.value })} obrigatorio />}
              {pedir.valor && <Campo rotulo="Valor" inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />}
              {pedir.vencimento && (
                <Campo
                  rotulo={vencida ? 'Novo vencimento' : 'Vencimento'}
                  type="date"
                  min={vencida ? hojeIso() : undefined}
                  obrigatorio={exigeVencimento}
                  value={vencimento}
                  onChange={(e) => setF({ ...f, vencimento: e.target.value })}
                  ajuda={vencimentoPassado ? 'Esta data já passou: o cliente não veria a guia. Informe uma data de hoje em diante ou anexe a guia atualizada.' : exigeVencimento && !vencimento ? 'Informe a data que está na guia, de hoje em diante.' : undefined}
                />
              )}
            </div>
            {excecao.campo}
            {ehGuia && !reenviar && <OpcaoSubstituirGuia guias={guiasValidas} valor={substitui} aoMudar={setEscolhaSubstituir} />}
            {guardar && (
              <p className="text-sm text-texto-secundario" data-testid="antes-da-guia">
                A guia deste mês ainda não saiu. Este documento fica guardado e vai para o cliente junto com ela, com um aviso só.
              </p>
            )}
            {!publicaVencida && <VaoJuntoComAGuia documentos={vaoJunto} />}
          </>
        )}
      </div>
    </Modal>
  );
}

const ROTULO_LIDO: Record<string, string> = { GUIA: 'uma guia', RECIBO: 'um recibo', EXTRATO: 'um extrato', DECLARACAO: 'uma declaração' };

/** Cancelar uma entrega, com motivo: na aba Documentos da janela da empresa (D546). */
export function ModalCancelarEntrega({ entregaId, guiaSubstituida, aoFechar, aoConcluir }: { entregaId: string; guiaSubstituida: string | null; aoFechar: () => void; aoConcluir: () => void }) {
  const [motivo, setMotivo] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/interno/entregas/${entregaId}/cancelar`, { motivo }),
    onSuccess: () => {
      aoConcluir();
      aoFechar();
    },
    // D346 — a guia ganhou pagamento enquanto o modal estava aberto: a tela recarrega para mostrar o bloqueio
    onError: () => aoConcluir(),
  });
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Cancelar entrega" rodape={<><Botao variante="secundario" onClick={aoFechar}>Voltar</Botao><Botao variante="perigo" carregando={m.isPending} disabled={motivo.trim().length < 5} onClick={() => m.mutate()}>Cancelar entrega</Botao></>}>
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <Alerta tipo="aviso">O cliente deixará de ver esta entrega. Sem outras entregas ativas, a rotina volta para “Em andamento”.</Alerta>
        {guiaSubstituida && (
          <p data-testid="cancelar-nao-reativa" className="text-sm text-texto-secundario">
            Esta guia substituiu “{guiaSubstituida}”. A guia antiga continua substituída e não volta a valer: se o cliente precisar de guia, publique uma nova.
          </p>
        )}
        <CampoMotivo opcoes={MOTIVOS.CANCELAR_ENTREGA} valor={motivo} aoMudar={setMotivo} ajuda="Fica no histórico e na auditoria, e o cliente não vê." />
      </div>
    </Modal>
  );
}
