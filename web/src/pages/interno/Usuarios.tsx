import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Search, Users as IconeUsuarios } from 'lucide-react';
import { api, mensagemErro, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarDataHora, formatarTelefone } from '../../lib/formato';
import { PERFIS_INTERNOS, ROTULO_PERFIL_EXTERNO, ROTULO_PERFIL_INTERNO, type PerfilExterno, type PerfilInterno } from '@shared/dominio';
import type { Paginado, Usuario } from '../../lib/tipos';
import { Abas, Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Carregando, EstadoErro, EstadoVazio, ItemDefinicao, MenuMaisAcoes, Modal, Paginacao, TabelaResponsiva, useToast } from '../../components/ui';
import { BadgeStatusUsuario, BadgeStatusVinculo } from '../../components/status';
import { BotaoRedefinirSenha, ModalRedefinirSenha, podeRedefinirSenha, type AlvoSenha } from '../../components/redefinirSenha';

type UsuarioLista = Usuario & { bloqueadoTemporariamente: boolean; vinculosAprovados: number; trocaSenhaObrigatoria?: boolean };

export function Usuarios() {
  const [tipo, setTipo] = useState<'INTERNO' | 'EXTERNO'>('INTERNO');
  const [busca, setBusca] = useState('');
  const [pagina, setPagina] = useState(1);
  const [novo, setNovo] = useState(false);
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [redefinir, setRedefinir] = useState<AlvoSenha | null>(null);
  const { tem } = useAuth();
  // D613 — o Supervisor redefine a senha só de quem é do perfil Fiscal: a coluna aparece na lista da equipe
  const colunaAcoes = tem('usuario.redefinirSenha') || (tem('usuario.gerenciarFiscal') && tipo === 'INTERNO');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'usuarios', tipo, busca, pagina],
    queryFn: () => api.get<Paginado<UsuarioLista>>(`/interno/usuarios${qs({ tipo, busca, pagina, porPagina: 25 })}`),
  });

  return (
    <>
      <CabecalhoPagina
        titulo="Usuários"
        acoes={(tem('usuario.gerenciar') || tem('usuario.criarFiscal')) && <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setNovo(true)}>{tem('usuario.gerenciar') ? 'Novo usuário interno' : 'Novo fiscal'}</Botao>}
      />
      <Abas abas={[{ id: 'INTERNO', rotulo: 'Equipe GCF' }, { id: 'EXTERNO', rotulo: 'Clientes' }]} ativa={tipo} aoMudar={(t) => { setTipo(t); setPagina(1); }} />
      <div className="relative mb-3 max-w-md">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-texto-terciario" />
        <input className="campo-input pl-9" placeholder="Buscar por nome ou e-mail" value={busca} onChange={(e) => { setBusca(e.target.value); setPagina(1); }} />
      </div>
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          <EstadoVazio icone={<IconeUsuarios className="h-10 w-10" />} titulo="Nenhum usuário encontrado" />
        ) : (
          <>
            <TabelaResponsiva>
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Nome</th>
                    <th>{tipo === 'INTERNO' ? 'Perfil' : 'Empresas'}</th>
                    <th>Situação</th>
                    <th>MFA</th>
                    <th>Último acesso</th>
                    {colunaAcoes && <th className="text-right">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data!.itens.map((u) => (
                    <tr key={u.id} className="cursor-pointer" onClick={() => setDetalhe(u.id)}>
                      <td>
                        <p className="font-medium text-destaque">{u.nome}</p>
                        <p className="text-xs text-texto-secundario">{u.email}</p>
                      </td>
                      <td>{tipo === 'INTERNO' ? ROTULO_PERFIL_INTERNO[u.perfilInterno!] : `${u.vinculosAprovados} empresa(s)`}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          <BadgeStatusUsuario status={u.status} bloqueadoTemporariamente={u.bloqueadoTemporariamente} />
                          {u.trocaSenhaObrigatoria && (
                            <Badge cor="ambar" titulo="Ainda não trocou a senha temporária">
                              Senha temporária
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td>{u.mfaAtivo ? <Badge cor="verde">Ativo</Badge> : <Badge>—</Badge>}</td>
                      <td className="text-xs whitespace-nowrap">{formatarDataHora(u.ultimoAcesso)}</td>
                      {colunaAcoes && (
                        <td className="text-right">
                          <BotaoRedefinirSenha usuario={u} />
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
      {novo && <ModalNovoUsuario aoFechar={() => setNovo(false)} />}
      {detalhe && <ModalDetalheUsuario id={detalhe} aoFechar={() => setDetalhe(null)} aoRedefinirSenha={setRedefinir} />}
      {redefinir && <ModalRedefinirSenha usuario={redefinir} aoFechar={() => setRedefinir(null)} />}
    </>
  );
}

function LinkUnico({ link }: { link: string }) {
  return (
    <Alerta tipo="aviso" titulo="E-mail desativado — envie este link ao usuário">
      <p className="mt-1 break-all font-mono text-xs select-all">{link}</p>
      <Botao tamanho="sm" variante="secundario" className="mt-2" onClick={() => navigator.clipboard?.writeText(link)}>
        Copiar link
      </Botao>
    </Alerta>
  );
}

function ModalNovoUsuario({ aoFechar }: { aoFechar: () => void }) {
  // D603 — o Supervisor só adiciona gente do perfil Fiscal: sem a escolha do perfil
  const escolhePerfil = useAuth().tem('usuario.gerenciar');
  const [f, setF] = useState({ nome: '', email: '', telefone: '', perfilInterno: 'FISCAL' as PerfilInterno });
  const [link, setLink] = useState<string | null | undefined>(undefined);
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => api.post<{ link: string | null }>('/interno/usuarios', { ...f, telefone: f.telefone || null }),
    onSuccess: (r) => {
      setLink(r.link);
      qc.invalidateQueries({ queryKey: ['interno', 'usuarios'] });
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Novo usuário da equipe"
      rodape={link !== undefined ? <Botao onClick={aoFechar}>Fechar</Botao> : <><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={m.isPending} disabled={!f.nome || !f.email} onClick={() => m.mutate()}>Criar</Botao></>}
    >
      {link !== undefined ? (
        link ? <LinkUnico link={link} /> : <Alerta tipo="sucesso">Usuário criado. Um e-mail foi enviado para que ele defina a senha.</Alerta>
      ) : (
        <div className="space-y-3">
          {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
          <Campo rotulo="Nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} obrigatorio />
          <Campo rotulo="E-mail" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} obrigatorio />
          <Campo rotulo="Telefone" value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} />
          {escolhePerfil ? (
            <CampoSelect rotulo="Perfil" value={f.perfilInterno} onChange={(e) => setF({ ...f, perfilInterno: e.target.value as PerfilInterno })}>
              {PERFIS_INTERNOS.map((p) => (
                <option key={p} value={p}>
                  {ROTULO_PERFIL_INTERNO[p]}
                </option>
              ))}
            </CampoSelect>
          ) : (
            <p className="text-sm text-texto" data-testid="perfil-fixo">
              Perfil: <strong>Fiscal</strong>. <span className="text-texto-secundario">Os outros perfis são com o Administrador.</span>
            </p>
          )}
          <p className="text-xs text-texto-secundario">O usuário receberá um link para definir a própria senha (válido por 72 horas).</p>
        </div>
      )}
    </Modal>
  );
}

interface DetalheUsuario extends Usuario {
  bloqueadoAte: string | null;
  termoAceitoEm: string | null;
  trocaSenhaObrigatoria?: boolean;
  sessoesAtivas: number;
  vinculos: { id: string; cnpj: string; perfil: PerfilExterno; status: string; empresa: { id: string; razaoSocial: string } | null }[];
}

function ModalDetalheUsuario({ id, aoFechar, aoRedefinirSenha }: { id: string; aoFechar: () => void; aoRedefinirSenha: (u: AlvoSenha) => void }) {
  const { tem, sessao } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [link, setLink] = useState<string | null>(null);
  const { data: u, isLoading } = useQuery({ queryKey: ['interno', 'usuario', id], queryFn: () => api.get<DetalheUsuario>(`/interno/usuarios/${id}`) });
  const atualizar = useMutation({
    mutationFn: (dados: object) => api.patch(`/interno/usuarios/${id}`, dados),
    onSuccess: () => {
      toast('sucesso', 'Usuário atualizado.');
      qc.invalidateQueries({ queryKey: ['interno', 'usuario', id] });
      qc.invalidateQueries({ queryKey: ['interno', 'usuarios'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const reset = useMutation({
    mutationFn: () => api.post<{ link: string | null; emailEnviado: boolean }>(`/interno/usuarios/${id}/redefinir-senha`),
    onSuccess: (r) => (r.link ? setLink(r.link) : toast('sucesso', 'Link de redefinição enviado por e-mail.')),
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const resetMfa = useMutation({
    mutationFn: () => api.post(`/interno/usuarios/${id}/redefinir-mfa`),
    onSuccess: () => {
      toast('sucesso', 'Verificação em duas etapas removida.');
      qc.invalidateQueries({ queryKey: ['interno', 'usuario', id] });
    },
  });
  const gerenciar = tem('usuario.gerenciar');
  const euMesmo = sessao?.usuario.id === id;
  const podeSenha = !!u && podeRedefinirSenha(sessao, u);
  // D613 — o Supervisor bloqueia e desbloqueia só usuário do perfil Fiscal
  const soDoFiscal = !gerenciar && tem('usuario.gerenciarFiscal') && u?.tipo === 'INTERNO' && u.perfilInterno === 'FISCAL';

  return (
    <Modal aberto aoFechar={aoFechar} titulo="Usuário" largura="lg">
      {isLoading || !u ? (
        <Carregando />
      ) : (
        <div className="space-y-5">
          <dl className="grid gap-4 sm:grid-cols-3">
            <ItemDefinicao rotulo="Nome">{u.nome}</ItemDefinicao>
            <ItemDefinicao rotulo="E-mail">{u.email}</ItemDefinicao>
            <ItemDefinicao rotulo="Telefone">{formatarTelefone(u.telefone)}</ItemDefinicao>
            <ItemDefinicao rotulo="Situação">
              <BadgeStatusUsuario status={u.status} bloqueadoTemporariamente={!!u.bloqueadoAte && new Date(u.bloqueadoAte) > new Date()} />
            </ItemDefinicao>
            <ItemDefinicao rotulo="Último acesso">{formatarDataHora(u.ultimoAcesso)}</ItemDefinicao>
            <ItemDefinicao rotulo="Sessões abertas">{u.sessoesAtivas}</ItemDefinicao>
            <ItemDefinicao rotulo="Termo aceito em">{formatarDataHora(u.termoAceitoEm)}</ItemDefinicao>
            <ItemDefinicao rotulo="MFA">{u.mfaAtivo ? 'Ativo' : 'Inativo'}</ItemDefinicao>
            {u.tipo === 'INTERNO' && <ItemDefinicao rotulo="Perfil">{ROTULO_PERFIL_INTERNO[u.perfilInterno!]}</ItemDefinicao>}
            {u.trocaSenhaObrigatoria && (
              <ItemDefinicao rotulo="Senha">
                <Badge cor="ambar">Temporária — troca pendente</Badge>
              </ItemDefinicao>
            )}
          </dl>

          {link && <LinkUnico link={link} />}

          {(gerenciar || soDoFiscal || podeSenha) && (
            <div className="space-y-3 border-t border-borda pt-4">
              {soDoFiscal && (
                <div className="flex flex-wrap items-center gap-2" data-testid="acoes-do-fiscal">
                  {u.status === 'ATIVO' && <Botao variante="secundario" onClick={() => atualizar.mutate({ status: 'BLOQUEADO' })}>Bloquear</Botao>}
                  {u.status === 'BLOQUEADO' && <Botao variante="sucesso" onClick={() => atualizar.mutate({ status: 'ATIVO', desbloquear: true })}>Desbloquear</Botao>}
                  {u.status === 'ATIVO' && u.bloqueadoAte && new Date(u.bloqueadoAte) > new Date() && (
                    <Botao variante="secundario" onClick={() => atualizar.mutate({ desbloquear: true })}>Remover bloqueio temporário</Botao>
                  )}
                  {u.status === 'REVOGADO' && <p className="text-sm text-texto-secundario">Acesso revogado: só o Administrador reativa.</p>}
                </div>
              )}
              {gerenciar && (
                <div className="flex flex-wrap gap-2">
                  {u.tipo === 'INTERNO' && (
                    <CampoSelect aria-label="Perfil" value={u.perfilInterno ?? ''} onChange={(e) => atualizar.mutate({ perfilInterno: e.target.value })} disabled={euMesmo} className="w-56">
                      {PERFIS_INTERNOS.map((p) => (
                        <option key={p} value={p}>
                          {ROTULO_PERFIL_INTERNO[p]}
                        </option>
                      ))}
                    </CampoSelect>
                  )}
                  {u.status === 'ATIVO' && !euMesmo && (
                    <>
                      <Botao variante="secundario" onClick={() => atualizar.mutate({ status: 'BLOQUEADO' })}>Bloquear</Botao>
                      <Botao variante="perigo" onClick={() => confirm('Revogar o acesso deste usuário? Todas as sessões serão encerradas.') && atualizar.mutate({ status: 'REVOGADO' })}>
                        Revogar acesso
                      </Botao>
                    </>
                  )}
                  {u.status !== 'ATIVO' && <Botao variante="sucesso" onClick={() => atualizar.mutate({ status: 'ATIVO', desbloquear: true })}>Reativar</Botao>}
                  {u.status === 'ATIVO' && u.bloqueadoAte && new Date(u.bloqueadoAte) > new Date() && (
                    <Botao variante="secundario" onClick={() => atualizar.mutate({ desbloquear: true })}>Remover bloqueio temporário</Botao>
                  )}
                </div>
              )}
              {/* Senha: "Redefinir senha" (senha temporária) em destaque; link de nova senha e remover MFA (só Administrador) em "Mais ações" */}
              <div className="flex flex-wrap items-center gap-2">
                {podeSenha && (
                  <Botao
                    icone={<KeyRound className="h-4 w-4" />}
                    onClick={() => {
                      // Fecha esta janela antes de abrir a de senha (uma janela por vez)
                      aoFechar();
                      aoRedefinirSenha(u);
                    }}
                  >
                    Redefinir senha
                  </Botao>
                )}
                {gerenciar && (
                  <MenuMaisAcoes
                    soNoCelular
                    acoes={[
                      { rotulo: 'Gerar link de nova senha', aoClicar: () => reset.mutate(), desabilitada: reset.isPending },
                      ...(u.mfaAtivo && !euMesmo ? [{ rotulo: 'Remover MFA', aoClicar: () => resetMfa.mutate() }] : []),
                    ]}
                  />
                )}
              </div>
            </div>
          )}

          {u.tipo === 'EXTERNO' && (
            <div>
              <h3 className="subtitulo mb-2">Vínculos com empresas</h3>
              <ul className="divide-y divide-borda rounded-lg border border-borda">
                {u.vinculos.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span>
                      {v.empresa ? <Link to={`/interno/empresas/${v.empresa.id}`} className="link">{v.empresa.razaoSocial}</Link> : 'CNPJ não cadastrado'}{' '}
                      <span className="dado-empresa">{formatarCnpj(v.cnpj)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="text-xs text-texto-secundario">{ROTULO_PERFIL_EXTERNO[v.perfil]}</span>
                      <BadgeStatusVinculo status={v.status} />
                    </span>
                  </li>
                ))}
                {u.vinculos.length === 0 && <li className="px-3 py-4 text-center text-sm text-texto-secundario">Nenhum vínculo.</li>}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
