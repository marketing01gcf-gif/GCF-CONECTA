import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FolderInput } from 'lucide-react';
import { api, mensagemErro } from '../../../lib/api';
import { formatarDataHora } from '../../../lib/formato';
import { REGIMES, ROTULO_REGIME, ROTULO_STATUS_ROTINA, STATUS_ROTINA, type Regime } from '@shared/dominio';
import { chave, competenciaAnterior, rotuloDeChave, useCompetencias } from '../../../lib/competencias';
import { Alerta, Botao, CabecalhoPagina, CampoSelect, Cartao, Carregando, cx, Dica, EstadoVazio, TabelaResponsiva } from '../../../components/ui';
import { ESTILO_SITUACAO_COMPETENCIA, LegendaSituacaoCompetencia, SeloSituacaoCompetencia } from '../../../components/situacaoCompetencia';

export function Competencias() {
  const comps = useCompetencias();
  const qc = useQueryClient();
  const [competencia, setCompetencia] = useState(competenciaAnterior());
  const [regime, setRegime] = useState<Regime | ''>('');
  const m = useMutation({
    mutationFn: () =>
      api.post<{ competencia: { rotulo: string }; criadas: number; jaExistentes: number; foraDaPeriodicidade: number }>('/interno/competencias/abrir', {
        competencia,
        regime: regime || null,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['interno'] }),
  });

  // Opções: 12 meses para trás e 2 para frente
  const opcoes: string[] = [];
  const base = new Date();
  for (let i = -2; i <= 12; i++) {
    const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
    opcoes.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }

  return (
    <>
      <CabecalhoPagina titulo="Competências" subtitulo="Abrir a competência gera as rotinas (e as solicitações de documentos) de todas as empresas ativas." />
      <div className="grid gap-5 lg:grid-cols-3">
        <Cartao titulo="Abrir competência">
          <div className="space-y-3">
            {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
            {m.data && (
              <Alerta tipo="sucesso" titulo={`Competência ${m.data.competencia.rotulo}`}>
                {m.data.criadas} rotina(s) criada(s). {m.data.jaExistentes > 0 && `${m.data.jaExistentes} já existiam (não foram duplicadas). `}
                {m.data.foraDaPeriodicidade > 0 && `${m.data.foraDaPeriodicidade} fora da periodicidade.`}
              </Alerta>
            )}
            <CampoSelect rotulo="Competência" value={competencia} onChange={(e) => setCompetencia(e.target.value)}>
              {opcoes.map((o) => (
                <option key={o} value={o}>
                  {rotuloDeChave(o)}
                </option>
              ))}
            </CampoSelect>
            <CampoSelect rotulo="Empresas" value={regime} onChange={(e) => setRegime(e.target.value as Regime | '')}>
              <option value="">Todas as empresas ativas</option>
              {REGIMES.map((r) => (
                <option key={r} value={r}>
                  Somente {ROTULO_REGIME[r]}
                </option>
              ))}
            </CampoSelect>
            <Botao className="w-full" icone={<FolderInput className="h-4 w-4" />} carregando={m.isPending} onClick={() => m.mutate()}>
              Abrir {rotuloDeChave(competencia)}
            </Botao>
            <p className="text-xs text-texto-secundario">
              Pode ser executado mais de uma vez: só cria o que ainda não existe (por exemplo, rotinas de empresas cadastradas depois). A abertura automática no dia 1º pode ser ligada em Configurações.
            </p>
          </div>
        </Cartao>

        <Cartao titulo="Situação das competências" className="lg:col-span-2" semPadding>
          {comps.isLoading ? (
            <Carregando />
          ) : !comps.data?.length ? (
            <EstadoVazio titulo="Nenhuma competência aberta" />
          ) : (
            <>
              <div className="border-b border-borda px-4 py-2.5">
                <LegendaSituacaoCompetencia />
              </div>
              <TabelaResponsiva>
                <table className="tabela tabular-nums">
                  <thead>
                    <tr>
                      <th>Competência</th>
                      <th>Situação</th>
                      <th>Rotinas concluídas</th>
                      <th>Aberta em</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borda">
                    {comps.data.map((c) => (
                      <tr key={c.id} data-testid="linha-competencia">
                        <td className={cx('border-l-[3px]', ESTILO_SITUACAO_COMPETENCIA[c.situacao].borda)}>
                          <Link to={`/interno/painel?competencia=${chave(c)}`} className="link font-medium">
                            {c.rotulo}
                          </Link>
                        </td>
                        <td>
                          <SeloSituacaoCompetencia situacao={c.situacao} />
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-24 shrink-0 overflow-hidden rounded-xs bg-borda sm:w-32" aria-hidden>
                              <div className={cx('h-full', ESTILO_SITUACAO_COMPETENCIA[c.situacao].barra)} style={{ width: `${c.total ? (c.concluidas / c.total) * 100 : 0}%` }} />
                            </div>
                            <span>
                              {c.concluidas} de {c.total}
                            </span>
                            <Dica
                              rotulo={`Rotinas de ${c.rotulo} por status`}
                              className="text-texto-secundario"
                              texto={
                                <span className="block space-y-0.5">
                                  {STATUS_ROTINA.filter((s) => c.porStatus[s]).map((s) => (
                                    <span key={s} className="block">
                                      {ROTULO_STATUS_ROTINA[s]}: {c.porStatus[s]}
                                    </span>
                                  ))}
                                  {c.total === 0 && 'Nenhuma rotina nesta competência.'}
                                </span>
                              }
                            />
                          </div>
                          {c.atrasadas > 0 && <p className="text-xs font-medium text-perigo">{c.atrasadas === 1 ? '1 fora do prazo' : `${c.atrasadas} fora do prazo`}</p>}
                        </td>
                        <td className="text-xs">{formatarDataHora(c.abertaEm)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TabelaResponsiva>
            </>
          )}
        </Cartao>
      </div>
    </>
  );
}
