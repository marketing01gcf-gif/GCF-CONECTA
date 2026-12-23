import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Circle, Lock, Send } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { api, mensagemErro } from '../lib/api';
import { hojeIso, formatarData, formatarDataHora, formatarMoeda, parseMoeda } from '../lib/formato';
import type { CompetenciaRef, TipoEntrega } from '@shared/dominio';
import { MENSAGEM_GUIA_COM_PAGAMENTO, guiaComPagamento } from '@shared/guias';
import { ROTULO_TRIBUTACAO_ENTREGA, nomeTipoEntrega, tiposOferecidos, type TributacaoEntrega } from '@shared/tiposEntrega';
import { OpcoesTipoEntrega, useTiposEntrega } from './tiposEntrega';
import { Alerta, Botao, Campo, CampoSelect, CampoTexto, Checkbox, Modal, cx, useToast } from './ui';

export interface ResultadoDisponibilizacao {
  disponibilizadas: number;
  ignoradas: { entregaId: string; titulo: string; empresa: string; motivo: string }[];
}

function ListaIgnoradas({ r }: { r: ResultadoDisponibilizacao }) {
  if (r.ignoradas.length === 0) return null;
  return (
    <Alerta tipo="aviso" titulo={`${r.ignoradas.length} entrega(s) não disponibilizada(s)`}>
      <ul className="mt-1 max-h-56 list-disc space-y-0.5 overflow-y-auto pl-5">
        {r.ignoradas.map((i) => (
          <li key={i.entregaId}>
            <strong>{i.empresa}</strong> — {i.titulo}: {i.motivo}
          </li>
        ))}
      </ul>
    </Alerta>
  );
}

/**
 * Ação em lote do painel: "Publicar selecionadas para o cliente" (por rotina). Com `documentos` (D412), é a tela de uma rotina:
 * mostra o que vai sair de uma vez, com um aviso só ao cliente.
 */
