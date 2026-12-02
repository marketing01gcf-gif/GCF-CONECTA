import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileStack, FileUp, RefreshCcw } from 'lucide-react';
import { enviarArquivo, mensagemErro, qs, api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarData, formatarDataHora, formatarTamanho } from '../../lib/formato';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Cartao, Carregando, cx, EstadoErro, EstadoVazio, Modal, TabelaResponsiva, useToast } from '../../components/ui';
import { BadgeStatusSolicitacao } from '../../components/status';
import { AcoesArquivo, AreaUpload, type ArquivoInfo } from '../../components/arquivos';

interface Solicitacao {
  id: string;
  titulo: string;
  instrucoes: string | null;
  obrigatorio: boolean;
  avulsa: boolean;
  status: string;
  motivoRecusa: string | null;
  rotina: { id: string; nome: string };
  podeEnviar: boolean;
  arquivos: (ArquivoInfo & { substituido: boolean })[];
}

interface Central {
  competencia: { chave: string; rotulo: string } | null;
  competencias: { chave: string; rotulo: string }[];
  solicitacoes: Solicitacao[];
  rotinas: { id: string; nome: string; status: string; prazoEnvio: string | null }[];
  historico: (ArquivoInfo & { solicitacao: string | null; status: string | null })[];
}

