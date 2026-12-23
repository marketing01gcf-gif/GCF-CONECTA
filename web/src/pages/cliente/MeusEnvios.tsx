import { useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Clock, FileStack, FileText, FileUp, RefreshCcw, TriangleAlert, type LucideIcon } from 'lucide-react';
import { enviarArquivo, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarData, formatarTamanho } from '../../lib/formato';
import { urlInicioCliente } from '../../lib/inicioCliente';
import type { EmpresaAcesso } from '../../lib/tipos';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import { SeletorCompetencia, TODAS_COMPETENCIAS } from '../../components/cliente/SeletorCompetencia';
import { ProgressoEnvio, consultaDocumentos, useEnvioDeArquivos, type Central, type Envio } from '../../components/cliente/documentosPedidos';
import { Alerta, Botao, CabecalhoPagina, Campo, CampoSelect, Carregando, cx, EstadoErro, EstadoVazio, Modal, useToast } from '../../components/ui';
import { BadgeSituacaoDocumento, PrazoDoPedido } from '../../components/status';
import { AcoesArquivo, AreaUpload, type ArquivoInfo } from '../../components/arquivos';
import { BotoesPerguntaEnvio, CorpoPerguntaEnvio, EmpresaDoEnvio, ModalPerguntaEnvio, useEnvioParaEmpresa } from '../../components/envioParaEmpresa';

/**
 * D344 — grupos de "Meus envios", sempre nesta ordem. "Precisa de atenção" só aparece quando há algum; os outros
 * dois ficam sempre, com a quantidade no título. Os nomes das situações são os do cliente em todas as telas dele.
 */
const GRUPOS_ENVIO: { status: string; chave: string; titulo: string; descricao: string; vazio: string | null; Icone: LucideIcon; corIcone: string }[] = [
  {
    status: 'COMPLEMENTO_SOLICITADO',
    chave: 'atencao',
    titulo: 'Precisa de atenção',
    descricao: 'O escritório pediu para complementar ou substituir. Veja o motivo e envie de novo.',
    vazio: null,
    Icone: TriangleAlert,
    corIcone: 'text-atencao',
  },
  { status: 'EM_ANALISE', chave: 'analise', titulo: 'Em análise', descricao: 'Enviados e esperando a análise do escritório.', vazio: 'Nenhum envio esperando análise.', Icone: Clock, corIcone: 'text-info' },
  { status: 'ACEITO', chave: 'aceitos', titulo: 'Aceitos', descricao: 'Conferidos e aceitos pelo escritório.', vazio: 'Nenhum envio aceito ainda.', Icone: CheckCircle2, corIcone: 'text-sucesso' },
];

/** O que entra em "Meus envios": tudo, menos o que ainda nem foi enviado (pedido pendente). Mais novo primeiro. */
function enviosDa(central: Central): Envio[] {
  const competencia = central.competencia;
  if (!competencia) return [];
  return central.solicitacoes.filter((s) => s.status !== 'PENDENTE').map((s) => ({ ...s, competencia }));
}

/** Data que ordena a lista: o último arquivo enviado (ou o aceite, no que foi recebido fora do portal). */
const quandoDoEnvio = (s: Envio) => s.arquivos[0]?.criadoEm ?? s.aceitoEm ?? '';

/**
 * "Todas" as competências: junta os envios de cada competência pela mesma consulta da tela (a que já filtra pela
 * empresa do vínculo). As respostas ficam guardadas e servem também quando a pessoa escolhe uma competência só.
 */
function useEnviosDeTodas(empresaId: string, competencias: { chave: string }[]) {
  return useQueries({
    queries: competencias.map((c) => consultaDocumentos(empresaId, c.chave)),
    combine: (respostas) => ({
      envios: respostas.flatMap((r) => (r.data ? enviosDa(r.data) : [])),
      carregando: respostas.some((r) => r.isLoading),
      erro: respostas.find((r) => r.error)?.error ?? null,
      tentarNovamente: () => respostas.forEach((r) => r.error && r.refetch()),
    }),
  });
}

