import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileArchive, FileCheck2, FileWarning, FolderOpen, Files, Upload } from 'lucide-react';
import { api, enviarFormulario, ErroApi, mensagemErro, qs } from '../../lib/api';
import { formatarDataHora, formatarTamanho } from '../../lib/formato';
import type { Paginado } from '../../lib/tipos';
import { Abas, Alerta, Badge, Botao, CabecalhoPagina, Cartao, Dica, TabelaResponsiva, cx, type CorBadge } from '../../components/ui';
import { SecaoRecolhida, useGestao } from '../../components/verMais';
import { CartaoResumo } from '../cliente/Dashboard';

type Resultado = 'IDENTIFICADO' | 'CONFERENCIA' | 'INCOMPATIVEL' | 'DUPLICADO' | 'INVALIDO' | 'IGNORADO' | 'JA_IMPORTADO' | 'SEM_EMPRESA' | 'NAO_ENVIADO';

interface ResultadoArquivo {
  caminho: string;
  nome: string;
  resultado: Resultado;
  mensagem: string;
  entregaId?: string;
  itemId?: string;
  empresa?: string | null;
  rotina?: string | null;
  conferencia?: string | null;
  disponibilizada?: boolean;
}

interface Lote {
  id: string;
  nome: string | null;
  status: string;
  origem: string;
  totalArquivos: number;
  identificados: number;
  conferencia: number;
  duplicados: number;
  jaImportados: number;
  semEmpresa: number;
  invalidos: number;
  ignorados: number;
  criadoEm: string;
  concluidoEm: string | null;
  enviadoPor: { nome: string } | null;
}

const ROTULO: Record<Resultado, [string, CorBadge]> = {
  IDENTIFICADO: ['Identificado — aguardando conferência', 'verde'],
  CONFERENCIA: ['Conferência', 'ambar'],
  INCOMPATIVEL: ['Incompatível', 'vermelho'],
  DUPLICADO: ['Duplicado em conflito', 'ambar'],
  JA_IMPORTADO: ['Já importado', 'cinza'],
  SEM_EMPRESA: ['Empresa não cadastrada', 'vermelho'],
  INVALIDO: ['Inválido', 'vermelho'],
  IGNORADO: ['Ignorado (sistema/relatório)', 'cinza'],
  NAO_ENVIADO: ['Não enviado', 'vermelho'],
};

const CONFERENCIA_ROTULO: Record<string, string> = { CONTEUDO: 'conferido pelo conteúdo', PARCIAL: 'conferido parcialmente', APENAS_NOME: 'conferido apenas pelo nome' };

const POR_ENVIO = 10;

type Modo = 'pasta' | 'arquivos' | 'zip';

/** D304 — lote na gestão: a soma do que ficou para resolver; a conta aberta vai no detalhe da linha. */
function LinhaLoteGestao({ l }: { l: Lote }) {
  const resolver = l.conferencia + l.semEmpresa + l.duplicados;
  const conta: [string, number][] = [
    ['Na conferência', l.conferencia],
    ['Sem empresa cadastrada', l.semEmpresa],
    ['Em conflito', l.duplicados],
    ['Já importados', l.jaImportados],
  ];
  return (
    <tr>
      <td>
        {l.nome ?? '—'} {l.status === 'ABERTO' && <Badge cor="ambar">Em andamento</Badge>}
        <p className="text-xs text-texto-secundario">
          {formatarDataHora(l.criadoEm)} · {l.enviadoPor?.nome ?? (l.origem === 'API' ? 'Integração' : '—')}
        </p>
      </td>
      <td className="tabular-nums">{l.totalArquivos}</td>
      <td className="tabular-nums">{l.identificados}</td>
      <td className="whitespace-nowrap tabular-nums">
        {resolver}{' '}
        <Dica
          rotulo={`Detalhe do lote ${l.nome ?? ''}`.trim()}
          texto={conta.map(([rotulo, n]) => (
            <span key={rotulo} className="flex justify-between gap-3">
              <span>{rotulo}</span>
              <span className="tabular-nums">{n}</span>
            </span>
          ))}
        />
      </td>
    </tr>
  );
}

