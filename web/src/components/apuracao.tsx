import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Check, CheckCircle2, CircleAlert, CircleDashed, CircleX, FileSearch, Lock, Undo2 } from 'lucide-react';
import {
  ROTULO_CURTO_ETAPA_APURACAO,
  ROTULO_ETAPA_APURACAO,
  TOTAL_ETAPAS_APURACAO,
  etapaAtualDaApuracao,
  mostrarProgressoApuracao,
  rotuloProgressoApuracao,
  type ArquivoConferido,
  type ConferenciaArquivos,
  type EtapaApuracao,
  type LinhaDoTempoApuracao,
} from '@shared/apuracao';
import { api, mensagemErro } from '../lib/api';
import { formatarDataHora } from '../lib/formato';
import { Alerta, Botao, CampoTexto, Cartao, cx, Modal, useToast } from './ui';

/**
 * D500 — linha do tempo da apuração, só da equipe: 5 etapas confirmadas uma por vez ("Feito"). Na tela da rotina fica a
 * lista inteira; no Painel e em Minhas atividades, só o progresso ("3 de 5").
 */

const descricaoProgresso = (feitas: number) => {
  const atual = etapaAtualDaApuracao(feitas);
  return `Apuração: ${rotuloProgressoApuracao(feitas)} etapas${atual ? `. Agora: ${ROTULO_ETAPA_APURACAO[atual]}` : ', todas concluídas'}`;
};

/** "3 de 5", com cinco risquinhos. Rotina já entregue sem nenhuma etapa marcada não mostra nada. */
export function ProgressoApuracao({ feitas, status, comEtapa }: { feitas: number; status: string; /** Diz também qual é a etapa de agora */ comEtapa?: boolean }) {
  if (!mostrarProgressoApuracao({ status, feitas })) return null;
  const atual = etapaAtualDaApuracao(feitas);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-xs text-texto-secundario" title={descricaoProgresso(feitas)} data-testid="progresso-apuracao">
      <span className="inline-flex gap-0.5" aria-hidden>
        {Array.from({ length: TOTAL_ETAPAS_APURACAO }, (_, i) => (
          <span key={i} className={cx('h-1.5 w-2.5 rounded-full', i < feitas ? 'bg-sucesso-faixa' : 'bg-borda-forte')} />
        ))}
      </span>
      <span className="whitespace-nowrap">
        <span className="sr-only">Apuração: </span>
        {rotuloProgressoApuracao(feitas)}
      </span>
      {comEtapa && atual && <span>· {ROTULO_CURTO_ETAPA_APURACAO[atual]}</span>}
    </span>
  );
}

/** O "Feito" da etapa atual: usado pelo botão da lista e pelo da barra de ações do celular. `D` é o detalhe da rotina. */
export function useMarcarEtapa<D>(rotinaId: string, { aoConcluir, aoFalhar }: { aoConcluir: (detalhe: D) => void; aoFalhar: () => void }) {
  const toast = useToast();
  return useMutation({
    mutationFn: ({ etapa, justificativa }: { etapa: EtapaApuracao; justificativa?: string }) => api.post<D>(`/interno/rotinas/${rotinaId}/apuracao/${etapa}/feito`, justificativa ? { justificativa } : {}),
    onSuccess: (detalhe, { etapa }) => {
      toast('sucesso', `Etapa concluída: ${ROTULO_ETAPA_APURACAO[etapa]}.`);
      aoConcluir(detalhe);
    },
    // Alguém marcou antes ou o arquivo não confere: a tela recarrega para mostrar como está
    onError: (e) => {
      toast('erro', mensagemErro(e));
      aoFalhar();
    },
  });
}

/** Por que a etapa atual ainda não pode ser marcada (só a verificação dos arquivos tem condição). */
export const motivoDoBloqueio = (linha: LinhaDoTempoApuracao): string | null => (etapaAtualDaApuracao(linha.feitas) === 'ARQUIVOS' && !linha.arquivos?.ok ? (linha.arquivos?.motivo ?? null) : null);

const ICONE_ARQUIVO = {
  CONFERE: { Icone: CheckCircle2, cor: 'text-sucesso', texto: 'CNPJ e mês conferem' },
  NAO_CONFERE: { Icone: CircleX, cor: 'text-perigo', texto: null },
  INCOMPLETO: { Icone: CircleAlert, cor: 'text-atencao', texto: null },
  NAO_LIDO: { Icone: CircleAlert, cor: 'text-atencao', texto: null },
} satisfies Record<ArquivoConferido['situacao'], { Icone: typeof CheckCircle2; cor: string; texto: string | null }>;

