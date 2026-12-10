import { Link, Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Building2, ChevronRight, KeyRound } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj } from '../../lib/formato';
import { ROTULO_PERFIL_EXTERNO, ROTULO_REGIME, type Regime } from '@shared/dominio';
import { ROTULO_ETAPA_DO_CLIENTE, TEXTO_AGUARDANDO_DOCUMENTOS } from '@shared/etapaCliente';
import { Badge, Botao, CabecalhoPagina, Carregando, EstadoErro, EstadoVazio, type CorBadge } from '../../components/ui';
import { COR_ETAPA_DO_CLIENTE } from '../../components/status';

/** Resumo da competência mais recente, pelos passos do cliente (shared/etapaCliente.ts). */
interface ResumoEmpresa {
  /** "Enviar documentos" */
  pendenciasCliente: number;
  /** "Guia disponível" */
  disponiveis: number;
  /** "Escritório trabalhando" */
  emAndamento: number;
  atrasadas: number;
  total: number;
}

interface EmpresaLista {
  id: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  cnpj: string;
  regime?: string;
  grupo: { nome: string } | null;
  perfis: (keyof typeof ROTULO_PERFIL_EXTERNO)[];
  resumo?: ResumoEmpresa | null;
}

function resumoTexto(r?: ResumoEmpresa | null): { texto: string; cor: CorBadge }[] {
  if (!r || r.total === 0) return [{ texto: 'Sem rotinas na competência', cor: 'cinza' }];
  const itens: { texto: string; cor: CorBadge }[] = [];
  if (r.atrasadas > 0) itens.push({ texto: `${r.atrasadas} atrasada${r.atrasadas > 1 ? 's' : ''}`, cor: 'vermelho' });
  if (r.pendenciasCliente > 0) itens.push({ texto: r.pendenciasCliente === 1 ? TEXTO_AGUARDANDO_DOCUMENTOS : `${r.pendenciasCliente} aguardando seus documentos`, cor: COR_ETAPA_DO_CLIENTE.ENVIAR_DOCUMENTOS });
  if (r.disponiveis > 0) itens.push({ texto: r.disponiveis === 1 ? ROTULO_ETAPA_DO_CLIENTE.GUIA_DISPONIVEL : `${r.disponiveis} guias disponíveis`, cor: COR_ETAPA_DO_CLIENTE.GUIA_DISPONIVEL });
  if (r.emAndamento > 0) itens.push({ texto: ROTULO_ETAPA_DO_CLIENTE.ESCRITORIO_TRABALHANDO, cor: COR_ETAPA_DO_CLIENTE.ESCRITORIO_TRABALHANDO });
  if (itens.length === 0) itens.push({ texto: 'Sem pendências', cor: 'verde' });
  return itens;
}

/** Visão do grupo empresarial / seletor de empresas autorizadas. */
export function SeletorEmpresas() {
  const { sessao } = useAuth();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['cliente', 'empresas'],
    queryFn: () => api.get<{ grupo: string | null; competencia: string | null; empresas: EmpresaLista[] }>('/cliente/empresas'),
  });

  if (isLoading) return <Carregando />;
  if (error) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const empresas = data?.empresas ?? [];
  if (empresas.length === 1) return <Navigate to={`/empresas/${empresas[0].id}`} replace />;

  return (
    <>
      <CabecalhoPagina
        titulo={data?.grupo ?? 'Minhas empresas'}
        subtitulo={
          <>
            {empresas.length} CNPJ{empresas.length === 1 ? '' : 's'} vinculado{empresas.length === 1 ? '' : 's'} · {sessao?.usuario.nome}
            {data?.competencia && <> · Competência {data.competencia}</>}
          </>
        }
        acoes={
          <Link to="/solicitar-acesso">
            <Botao variante="secundario" icone={<KeyRound className="h-4 w-4" />}>
              Solicitar acesso a outra empresa
            </Botao>
          </Link>
        }
      />
      {empresas.length === 0 ? (
        <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
          <EstadoVazio
            icone={<Building2 className="h-10 w-10" />}
            titulo="Você ainda não tem empresas liberadas"
            descricao="Solicite acesso informando o CNPJ da empresa. Se o escritório enviou um código de convite, informe-o para liberar o acesso na hora."
            acao={
              <Link to="/solicitar-acesso">
                <Botao>Solicitar acesso</Botao>
              </Link>
            }
          />
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {empresas.map((e) => (
            <li key={e.id}>
              <Link to={`/empresas/${e.id}`} className="group flex h-full flex-col rounded-xl border border-borda bg-superficie p-4 shadow-xs transition hover:border-destaque/60 hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-texto">{e.nomeFantasia || e.razaoSocial}</p>
                    {e.nomeFantasia && <p className="truncate text-xs text-texto-secundario">{e.razaoSocial}</p>}
                    <p className="mt-0.5 text-xs text-texto-secundario">
                      <span className="font-mono">{formatarCnpj(e.cnpj)}</span>
                      {e.regime && <> · {ROTULO_REGIME[e.regime as Regime] ?? e.regime}</>}
                    </p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-texto-terciario group-hover:text-destaque-hover" />
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {resumoTexto(e.resumo).map((r) => (
                    <Badge key={r.texto} cor={r.cor}>
                      {r.texto}
                    </Badge>
                  ))}
                </div>
                <p className="mt-auto pt-3 text-xs text-texto-terciario">{e.perfis.map((p) => ROTULO_PERFIL_EXTERNO[p]).join(', ')}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