export function ModalDisponibilizarLote({
  rotinaIds,
  documentos,
  aoFechar,
  aoConcluir,
}: {
  rotinaIds: string[];
  documentos?: { id: string; titulo: string; sugestaoPendente: boolean }[];
  aoFechar: () => void;
  aoConcluir: () => void;
}) {
  const [confirmarSugestoes, setConfirmarSugestoes] = useState(false);
  const [resultado, setResultado] = useState<ResultadoDisponibilizacao | null>(null);
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post<ResultadoDisponibilizacao>('/interno/entregas/disponibilizar', { rotinaIds, confirmarSugestoes }),
    onSuccess: (r) => {
      setResultado(r);
      if (r.disponibilizadas) toast('sucesso', `${r.disponibilizadas} entrega(s) disponibilizada(s). Os clientes foram notificados.`);
      aoConcluir();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Publicar para o cliente"
      largura="lg"
      rodape={
        resultado ? (
          <Botao onClick={aoFechar}>Fechar</Botao>
        ) : (
          <>
            <Botao variante="secundario" onClick={aoFechar}>
              Cancelar
            </Botao>
            <Botao variante="sucesso" icone={<Send className="h-4 w-4" />} carregando={m.isPending} onClick={() => m.mutate()}>
              {documentos ? `Publicar ${documentos.length} documento${documentos.length > 1 ? 's' : ''}` : `Publicar para o cliente (${rotinaIds.length} rotina${rotinaIds.length > 1 ? 's' : ''})`}
            </Botao>
          </>
        )
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        {resultado ? (
          <>
            <Alerta tipo={resultado.disponibilizadas ? 'sucesso' : 'info'}>{resultado.disponibilizadas} entrega(s) disponibilizada(s).</Alerta>
            <ListaIgnoradas r={resultado} />
          </>
        ) : (
          <>
            {documentos ? (
              <div className="text-sm text-texto">
                <p>{documentos.length > 1 ? 'O cliente passa a ver estes documentos e recebe um aviso só:' : 'O cliente passa a ver este documento e recebe um aviso:'}</p>
                <ul className="mt-1 list-disc pl-5">
                  {documentos.map((d) => (
                    <li key={d.id}>{d.titulo}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-texto">
                As entregas <strong>prontas para envio</strong> das rotinas selecionadas passam a ser visíveis ao cliente, que recebe a notificação. Rotinas que aguardam documentos do cliente não são alteradas.
              </p>
            )}
            {(!documentos || documentos.some((d) => d.sugestaoPendente)) && (
              <Checkbox
                rotulo="Confirmo os valores e vencimentos sugeridos pela leitura dos documentos (sem esta confirmação, entregas com sugestão pendente ficam de fora)"
                checked={confirmarSugestoes}
                onChange={(e) => setConfirmarSugestoes(e.target.checked)}
              />
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

export interface EntregaPronta {
  id: string;
  tipo: TipoEntrega;
  /** D508 — tipo do cadastro e o nome dele no dia; vazios nas entregas antigas */
  tipoEntregaId?: string | null;
  tipoNome?: string | null;
  titulo: string;
  valorCentavos: number | null;
  vencimento: string | null;
  sugestaoPendente: boolean;
  conferencia: string | null;
  /** Bloco 5: guia válida que esta nova guia substituirá ao ser disponibilizada */
  substituiEntregaId?: string | null;
}

/** Guia válida (disponível ao cliente, não substituída) — candidata a ser substituída por uma guia atualizada. */
export interface GuiaValida {
  id: string;
  titulo: string;
  /** D508 — nome do tipo no dia da entrega; vazio nas antigas */
  tipoNome?: string | null;
  vencimento: string | null;
  /** D345 — guia com pagamento informado fica guardada: nunca é substituída */
  pagamentoStatus?: string;
  /** D520 — venceu: a guia nova pede outro vencimento */
  vencida?: boolean;
  valorCentavos?: number | null;
}

/** D345 — só a guia sem pagamento informado pode ser substituída. */
export const podeSubstituir = (g: GuiaValida) => !guiaComPagamento({ tipo: 'GUIA', pagamentoStatus: g.pagamentoStatus });

/** Guia que a nova guia substitui por padrão: a primeira sem pagamento informado (D345). */
export const guiaASubstituirPadrao = (guias: GuiaValida[], sugerida?: string | null) => {
  const substituiveis = guias.filter(podeSubstituir);
  return sugerida !== undefined ? (substituiveis.some((g) => g.id === sugerida) ? sugerida : null) : (substituiveis[0]?.id ?? null);
};

/**
 * "Substituir a guia anterior" (marcado por padrão quando há uma guia válida sem pagamento).
 * D345: guia com pagamento informado não aparece como opção; o motivo fica à vista e a nova guia entra ao lado dela.
 */
export function OpcaoSubstituirGuia({ guias, valor, aoMudar }: { guias: GuiaValida[]; valor: string | null; aoMudar: (id: string | null) => void }) {
  if (guias.length === 0) return null;
  const rotulo = (g: GuiaValida) => `${g.titulo}${g.vencimento ? ` (vencimento ${formatarData(g.vencimento)})` : ''}`;
  const substituiveis = guias.filter(podeSubstituir);
  const pagas = guias.filter((g) => !podeSubstituir(g));
  return (
    <div className="rounded-lg border border-borda bg-superficie-elevada p-3 sm:col-span-2" data-testid="opcao-substituir-guia">
      {substituiveis.length > 0 && (
        <>
          <Checkbox
            rotulo={substituiveis.length === 1 ? <>Substituir a guia anterior: <strong>{rotulo(substituiveis[0])}</strong></> : 'Substituir uma guia anterior'}
            checked={!!valor}
            onChange={(e) => aoMudar(e.target.checked ? substituiveis[0].id : null)}
          />
          {substituiveis.length > 1 && valor && (
            <select className="campo-input mt-2" aria-label="Guia a substituir" value={valor} onChange={(e) => aoMudar(e.target.value)}>
              {substituiveis.map((g) => (
                <option key={g.id} value={g.id}>
                  {rotulo(g)}
                </option>
              ))}
            </select>
          )}
          <p className="mt-1 text-xs text-texto-secundario">A guia anterior fica no histórico como “substituída” (nunca é apagada) e deixa de aparecer como a guia válida para o cliente. Pedidos de nova guia são atendidos.</p>
        </>
      )}
      {pagas.length > 0 && (
        <div className={cx('text-xs text-texto-secundario', substituiveis.length > 0 && 'mt-2 border-t border-borda pt-2')} data-testid="guias-pagas-nao-substituiveis">
          <p className="flex items-start gap-1.5 font-medium text-texto">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {MENSAGEM_GUIA_COM_PAGAMENTO}: {pagas.map((g) => `“${rotulo(g)}”`).join(', ')}.
          </p>
          <p className="mt-0.5">Ela fica guardada e não pode ser substituída. Esta guia é publicada ao lado dela, como guia complementar (para cobrar um valor a mais).</p>
        </div>
      )}
    </div>
  );
}

/** D542 — o que o servidor solta junto quando a guia é publicada (a regra é a mesma de `soltarGuardadosComAGuia`). */
export const guardadosAEsperaDaGuia = <T extends { tipo: string; prontaParaEnvio: boolean; sugestaoPendente: boolean }>(entregas: T[], guiasValidas: GuiaValida[]) =>
  guiasValidas.some((g) => !g.vencida) ? [] : entregas.filter((e) => e.tipo !== 'GUIA' && e.prontaParaEnvio && !e.sugestaoPendente);

export function VaoJuntoComAGuia({ documentos }: { documentos: { id: string; titulo: string }[] }) {
  if (documentos.length === 0) return null;
  return (
    <p className="text-sm text-texto-secundario" data-testid="vao-junto-com-a-guia">
      {documentos.length === 1 ? 'Vai junto com a guia' : 'Vão junto com a guia'}: <span className="font-medium text-texto [overflow-wrap:anywhere]">{documentos.map((d) => d.titulo).join(', ')}</span>.
    </p>
  );
}

/** Revisão e disponibilização de UMA entrega pronta (confirma a sugestão de valor/vencimento). */
export const GUIA_VENCIDA_PUBLICADA = 'Guia vencida publicada. O cliente não a vê e não foi avisado.';

/**
 * D528 — o vencimento informado já passou: o Fiscal não publica; o Supervisor e o Administrador publicam com justificativa.
 * `campo` é o que a janela mostra; `impede` trava o botão de publicar.
 */
export function useGuiaVencida(passou: boolean) {
  const pode = useAuth().tem('entrega.publicarVencida');
  const [texto, setTexto] = useState('');
  const pede = passou && pode;
  const justificativa = pede ? texto.trim() : '';
  return {
    justificativa,
    impede: passou && justificativa.length < 5,
    campo: pede && (
      <CampoTexto
        rotulo="Justificativa para publicar vencida"
        value={texto}
        maxLength={500}
        onChange={(e) => setTexto(e.target.value)}
        ajuda="O cliente não vê a guia e não é avisado. O motivo fica na auditoria."
        obrigatorio
        data-testid="justificativa-vencida"
      />
    ),
  };
}

export function ModalDisponibilizarEntrega({ entrega, tributacao, competencia, guiasValidas = [], guardados = [], aoFechar, aoConcluir }: { entrega: EntregaPronta; tributacao: TributacaoEntrega; competencia: CompetenciaRef; guiasValidas?: GuiaValida[]; /** D542 — saem junto, se esta for a guia */ guardados?: { id: string; titulo: string }[]; aoFechar: () => void; aoConcluir: () => void }) {
  // D507 e D537 — os tipos da tributação, na competência da rotina. O tipo atual que não está na lista (antigo ou inativado) continua como opção
  const tipos = tiposOferecidos(useTiposEntrega().data ?? [], tributacao, competencia);
  const [tipoId, setTipoId] = useState(entrega.tipoEntregaId ?? '');
  const escolhido = tipos.find((t) => t.id === tipoId) ?? null;
  const ehGuia = (escolhido?.natureza ?? entrega.tipo) === 'GUIA';
  const [f, setF] = useState({
    titulo: entrega.titulo,
    valor: entrega.valorCentavos !== null ? (entrega.valorCentavos / 100).toFixed(2).replace('.', ',') : '',
    vencimento: entrega.vencimento?.slice(0, 10) ?? '',
  });
  // D527 — guia vencida não aparece para o cliente
  const vencimentoPassado = ehGuia && !!f.vencimento && f.vencimento < hojeIso();
  const vencida = useGuiaVencida(vencimentoPassado);
  // D345: a sugestão da importação vale só enquanto a guia anterior continua sem pagamento informado
  const [substitui, setSubstitui] = useState<string | null>(guiaASubstituirPadrao(guiasValidas, entrega.substituiEntregaId ?? null));
  const toast = useToast();
  const m = useMutation({
    mutationFn: async () => {
      await api.patch(`/interno/entregas/${entrega.id}`, {
        ...(escolhido && escolhido.id !== entrega.tipoEntregaId ? { tipoEntregaId: escolhido.id } : {}),
        titulo: f.titulo.trim(),
        valorCentavos: parseMoeda(f.valor),
        vencimento: f.vencimento || null,
        confirmarSugestao: true,
        substituiEntregaId: ehGuia ? substitui : null,
      });
      return api.post<ResultadoDisponibilizacao>(`/interno/entregas/${entrega.id}/disponibilizar`, { confirmarSugestao: true, ...(vencida.justificativa ? { justificativa: vencida.justificativa } : {}) });
    },
    onSuccess: () => {
      toast('sucesso', vencimentoPassado ? GUIA_VENCIDA_PUBLICADA : 'Entrega disponibilizada. O cliente foi notificado.');
      aoConcluir();
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Revisar e disponibilizar"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao variante="sucesso" icone={<Send className="h-4 w-4" />} carregando={m.isPending} disabled={f.titulo.trim().length < 2 || vencida.impede} onClick={() => m.mutate()}>
            Publicar para o cliente
          </Botao>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && <Alerta tipo="erro" className="sm:col-span-2">{mensagemErro(m.error)}</Alerta>}
        {entrega.sugestaoPendente && (
          <Alerta tipo="aviso" className="sm:col-span-2">
            Valor e vencimento foram lidos do documento. Confira antes de disponibilizar: eles aparecem para o cliente.
          </Alerta>
        )}
        {entrega.conferencia === 'APENAS_NOME' && (
          <Alerta tipo="info" className="sm:col-span-2">
            Documento conferido apenas pelo nome do arquivo (sem texto legível no PDF). Abra o arquivo e confira a empresa e o período.
          </Alerta>
        )}
        <CampoSelect rotulo="Tipo" value={escolhido?.id ?? ''} onChange={(e) => setTipoId(e.target.value)}>
          {!tipos.some((t) => t.id === entrega.tipoEntregaId) && <option value="">{nomeTipoEntrega(entrega)}</option>}
          <OpcoesTipoEntrega tipos={tipos} grupo={ROTULO_TRIBUTACAO_ENTREGA[tributacao]} />
        </CampoSelect>
        <Campo rotulo="Título" value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} obrigatorio />
        <Campo rotulo="Valor" inputMode="decimal" placeholder="0,00" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} ajuda={parseMoeda(f.valor) !== null ? formatarMoeda(parseMoeda(f.valor)) : undefined} />
        <Campo
          rotulo="Vencimento"
          type="date"
          value={f.vencimento}
          onChange={(e) => setF({ ...f, vencimento: e.target.value })}
          ajuda={vencimentoPassado ? 'Esta data já passou: o cliente não veria a guia. Informe uma data de hoje em diante ou publique a guia atualizada.' : undefined}
        />
        {vencida.campo && <div className="sm:col-span-2">{vencida.campo}</div>}
        {ehGuia && <OpcaoSubstituirGuia guias={guiasValidas} valor={substitui} aoMudar={setSubstitui} />}
        {ehGuia && !vencimentoPassado && <VaoJuntoComAGuia documentos={guardados.filter((g) => g.id !== entrega.id)} />}
      </div>
    </Modal>
  );
}

export interface RastreioEntrega {
  publicadoEm: string;
  publicadoPor: { nome: string } | null;
  disponibilizadaEm: string | null;
  disponibilizadaPor: { nome: string } | null;
  notificadaEm: string | null;
  visualizadaEm: string | null;
  visualizadaPor: { nome: string } | null;
  baixadaEm: string | null;
  baixadaPor: { nome: string } | null;
  downloads: number;
  /** Primeira vez que o cliente abriu o arquivo (pré-visualizar ou baixar) */
  abertaEm?: string | null;
  canceladaEm: string | null;
  confirmacoes: { id: string; criadoEm: string; ip: string | null; usuario: { nome: string; email: string } }[];
}

/**
 * Linha do tempo da entrega (Bloco 2.4): cada estado registrado separadamente, com data/hora e usuário.
 * Download NÃO é confirmação de recebimento.
 */
export function LinhaDoTempoEntrega({ e }: { e: RastreioEntrega }) {
  const primeiraConfirmacao = e.confirmacoes[0];
  const passos: { rotulo: string; data: string | null; quem?: string | null; extra?: string }[] = [
    { rotulo: e.disponibilizadaEm ? 'Identificada / preparada' : 'Pronta para envio', data: e.publicadoEm, quem: e.publicadoPor?.nome },
    { rotulo: 'Disponibilizada ao cliente', data: e.disponibilizadaEm, quem: e.disponibilizadaPor?.nome ?? (e.disponibilizadaEm ? 'automático' : null) },
    { rotulo: 'Cliente notificado', data: e.notificadaEm },
    { rotulo: 'Visualizada pelo cliente', data: e.visualizadaEm, quem: e.visualizadaPor?.nome },
    { rotulo: 'Aberta pelo cliente', data: e.abertaEm ?? e.baixadaEm ?? null },
    { rotulo: 'Baixada pelo cliente', data: e.baixadaEm, quem: e.baixadaPor?.nome, extra: e.downloads ? `${e.downloads} download(s)` : undefined },
    {
      rotulo: 'Recebimento confirmado',
      data: primeiraConfirmacao?.criadoEm ?? null,
      quem: e.confirmacoes.map((c) => `${c.usuario.nome}${c.ip ? ` (IP ${c.ip})` : ''}`).join('; ') || null,
    },
  ];
  return (
    <>
      {primeiraConfirmacao && (
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-sucesso-fundo px-2 py-1 text-xs font-medium text-sucesso" data-testid="recebimento-confirmado-equipe">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
          Recebimento confirmado por {primeiraConfirmacao.usuario.nome} · {formatarDataHora(primeiraConfirmacao.criadoEm)}
          {e.confirmacoes.length > 1 && ` (e mais ${e.confirmacoes.length - 1})`}
        </p>
      )}
      <LinhaDoTempoPassos passos={passos} />
    </>
  );
}

function LinhaDoTempoPassos({ passos }: { passos: { rotulo: string; data: string | null; quem?: string | null; extra?: string }[] }) {
  return (
    <ol className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2 lg:grid-cols-3">
      {passos.map((p) => (
        <li key={p.rotulo} className={cx('flex items-start gap-1.5', !p.data && 'text-texto-terciario')}>
          {p.data ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sucesso" aria-hidden /> : <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />}
          <span>
            <span className={cx('font-medium', p.data ? 'text-texto' : '')}>{p.rotulo}</span>
            {p.data ? (
              <span className="block text-texto-secundario">
                {formatarDataHora(p.data)}
                {p.quem ? ` · ${p.quem}` : ''}
                {p.extra ? ` · ${p.extra}` : ''}
              </span>
            ) : (
              <span className="block">ainda não</span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function textoVencimento(v: string | null) {
  return v ? `vence ${formatarData(v)}` : '';
}