export function CentralDocumentos() {
  const { empresaId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const competencia = params.get('competencia') ?? undefined;
  const { sessao, temNaEmpresa } = useAuth();
  const empresa = sessao?.empresas.find((e) => e.id === empresaId);
  const podeEnviar = temNaEmpresa(empresaId, 'documento.enviar');
  const [avulso, setAvulso] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['cliente', 'documentos', empresaId, competencia],
    queryFn: () => api.get<Central>(`/cliente/empresas/${empresaId}/documentos${qs({ competencia })}`),
  });

  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  const pendentes = data.solicitacoes.filter((s) => s.status === 'PENDENTE' || s.status === 'COMPLEMENTO_SOLICITADO');
  const outras = data.solicitacoes.filter((s) => !pendentes.includes(s));
  const prazo = data.rotinas.filter((r) => r.status === 'AGUARDANDO_CLIENTE').map((r) => r.prazoEnvio).filter(Boolean).sort()[0];

  return (
    <>
      <CabecalhoPagina
        titulo="Central de Documentos"
        subtitulo={empresa && <>{empresa.razaoSocial} · <span className="font-mono">{formatarCnpj(empresa.cnpj)}</span></>}
        acoes={
          <>
            {data.competencias.length > 0 && (
              <select className="campo-input w-32" aria-label="Competência" value={data.competencia?.chave ?? ''} onChange={(e) => setParams({ competencia: e.target.value })}>
                {data.competencias.map((c) => (
                  <option key={c.chave} value={c.chave}>
                    {c.rotulo}
                  </option>
                ))}
              </select>
            )}
            {podeEnviar && data.rotinas.length > 0 && (
              <Botao variante="secundario" icone={<FileUp className="h-4 w-4" />} onClick={() => setAvulso(true)}>
                Enviar outro documento
              </Botao>
            )}
          </>
        }
      />

      {!data.competencia ? (
        <div className="rounded-xl border border-borda bg-superficie">
          <EstadoVazio icone={<FileStack className="h-10 w-10" />} titulo="Nenhum documento solicitado ainda" />
        </div>
      ) : (
        <div className="space-y-5">
          {pendentes.length > 0 ? (
            <Alerta tipo="aviso" titulo={`${pendentes.length} documento(s) pendente(s) na competência ${data.competencia.rotulo}`}>
              {prazo ? `Envie até ${formatarData(prazo)} para não atrasar a apuração.` : 'Envie assim que possível para não atrasar a apuração.'}
            </Alerta>
          ) : (
            <Alerta tipo="sucesso">Nenhum documento pendente nesta competência. Obrigado!</Alerta>
          )}

          <Cartao titulo="Documentos solicitados" semPadding>
            {data.solicitacoes.length === 0 ? (
              <EstadoVazio titulo="Nenhum documento solicitado nesta competência" />
            ) : (
              <ul className="divide-y divide-borda">
                {[...pendentes, ...outras].map((s) => (
                  <ItemSolicitacao key={s.id} s={s} empresaId={empresaId} podeEnviar={podeEnviar} />
                ))}
              </ul>
            )}
          </Cartao>

          <Cartao titulo="Histórico de envios" semPadding>
            {data.historico.length === 0 ? (
              <EstadoVazio titulo="Nenhum arquivo enviado nesta competência" />
            ) : (
              <TabelaResponsiva>
                <table className="tabela">
                  <thead>
                    <tr>
                      <th>Arquivo</th>
                      <th>Documento</th>
                      <th>Enviado por</th>
                      <th>Data</th>
                      <th>Situação</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borda">
                    {data.historico.map((a) => (
                      <tr key={a.id}>
                        <td className="max-w-56 truncate" title={a.nome}>
                          {a.nome} <span className="text-xs text-texto-terciario">({formatarTamanho(a.tamanho)})</span>
                        </td>
                        <td>{a.solicitacao ?? '—'}</td>
                        <td>{a.enviadoPor ?? '—'}</td>
                        <td className="whitespace-nowrap">{formatarDataHora(a.criadoEm)}</td>
                        <td>{a.status ? <BadgeStatusSolicitacao status={a.status} /> : '—'}</td>
                        <td>{!a.removido && <AcoesArquivo url={`/api/cliente/empresas/${empresaId}/arquivos/${a.id}`} nome={a.nome} compacto />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TabelaResponsiva>
            )}
          </Cartao>
        </div>
      )}
      {avulso && <ModalAvulso empresaId={empresaId} rotinas={data.rotinas} aoFechar={() => setAvulso(false)} />}
    </>
  );
}

function ItemSolicitacao({ s, empresaId, podeEnviar }: { s: Solicitacao; empresaId: string; podeEnviar: boolean }) {
  const [progresso, setProgresso] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [substituir, setSubstituir] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const pendente = s.status === 'PENDENTE' || s.status === 'COMPLEMENTO_SOLICITADO';
  const atuais = s.arquivos.filter((a) => !a.substituido);

  async function enviar(arquivos: File[]) {
    setErro(null);
    for (const arquivo of arquivos) {
      try {
        setProgresso(0);
        await enviarArquivo(`/cliente/empresas/${empresaId}/solicitacoes/${s.id}/arquivos`, arquivo, { substituiArquivoId: substituir ?? undefined }, setProgresso);
        toast('sucesso', `"${arquivo.name}" enviado. A equipe fiscal vai analisar.`);
      } catch (e) {
        setErro(`${arquivo.name}: ${mensagemErro(e)}`);
        break;
      }
    }
    setProgresso(null);
    setSubstituir(null);
    qc.invalidateQueries({ queryKey: ['cliente'] });
  }

  return (
    <li className={cx('px-4 py-4', pendente && 'border-l-4 border-l-atencao-solido bg-atencao-fundo/40')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-texto">
            {s.titulo} {!s.obrigatorio && <span className="text-xs font-normal text-texto-secundario">(opcional)</span>}
          </p>
          <p className="text-xs text-texto-secundario">{s.rotina.nome}</p>
          {s.instrucoes && <p className="mt-1 text-sm text-texto-secundario">{s.instrucoes}</p>}
        </div>
        <BadgeStatusSolicitacao status={s.status} />
      </div>
      {s.status === 'COMPLEMENTO_SOLICITADO' && s.motivoRecusa && (
        <Alerta tipo="erro" className="mt-2" titulo="A equipe pediu complemento/substituição">
          {s.motivoRecusa}
        </Alerta>
      )}
      {atuais.length > 0 && (
        <ul className="mt-2 space-y-1">
          {atuais.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-sucesso" />
              <span className="truncate">{a.nome}</span>
              <span className="text-xs text-texto-terciario">{formatarDataHora(a.criadoEm)} · {a.enviadoPor}</span>
              <AcoesArquivo url={`/api/cliente/empresas/${empresaId}/arquivos/${a.id}`} nome={a.nome} compacto />
              {podeEnviar && s.podeEnviar && (
                <button type="button" className={cx('inline-flex items-center gap-1 text-xs', substituir === a.id ? 'font-semibold text-destaque' : 'text-destaque hover:underline')} onClick={() => setSubstituir(substituir === a.id ? null : a.id)}>
                  <RefreshCcw className="h-3 w-3" /> {substituir === a.id ? 'Substituindo...' : 'Substituir'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {podeEnviar && s.podeEnviar && (
        <div className="mt-3">
          {erro && <Alerta tipo="erro" className="mb-2">{erro}</Alerta>}
          {progresso !== null ? (
            <div className="rounded-lg bg-superficie-elevada p-3">
              <p className="mb-1 text-xs text-texto-secundario">Enviando... {progresso}%</p>
              <div className="h-2 overflow-hidden rounded-full bg-borda">
                <div className="h-full bg-destaque transition-all" style={{ width: `${progresso}%` }} />
              </div>
            </div>
          ) : (
            <AreaUpload compacto multiplo={!substituir} aoSelecionar={enviar} texto={substituir ? 'Arraste a nova versão do arquivo' : pendente ? 'Arraste o arquivo aqui para enviar' : 'Enviar mais arquivos para este documento'} />
          )}
        </div>
      )}
      {s.status === 'ACEITO' && <Badge cor="verde" className="mt-2">Recebido e conferido pela equipe</Badge>}
    </li>
  );
}

function ModalAvulso({ empresaId, rotinas, aoFechar }: { empresaId: string; rotinas: Central['rotinas']; aoFechar: () => void }) {
  const [rotinaId, setRotinaId] = useState(rotinas[0]?.id ?? '');
  const [descricao, setDescricao] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();

  async function enviar() {
    if (!arquivo) return;
    setErro(null);
    try {
      setProgresso(0);
      await enviarArquivo(`/cliente/empresas/${empresaId}/documentos/avulso`, arquivo, { rotinaCompetenciaId: rotinaId, descricao }, setProgresso);
      toast('sucesso', 'Documento enviado. A equipe fiscal vai analisar.');
      qc.invalidateQueries({ queryKey: ['cliente'] });
      aoFechar();
    } catch (e) {
      setErro(mensagemErro(e));
      setProgresso(null);
    }
  }

  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Enviar outro documento"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={progresso !== null} disabled={!arquivo || descricao.trim().length < 3 || !rotinaId} onClick={enviar}>
            Enviar
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
        <CampoSelect rotulo="Rotina relacionada" value={rotinaId} onChange={(e) => setRotinaId(e.target.value)}>
          {rotinas.map((r) => (
            <option key={r.id} value={r.id}>
              {r.nome}
            </option>
          ))}
        </CampoSelect>
        <Campo rotulo="Do que se trata?" placeholder="ex.: Contrato de locação, nota fiscal extra..." value={descricao} onChange={(e) => setDescricao(e.target.value)} obrigatorio />
        {arquivo ? (
          <div className="flex items-center justify-between rounded-lg bg-superficie-elevada px-3 py-2 text-sm">
            <span className="truncate">{arquivo.name}</span>
            <Botao tamanho="sm" variante="fantasma" onClick={() => setArquivo(null)}>
              Trocar
            </Botao>
          </div>
        ) : (
          <AreaUpload compacto aoSelecionar={(l) => setArquivo(l[0])} />
        )}
        {progresso !== null && <p className="text-xs text-texto-secundario">Enviando... {progresso}%</p>}
      </div>
    </Modal>
  );
}
