import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, PanelTopOpen, Pencil, Ticket } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarData, formatarDataHora, formatarTelefone } from '../../lib/formato';
import { descreverPreferencia, ROTULO_ORIGEM_DATA_RECOMENDADA, ROTULO_PERFIL_EXTERNO, ROTULO_REGIME, type PerfilExterno } from '@shared/dominio';
import { Abas, Alerta, Badge, Botao, CabecalhoPagina, Cartao, Carregando, EstadoErro, EstadoVazio, ItemDefinicao, SemMoldura, TabelaResponsiva, useToast } from '../../components/ui';
import { BadgeStatusVinculo } from '../../components/status';
import { SiglaGrupo } from '../../components/grupo';
import { mesDoRotulo } from '../../components/checklistEmpresas';
import { JanelaDaEmpresa } from '../../components/janelaDaEmpresa';
import { FormEmpresa, type EmpresaInterna } from './Empresas';
import { ModalAcaoVinculo, ModalConvite, type VinculoInterno } from './Vinculos';
import { Auditoria } from './Auditoria';
import { AbaRotinasEmpresa } from './rotinas/AbaRotinasEmpresa';
import { AbaHistoricoEmpresa, useHistoricoDaEmpresa } from './rotinas/AbaHistoricoEmpresa';
import { AbaArquivosEmpresa } from './documentos/AbaArquivosEmpresa';
import { CartaoMovimentoEmpresa, useMovimentoEmpresa } from '../../components/movimento';
import { SecaoRecolhida, useGestao } from '../../components/verMais';
import { TabelaHistoricoResponsabilidade, type ItemHistoricoResponsabilidade } from '../../components/responsabilidade';
import { BotaoRedefinirSenha } from '../../components/redefinirSenha';

interface Ficha extends EmpresaInterna {
  podeOperar: boolean;
  responsavelExcecaoPor: { id: string; nome: string } | null;
  criadoEm: string;
  vinculos: (Omit<VinculoInterno, 'empresa' | 'aprovadoPor'> & { usuario: VinculoInterno['usuario'] & { ultimoAcesso: string | null } })[];
  preferenciasNaoAtendidas: { rotinaId: string; rotina: string; dataRecomendada: string | null; origem: keyof typeof ROTULO_ORIGEM_DATA_RECOMENDADA | null; disponibilizadaEm: string }[];
}

type Aba = 'dados' | 'usuarios' | 'rotinas' | 'historico' | 'arquivos' | 'auditoria';

/**
 * D607 — o Administrador não tem as telas do dia a dia no menu: em emergência, abre daqui a janela da empresa, com tudo o que o
 * Supervisor faz nela. Começa no mês mais recente, como Minhas atividades, e deixa trocar para os outros.
 */
function AbrirJanelaDoMes({ empresa: { id, razaoSocial, cnpj } }: { empresa: Ficha }) {
  const [aberta, setAberta] = useState(false);
  const { data } = useHistoricoDaEmpresa(id);
  const meses = [...new Set((data ?? []).map((h) => mesDoRotulo(h.competencia)))];
  return (
    <>
      <Botao
        variante="secundario"
        icone={<PanelTopOpen className="h-4 w-4" />}
        disabled={meses.length === 0}
        title={data?.length === 0 ? 'Esta empresa ainda não tem rotinas abertas' : undefined}
        onClick={() => setAberta(true)}
        data-testid="abrir-janela-do-mes"
      >
        Abrir a janela do mês
      </Botao>
      {aberta && <JanelaDaEmpresa empresa={{ id, razaoSocial, cnpj, meses }} aoFechar={() => setAberta(false)} />}
    </>
  );
}