const VoltarAoInicio = ({ empresaId }: { empresaId: string }) => (
  <Link to={urlInicioCliente(empresaId)} className="inline-flex items-center gap-1 text-sm link">
    <ArrowLeft className="h-4 w-4" aria-hidden /> Início
  </Link>
);

/**
 * D524 — "Meus envios" numa tela só dela, aberta pelo Início ("Ver o que já enviei"): o que o cliente mandou, com a situação
 * de cada envio, e o "Enviar outro documento". Os pedidos que faltam ficam no Início; as guias, em Documentos.
 */
export function MeusEnviosCliente() {
  const { empresaId = '' } = useParams();
  const { temNaEmpresa } = useAuth();
  if (!temNaEmpresa(empresaId, 'documento.visualizar'))
    return (
      <>
        <CabecalhoPagina titulo="Meus envios" voltar={<VoltarAoInicio empresaId={empresaId} />} />
        <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
          <EstadoVazio icone={<FileStack className="h-10 w-10" />} titulo="Seu acesso não inclui os documentos enviados por esta empresa" descricao="Fale com o responsável pela empresa ou com o escritório se precisar desse acesso." />
        </div>
      </>
    );
  return <TelaMeusEnvios empresaId={empresaId} />;
}

function TelaMeusEnvios({ empresaId }: { empresaId: string }) {
  const { temNaEmpresa, sessao } = useAuth();
  const podeEnviar = temNaEmpresa(empresaId, 'documento.enviar');
  const [params, setParams] = useSearchParams();
  const todas = params.get('competencia') === TODAS_COMPETENCIAS;
  const competencia = todas ? undefined : (params.get('competencia') ?? undefined);
  const [avulso, setAvulso] = useState(false);
  const { data, isLoading, error, refetch } = useQuery(consultaDocumentos(empresaId, competencia));
  const deTodas = useEnviosDeTodas(empresaId, todas ? (data?.competencias ?? []) : []);

  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  return (
    <>
      <CabecalhoPagina
        titulo="Meus envios"
        voltar={<VoltarAoInicio empresaId={empresaId} />}
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoes={<SeletorCompetencia competencias={data.competencias} valor={todas ? TODAS_COMPETENCIAS : (data.competencia?.chave ?? '')} aoMudar={(c) => setParams({ competencia: c })} comTodas />}
      />
      {!data.competencia ? (
        <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
          <EstadoVazio icone={<FileStack className="h-10 w-10" />} titulo="Nenhum documento enviado ainda" descricao="O que você enviar ao escritório aparece aqui, com a situação de cada documento." />
        </div>
      ) : (
        <MeusEnvios
          empresaId={empresaId}
          envios={todas ? deTodas.envios : enviosDa(data)}
          competencia={todas ? null : data.competencia.rotulo}
          carregando={todas && deTodas.carregando}
          erro={todas ? deTodas.erro : null}
          tentarNovamente={deTodas.tentarNovamente}
          podeEnviar={podeEnviar}
          empresaAberta={sessao?.empresas.find((e) => e.id === empresaId) ?? null}
          aoEnviarOutro={podeEnviar && data.rotinas.length > 0 ? () => setAvulso(true) : null}
        />
      )}
      {avulso && <ModalAvulso empresaId={empresaId} competencia={data.competencia?.rotulo ?? ''} rotinas={data.rotinas} aoFechar={() => setAvulso(false)} />}
    </>
  );
}

/**
 * D344 — o que a empresa mandou ao escritório, em três grupos, sempre nesta ordem —
 * "Precisa de atenção" (só quando há algum), "Em análise" e "Aceitos" —, cada envio num cartão.
 * `competencia`: rótulo da competência do seletor; null com "Todas".
 * `aoEnviarOutro`: o envio avulso ("Enviar outro documento"), para quem envia e com rotina na competência padrão.
 */
