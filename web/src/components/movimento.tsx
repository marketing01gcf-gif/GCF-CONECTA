import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MOTIVOS } from '@shared/motivos';
import { api, mensagemErro } from '../lib/api';
import { formatarDataHora } from '../lib/formato';
import { CampoMotivo } from './motivo';
import { Alerta, Badge, Botao, Cartao, Carregando, Modal, TabelaResponsiva } from './ui';

/**
 * 8.11 — Empresa sem movimento (SÓ equipe interna; nada disto aparece para o cliente).
 * Cartão da rotina (marcar/desmarcar com motivo) e cartão da ficha da empresa.
 */

export interface SequenciaSemMovimento {
  meses: number;
  desde: string;
  ate: string;
}

export interface MovimentoCompetenciaInfo {
  competencia: string;
  semMovimento: boolean | null;
  origem: 'IMPORTACAO' | 'MANUAL' | null;
  motivo: string | null;
  alteradoPor: string | null;
  atualizadoEm: string | null;
  alerta: SequenciaSemMovimento | null;
  mesesParaAlerta: number;
}

/** "2026-11" → "11/2026" */
export function rotuloAAAAMM(c: string) {
  const [a, m] = c.split('-');
  return `${m}/${a}`;
}

export function textoSequencia(s: SequenciaSemMovimento) {
  return `${s.meses} competências seguidas (${rotuloAAAAMM(s.desde)} a ${rotuloAAAAMM(s.ate)})`;
}

const ROTULO_ORIGEM: Record<string, string> = { IMPORTACAO: 'arquivo da automação', MANUAL: 'marcado pela equipe' };

/** D546 — na aba Rotina da janela da empresa: só a situação e o botão. Vale para a empresa no mês inteiro. */
export function MovimentoDoMes({ rotinaId, movimento: m, podeAlterar }: { rotinaId: string; movimento: MovimentoCompetenciaInfo; podeAlterar: boolean }) {
  const [modal, setModal] = useState(false);
  const semMovimento = m.semMovimento === true;
  // D549 — quem só consulta não lê a pergunta: aparece o que foi marcado, ou nada
  if (!podeAlterar && !semMovimento && !m.alerta) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-1" data-testid="movimento-do-mes">
      <p className="min-w-0 flex-1 basis-56 text-sm text-texto-secundario">
        {semMovimento ? (
          <>
            <Badge cor="ambar">Sem movimento neste mês</Badge> {m.alteradoPor ?? (m.origem && ROTULO_ORIGEM[m.origem])}
            {m.motivo && `: ${m.motivo}`}
          </>
        ) : (
          podeAlterar && 'A empresa não teve movimento no mês?'
        )}
        {m.alerta && <span className="block text-atencao">Sem movimento há {textoSequencia(m.alerta)}.</span>}
      </p>
      {podeAlterar && (
        <Botao tamanho="sm" variante="secundario" className="min-h-11 sm:min-h-8" onClick={() => setModal(true)} data-testid={semMovimento ? 'desmarcar-sem-movimento' : 'marcar-sem-movimento'}>
          {semMovimento ? 'Desmarcar (teve movimento)' : 'Sem movimento neste mês'}
        </Botao>
      )}
      {modal && <ModalMovimento rotinaId={rotinaId} semMovimento={!semMovimento} competencia={m.competencia} aoFechar={() => setModal(false)} />}
    </div>
  );
}

function ModalMovimento({ rotinaId, semMovimento, competencia, aoFechar }: { rotinaId: string; semMovimento: boolean; competencia: string; aoFechar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const qc = useQueryClient();
  const mut = useMutation({
    mutationFn: () => api.post(`/interno/rotinas/${rotinaId}/movimento`, { semMovimento, motivo }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={semMovimento ? `Marcar ${rotuloAAAAMM(competencia)} sem movimento` : `Desmarcar ${rotuloAAAAMM(competencia)} (teve movimento)`}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Voltar
          </Botao>
          <Botao carregando={mut.isPending} disabled={mut.isPending || motivo.trim().length < 5} onClick={() => mut.mutate()} data-testid="confirmar-movimento">
            Confirmar
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {mut.error && <Alerta tipo="erro">{mensagemErro(mut.error)}</Alerta>}
        <p className="text-sm text-texto-secundario">
          Vale para a empresa nesta competência (todas as rotinas). A marcação da equipe prevalece sobre o arquivo da automação e fica na auditoria.
        </p>
        <CampoMotivo opcoes={semMovimento ? MOTIVOS.MARCAR_SEM_MOVIMENTO : MOTIVOS.DESMARCAR_SEM_MOVIMENTO} valor={motivo} aoMudar={setMotivo} />
      </div>
    </Modal>
  );
}

interface SituacaoEmpresa {
  mesesParaAlerta: number;
  sequencia: (SequenciaSemMovimento & { competencias: string[] }) | null;
  alerta: boolean;
  marcacoes: { competencia: string; rotulo: string; semMovimento: boolean; origem: string; motivo: string | null; alteradoPor: string | null; atualizadoEm: string }[];
}

export function useMovimentoEmpresa(empresaId: string) {
  return useQuery({
    queryKey: ['interno', 'empresa', empresaId, 'movimento'],
    queryFn: () => api.get<SituacaoEmpresa>(`/interno/empresas/${empresaId}/movimento`),
  });
}

export function CartaoMovimentoEmpresa({ empresaId }: { empresaId: string }) {
  const { data, isLoading } = useMovimentoEmpresa(empresaId);
  return (
    <Cartao titulo="Movimento (uso interno)" semPadding>
      {isLoading || !data ? (
        <Carregando />
      ) : (
        <div data-testid="ficha-movimento">
          <div className="px-4 pt-3">
            {data.alerta && data.sequencia ? (
              <Alerta tipo="aviso" titulo={`Sem movimento há ${data.sequencia.meses} meses`}>
                {textoSequencia(data.sequencia)}. O responsável fiscal foi avisado. O cliente não vê este aviso.
              </Alerta>
            ) : (
              <p className="text-sm text-texto-secundario">
                {data.sequencia ? `Sem movimento: ${textoSequencia(data.sequencia)} — ainda abaixo do alerta (${data.mesesParaAlerta} seguidas).` : 'Sem sequência de competências sem movimento.'}
              </p>
            )}
          </div>
          {data.marcacoes.length > 0 && (
            <TabelaResponsiva>
              <table className="tabela mt-2">
                <thead>
                  <tr>
                    <th>Competência</th>
                    <th>Situação</th>
                    <th>Origem</th>
                    <th>Motivo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data.marcacoes.map((m) => (
                    <tr key={m.competencia}>
                      <td>{m.rotulo}</td>
                      <td>{m.semMovimento ? <Badge cor="ambar">Sem movimento</Badge> : <Badge cor="verde">Com movimento</Badge>}</td>
                      <td className="text-xs">
                        {ROTULO_ORIGEM[m.origem] ?? m.origem}
                        {m.alteradoPor && m.origem === 'MANUAL' && ` · ${m.alteradoPor}`}
                        <span className="block text-texto-terciario">{formatarDataHora(m.atualizadoEm)}</span>
                      </td>
                      <td className="text-xs">{m.motivo ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TabelaResponsiva>
          )}
          <p className="px-4 py-3 text-xs text-texto-secundario">
            Regra: {data.mesesParaAlerta} ou mais competências seguidas sem movimento. Fonte: arquivo sem_movimento.csv da automação ou marcação na rotina da competência.
          </p>
        </div>
      )}
    </Cartao>
  );
}