export function EmpresaFicha() {
  const { id } = useParams();
  const { tem, sessao } = useAuth();
  const perfil = sessao?.usuario.perfilInterno;
  const gestao = useGestao();
  const [aba, setAba] = useState<Aba>('dados');
  const [editando, setEditando] = useState(false);
  const { data: e, isLoading, error, refetch } = useQuery({ queryKey: ['interno', 'empresa', id], queryFn: () => api.get<Ficha>(`/interno/empresas/${id}`) });

  if (isLoading) return <Carregando />;
  if (error || !e) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  const abas: { id: Aba; rotulo: string }[] = [
    { id: 'dados', rotulo: 'Dados cadastrais' },
    { id: 'usuarios', rotulo: `Usuários (${e.vinculos.filter((v) => v.status === 'APROVADO').length})` },
    { id: 'rotinas', rotulo: 'Rotinas e documentos' },
    { id: 'historico', rotulo: 'Histórico por competência' },
    { id: 'arquivos', rotulo: 'Arquivos' },
  ];
  if (tem('auditoria.visualizar')) abas.push({ id: 'auditoria', rotulo: 'Auditoria' });

  return (
    <>
      <CabecalhoPagina
        voltar={
          <Link to="/interno/empresas" className="inline-flex items-center gap-1 text-sm link">
            <ArrowLeft className="h-4 w-4" /> Empresas
          </Link>
        }
        titulo={e.razaoSocial}
        subtitulo={
          // D252: o selo "Fora da sua carteira" saiu — o Fiscal só abre empresas da carteira dele (as demais dão 404)
          (!e.ativa || e.pedirDocumentosPortal === false) && (
            <span className="flex flex-wrap items-center gap-2">
              {!e.ativa && <Badge>Inativa</Badge>}
              {/* D263 — a empresa não recebe pedidos de documentos pelo portal */}
              {e.pedirDocumentosPortal === false && (
                <Badge cor="ambar" titulo="As rotinas desta empresa não geram pedidos ao cliente; os documentos ficam como recebidos fora do portal.">
                  Documentos fora do portal
                </Badge>
              )}
            </span>
          )
        }
        acoes={
          tem('empresa.gerenciar') && (
            <>
              {e.ativa && perfil === 'ADMIN' && <AbrirJanelaDoMes empresa={e} />}
              <Botao variante="secundario" icone={<Pencil className="h-4 w-4" />} onClick={() => setEditando(true)}>
                Editar
              </Botao>
            </>
          )
        }
      />
      <CabecalhoEmpresa empresa={e} />
      <Abas abas={abas} ativa={aba} aoMudar={setAba} />
      {aba === 'dados' && (
        <div className="space-y-5">
        <Cartao>
          {/* Razão social, CNPJ, regime, inscrições, município/UF e responsável fiscal ficam no cabeçalho da ficha (sem repetir aqui) */}
          <dl className={gestao ? 'grid grid-cols-2 gap-4 sm:grid-cols-3' : 'grid gap-4 sm:grid-cols-3'}>
            <ItemDefinicao rotulo="Nome fantasia">{e.nomeFantasia ?? '—'}</ItemDefinicao>
            <ItemDefinicao rotulo="Telefone">
              {e.telefone ? (
                <a href={`tel:+55${e.telefone}`} className="link whitespace-nowrap" data-testid="ficha-telefone">
                  {formatarTelefone(e.telefone)}
                </a>
              ) : (
                <span data-testid="ficha-telefone">—</span>
              )}
            </ItemDefinicao>
            <ItemDefinicao rotulo="Grupo empresarial">
              {e.grupo ? <SiglaGrupo grupo={e.grupo} para={`/interno/grupos/${e.grupo.id}`} /> : '—'}
            </ItemDefinicao>
            <ItemDefinicao rotulo="Responsável do grupo">{e.grupo ? (e.grupo.responsavelFiscal?.nome ?? 'não definido') : '—'}</ItemDefinicao>
            <ItemDefinicao rotulo="Cadastrada em">{formatarData(e.criadoEm)}</ItemDefinicao>
            <ItemDefinicao rotulo="E-mails de contato" className={gestao ? 'col-span-2 sm:col-span-3' : 'sm:col-span-3'}>
              <span data-testid="ficha-emails-contato">
                {(e.emailsContato ?? []).length ? (e.emailsContato ?? []).join(', ') : '—'}
              </span>
              <span className="block text-xs text-texto-terciario">Só reconhecem o pedido de acesso do cliente; não recebem nada do portal.</span>
            </ItemDefinicao>
          </dl>
          {e.responsavelExcecao && (
            <Alerta tipo="aviso" className="mt-4" titulo="Responsável diferente do responsável do grupo (exceção autorizada)">
              {e.responsavelExcecaoMotivo}
              {e.responsavelExcecaoPor && ` — autorizada por ${e.responsavelExcecaoPor.nome}`}
              {e.responsavelExcecaoEm && ` em ${formatarDataHora(e.responsavelExcecaoEm)}`}
            </Alerta>
          )}
        </Cartao>
        {gestao ? (
          <SecoesDaFicha empresa={e} podeEditar={tem('empresa.gerenciar')} aoEditar={() => setEditando(true)} />
        ) : (
          <>
            <CartaoMovimentoEmpresa empresaId={e.id} />
            <PreferenciaEntregaEmpresa empresa={e} podeEditar={tem('empresa.gerenciar')} aoEditar={() => setEditando(true)} />
            <HistoricoResponsabilidadeEmpresa empresaId={e.id} />
          </>
        )}
        </div>
      )}
      {aba === 'usuarios' && <AbaUsuarios empresa={e} />}
      {aba === 'rotinas' && <AbaRotinasEmpresa empresaId={e.id} regime={e.regime} />}
      {aba === 'historico' && <AbaHistoricoEmpresa empresaId={e.id} />}
      {aba === 'arquivos' && <AbaArquivosEmpresa empresaId={e.id} />}
      {aba === 'auditoria' && <Auditoria empresaId={e.id} />}
      {editando && (
        <FormEmpresa
          empresa={e}
          aoFechar={() => {
            setEditando(false);
            refetch();
          }}
        />
      )}
    </>
  );
}