function MeusEnvios({
  empresaId,
  envios,
  competencia,
  carregando,
  erro,
  tentarNovamente,
  podeEnviar,
  empresaAberta,
  aoEnviarOutro,
}: {
  empresaId: string;
  envios: Envio[];
  competencia: string | null;
  carregando: boolean;
  erro: unknown;
  tentarNovamente: () => void;
  podeEnviar: boolean;
  empresaAberta: EmpresaAcesso | null;
  aoEnviarOutro: (() => void) | null;
}) {
  const { sessao } = useAuth();
  // "Quem enviou" só quando há envio de mais de uma pessoa: se todos foram da própria pessoa, o nome não ajuda
  const mostrarQuem = envios.some((s) => s.arquivos.some((a) => a.enviadoPor && a.enviadoPor !== sessao?.usuario.nome));
  const ordenados = [...envios].sort((a, b) => quandoDoEnvio(b).localeCompare(quandoDoEnvio(a)));
  const grupos = GRUPOS_ENVIO.map((g) => ({ ...g, envios: ordenados.filter((s) => s.status === g.status) })).filter((g) => g.vazio !== null || g.envios.length > 0);

  return (
    <section id="meus-envios" className="scroll-mt-20 space-y-5" data-testid="secao-meus-envios">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-texto-secundario" data-testid="resumo-meus-envios">
            {competencia ? `Competência ${competencia}` : 'Todas as competências'} · {envios.length === 1 ? '1 envio' : `${envios.length} envios`}
          </p>
        </div>
        {aoEnviarOutro && (
          <Botao variante="secundario" className="w-full sm:w-auto" icone={<FileUp className="h-4 w-4" />} onClick={aoEnviarOutro}>
            Enviar outro documento
          </Botao>
        )}
      </div>
      {/* D170: onde ainda dá para mandar arquivos, a empresa de destino fica em destaque */}
      {podeEnviar && envios.some((s) => s.podeEnviar) && <EmpresaDoEnvio empresa={empresaAberta} />}
      {carregando ? (
        <Carregando />
      ) : erro ? (
        <EstadoErro erro={erro} tentarNovamente={tentarNovamente} />
      ) : (
        grupos.map((g) => (
          <section key={g.chave} aria-labelledby={`grupo-envios-${g.chave}-titulo`} className="space-y-3" data-testid={`grupo-envios-${g.chave}`}>
            <div>
              <h3 id={`grupo-envios-${g.chave}-titulo`} className="flex items-center gap-2 text-base font-semibold text-texto">
                <g.Icone className={cx('h-5 w-5 shrink-0', g.corIcone)} aria-hidden />
                {`${g.titulo} (${g.envios.length})`}
              </h3>
              <p className="text-sm text-texto-secundario">{g.descricao}</p>
            </div>
            {g.envios.length === 0 ? (
              <p className="rounded-xl border border-dashed border-borda px-4 py-3 text-sm text-texto-secundario">{g.vazio}</p>
            ) : (
              <ul className="grid gap-3 lg:grid-cols-2">
                {g.envios.map((s) => (
                  <CartaoEnvio key={s.id} s={s} empresaId={empresaId} podeEnviar={podeEnviar} mostrarQuem={mostrarQuem} />
                ))}
              </ul>
            )}
          </section>
        ))
      )}
    </section>
  );
}

/**
 * Um envio: o documento, a rotina e a competência, quando foi enviado (e por quem), o aceite, os arquivos — o mais novo
 * à vista e as versões anteriores recolhidas. Onde ainda dá para mandar arquivos (complemento pedido ou em análise),
 * "Enviar novamente" / "Enviar mais arquivos" e "Substituir" abrem a área de envio no próprio cartão.
 */
