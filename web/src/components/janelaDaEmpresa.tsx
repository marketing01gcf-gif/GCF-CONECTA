import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FilePlus2, Send, TriangleAlert, Upload } from 'lucide-react';
import type { ChecklistDaEmpresa, RespostaChecklistEmpresas } from '@shared/checklistEmpresa';
import { useAuth } from '../auth/AuthContext';
import { api, qs } from '../lib/api';
import { formatarCnpj, formatarData } from '../lib/formato';
import type { DocumentoDaApuracao } from '../lib/tiposRotinas';
import { ModalNovaSolicitacao } from '../pages/interno/documentos/SolicitacoesRotina';
import type { DetalheInterno } from '../pages/interno/RotinaExecucao';
import { AcoesArquivo } from './arquivos';
import { ChecklistDaEmpresaAberta, rotuloMes } from './checklistEmpresas';
import { ListaDeDocumentosDaApuracao, useDispensarDocumento } from './documentosDaApuracao';
import { ModalDisponibilizarLote } from './entregas';
import { AvisosDasGuias } from './guiasVencidas';
import { ModalPublicar } from './janelasDaRotina';
import { BadgeStatusRotina } from './status';
import { Abas, Botao, Carregando, Dica, EstadoErro, EstadoVazio, Modal } from './ui';

/**
 * D519 — a janela que abre ao clicar numa empresa em Minhas atividades. Só o que a pessoa preenche: a linha do tempo da
 * apuração, com um botão em cada passo, e os documentos de cada rotina do mês. O que é publicado aqui vai pelo mesmo caminho
 * da tela da rotina, e aparece na página do cliente na hora. O resto (datas, evidência, histórico...) continua na rotina.
 */
export interface EmpresaAberta {
  id: string;
  razaoSocial: string;
  cnpj: string;
  /** AAAA-MM, o mês em que a janela abre primeiro */
  meses: string[];
}

type Acao = { tipo: 'anexar'; rotina: DetalheInterno; documento: DocumentoDaApuracao | null } | { tipo: 'publicar'; rotina: DetalheInterno } | { tipo: 'pedir'; rotina: DetalheInterno };

const prontasDa = (r: DetalheInterno) => r.entregas.filter((e) => e.prontaParaEnvio);