/** D306 — na gestão, movimento, preferência e histórico ficam recolhidos, com o resumo na própria linha. */
function SecoesDaFicha({ empresa: e, podeEditar, aoEditar }: { empresa: Ficha; podeEditar: boolean; aoEditar: () => void }) {
  const movimento = useMovimentoEmpresa(e.id).data;
  const descricao = descreverPreferencia(e.preferenciaEntregaTipo, e.preferenciaEntregaValor);
  return (
    <div className="space-y-2">
      <SecaoRecolhida
        id="ficha-movimento"
        nivel={2}
        titulo="Movimento"
        resumo={movimento?.alerta && movimento.sequencia ? <Badge cor="ambar">Sem movimento há {movimento.sequencia.meses} meses</Badge> : movimento ? 'Sem alerta' : undefined}
      >
        <SemMoldura>
          <CartaoMovimentoEmpresa empresaId={e.id} />
        </SemMoldura>
      </SecaoRecolhida>
      <SecaoRecolhida id="ficha-preferencia" nivel={2} titulo="Preferência de recebimento" resumo={descricao ? `Receber ${descricao}` : 'Regra geral'}>
        <SemMoldura>
          <PreferenciaEntregaEmpresa empresa={e} podeEditar={podeEditar} aoEditar={aoEditar} />
        </SemMoldura>
      </SecaoRecolhida>
      <SecaoRecolhida id="ficha-responsabilidade" nivel={2} titulo="Histórico de responsabilidade">
        <SemMoldura>
          <HistoricoResponsabilidadeEmpresa empresaId={e.id} />
        </SemMoldura>
      </SecaoRecolhida>
    </div>
  );
}

/**
 * Cabeçalho da ficha (visível em todas as abas): CNPJ, regime, inscrições estadual e municipal, município/UF e
 * responsável fiscal — a razão social é o título da página. "—" quando o dado não foi informado.
 * Celular: duas colunas (CNPJ e responsável ocupam a linha toda); tablet: três; notebook largo: seis.
 */
function CabecalhoEmpresa({ empresa: e }: { empresa: Ficha }) {
  const valor = 'text-sm font-semibold text-texto sm:text-base [overflow-wrap:anywhere]';
  const gestao = useGestao();
  return (
    <dl className="mb-5 grid grid-cols-2 gap-x-4 gap-y-3 sombra-suave rounded-2xl border border-borda bg-bloco p-4 sm:grid-cols-3 xl:grid-cols-6" data-testid="cabecalho-empresa">
      <ItemDefinicao rotulo="CNPJ" className="col-span-2 whitespace-nowrap sm:col-span-1">
        {/* Na gestão, o CNPJ não quebra de linha */}
        <span className={gestao ? 'text-sm font-semibold whitespace-nowrap text-texto' : valor}>{formatarCnpj(e.cnpj)}</span>
      </ItemDefinicao>
      <ItemDefinicao rotulo="Regime">
        <span className={valor}>{ROTULO_REGIME[e.regime] ?? e.regime}</span>
      </ItemDefinicao>
      <ItemDefinicao rotulo="Inscrição estadual">
        <span className={valor} data-testid="cabecalho-ie">{e.inscricaoEstadual || '—'}</span>
      </ItemDefinicao>
      <ItemDefinicao rotulo="Inscrição municipal">
        <span className={valor} data-testid="cabecalho-im">{e.inscricaoMunicipal || '—'}</span>
      </ItemDefinicao>
      <ItemDefinicao rotulo="Município/UF">
        <span className={valor}>
          {e.municipio}/{e.uf}
        </span>
      </ItemDefinicao>
      <ItemDefinicao rotulo="Responsável fiscal" className="col-span-2 sm:col-span-1">
        <span className={valor}>{e.responsavelFiscal?.nome ?? '—'}</span>
        {e.responsavelExcecao && (
          <Badge cor="ambar" className="ml-1">
            Exceção autorizada
          </Badge>
        )}
      </ItemDefinicao>
    </dl>
  );
}

