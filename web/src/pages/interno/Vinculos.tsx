import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, KeyRound, X } from 'lucide-react';
import { api, mensagemErro, qs } from '../../lib/api';
import { useAtraso } from '../../lib/useAtraso';
import { BuscaEmpresas } from '../../components/busca';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarDataHora } from '../../lib/formato';
import { PERFIS_EXTERNOS, ROTULO_ORIGEM_VINCULO, ROTULO_PERFIL_EXTERNO, type OrigemVinculo, type PerfilExterno } from '@shared/dominio';
import { MOTIVOS } from '@shared/motivos';
import type { Paginado } from '../../lib/tipos';
import { CampoMotivo } from '../../components/motivo';
import { Abas, Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Carregando, EstadoErro, EstadoVazio, Modal, Paginacao, TabelaResponsiva, useToast } from '../../components/ui';
import { BadgeStatusVinculo } from '../../components/status';
import { BotaoRedefinirSenha } from '../../components/redefinirSenha';

export interface VinculoInterno {
  id: string;
  cnpj: string;
  perfil: PerfilExterno;
  status: string;
  origem: OrigemVinculo;
  motivo: string | null;
  criadoEm: string;
  aprovadoEm: string | null;
  usuario: { id: string; nome: string; email: string; telefone: string | null; status: string; emailConfirmado?: boolean };
  empresa: { id: string; razaoSocial: string; cnpj: string } | null;
  aprovadoPor: { nome: string } | null;
  /** 8.4 — o e-mail do usuário está entre os e-mails de contato DESTA empresa */
  emailConfere?: boolean;
}