export function JanelaDaEmpresa({ empresa, checklist: daLista, aoFechar }: { empresa: EmpresaAberta; checklist: RespostaChecklistEmpresas | null; aoFechar: () => void }) {
  const cache = useQueryClient();
  const veTudo = useAuth().tem('carteira.visualizarTudo');
  const [aba, setAba] = useState<'etapas' | 'documentos'>('etapas');
  const [mes, setMes] = useState(empresa.meses[0]);
  const [acao, setAcao] = useState<Acao | null>(null);
  // O mês da lista já está carregado; os outros (uma guia atrasada, por exemplo) são buscados aqui
  const naLista = daLista?.competencia === mes;
  const consulta = useQuery({
    queryKey: ['interno', 'checklist-empresas', veTudo, mes, ''],
    queryFn: () => api.get<RespostaChecklistEmpresas>(`/interno/checklist-empresas${qs({ todas: veTudo, competencia: mes })}`),
    enabled: !naLista,
  });
  const checklist = (naLista ? daLista : consulta.data)?.itens.find((e) => e.id === empresa.id);
  const faltam = checklist ? checklist.documentos.total - checklist.documentos.anexados : 0;
  // Publicar mexe na lista, no resumo, no menu e na própria rotina
  const atualizar = () => cache.invalidateQueries({ queryKey: ['interno'] });
  const fecharAcao = () => setAcao(null);

  return (
    <>
      <Modal aberto aoFechar={aoFechar} titulo={empresa.razaoSocial} largura="lg" testid="janela-empresa">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-texto-secundario">
          <span>
            <span className="whitespace-nowrap">{formatarCnpj(empresa.cnpj)}</span>
            {empresa.meses.length === 1 && ` · ${rotuloMes(mes)}`}
          </span>
          {empresa.meses.length > 1 && (
            <select className="campo-input min-h-11 w-32" aria-label="Mês" value={mes} onChange={(e) => setMes(e.target.value)} data-testid="mes-da-janela">
              {empresa.meses.map((m) => (
                <option key={m} value={m}>
                  {rotuloMes(m)}
                </option>
              ))}
            </select>
          )}
        </div>
        <Abas
          rotulo="Partes da apuração"
          ativa={aba}
          aoMudar={setAba}
          abas={[
            { id: 'etapas', rotulo: 'Linha do tempo', testid: 'aba-etapas' },
            { id: 'documentos', rotulo: faltam > 0 ? `Documentos (falta${faltam === 1 ? '' : 'm'} ${faltam})` : 'Documentos', testid: 'aba-documentos' },
          ]}
        />
        {!naLista && consulta.isLoading ? (
          <Carregando />
        ) : !naLista && consulta.error ? (
          <EstadoErro erro={consulta.error} tentarNovamente={consulta.refetch} />
        ) : !checklist ? (
          <EstadoVazio titulo="Nenhuma rotina sua neste mês" />
        ) : aba === 'etapas' ? (
          <ChecklistDaEmpresaAberta key={mes} empresa={checklist} competencia={mes} aoAnexar={() => setAba('documentos')} />
        ) : (
          <DocumentosDaEmpresa checklist={checklist} aoAgir={setAcao} />
        )}
      </Modal>
      {/* Fora da janela da empresa: cada uma tem o próprio fundo, e o Esc fecha só a de cima */}
      {acao?.tipo === 'anexar' && (
        <ModalPublicar
          rotina={acao.rotina}
          documento={acao.documento}
          guiasValidas={acao.rotina.entregas.filter((e) => e.tipo === 'GUIA' && e.disponibilizadaEm && !e.canceladaEm && !e.substituidaEm)}
          titulo={acao.documento ? `Anexar: ${acao.documento.nome}` : 'Anexar documento'}
          aoFechar={fecharAcao}
          aoConcluir={atualizar}
        />
      )}
      {acao?.tipo === 'publicar' && (
        <ModalDisponibilizarLote
          rotinaIds={[acao.rotina.id]}
          documentos={prontasDa(acao.rotina).map((e) => ({ id: e.id, titulo: e.titulo, sugestaoPendente: e.sugestaoPendente }))}
          aoFechar={fecharAcao}
          aoConcluir={atualizar}
        />
      )}
      {acao?.tipo === 'pedir' && <ModalNovaSolicitacao rotinaId={acao.rotina.id} aoFechar={fecharAcao} />}
    </>
  );
}

function DocumentosDaEmpresa({ checklist: { rotinas, documentos }, aoAgir }: { checklist: ChecklistDaEmpresa; aoAgir: (a: Acao) => void }) {
  const deOutro = documentos.faltamDeOutroResponsavel;
  return (
    <div className="space-y-3" data-testid="documentos-da-empresa">
      {rotinas.map((r) => (
        <RotinaDaEmpresa key={r.id} id={r.id} nome={r.nome} aoAgir={aoAgir} />
      ))}
      {deOutro > 0 && (
        <p className="text-sm text-texto-secundario">
          {deOutro === 1 ? 'Falta 1 documento' : `Faltam ${deOutro} documentos`} em rotina de outro responsável.
        </p>
      )}
    </div>
  );
}

