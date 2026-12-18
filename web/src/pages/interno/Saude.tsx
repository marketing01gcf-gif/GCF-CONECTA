import { useQuery } from '@tanstack/react-query';
import { Activity, Database, HardDrive, Mail, RefreshCw, Save, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { api } from '../../lib/api';
import { formatarDataHora, formatarTamanho } from '../../lib/formato';
import { Alerta, Badge, Botao, CabecalhoPagina, Cartao, Carregando, EstadoErro, ItemDefinicao, TabelaResponsiva } from '../../components/ui';
import { useAuth } from '../../auth/AuthContext';

/** Bloco 9 — Saúde do sistema (só Administrador; o servidor confere a permissão `sistema.saude`). */

export interface EstadoEnvioEmails {
  modo: 'desligado' | 'teste' | 'ligado';
  saem: boolean;
  smtpConfigurado: boolean;
  emailTeste: string | null;
  origem: string;
  descricao: string;
}

interface EstadoSistema {
  geradoEm: string;
  ok: boolean;
  atencao: string[];
  banco: { ok: boolean; latenciaMs: number | null; bytes: number | null; empresas: number | null; usuarios: number | null; erro: string | null };
  disco: { ok: boolean; totalBytes: number | null; livreBytes: number | null; percentualLivre: number | null; erro: string | null };
  backup: {
    ok: boolean;
    automatico: boolean;
    manter: number;
    ultimo: { pasta: string; criadoEm: string; horasAtras: number; bytesBanco: number; storage: { incluido: boolean; arquivos: number; bytes: number } } | null;
  };
  email: EstadoEnvioEmails;
  erros: { horas: number; total: number; porOrigem: Record<string, number>; itens: { id: string; criadoEm: string; origem: string; rota: string | null; metodo: string | null; status: number | null; mensagem: string }[] };
  servidor: { iniciadoEm: string; ambiente: string; node: string; memoriaMb: number; jobsAtivos: boolean };
}

/** Espaço em disco em GB quando passa de 1 GB (com vírgula decimal). */
function tamanhoDisco(bytes: number) {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB` : formatarTamanho(bytes);
}

const ROTULO_MODO: Record<EstadoEnvioEmails['modo'], string> = { desligado: 'DESLIGADO', teste: 'TESTE', ligado: 'LIGADO' };
const ORIGEM_ERRO: Record<string, string> = { SERVIDOR: 'Servidor', TELA: 'Tela', ROTINA: 'Rotina automática' };

function Situacao({ ok, textoOk = 'OK', textoProblema = 'Atenção' }: { ok: boolean; textoOk?: string; textoProblema?: string }) {
  return <Badge cor={ok ? 'verde' : 'ambar'}>{ok ? textoOk : textoProblema}</Badge>;
}

function CartaoItem({ titulo, icone, ok, children, testid }: { titulo: string; icone: ReactNode; ok: boolean; children: ReactNode; testid: string }) {
  return (
    <Cartao
      titulo={
        <span className="flex items-center gap-2">
          {icone} {titulo}
        </span>
      }
      acoes={<Situacao ok={ok} />}
    >
      <dl className="grid gap-3 sm:grid-cols-2" data-testid={testid}>
        {children}
      </dl>
    </Cartao>
  );
}

export function Saude() {
  const { tem } = useAuth();
  const permitido = tem('sistema.saude');
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['interno', 'sistema', 'saude'],
    queryFn: () => api.get<EstadoSistema>('/interno/sistema/saude'),
    enabled: permitido,
  });

  if (!permitido) {
    return (
      <>
        <CabecalhoPagina titulo="Saúde do sistema" />
        <Alerta tipo="aviso">Esta página é só para o Administrador.</Alerta>
      </>
    );
  }

  return (
    <>
      <CabecalhoPagina
        titulo="Saúde do sistema"
        subtitulo="Banco de dados, espaço em disco, último backup, envio de e-mails e erros das últimas 24 horas."
        acoes={
          <Botao variante="secundario" tamanho="sm" icone={<RefreshCw className="h-4 w-4" />} carregando={isFetching} onClick={() => refetch()}>
            Atualizar
          </Botao>
        }
      />
      {isLoading ? (
        <Carregando />
      ) : error || !data ? (
        <EstadoErro erro={error} tentarNovamente={() => refetch()} />
      ) : (
        <div className="space-y-5" data-testid="pagina-saude">
          {data.ok ? (
            <Alerta tipo="sucesso" titulo="Tudo certo">
              Nenhum ponto de atenção. Verificado em {formatarDataHora(data.geradoEm)}.
            </Alerta>
          ) : (
            <Alerta tipo="aviso" titulo="Pontos de atenção">
              <ul className="list-disc pl-5" data-testid="saude-atencao">
                {data.atencao.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </Alerta>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            <CartaoItem titulo="Banco de dados" icone={<Database className="h-4 w-4" />} ok={data.banco.ok} testid="saude-banco">
              <ItemDefinicao rotulo="Situação">{data.banco.ok ? `Respondendo (${data.banco.latenciaMs} ms)` : data.banco.erro}</ItemDefinicao>
              <ItemDefinicao rotulo="Tamanho">{data.banco.bytes != null ? formatarTamanho(data.banco.bytes) : '—'}</ItemDefinicao>
              <ItemDefinicao rotulo="Empresas">{data.banco.empresas ?? '—'}</ItemDefinicao>
              <ItemDefinicao rotulo="Usuários">{data.banco.usuarios ?? '—'}</ItemDefinicao>
            </CartaoItem>

            <CartaoItem titulo="Espaço em disco" icone={<HardDrive className="h-4 w-4" />} ok={data.disco.ok} testid="saude-disco">
              <ItemDefinicao rotulo="Livre">{data.disco.livreBytes != null ? `${tamanhoDisco(data.disco.livreBytes)} (${(data.disco.percentualLivre ?? 0).toLocaleString('pt-BR')}%)` : data.disco.erro}</ItemDefinicao>
              <ItemDefinicao rotulo="Total">{data.disco.totalBytes != null ? tamanhoDisco(data.disco.totalBytes) : '—'}</ItemDefinicao>
            </CartaoItem>

            <CartaoItem titulo="Último backup" icone={<Save className="h-4 w-4" />} ok={data.backup.ok} testid="saude-backup">
              {data.backup.ultimo ? (
                <>
                  <ItemDefinicao rotulo="Quando">
                    {formatarDataHora(data.backup.ultimo.criadoEm)} ({data.backup.ultimo.horasAtras < 1 ? 'há menos de 1 h' : `há ${Math.round(data.backup.ultimo.horasAtras)} h`})
                  </ItemDefinicao>
                  <ItemDefinicao rotulo="Conteúdo">
                    Banco {formatarTamanho(data.backup.ultimo.bytesBanco)} · {data.backup.ultimo.storage.arquivos} arquivo(s)
                  </ItemDefinicao>
                </>
              ) : (
                <ItemDefinicao rotulo="Quando">Nenhum backup encontrado</ItemDefinicao>
              )}
              <ItemDefinicao rotulo="Backup automático">{data.backup.automatico ? `Ligado (todo dia às 01:30; mantém ${data.backup.manter})` : 'Desligado (BACKUP_AUTOMATICO)'}</ItemDefinicao>
            </CartaoItem>

            <CartaoItem titulo="Envio de e-mails" icone={<Mail className="h-4 w-4" />} ok={data.email.modo === 'desligado' || data.email.saem} testid="saude-email">
              <ItemDefinicao rotulo="Chave ENVIO_EMAILS">
                <Badge cor={data.email.modo === 'ligado' ? 'verde' : data.email.modo === 'teste' ? 'azul' : 'cinza'}>{ROTULO_MODO[data.email.modo]}</Badge>
                <span className="ml-2 text-xs text-texto-secundario">({data.email.origem})</span>
              </ItemDefinicao>
              <ItemDefinicao rotulo="SMTP">{data.email.smtpConfigurado ? 'Configurado' : 'Não configurado'}</ItemDefinicao>
              <ItemDefinicao rotulo="O que acontece" className="sm:col-span-2">
                {data.email.descricao}
              </ItemDefinicao>
            </CartaoItem>
          </div>

          <Cartao
            titulo={
              <span className="flex items-center gap-2">
                <TriangleAlert className="h-4 w-4" /> Erros nas últimas {data.erros.horas} h ({data.erros.total})
              </span>
            }
            semPadding
          >
            {data.erros.itens.length === 0 ? (
              <p className="px-4 py-4 text-sm text-texto-secundario" data-testid="saude-erros">
                Nenhum erro registrado.
              </p>
            ) : (
              <TabelaResponsiva>
                <table className="tabela" data-testid="saude-erros">
                  <thead>
                    <tr>
                      <th>Quando</th>
                      <th>Origem</th>
                      <th>Onde</th>
                      <th>Mensagem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borda">
                    {data.erros.itens.map((e) => (
                      <tr key={e.id}>
                        <td className="text-xs whitespace-nowrap">{formatarDataHora(e.criadoEm)}</td>
                        <td>{ORIGEM_ERRO[e.origem] ?? e.origem}</td>
                        <td className="font-mono text-xs break-all">
                          {e.metodo ? `${e.metodo} ` : ''}
                          {e.rota ?? '—'}
                          {e.status ? ` (${e.status})` : ''}
                        </td>
                        <td className="text-xs break-words">{e.mensagem}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TabelaResponsiva>
            )}
          </Cartao>

          <Cartao
            titulo={
              <span className="flex items-center gap-2">
                <Activity className="h-4 w-4" /> Servidor
              </span>
            }
          >
            <dl className="grid gap-3 sm:grid-cols-4">
              <ItemDefinicao rotulo="No ar desde">{formatarDataHora(data.servidor.iniciadoEm)}</ItemDefinicao>
              <ItemDefinicao rotulo="Ambiente">{data.servidor.ambiente}</ItemDefinicao>
              <ItemDefinicao rotulo="Memória">{data.servidor.memoriaMb} MB</ItemDefinicao>
              <ItemDefinicao rotulo="Rotinas automáticas">{data.servidor.jobsAtivos ? 'Ligadas' : 'Desligadas'}</ItemDefinicao>
            </dl>
          </Cartao>
        </div>
      )}
    </>
  );
}