/** Preferência de recebimento (calendário preventivo) e histórico de "preferência não atendida". Uso interno. */
function PreferenciaEntregaEmpresa({ empresa: e, podeEditar, aoEditar }: { empresa: Ficha; podeEditar: boolean; aoEditar: () => void }) {
  const descricao = descreverPreferencia(e.preferenciaEntregaTipo, e.preferenciaEntregaValor);
  return (
    <Cartao
      titulo="Preferência de recebimento das entregas"
      acoes={
        podeEditar && (
          <Botao tamanho="sm" variante="fantasma" icone={<Pencil className="h-3.5 w-3.5" />} onClick={aoEditar}>
            Alterar
          </Botao>
        )
      }
    >
      <div data-testid="ficha-preferencia">
        <p className="font-medium text-texto">{descricao ? `Receber ${descricao}` : 'Sem preferência — vale a regra geral do escritório'}</p>
        {e.preferenciaEntregaObservacao && <p className="mt-1 text-sm text-texto-secundario">{e.preferenciaEntregaObservacao}</p>}
        {e.preferenciaAtualizadaEm && <p className="mt-1 text-xs text-texto-terciario">Atualizada em {formatarDataHora(e.preferenciaAtualizadaEm)}</p>}
        <p className="mt-2 text-xs text-texto-secundario">
          A data recomendada de entrega de cada rotina é a mais cedo entre a regra geral e esta preferência. Alterar a preferência recalcula as rotinas ainda não disponibilizadas. O cliente não vê esta informação.
        </p>
      </div>
      <h3 className="subtitulo mt-4 mb-2">Preferências não atendidas ({e.preferenciasNaoAtendidas.length})</h3>
      {e.preferenciasNaoAtendidas.length === 0 ? (
        <p className="text-sm text-texto-secundario">Nenhuma entrega disponibilizada depois da data recomendada.</p>
      ) : (
        <ul className="divide-y divide-borda rounded-lg border border-borda" data-testid="preferencias-nao-atendidas">
          {e.preferenciasNaoAtendidas.map((p) => (
            <li key={p.rotinaId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <Link to={`/interno/rotinas/${p.rotinaId}?aba=rotina`} className="link">
                {p.rotina}
              </Link>
              <span className="text-xs text-texto-secundario">
                recomendada {formatarData(p.dataRecomendada)}
                {p.origem && ` (${ROTULO_ORIGEM_DATA_RECOMENDADA[p.origem]})`} · disponibilizada {formatarDataHora(p.disponibilizadaEm)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Cartao>
  );
}

function HistoricoResponsabilidadeEmpresa({ empresaId }: { empresaId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['interno', 'empresa', empresaId, 'historico-responsabilidade'],
    queryFn: () => api.get<ItemHistoricoResponsabilidade[]>(`/interno/empresas/${empresaId}/historico-responsabilidade`),
  });
  return (
    <Cartao titulo="Histórico de responsabilidade" semPadding>
      {isLoading ? <Carregando /> : <TabelaHistoricoResponsabilidade itens={data ?? []} />}
    </Cartao>
  );
}

interface Convite {
  id: string;
  perfil: PerfilExterno;
  email: string | null;
  codigoFinal: string;
  validoAte: string;
  situacao: 'VALIDO' | 'USADO' | 'EXPIRADO' | 'REVOGADO';
  usadoPor: { nome: string; email: string } | null;
  criadoEm: string;
}

function AbaUsuarios({ empresa }: { empresa: Ficha }) {
  const { tem } = useAuth();
  const [acao, setAcao] = useState<{ tipo: 'aprovar' | 'recusar' | 'revogar'; v: VinculoInterno } | null>(null);
  const [convite, setConvite] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const convites = useQuery({
    queryKey: ['interno', 'convites', empresa.id],
    queryFn: () => api.get<Convite[]>(`/interno/empresas/${empresa.id}/convites`),
    enabled: tem('convite.gerar'),
  });
  const revogarConvite = useMutation({
    mutationFn: (id: string) => api.post(`/interno/convites/${id}/revogar`),
    onSuccess: () => {
      toast('sucesso', 'Convite revogado.');
      qc.invalidateQueries({ queryKey: ['interno', 'convites', empresa.id] });
    },
  });
  // D601 — quem só consulta não vê a coluna de ações
  const age = tem('vinculo.aprovar') || tem('vinculo.revogar') || tem('usuario.redefinirSenha');
  const comEmpresa = (v: Ficha['vinculos'][number]): VinculoInterno => ({ ...v, empresa: { id: empresa.id, razaoSocial: empresa.razaoSocial, cnpj: empresa.cnpj }, aprovadoPor: null });

  return (
    <div className="space-y-5">
      <Cartao titulo="Usuários vinculados" semPadding>
        {empresa.vinculos.length === 0 ? (
          <EstadoVazio titulo="Nenhum usuário vinculado" descricao={tem('convite.gerar') ? 'Gere um código de convite para o cliente acessar o portal.' : undefined} />
        ) : (
          <TabelaResponsiva>
            <table className="tabela">
              <thead>
                <tr>
                  <th>Usuário</th>
                  <th>Perfil</th>
                  <th>Situação</th>
                  <th>Último acesso</th>
                  {age && <th className="text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {empresa.vinculos.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <p className="font-medium">{v.usuario.nome}</p>
                      <p className="text-xs text-texto-secundario">{v.usuario.email}</p>
                      {v.status === 'SOLICITADO' && (empresa.emailsContato ?? []).includes(v.usuario.email.toLowerCase()) && (
                        <Badge cor="verde" className="mt-1">E-mail confere com o cadastro</Badge>
                      )}
                    </td>
                    <td>{ROTULO_PERFIL_EXTERNO[v.perfil]}</td>
                    <td>
                      <BadgeStatusVinculo status={v.status} />
                    </td>
                    <td className="text-xs">{formatarDataHora(v.usuario.ultimoAcesso)}</td>
                    {age && (
                      <td className="text-right">
                        <div className="flex flex-wrap justify-end gap-1">
                          {v.status === 'SOLICITADO' && tem('vinculo.aprovar') && (
                            <Botao tamanho="sm" variante="sucesso" onClick={() => setAcao({ tipo: 'aprovar', v: comEmpresa(v) })}>
                              Aprovar
                            </Botao>
                          )}
                          {v.status === 'APROVADO' && tem('vinculo.revogar') && (
                            <Botao tamanho="sm" variante="perigo" onClick={() => setAcao({ tipo: 'revogar', v: comEmpresa(v) })}>
                              Revogar
                            </Botao>
                          )}
                          {/* Item 2 — senha temporária para o cliente (só o Administrador, D601) */}
                          <BotaoRedefinirSenha usuario={{ ...v.usuario, tipo: 'EXTERNO' }} />
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </TabelaResponsiva>
        )}
      </Cartao>

      {tem('convite.gerar') && (
        <Cartao
          titulo="Convites"
          semPadding
          acoes={
            <Botao tamanho="sm" icone={<Ticket className="h-4 w-4" />} onClick={() => setConvite(true)}>
              Gerar convite
            </Botao>
          }
        >
          {(convites.data ?? []).length === 0 ? (
            <EstadoVazio titulo="Nenhum convite gerado" />
          ) : (
            <TabelaResponsiva>
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Perfil</th>
                    <th>Restrito a</th>
                    <th>Validade</th>
                    <th>Situação</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {convites.data!.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono text-xs">GCF-••••-{c.codigoFinal}</td>
                      <td>{ROTULO_PERFIL_EXTERNO[c.perfil]}</td>
                      <td className="text-xs">{c.email ?? 'Qualquer e-mail'}</td>
                      <td className="text-xs">{formatarDataHora(c.validoAte)}</td>
                      <td>
                        {c.situacao === 'VALIDO' && <Badge cor="verde">Válido</Badge>}
                        {c.situacao === 'USADO' && <Badge cor="azul">Usado por {c.usadoPor?.nome}</Badge>}
                        {c.situacao === 'EXPIRADO' && <Badge>Expirado</Badge>}
                        {c.situacao === 'REVOGADO' && <Badge cor="vermelho">Revogado</Badge>}
                      </td>
                      <td className="text-right">
                        {c.situacao === 'VALIDO' && (
                          <Botao tamanho="sm" variante="fantasma" onClick={() => revogarConvite.mutate(c.id)}>
                            Revogar
                          </Botao>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TabelaResponsiva>
          )}
        </Cartao>
      )}
      {acao && (
        <ModalAcaoVinculo
          acao={acao}
          aoFechar={() => {
            setAcao(null);
            qc.invalidateQueries({ queryKey: ['interno', 'empresa', empresa.id] });
          }}
        />
      )}
      {convite && <ModalConvite empresaId={empresa.id} aoFechar={() => setConvite(false)} />}
    </div>
  );
}