export function ImportacaoDocumentos() {
  const gestao = useGestao();
  const [modo, setModo] = useState<Modo>('pasta');
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [zip, setZip] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState<{ enviados: number; total: number; percentual: number } | null>(null);
  const [resultados, setResultados] = useState<ResultadoArquivo[] | null>(null);
  const [lote, setLote] = useState<Lote | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Resultado | ''>('');
  const entradaPasta = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const lotes = useQuery({ queryKey: ['interno', 'lotes'], queryFn: () => api.get<Paginado<Lote>>(`/interno/lotes${qs({ porPagina: 10 })}`) });

  const caminhoDe = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  const nomePasta = arquivos[0] ? caminhoDe(arquivos[0]).split('/')[0] : '';
  const prontoParaEnviar = modo === 'zip' ? !!zip : arquivos.length > 0;

  function limpar() {
    setResultados(null);
    setLote(null);
    setErro(null);
    setFiltro('');
    setProgresso(null);
  }

  async function enviarBloco(loteId: string, bloco: File[]): Promise<ResultadoArquivo[]> {
    const fd = new FormData();
    fd.append('caminhos', JSON.stringify(bloco.map(caminhoDe)));
    for (const f of bloco) fd.append('arquivo', f);
    try {
      const r = await enviarFormulario<{ resultados: ResultadoArquivo[] }>(`/interno/lotes/${loteId}/arquivos`, fd);
      return r.resultados;
    } catch (e) {
      // Bloco grande demais: reenvia um a um para isolar o arquivo acima do limite
      if (e instanceof ErroApi && e.status === 413 && bloco.length > 1) {
        const lista: ResultadoArquivo[] = [];
        for (const f of bloco) lista.push(...(await enviarBloco(loteId, [f])));
        return lista;
      }
      if (e instanceof ErroApi && e.status === 413) return [{ caminho: caminhoDe(bloco[0]), nome: bloco[0].name, resultado: 'NAO_ENVIADO', mensagem: `Arquivo maior que o limite de envio (${formatarTamanho(bloco[0].size)}).` }];
      throw e;
    }
  }

  async function enviar() {
    limpar();
    setEnviando(true);
    try {
      const novo = await api.post<Lote>('/interno/lotes', { nome: modo === 'zip' ? zip!.name : modo === 'pasta' ? nomePasta : `${arquivos.length} arquivo(s)` });
      const todos: ResultadoArquivo[] = [];
      if (modo === 'zip') {
        setProgresso({ enviados: 0, total: 1, percentual: 0 });
        const fd = new FormData();
        fd.append('arquivo', zip!);
        const r = await enviarFormulario<{ resultados: ResultadoArquivo[] }>(`/interno/lotes/${novo.id}/zip`, fd, (p) => setProgresso({ enviados: 0, total: 1, percentual: p }));
        todos.push(...r.resultados);
        setProgresso({ enviados: 1, total: 1, percentual: 100 });
      } else {
        for (let i = 0; i < arquivos.length; i += POR_ENVIO) {
          const bloco = arquivos.slice(i, i + POR_ENVIO);
          setProgresso({ enviados: i, total: arquivos.length, percentual: Math.round((i / arquivos.length) * 100) });
          todos.push(...(await enviarBloco(novo.id, bloco)));
          setResultados([...todos]);
        }
        setProgresso({ enviados: arquivos.length, total: arquivos.length, percentual: 100 });
      }
      setResultados(todos);
      setLote(await api.post<Lote>(`/interno/lotes/${novo.id}/concluir`));
      qc.invalidateQueries({ queryKey: ['interno'] });
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setEnviando(false);
    }
  }

  const conta = (r: Resultado) => (resultados ?? []).filter((x) => x.resultado === r).length;
  const visiveis = (resultados ?? []).filter((r) => !filtro || r.resultado === filtro);
  const alternar = (r: Resultado) => setFiltro(filtro === r ? '' : r);

  const regraDoNome = (
    <p className="text-xs text-texto-secundario">
      Nome esperado: <span className="font-mono">PREFIXO_CNPJ_AAAA-MM.pdf</span> (prefixos em <Link to="/interno/padroes-documento" className="link">Padrões de nome</Link>). A subpasta pode ter qualquer nome (ex.: a pasta da automação, <span className="font-mono">RAZÃO SOCIAL - MM.AAAA</span>). Tudo o que for identificado entra como <strong>aguardando conferência</strong> e só aparece ao cliente depois de alguém da equipe conferir e clicar em “Publicar para o cliente” (<Link to="/interno/conferencia?aba=guias" className="link">Conferência › Guias para publicar</Link>). A mesma guia importada de novo não duplica (“Já importado”). Arquivos não identificados, inválidos, em conflito ou incompatíveis vão para a <Link to="/interno/conferencia?aba=documentos&origem=DOCUMENTO" className="link">Conferência</Link>.
    </p>
  );

  return (
    <>
      <CabecalhoPagina
        titulo="Importar documentos"
        subtitulo={gestao ? 'O portal identifica empresa, rotina e competência pelo nome do arquivo e pela pasta.' : "Envie a pasta com os documentos produzidos (ex.: Fiscal/Simples Nacional/2026/10/<CNPJ>/SN_DAS_<CNPJ>_2026-10.pdf). O portal identifica empresa, rotina e competência pelo nome e pela pasta, confere o conteúdo do PDF e prepara as entregas — nada fica visível ao cliente antes de você disponibilizar."}
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <Cartao titulo="1. Documentos">
          <Abas
            abas={[
              { id: 'pasta', rotulo: 'Pasta' },
              { id: 'arquivos', rotulo: 'Arquivos' },
              { id: 'zip', rotulo: 'ZIP' },
            ]}
            ativa={modo}
            aoMudar={(m) => {
              setModo(m);
              setArquivos([]);
              setZip(null);
              limpar();
            }}
          />
          <div className="space-y-3">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-borda-forte bg-superficie-elevada px-4 py-6 text-center hover:border-destaque/60">
              {modo === 'pasta' ? <FolderOpen className="h-8 w-8 text-destaque" /> : modo === 'zip' ? <FileArchive className="h-8 w-8 text-destaque" /> : <Files className="h-8 w-8 text-destaque" />}
              <span className="text-sm font-medium text-texto">
                {modo === 'zip'
                  ? (zip?.name ?? 'Selecionar arquivo .zip')
                  : arquivos.length
                    ? `${arquivos.length} arquivo(s)${modo === 'pasta' && nomePasta ? ` da pasta "${nomePasta}"` : ''} · ${formatarTamanho(arquivos.reduce((s, f) => s + f.size, 0))}`
                    : modo === 'pasta'
                      ? 'Selecionar a pasta inteira'
                      : 'Selecionar vários arquivos'}
              </span>
              {modo === 'pasta' && (
                <input
                  ref={entradaPasta}
                  type="file"
                  multiple
                  className="hidden"
                  aria-label="Pasta de documentos"
                  {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                  onChange={(e) => {
                    setArquivos(Array.from(e.target.files ?? []));
                    limpar();
                  }}
                />
              )}
              {modo === 'arquivos' && (
                <input
                  type="file"
                  multiple
                  className="hidden"
                  aria-label="Arquivos de documentos"
                  onChange={(e) => {
                    setArquivos(Array.from(e.target.files ?? []));
                    limpar();
                  }}
                />
              )}
              {modo === 'zip' && (
                <input
                  type="file"
                  accept=".zip"
                  className="hidden"
                  aria-label="Arquivo ZIP de documentos"
                  onChange={(e) => {
                    setZip(e.target.files?.[0] ?? null);
                    limpar();
                  }}
                />
              )}
            </label>
            <Botao className="w-full" icone={<Upload className="h-4 w-4" />} disabled={!prontoParaEnviar} carregando={enviando} onClick={enviar}>
              2. Enviar e identificar
            </Botao>
            {progresso && (
              <div aria-label="Progresso do envio">
                <div className="h-2 overflow-hidden rounded-full bg-borda">
                  <div className="h-full bg-destaque transition-all" style={{ width: `${progresso.percentual}%` }} />
                </div>
                <p className="mt-1 text-xs text-texto-secundario">
                  {modo === 'zip' ? `Enviando o ZIP: ${progresso.percentual}%` : `${progresso.enviados} de ${progresso.total} arquivo(s) processado(s)`}
                </p>
              </div>
            )}
            {erro && <Alerta tipo="erro">{erro}</Alerta>}
            {!gestao && regraDoNome}
          </div>
        </Cartao>

        <div className="space-y-4 lg:col-span-2">
          {lote && (
            <Alerta tipo="sucesso" titulo="Lote concluído">
              <span data-testid="resumo-lote">
                {lote.totalArquivos} arquivo(s): {lote.identificados} identificado(s) aguardando conferência, {lote.jaImportados} já importado(s), {lote.semEmpresa} sem empresa cadastrada, {lote.conferencia} na conferência, {lote.duplicados} duplicado(s) em conflito, {lote.invalidos} inválido(s), {lote.ignorados} ignorado(s).
              </span>
              <span className="mt-1 flex flex-wrap gap-3">
                {lote.identificados > 0 && (
                  <Link to={`/interno/conferencia?aba=guias&lote=${lote.id}`} className="link">
                    Conferir as guias deste lote
                  </Link>
                )}
                <Link to="/interno/conferencia?aba=documentos&origem=DOCUMENTO" className="link">
                  Abrir a conferência
                </Link>
              </span>
            </Alerta>
          )}
          {resultados && (
            <>
              {conta('SEM_EMPRESA') > 0 && (
                <Alerta tipo="aviso" titulo="Relatório da importação: empresas não cadastradas">
                  {conta('SEM_EMPRESA')} arquivo(s) de empresa(s) que não existe(m) no portal. Nada foi cadastrado automaticamente: cadastre a empresa (se for do escritório) e use “Reprocessar” na Conferência.
                </Alerta>
              )}
              {/* D304 — gestão: só os resultados que aconteceram neste lote */}
              {gestao && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(
                    [
                      ['Identificados', 'IDENTIFICADO', conta('IDENTIFICADO'), <FileCheck2 key="i" />, 'verde'],
                      ['Conferência', 'CONFERENCIA', conta('CONFERENCIA'), <FileWarning key="i" />, 'ambar'],
                      ['Incompatíveis', 'INCOMPATIVEL', conta('INCOMPATIVEL'), <FileWarning key="i" />, 'vermelho'],
                      ['Sem empresa', 'SEM_EMPRESA', conta('SEM_EMPRESA'), <FileWarning key="i" />, 'vermelho'],
                      ['Em conflito', 'DUPLICADO', conta('DUPLICADO'), <Files key="i" />, 'ambar'],
                      ['Inválidos', 'INVALIDO', conta('INVALIDO') + conta('NAO_ENVIADO'), <FileWarning key="i" />, 'vermelho'],
                      ['Já importados', 'JA_IMPORTADO', conta('JA_IMPORTADO'), <Files key="i" />, 'cinza'],
                      ['Ignorados', 'IGNORADO', conta('IGNORADO'), <Files key="i" />, 'cinza'],
                    ] as const
                  )
                    .filter(([, id, valor]) => valor > 0 || id === 'IDENTIFICADO')
                    .map(([rotulo, id, valor, icone, cor]) => (
                      <CartaoResumo key={id} rotulo={rotulo} valor={valor} icone={icone} cor={cor} ativo={filtro === id} aoClicar={() => alternar(id)} />
                    ))}
                </div>
              )}
              {!gestao && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  <CartaoResumo rotulo="Identificados" valor={conta('IDENTIFICADO')} icone={<FileCheck2 />} cor="verde" ativo={filtro === 'IDENTIFICADO'} aoClicar={() => alternar('IDENTIFICADO')} />
                  <CartaoResumo rotulo="Conferência" valor={conta('CONFERENCIA')} icone={<FileWarning />} cor="ambar" ativo={filtro === 'CONFERENCIA'} aoClicar={() => alternar('CONFERENCIA')} />
                  <CartaoResumo rotulo="Incompatíveis" valor={conta('INCOMPATIVEL')} icone={<FileWarning />} cor="vermelho" ativo={filtro === 'INCOMPATIVEL'} aoClicar={() => alternar('INCOMPATIVEL')} />
                  <CartaoResumo rotulo="Já importados" valor={conta('JA_IMPORTADO')} icone={<Files />} cor="cinza" ativo={filtro === 'JA_IMPORTADO'} aoClicar={() => alternar('JA_IMPORTADO')} />
                  <CartaoResumo rotulo="Sem empresa" valor={conta('SEM_EMPRESA')} icone={<FileWarning />} cor="vermelho" ativo={filtro === 'SEM_EMPRESA'} aoClicar={() => alternar('SEM_EMPRESA')} />
                  <CartaoResumo rotulo="Em conflito" valor={conta('DUPLICADO')} icone={<Files />} cor="ambar" ativo={filtro === 'DUPLICADO'} aoClicar={() => alternar('DUPLICADO')} />
                  <CartaoResumo rotulo="Inválidos" valor={conta('INVALIDO') + conta('NAO_ENVIADO')} icone={<FileWarning />} cor="vermelho" ativo={filtro === 'INVALIDO'} aoClicar={() => alternar('INVALIDO')} />
                  <CartaoResumo rotulo="Ignorados" valor={conta('IGNORADO')} icone={<Files />} cor="cinza" ativo={filtro === 'IGNORADO'} aoClicar={() => alternar('IGNORADO')} />
                </div>
              )}
              <Cartao titulo={`Resultado por arquivo (${resultados.length})`} semPadding>
                <TabelaResponsiva>
                  <table className="tabela">
                    <thead>
                      <tr>
                        <th>Arquivo</th>
                        <th>Resultado</th>
                        <th>Detalhe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borda">
                      {visiveis.slice(0, 500).map((r, i) => (
                        <tr key={`${r.caminho}-${i}`} className={cx((r.resultado === 'INCOMPATIVEL' || r.resultado === 'SEM_EMPRESA') && 'bg-perigo-fundo/50', (r.resultado === 'CONFERENCIA' || r.resultado === 'DUPLICADO') && 'bg-atencao-fundo/45')}>
                          <td className="max-w-xs">
                            <p className="font-medium break-all text-texto">{r.nome}</p>
                            <p className="text-xs break-all text-texto-secundario">{r.caminho}</p>
                          </td>
                          <td>
                            <Badge cor={ROTULO[r.resultado][1]}>{ROTULO[r.resultado][0]}</Badge>
                            {r.conferencia && <p className="mt-1 text-xs text-texto-secundario">{CONFERENCIA_ROTULO[r.conferencia] ?? r.conferencia}</p>}
                          </td>
                          <td className="text-sm">
                            {r.empresa && <p className="font-medium">{r.empresa}</p>}
                            {r.rotina && <p className="text-xs text-texto-secundario">{r.rotina}</p>}
                            <p className="text-xs text-texto-secundario">{r.mensagem}</p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TabelaResponsiva>
              </Cartao>
            </>
          )}
          {gestao && (
            <>
              <SecaoRecolhida id="lotes" titulo="Lotes recentes" total={lotes.data?.itens.length ?? 0}>
                <TabelaResponsiva>
                  <table className="tabela">
                    <thead>
                      <tr>
                        <th data-rotulo="">Lote</th>
                        <th>Arquivos</th>
                        <th>Identificados</th>
                        <th>Para resolver</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borda">
                      {(lotes.data?.itens ?? []).map((l) => (
                        <LinhaLoteGestao key={l.id} l={l} />
                      ))}
                    </tbody>
                  </table>
                </TabelaResponsiva>
              </SecaoRecolhida>
              <SecaoRecolhida id="regra-nome" titulo="Como nomear os arquivos">
                <div className="p-4">{regraDoNome}</div>
              </SecaoRecolhida>
            </>
          )}
          {!gestao && (
            <Cartao titulo="Lotes recentes" semPadding>
              {(lotes.data?.itens ?? []).length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-texto-secundario">Nenhum lote enviado ainda.</p>
              ) : (
                <TabelaResponsiva>
                  <table className="tabela">
                    <thead>
                      <tr>
                        <th>Enviado em</th>
                        <th>Lote</th>
                        <th>Por</th>
                        <th>Arquivos</th>
                        <th>Identificados</th>
                        <th>Conferência</th>
                        <th>Já importados</th>
                        <th>Sem empresa</th>
                        <th>Em conflito</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borda">
                      {lotes.data!.itens.map((l) => (
                        <tr key={l.id}>
                          <td className="text-xs whitespace-nowrap">{formatarDataHora(l.criadoEm)}</td>
                          <td>
                            {l.nome ?? '—'} {l.status === 'ABERTO' && <Badge cor="ambar">Em andamento</Badge>}
                          </td>
                          <td className="text-sm">{l.enviadoPor?.nome ?? (l.origem === 'API' ? 'Integração' : '—')}</td>
                          <td className="text-center">{l.totalArquivos}</td>
                          <td className="text-center">{l.identificados}</td>
                          <td className="text-center">{l.conferencia}</td>
                          <td className="text-center">{l.jaImportados}</td>
                          <td className="text-center">{l.semEmpresa}</td>
                          <td className="text-center">{l.duplicados}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TabelaResponsiva>
              )}
            </Cartao>
          )}
        </div>
      </div>
    </>
  );
}