/** O que o sistema leu em cada arquivo da entrega, e o motivo quando ainda não dá para concluir. */
function VerificacaoDosArquivos({ conferencia, concluida, justificada }: { conferencia: ConferenciaArquivos; concluida: boolean; /** D541 — concluída sem conferir: só um arquivo de outra empresa ou mês merece aviso */ justificada: boolean }) {
  const { arquivos } = conferencia;
  const ok = conferencia.ok || (justificada && conferencia.justificavel);
  return (
    <div className="mt-2 space-y-2" data-testid="verificacao-arquivos">
      {arquivos.length === 0 && !concluida && (
        <p className="flex items-start gap-1.5 text-sm text-texto-secundario">
          <FileSearch className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{conferencia.motivo}</span>
        </p>
      )}
      {!ok && arquivos.length > 0 && (
        <Alerta tipo="aviso" titulo={concluida ? 'Os arquivos mudaram depois desta verificação' : 'Ainda não dá para concluir'}>
          {arquivos.some((a) => a.situacao === 'NAO_CONFERE') ? 'Há arquivo que não é desta rotina.' : 'Não deu para confirmar o CNPJ e o mês da rotina.'}
        </Alerta>
      )}
      {arquivos.length > 0 && (
        <ul className="space-y-1 text-sm">
          {arquivos.map((a) => {
            const { Icone, cor, texto } = ICONE_ARQUIVO[a.situacao];
            return (
              <li key={a.id} className="flex items-start gap-1.5" data-testid="arquivo-conferido" data-situacao={a.situacao}>
                <Icone className={cx('mt-0.5 h-4 w-4 shrink-0', cor)} aria-hidden />
                <span className="min-w-0">
                  <span className="font-medium break-all text-texto">{a.nome}</span>
                  <span className="block text-xs text-texto-secundario">{texto ?? a.motivos.join('; ')}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function LinhaDoTempoDaApuracao({
  linha,
  botaoNaLista,
  marcando,
  aoMarcar,
  aoJustificar,
  aoDesfazer,
}: {
  linha: LinhaDoTempoApuracao;
  /** No celular, o "Feito" fica na barra de ações, perto do polegar (D343); no resto, na própria etapa */
  botaoNaLista: boolean;
  marcando: boolean;
  aoMarcar: (etapa: EtapaApuracao) => void;
  /** D541 — concluir a verificação dos arquivos sem o sistema ter conseguido ler */
  aoJustificar: () => void;
  aoDesfazer: (etapa: EtapaApuracao) => void;
}) {
  const bloqueio = motivoDoBloqueio(linha);
  return (
    <Cartao
      titulo="Linha do tempo da apuração"
      semPadding
      acoes={
        <span className="text-sm font-medium text-texto-secundario" data-testid="progresso-da-rotina">
          {rotuloProgressoApuracao(linha.feitas)}
        </span>
      }
    >
      <ol data-testid="linha-do-tempo-apuracao">
        {linha.etapas.map((e, i) => {
          const atual = e.situacao === 'ATUAL';
          const concluida = e.situacao === 'CONCLUIDA';
          const ultima = i === linha.etapas.length - 1;
          const desfazer = concluida && i === linha.feitas - 1 && linha.podeDesfazer;
          return (
            <li
              key={e.etapa}
              className={cx('flex gap-3 px-4', atual && 'bg-destaque-suave', i === 0 && 'pt-1', ultima && 'rounded-b-2xl pb-1')}
              aria-current={atual ? 'step' : undefined}
              data-testid={`etapa-${e.etapa}`}
              data-situacao={e.situacao}
            >
              {/* Trilho: o ponto da etapa e a linha até a próxima */}
              <span className="relative flex w-6 shrink-0 justify-center" aria-hidden>
                <span
                  className={cx(
                    'mt-2.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                    concluida ? 'bg-sucesso-solido text-white' : atual ? 'bg-destaque text-sobre-destaque' : 'border border-borda-forte text-texto-terciario',
                  )}
                >
                  {concluida ? <Check className="h-3.5 w-3.5" /> : atual ? i + 1 : <Lock className="h-3 w-3" />}
                </span>
                {!ultima && <span className={cx('absolute top-9 -bottom-2 w-px', concluida ? 'bg-sucesso-faixa' : 'bg-borda-forte')} />}
              </span>
              <div className="min-w-0 flex-1 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <div className="min-w-0">
                    <p className={cx('text-sm', atual ? 'font-semibold text-texto' : concluida ? 'font-medium text-texto' : 'text-texto-secundario')}>
                      <span className="sr-only">{`Etapa ${i + 1}, ${concluida ? 'feita' : atual ? 'a fazer agora' : 'bloqueada'}: `}</span>
                      {e.rotulo}
                    </p>
                    {concluida && (
                      <p className="text-xs text-texto-secundario">
                        {formatarDataHora(e.concluidaEm as string | null)}
                        {e.concluidaPor ? ` · ${e.concluidaPor}` : ''}
                      </p>
                    )}
                    {e.situacao === 'BLOQUEADA' && i === linha.feitas + 1 && <p className="text-xs text-texto-secundario">Libera depois da etapa anterior</p>}
                  </div>
                  {atual && linha.podeMarcar && botaoNaLista && (
                    <Botao className="min-h-11" icone={<Check className="h-4 w-4" />} carregando={marcando} disabled={!!bloqueio} onClick={() => aoMarcar(e.etapa)} aria-label={`Feito: ${e.rotulo}`} data-testid="feito">
                      Feito
                    </Botao>
                  )}
                  {desfazer && (
                    <Botao variante="fantasma" tamanho="sm" className="min-h-11" icone={<Undo2 className="h-4 w-4" />} onClick={() => aoDesfazer(e.etapa)} aria-label={`Desfazer: ${e.rotulo}`} data-testid="desfazer-etapa">
                      Desfazer
                    </Botao>
                  )}
                </div>
                {e.justificativa && (
                  <p className="mt-1 text-xs break-words text-texto-secundario" data-testid="etapa-justificada">
                    Concluída com justificativa, sem a conferência do sistema: “{e.justificativa}”
                  </p>
                )}
                {e.etapa === 'ARQUIVOS' && linha.arquivos && (atual || concluida) && <VerificacaoDosArquivos conferencia={linha.arquivos} concluida={concluida} justificada={!!e.justificativa} />}
                {e.etapa === 'ARQUIVOS' && atual && linha.podeMarcar && linha.arquivos?.justificavel &&
                  (linha.podeJustificar ? (
                    <Botao variante="secundario" className="mt-2 min-h-11" onClick={aoJustificar} data-testid="concluir-com-justificativa">
                      Concluir com justificativa
                    </Botao>
                  ) : (
                    <p className="mt-2 text-sm text-texto-secundario">Se o arquivo estiver certo, o Supervisor ou o Administrador pode concluir com justificativa.</p>
                  ))}
                {atual && !linha.podeMarcar && (
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-texto-secundario">
                    <CircleDashed className="h-3.5 w-3.5" aria-hidden /> A fazer agora
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Cartao>
  );
}

/** D540 e D541 — a etapa que só é marcada com justificativa: falta documento do cliente, ou o sistema não leu os arquivos. */
export function ModalJustificarEtapa<D>({ rotinaId, etapa, porque, aoFechar, aoConcluir }: { rotinaId: string; etapa: EtapaApuracao; porque: string; aoFechar: () => void; aoConcluir: (detalhe: D) => void }) {
  const [justificativa, setJustificativa] = useState('');
  const m = useMarcarEtapa<D>(rotinaId, {
    aoConcluir: (detalhe) => {
      aoConcluir(detalhe);
      aoFechar();
    },
    aoFalhar: () => {},
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={ROTULO_ETAPA_APURACAO[etapa]}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Voltar
          </Botao>
          <Botao carregando={m.isPending} disabled={justificativa.trim().length < 5} onClick={() => m.mutate({ etapa, justificativa: justificativa.trim() })}>
            Marcar como feito
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-texto-secundario">{porque}</p>
        <CampoTexto rotulo="Justificativa" value={justificativa} onChange={(ev) => setJustificativa(ev.target.value)} obrigatorio maxLength={500} ajuda="Mínimo de 5 caracteres. Fica na auditoria, e o cliente não vê." />
      </div>
    </Modal>
  );
}

/** D502 — desfaz a última etapa marcada, com motivo (Supervisor ou Administrador). */
export function ModalDesfazerEtapa<D>({ rotinaId, etapa, aoFechar, aoConcluir, aoFalhar }: { rotinaId: string; etapa: EtapaApuracao; aoFechar: () => void; aoConcluir: (detalhe: D) => void; aoFalhar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post<D>(`/interno/rotinas/${rotinaId}/apuracao/desfazer`, { etapa, motivo }),
    onSuccess: (detalhe) => {
      toast('sucesso', `Etapa desfeita: ${ROTULO_ETAPA_APURACAO[etapa]}.`);
      aoConcluir(detalhe);
      aoFechar();
    },
    onError: aoFalhar,
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Desfazer a última etapa"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Voltar
          </Botao>
          <Botao carregando={m.isPending} disabled={motivo.trim().length < 5} onClick={() => m.mutate()}>
            Desfazer etapa
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <p className="text-sm text-texto-secundario">
          “{ROTULO_ETAPA_APURACAO[etapa]}” volta a ser a etapa a fazer. Quem desfez, quando e o motivo ficam registrados na auditoria.
        </p>
        <CampoTexto rotulo="Motivo" value={motivo} onChange={(ev) => setMotivo(ev.target.value)} obrigatorio ajuda="Mínimo de 5 caracteres. O cliente não vê." />
      </div>
    </Modal>
  );
}
