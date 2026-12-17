import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, ShieldCheck } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { formatarCnpj, formatarData, formatarDataHora } from '../../lib/formato';
import type { Paginado } from '../../lib/tipos';
import { Botao, CabecalhoPagina, Campo, Carregando, classeBotao, EstadoErro, EstadoVazio, Modal, Paginacao, TabelaResponsiva } from '../../components/ui';
import { FiltrosEmFolha, FiltrosEmUso } from '../../components/filtros';
import { useCelularDaGestao } from '../../lib/celularDaGestao';

interface Registro {
  id: string;
  usuarioEmail: string | null;
  acao: string;
  entidade: string | null;
  entidadeId: string | null;
  empresa: { razaoSocial: string; cnpj: string } | null;
  antes: string | null;
  depois: string | null;
  ip: string | null;
  userAgent: string | null;
  criadoEm: string;
}

function json(s: string | null) {
  if (!s) return '—';
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

/** Consulta ao log de auditoria (somente leitura; registros imutáveis). */
export function Auditoria({ empresaId }: { empresaId?: string }) {
  const [f, setF] = useState({ usuario: '', acao: '', de: '', ate: '' });
  const [aplicado, setAplicado] = useState(f);
  const [pagina, setPagina] = useState(1);
  const [aberto, setAberto] = useState<Registro | null>(null);
  const filtros = { ...aplicado, empresaId };

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'auditoria', filtros, pagina],
    queryFn: () => api.get<Paginado<Registro>>(`/interno/auditoria${qs({ ...filtros, pagina, porPagina: 50 })}`),
  });

  const celular = useCelularDaGestao();
  const aplicar = (v: typeof f) => {
    setF(v);
    setAplicado(v);
    setPagina(1);
  };
  const ROTULOS: Record<keyof typeof f, string> = { usuario: 'Usuário', acao: 'Ação', de: 'De', ate: 'Até' };
  const mostrar = (k: keyof typeof f, v: string) => (k === 'de' || k === 'ate' ? formatarData(`${v}T12:00:00`) : `"${v}"`);
  const filtrosEmUso = (Object.keys(ROTULOS) as (keyof typeof f)[])
    .filter((k) => aplicado[k])
    .map((k) => ({ chave: k, rotulo: `${ROTULOS[k]}: ${mostrar(k, aplicado[k])}`, limpar: () => aplicar({ ...aplicado, [k]: '' }) }));
  const vazio = { usuario: '', acao: '', de: '', ate: '' };

  const conteudo = (
    <>
      {celular ? (
        // D337 — celular da gestão: os 4 campos numa folha de filtros; à mostra, o CSV e o que estiver em uso
        <>
          <FiltrosEmFolha
            valores={aplicado}
            vazio={vazio}
            ativos={filtrosEmUso.length}
            aoAplicar={aplicar}
            aoLado={
              <a href={`/api/interno/auditoria/exportar.csv${qs(filtros)}`} className={classeBotao('secundario')}>
                <Download className="h-4 w-4" aria-hidden /> Exportar CSV
              </a>
            }
          >
            {(v, mudar) => (
              <>
                <Campo rotulo="Usuário (e-mail)" value={v.usuario} onChange={(e) => mudar({ usuario: e.target.value })} />
                <Campo rotulo="Ação (prefixo)" placeholder="ex.: login, arquivo" value={v.acao} onChange={(e) => mudar({ acao: e.target.value })} />
                <div className="grid grid-cols-2 gap-2">
                  <Campo rotulo="De" type="date" value={v.de} onChange={(e) => mudar({ de: e.target.value })} />
                  <Campo rotulo="Até" type="date" value={v.ate} onChange={(e) => mudar({ ate: e.target.value })} />
                </div>
              </>
            )}
          </FiltrosEmFolha>
          <FiltrosEmUso filtros={filtrosEmUso} limparTodos={() => aplicar(vazio)} />
        </>
      ) : (
      <form
        className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5"
        onSubmit={(e) => {
          e.preventDefault();
          setAplicado(f);
          setPagina(1);
        }}
      >
        <Campo rotulo="Usuário (e-mail)" value={f.usuario} onChange={(e) => setF({ ...f, usuario: e.target.value })} />
        <Campo rotulo="Ação (prefixo)" placeholder="ex.: login, arquivo" value={f.acao} onChange={(e) => setF({ ...f, acao: e.target.value })} />
        <Campo rotulo="De" type="date" value={f.de} onChange={(e) => setF({ ...f, de: e.target.value })} />
        <Campo rotulo="Até" type="date" value={f.ate} onChange={(e) => setF({ ...f, ate: e.target.value })} />
        <div className="flex flex-wrap items-end gap-2">
          <Botao type="submit">Filtrar</Botao>
          <a href={`/api/interno/auditoria/exportar.csv${qs(filtros)}`}>
            <Botao variante="secundario" icone={<Download className="h-4 w-4" />}>
              CSV
            </Botao>
          </a>
        </div>
      </form>
      )}
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          <EstadoVazio icone={<ShieldCheck className="h-10 w-10" />} titulo="Nenhum registro no período" />
        ) : (
          <>
            <TabelaResponsiva>
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Data/hora</th>
                    <th>Usuário</th>
                    <th>Ação</th>
                    <th>Empresa</th>
                    <th>IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data!.itens.map((r) => (
                    <tr key={r.id} className="cursor-pointer" onClick={() => setAberto(r)}>
                      <td className="text-xs whitespace-nowrap">{formatarDataHora(r.criadoEm)}</td>
                      <td className="text-xs">{r.usuarioEmail ?? 'sistema'}</td>
                      <td>
                        <code className="rounded bg-superficie-elevada px-1.5 py-0.5 text-xs">{r.acao}</code>
                      </td>
                      <td className="text-xs">{r.empresa ? `${r.empresa.razaoSocial} (${formatarCnpj(r.empresa.cnpj)})` : '—'}</td>
                      <td className="font-mono text-xs">{r.ip ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TabelaResponsiva>
            <Paginacao pagina={pagina} porPagina={50} total={data!.total} aoMudar={setPagina} />
          </>
        )}
      </div>
      {aberto && (
        <Modal aberto aoFechar={() => setAberto(null)} titulo={aberto.acao} largura="lg">
          <dl className="space-y-2 text-sm">
            <p><strong>Data/hora:</strong> {formatarDataHora(aberto.criadoEm)}</p>
            <p><strong>Usuário:</strong> {aberto.usuarioEmail ?? 'sistema'}</p>
            <p><strong>Entidade:</strong> {aberto.entidade ?? '—'} {aberto.entidadeId && <code className="text-xs">{aberto.entidadeId}</code>}</p>
            <p><strong>IP / navegador:</strong> {aberto.ip ?? '—'} · <span className="text-xs text-texto-secundario">{aberto.userAgent ?? '—'}</span></p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="font-semibold">Antes</p>
                <pre className="mt-1 max-h-72 overflow-auto rounded-lg bg-superficie-elevada p-2 text-xs">{json(aberto.antes)}</pre>
              </div>
              <div>
                <p className="font-semibold">Depois</p>
                <pre className="mt-1 max-h-72 overflow-auto rounded-lg bg-superficie-elevada p-2 text-xs">{json(aberto.depois)}</pre>
              </div>
            </div>
          </dl>
        </Modal>
      )}
    </>
  );

  if (empresaId) return conteudo;
  return (
    <>
      <CabecalhoPagina titulo="Auditoria" subtitulo="Registro imutável de acessos, envios, downloads, mudanças de status e alterações de cadastro." />
      {conteudo}
    </>
  );
}