/** Uma rotina do mês: o que o cliente deve receber, com o "Anexar" em cada documento, e o que já foi anexado. */
function RotinaDaEmpresa({ id, nome, aoAgir }: { id: string; nome: string; aoAgir: (a: Acao) => void }) {
  const { tem } = useAuth();
  const { data: r, error, refetch } = useQuery({ queryKey: ['interno', 'rotina', id], queryFn: () => api.get<DetalheInterno>(`/interno/rotinas/${id}`) });
  const dispensar = useDispensarDocumento(id);
  const podePublicar = !!r?.podeOperar && tem('entrega.publicar');
  const podePedir = !!r?.podeOperar && tem('documento.solicitar');
  const esperaCliente = r?.status === 'AGUARDANDO_CLIENTE';
  const prontas = r ? prontasDa(r) : [];
  const aguardandoConferencia = !!r?.entregas.some((e) => e.aguardandoConferencia);
  // Enquanto falta um documento da lista, o "Anexar" dele basta; depois, este serve para uma guia complementar, por exemplo
  const anexarOutro = !!r && !r.documentosDaApuracao.some((d) => d.situacao === 'A_ENVIAR');
  const publicarProntas = prontas.length > 0 && !esperaCliente;
  const anexados = r ? r.entregas.filter((e) => !e.canceladaEm && !e.substituidaEm && e.arquivos.length > 0) : [];
  return (
    <section className="rounded-xl border border-borda" aria-label={nome} data-testid="rotina-da-empresa">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-borda px-4 py-2">
        <h3 className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-texto">
          <Link to={`/interno/rotinas/${id}`} className="link inline-flex min-h-11 items-center sm:min-h-7" title="Abrir a rotina completa">
            {nome}
          </Link>
          {r?.vencimentoFiscal && <span className="font-normal whitespace-nowrap text-texto-secundario">vence {formatarData(r.vencimentoFiscal)}</span>}
          {r?.alertaVencimento && (
            <span className="inline-flex text-atencao" data-testid="alerta-vencimento">
              <Dica aoPassar texto={r.alertaVencimento.mensagem} rotulo={`Alerta de vencimento: ${r.alertaVencimento.mensagem}`}>
                <TriangleAlert className="h-4 w-4" aria-hidden />
              </Dica>
            </span>
          )}
        </h3>
        {r && <BadgeStatusRotina status={r.status} />}
      </header>
      {error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : !r ? (
        <Carregando linhas={2} />
      ) : (
        <>
          <AvisosDasGuias rotina={r} />
          <ListaDeDocumentosDaApuracao
            documentos={r.documentosDaApuracao}
            podePublicar={podePublicar}
            salvando={dispensar.isPending}
            rotuloEnviar="Anexar"
            aoPublicar={(documento) => aoAgir({ tipo: 'anexar', rotina: r, documento })}
            aoDispensar={(d, dispensado) => dispensar.mutate({ tipo: d.tipo, dispensado })}
          />
          {anexados.length > 0 && (
            <ul className="border-t border-borda px-4 py-2 text-sm" data-testid="anexados-da-rotina" aria-label="Arquivos anexados">
              {anexados.flatMap((e) =>
                e.arquivos.map((a) => (
                  <li key={a.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 sm:min-h-9">
                    <span className="min-w-0 break-all text-texto-secundario">{a.nome}</span>
                    <AcoesArquivo url={`/api/interno/arquivos/${a.id}`} nome={a.nome} />
                  </li>
                )),
              )}
            </ul>
          )}
          {(podePedir || (podePublicar && (aguardandoConferencia || anexarOutro || publicarProntas))) && (
            <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-borda px-4 py-2 [&_button]:min-h-11 sm:[&_button]:min-h-8">
              {podePublicar &&
                aguardandoConferencia &&
                (tem('conferencia.operar') ? (
                  <Link to={`/interno/conferencia?aba=guias&rotina=${id}`} className="link mr-auto inline-flex min-h-11 items-center text-sm sm:min-h-8">
                    Conferir a guia importada
                  </Link>
                ) : (
                  <span className="mr-auto text-sm text-texto-secundario">Guia importada: o Supervisor confere e publica.</span>
                ))}
              {podePedir && (
                <Botao tamanho="sm" variante="fantasma" icone={<FilePlus2 className="h-3.5 w-3.5" />} onClick={() => aoAgir({ tipo: 'pedir', rotina: r })}>
                  Pedir documento ao cliente
                </Botao>
              )}
              {podePublicar && anexarOutro && (
                <Botao tamanho="sm" variante="fantasma" icone={<Upload className="h-3.5 w-3.5" />} onClick={() => aoAgir({ tipo: 'anexar', rotina: r, documento: null })}>
                  {r.documentosDaApuracao.length > 0 ? 'Anexar outro documento' : 'Anexar documento'}
                </Botao>
              )}
              {/* Enquanto a rotina espera o cliente, o que está guardado sai junto com a guia: anexá-la inicia a apuração (D521) */}
              {podePublicar && publicarProntas && (
                <Botao tamanho="sm" variante="sucesso" icone={<Send className="h-3.5 w-3.5" />} onClick={() => aoAgir({ tipo: 'publicar', rotina: r })} data-testid="publicar-prontas">
                  Publicar {prontas.length === 1 ? 'o documento pronto' : `os ${prontas.length} prontos`}
                </Botao>
              )}
            </footer>
          )}
        </>
      )}
    </section>
  );
}