export function Vinculos() {
  const [aba, setAba] = useState<'SOLICITADO' | 'APROVADO' | 'TODOS'>('SOLICITADO');
  const [busca, setBusca] = useState('');
  const buscaFeita = useAtraso(busca);
  const [pagina, setPagina] = useState(1);
  const [acao, setAcao] = useState<{ tipo: 'aprovar' | 'recusar' | 'revogar'; v: VinculoInterno } | null>(null);
  const { tem } = useAuth();
  // D601 — a Gestora só consulta: sem a coluna de ações, e com o texto do que ela pode fazer
  const age = tem('vinculo.aprovar') || tem('vinculo.revogar') || tem('usuario.redefinirSenha');
  const qc = useQueryClient();
  const toast = useToast();
  // 8.4 — aprovação em um clique (perfil Responsável) quando o e-mail confere com o cadastro
  const umClique = useMutation({
    mutationFn: (v: VinculoInterno) => api.post(`/interno/vinculos/${v.id}/aprovar`, { perfil: 'RESPONSAVEL' }),
    onSuccess: () => {
      toast('sucesso', 'Acesso aprovado como Responsável.');
      qc.invalidateQueries({ queryKey: ['interno'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'vinculos', aba, buscaFeita, pagina],
    queryFn: () => api.get<Paginado<VinculoInterno>>(`/interno/vinculos${qs({ status: aba === 'TODOS' ? undefined : aba, busca: buscaFeita, pagina, porPagina: 25 })}`),
  });

  return (
    <>
      <CabecalhoPagina titulo="Acessos de clientes" subtitulo={age ? 'Aprove solicitações de acesso, gere convites e revogue acessos.' : 'Quem acessa cada empresa. Aprovar e revogar é com o Administrador.'} />
      <Abas
        abas={[
          { id: 'SOLICITADO', rotulo: 'Solicitações pendentes' },
          { id: 'APROVADO', rotulo: 'Acessos ativos' },
          { id: 'TODOS', rotulo: 'Todos' },
        ]}
        ativa={aba}
        aoMudar={(a) => {
          setAba(a);
          setPagina(1);
        }}
      />
      <BuscaEmpresas
        className="mb-3 max-w-md"
        rotulo="Buscar acesso"
        placeholder="Buscar por CNPJ, empresa ou e-mail"
        valor={busca}
        aoMudar={(valor) => {
          setBusca(valor);
          setPagina(1);
        }}
      />
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          <EstadoVazio icone={<KeyRound className="h-10 w-10" />} titulo={aba === 'SOLICITADO' ? 'Nenhuma solicitação pendente' : 'Nenhum registro'} />
        ) : (
          <>
            <TabelaResponsiva>
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Usuário</th>
                    <th>CNPJ / Empresa</th>
                    <th>Perfil</th>
                    <th>Situação</th>
                    <th>Origem</th>
                    <th>Data</th>
                    {age && <th className="text-right">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data!.itens.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <p className="font-medium text-texto">{v.usuario.nome}</p>
                        <p className="text-xs text-texto-secundario">{v.usuario.email}</p>
                        {v.status === 'SOLICITADO' && v.emailConfere && (
                          <span className="mt-1 flex flex-wrap gap-1" data-testid="email-confere">
                            <Badge cor="verde">E-mail confere com o cadastro</Badge>
                            {v.usuario.emailConfirmado ? <Badge cor="azul">E-mail confirmado</Badge> : <Badge>E-mail ainda não confirmado</Badge>}
                          </span>
                        )}
                      </td>
                      <td>
                        <p className="dado-empresa">{formatarCnpj(v.cnpj)}</p>
                        {v.empresa ? (
                          <Link to={`/interno/empresas/${v.empresa.id}`} className="link">
                            {v.empresa.razaoSocial}
                          </Link>
                        ) : (
                          <Badge cor="vermelho">CNPJ não cadastrado</Badge>
                        )}
                      </td>
                      <td>{ROTULO_PERFIL_EXTERNO[v.perfil]}</td>
                      <td>
                        <BadgeStatusVinculo status={v.status} />
                        {v.motivo && <p className="mt-1 max-w-48 text-xs text-texto-secundario">{v.motivo}</p>}
                      </td>
                      <td className="text-xs">{ROTULO_ORIGEM_VINCULO[v.origem]}</td>
                      <td className="text-xs whitespace-nowrap">{formatarDataHora(v.criadoEm)}</td>
                      {age && (
                        <td>
                          <div className="flex flex-wrap justify-end gap-1">
                            {v.status === 'SOLICITADO' && tem('vinculo.aprovar') && (
                              <>
                                {v.emailConfere && v.empresa && (
                                  <Botao
                                    tamanho="sm"
                                    variante="sucesso"
                                    icone={<Check className="h-3.5 w-3.5" />}
                                    carregando={umClique.isPending && umClique.variables?.id === v.id}
                                    disabled={umClique.isPending}
                                    onClick={() => umClique.mutate(v)}
                                    data-testid="aprovar-um-clique"
                                    className="whitespace-nowrap"
                                  >
                                    Aprovar como Responsável
                                  </Botao>
                                )}
                                <Botao
                                  tamanho="sm"
                                  variante={v.emailConfere ? 'secundario' : 'sucesso'}
                                  icone={v.emailConfere ? undefined : <Check className="h-3.5 w-3.5" />}
                                  onClick={() => setAcao({ tipo: 'aprovar', v })}
                                  className="whitespace-nowrap"
                                  title={v.emailConfere ? 'Aprovar com outro perfil' : undefined}
                                >
                                  {v.emailConfere ? 'Outro perfil' : 'Aprovar'}
                                </Botao>
                                <Botao tamanho="sm" variante="secundario" icone={<X className="h-3.5 w-3.5" />} onClick={() => setAcao({ tipo: 'recusar', v })}>
                                  Recusar
                                </Botao>
                              </>
                            )}
                            {v.status === 'APROVADO' && tem('vinculo.aprovar') && (
                              <Botao tamanho="sm" variante="secundario" onClick={() => setAcao({ tipo: 'aprovar', v })}>
                                Alterar perfil
                              </Botao>
                            )}
                            {v.status === 'APROVADO' && tem('vinculo.revogar') && (
                              <Botao tamanho="sm" variante="perigo" onClick={() => setAcao({ tipo: 'revogar', v })}>
                                Revogar
                              </Botao>
                            )}
                            {/* Item 2 — o e-mail pode estar desligado: o escritório define uma senha temporária */}
                            <BotaoRedefinirSenha usuario={{ ...v.usuario, tipo: 'EXTERNO' }} />
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TabelaResponsiva>
            <Paginacao pagina={pagina} porPagina={25} total={data!.total} aoMudar={setPagina} />
          </>
        )}
      </div>
      {acao && <ModalAcaoVinculo acao={acao} aoFechar={() => setAcao(null)} />}
    </>
  );
}

export function ModalAcaoVinculo({ acao, aoFechar }: { acao: { tipo: 'aprovar' | 'recusar' | 'revogar'; v: VinculoInterno }; aoFechar: () => void }) {
  const [perfil, setPerfil] = useState<PerfilExterno>(acao.v.perfil);
  const [motivo, setMotivo] = useState('');
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () =>
      acao.tipo === 'aprovar'
        ? api.post(`/interno/vinculos/${acao.v.id}/aprovar`, { perfil })
        : api.post(`/interno/vinculos/${acao.v.id}/${acao.tipo}`, { motivo }),
    onSuccess: () => {
      toast('sucesso', acao.tipo === 'aprovar' ? 'Acesso aprovado.' : acao.tipo === 'recusar' ? 'Solicitação recusada.' : 'Acesso revogado.');
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoFechar();
    },
  });
  const titulo = acao.tipo === 'aprovar' ? (acao.v.status === 'APROVADO' ? 'Alterar perfil de acesso' : 'Aprovar acesso') : acao.tipo === 'recusar' ? 'Recusar solicitação' : 'Revogar acesso';
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={titulo}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao
            variante={acao.tipo === 'aprovar' ? 'sucesso' : 'perigo'}
            carregando={m.isPending}
            disabled={acao.tipo !== 'aprovar' && motivo.trim().length < 3}
            onClick={() => m.mutate()}
          >
            Confirmar
          </Botao>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <p>
          <strong>{acao.v.usuario.nome}</strong> ({acao.v.usuario.email}) — {acao.v.empresa?.razaoSocial ?? 'CNPJ não cadastrado'} · {formatarCnpj(acao.v.cnpj)}
        </p>
        {acao.tipo === 'aprovar' ? (
          <CampoSelect rotulo="Perfil de acesso" value={perfil} onChange={(e) => setPerfil(e.target.value as PerfilExterno)}>
            {PERFIS_EXTERNOS.map((p) => (
              <option key={p} value={p}>
                {ROTULO_PERFIL_EXTERNO[p]}
              </option>
            ))}
          </CampoSelect>
        ) : (
          <CampoMotivo
            opcoes={acao.tipo === 'recusar' ? MOTIVOS.RECUSAR_ACESSO : MOTIVOS.REVOGAR_ACESSO}
            valor={motivo}
            aoMudar={setMotivo}
            ajuda={acao.tipo === 'recusar' ? 'O cliente verá este motivo.' : 'O acesso é removido imediatamente, e a pessoa verá este motivo.'}
          />
        )}
        {acao.tipo === 'aprovar' && perfil === 'ADMIN_GRUPO' && (
          <Alerta tipo="aviso">O Administrador do grupo terá acesso a TODAS as empresas do grupo empresarial desta empresa.</Alerta>
        )}
      </div>
    </Modal>
  );
}

/** Geração de convite (usado na ficha da empresa). */
export function ModalConvite({ empresaId, aoFechar }: { empresaId: string; aoFechar: () => void }) {
  const [perfil, setPerfil] = useState<PerfilExterno>('RESPONSAVEL');
  const [email, setEmail] = useState('');
  const [validade, setValidade] = useState(7);
  const [gerado, setGerado] = useState<{ codigo: string; emailEnviado: boolean } | null>(null);
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => api.post<{ codigo: string; emailEnviado: boolean }>('/interno/convites', { empresaId, perfil, email: email || null, validadeDias: validade }),
    onSuccess: (r) => {
      setGerado(r);
      qc.invalidateQueries({ queryKey: ['interno', 'convites', empresaId] });
    },
  });
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Gerar código de convite" rodape={gerado ? <Botao onClick={aoFechar}>Fechar</Botao> : <><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={m.isPending} onClick={() => m.mutate()}>Gerar código</Botao></>}>
      {gerado ? (
        <div className="space-y-3 text-center">
          <p className="text-sm text-texto-secundario">Envie este código ao cliente. Ele é exibido <strong>somente agora</strong>.</p>
          <p className="rounded-xl bg-destaque-suave py-4 font-mono text-2xl font-bold tracking-widest text-destaque select-all">{gerado.codigo}</p>
          <Botao variante="secundario" tamanho="sm" onClick={() => navigator.clipboard?.writeText(gerado.codigo)}>
            Copiar código
          </Botao>
          {gerado.emailEnviado && <Alerta tipo="sucesso">O convite também foi enviado por e-mail.</Alerta>}
          <p className="text-xs text-texto-secundario">O cliente deve criar a conta, ir em “Solicitar acesso” e informar o CNPJ e o código.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
          <CampoSelect rotulo="Perfil" value={perfil} onChange={(e) => setPerfil(e.target.value as PerfilExterno)}>
            {PERFIS_EXTERNOS.map((p) => (
              <option key={p} value={p}>
                {ROTULO_PERFIL_EXTERNO[p]}
              </option>
            ))}
          </CampoSelect>
          <Campo rotulo="E-mail do convidado (opcional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} ajuda="Se informado, o código só funciona para este e-mail." />
          <Campo rotulo="Validade (dias)" type="number" min={1} max={60} value={validade} onChange={(e) => setValidade(Number(e.target.value))} />
        </div>
      )}
    </Modal>
  );
}