function CartaoEnvio({ s, empresaId, podeEnviar, mostrarQuem }: { s: Envio; empresaId: string; podeEnviar: boolean; mostrarQuem: boolean }) {
  // null: área de envio fechada; { substituir }: aberta, para mandar mais arquivos (null) ou a nova versão de um arquivo
  const [aberto, setAberto] = useState<{ substituir: string | null } | null>(null);
  const { progresso, erro, enviar, envio } = useEnvioDeArquivos(empresaId, s.id);
  const atuais = s.arquivos.filter((a) => !a.substituido);
  const anteriores = s.arquivos.filter((a) => a.substituido);
  const ultimo = s.arquivos[0];
  const atencao = s.status === 'COMPLEMENTO_SOLICITADO';
  const podeMandar = podeEnviar && s.podeEnviar;
  const url = (id: string) => `/api/cliente/empresas/${empresaId}/arquivos/${id}`;

  async function selecionar(arquivos: File[]) {
    if (await enviar(arquivos, aberto?.substituir ?? null)) setAberto(null);
  }

  return (
    <li className={cx('sombra-suave flex min-w-0 flex-col gap-3 rounded-2xl border border-borda bg-bloco p-4', atencao && 'border-l-4 border-l-atencao-faixa')} data-testid="meu-envio" data-situacao={s.status}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="font-semibold text-texto [overflow-wrap:anywhere]">{s.titulo}</h4>
          <p className="text-sm text-texto-secundario" data-testid="rotina-do-envio">
            {s.rotina.nome} · {s.competencia.rotulo}
          </p>
          <PrazoDoPedido prazo={s.prazoEnvio} />
        </div>
        <span className="shrink-0" data-testid="situacao-envio">
          <BadgeSituacaoDocumento status={s.status} />
        </span>
      </div>

      {atencao && s.motivoRecusa && (
        <Alerta tipo="aviso" titulo="O que o escritório pediu">
          <span data-testid="motivo-complemento">{s.motivoRecusa}</span>
        </Alerta>
      )}

      {(ultimo?.criadoEm || s.aceitoEm) && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          {ultimo?.criadoEm && (
            <>
              <dt className="text-texto-secundario">Enviado em</dt>
              <dd className="text-texto" data-testid="data-do-envio">
                {formatarData(ultimo.criadoEm)}
              </dd>
            </>
          )}
          {mostrarQuem && ultimo?.enviadoPor && (
            <>
              <dt className="text-texto-secundario">Enviado por</dt>
              <dd className="min-w-0 break-words text-texto" data-testid="quem-enviou">
                {ultimo.enviadoPor}
              </dd>
            </>
          )}
          {s.aceitoEm && (
            <>
              <dt className="text-texto-secundario">Aceito em</dt>
              <dd className="text-texto" data-testid="data-do-aceite">
                {formatarData(s.aceitoEm)}
              </dd>
            </>
          )}
        </dl>
      )}

      {atuais.length > 0 ? (
        <ul className="divide-y divide-borda rounded-xl border border-borda" aria-label={`Arquivos de ${s.titulo}`}>
          {atuais.map((a) => (
            <LinhaArquivoEnviado key={a.id} a={a} url={url(a.id)}>
              {podeMandar && (
                <button
                  type="button"
                  className={cx('inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-destaque hover:bg-destaque-suave', aberto?.substituir === a.id && 'bg-destaque-suave')}
                  aria-pressed={aberto?.substituir === a.id}
                  onClick={() => setAberto(aberto?.substituir === a.id ? null : { substituir: a.id })}
                >
                  <RefreshCcw className="h-3.5 w-3.5" aria-hidden /> Substituir
                </button>
              )}
            </LinhaArquivoEnviado>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-texto-secundario">Nenhum arquivo enviado pelo portal.</p>
      )}

      {anteriores.length > 0 && (
        <details className="text-sm" data-testid="versoes-anteriores">
          <summary className="inline-flex cursor-pointer items-center gap-1 font-medium text-destaque">Versões anteriores ({anteriores.length})</summary>
          <ul className="mt-2 divide-y divide-borda rounded-xl border border-borda">
            {anteriores.map((a) => (
              <LinhaArquivoEnviado key={a.id} a={a} url={url(a.id)} anterior />
            ))}
          </ul>
        </details>
      )}

      {podeMandar &&
        (aberto ? (
          <div className="space-y-2" data-testid="area-reenvio">
            {erro && <Alerta tipo="erro">{erro}</Alerta>}
            {progresso !== null ? (
              <ProgressoEnvio progresso={progresso} />
            ) : (
              <>
                <AreaUpload compacto multiplo={!aberto.substituir} aoSelecionar={selecionar} texto={aberto.substituir ? 'Arraste a nova versão do arquivo' : 'Arraste o arquivo aqui para enviar'} />
                <Botao variante="fantasma" className="w-full sm:w-auto" onClick={() => setAberto(null)}>
                  Cancelar
                </Botao>
              </>
            )}
          </div>
        ) : (
          <Botao
            variante={atencao ? 'primario' : 'secundario'}
            className="w-full sm:w-auto sm:self-start"
            icone={<FileUp className="h-4 w-4" />}
            onClick={() => setAberto({ substituir: null })}
            data-testid={atencao ? 'enviar-novamente' : 'enviar-mais-arquivos'}
          >
            {atencao ? 'Enviar novamente' : 'Enviar mais arquivos'}
          </Botao>
        ))}
      <ModalPerguntaEnvio empresa={envio.empresa} pergunta={envio.pergunta} />
    </li>
  );
}

/** Um arquivo do envio: nome, tamanho (e a data, nas versões anteriores), Ver e Baixar; `children`: ações a mais. */
function LinhaArquivoEnviado({ a, url, anterior = false, children }: { a: ArquivoInfo; url: string; anterior?: boolean; children?: ReactNode }) {
  return (
    <li className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3" data-testid={anterior ? 'versao-anterior' : 'arquivo-do-envio'}>
      <span className="flex min-w-0 items-center gap-2">
        <FileText className="h-4 w-4 shrink-0 text-texto-terciario" aria-hidden />
        <span className="truncate text-texto" title={a.nome}>
          {a.nome}
        </span>
        <span className="shrink-0 text-xs text-texto-terciario">
          {formatarTamanho(a.tamanho)}
          {anterior && a.criadoEm && ` · ${formatarData(a.criadoEm)}`}
        </span>
      </span>
      <span className="flex shrink-0 flex-wrap items-center gap-1">
        <AcoesArquivo url={url} nome={a.nome} />
        {children}
      </span>
    </li>
  );
}

/** `competencia`: rótulo da competência do seletor, à vista na janela (as rotinas da lista são só dela). */
function ModalAvulso({ empresaId, competencia, rotinas, aoFechar }: { empresaId: string; competencia: string; rotinas: Central['rotinas']; aoFechar: () => void }) {
  const [rotinaId, setRotinaId] = useState(rotinas[0]?.id ?? '');
  const [descricao, setDescricao] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const envio = useEnvioParaEmpresa(empresaId);

  async function enviar() {
    if (!arquivo) return;
    setErro(null);
    // Isolamento: confirma para qual empresa vai o documento antes de enviar
    if (!(await envio.confirmarEmpresa([arquivo]))) return;
    try {
      setProgresso(0);
      const r = await envio.enviarComAviso(
        arquivo,
        (confirmar) => {
          setProgresso(0);
          return enviarArquivo(
            `/cliente/empresas/${empresaId}/documentos/avulso`,
            arquivo,
            { rotinaCompetenciaId: rotinaId, descricao, confirmarCnpjDivergente: confirmar ? 'true' : undefined },
            setProgresso,
          );
        },
        () => setProgresso(null),
      );
      if (r === null) {
        setProgresso(null);
        return;
      }
      toast('sucesso', 'Documento enviado. A equipe fiscal vai analisar.');
      qc.invalidateQueries({ queryKey: ['cliente'] });
      aoFechar();
    } catch (e) {
      setErro(mensagemErro(e));
      setProgresso(null);
    }
  }

  // A confirmação aparece dentro deste mesmo modal (um modal por vez)
  if (envio.pergunta) {
    return (
      <Modal
        aberto
        aoFechar={() => envio.pergunta?.responder(false)}
        titulo={envio.pergunta.p.tipo === 'empresa' ? 'Confirmar envio' : 'Documento de outra empresa?'}
        rodape={<BotoesPerguntaEnvio empresa={envio.empresa} pergunta={envio.pergunta} />}
      >
        <CorpoPerguntaEnvio empresa={envio.empresa} pergunta={envio.pergunta} />
      </Modal>
    );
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
        <EmpresaDoEnvio empresa={envio.empresa} />
        <p className="text-sm text-texto-secundario" data-testid="competencia-do-envio">
          Competência <span className="font-semibold text-texto">{competencia}</span>
        </p>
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
