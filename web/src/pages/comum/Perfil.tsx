import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarDataHora, formatarTelefone } from '../../lib/formato';
import { problemasSenha, ROTULO_PERFIL_EXTERNO, ROTULO_PERFIL_INTERNO, type PerfilExterno } from '@shared/dominio';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, Cartao, ItemDefinicao, Modal, TabelaResponsiva, useToast } from '../../components/ui';
import { BadgeStatusVinculo } from '../../components/status';
import { IndicadorSenha } from '../auth/IndicadorSenha';
import { ConfigurarMfa } from '../auth/Mfa';

export function Perfil() {
  const { sessao, recarregar } = useAuth();
  const u = sessao!.usuario;
  const externo = u.tipo === 'EXTERNO';
  const [mfaAberto, setMfaAberto] = useState(false);
  const [desativando, setDesativando] = useState(false);

  const vinculos = useQuery({
    queryKey: ['cliente', 'vinculos'],
    queryFn: () => api.get<{ id: string; cnpj: string; perfil: PerfilExterno; status: string; empresa: { razaoSocial: string } | null; criadoEm: string }[]>('/cliente/vinculos'),
    enabled: externo,
  });

  return (
    <>
      <CabecalhoPagina titulo="Meu perfil" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Cartao titulo="Meus dados">
          <dl className="grid gap-4 sm:grid-cols-2">
            <ItemDefinicao rotulo="Nome">{u.nome}</ItemDefinicao>
            <ItemDefinicao rotulo="E-mail">{u.email}</ItemDefinicao>
            <ItemDefinicao rotulo="Telefone">{formatarTelefone(u.telefone)}</ItemDefinicao>
            <ItemDefinicao rotulo="Tipo de acesso">{externo ? 'Cliente' : `Equipe GCF — ${ROTULO_PERFIL_INTERNO[u.perfilInterno!]}`}</ItemDefinicao>
            <ItemDefinicao rotulo="Último acesso">{formatarDataHora(u.ultimoAcesso)}</ItemDefinicao>
            <ItemDefinicao rotulo="Termo de uso">
              Versão {u.termoVersao ?? '—'} ·{' '}
              <Link to="/termos" className="link">
                ler
              </Link>
            </ItemDefinicao>
          </dl>
          <p className="mt-4 text-xs text-texto-secundario">Para alterar nome, e-mail ou telefone, fale com o escritório.</p>
        </Cartao>

        <Cartao titulo="Segurança">
          <TrocarSenha />
          <div className="mt-6 border-t border-borda pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-destaque" />
                <span className="font-medium text-texto">Verificação em duas etapas</span>
                {u.mfaAtivo ? <Badge cor="verde">Ativa</Badge> : <Badge>Inativa</Badge>}
              </div>
              {u.mfaAtivo ? (
                <Botao variante="secundario" tamanho="sm" onClick={() => setDesativando(true)}>
                  Desativar
                </Botao>
              ) : (
                <Botao tamanho="sm" onClick={() => setMfaAberto(true)}>
                  Ativar
                </Botao>
              )}
            </div>
            <p className="mt-1 text-xs text-texto-secundario">Protege sua conta pedindo um código do celular além da senha.</p>
          </div>
        </Cartao>

        {externo && (
          <Cartao titulo="Meus vínculos e solicitações" className="lg:col-span-2" semPadding acoes={<Link to="/solicitar-acesso" className="text-sm link">Solicitar novo acesso</Link>}>
            <TabelaResponsiva>
              <table className="tabela">
                <thead>
                  <tr>
                    <th>CNPJ / Empresa</th>
                    <th>Perfil</th>
                    <th>Situação</th>
                    <th>Desde</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {(vinculos.data ?? []).map((v) => (
                    <tr key={v.id}>
                      <td>
                        <span className="font-mono text-xs">{formatarCnpj(v.cnpj)}</span>
                        {v.empresa && <p className="font-medium">{v.empresa.razaoSocial}</p>}
                      </td>
                      <td>{ROTULO_PERFIL_EXTERNO[v.perfil]}</td>
                      <td>
                        <BadgeStatusVinculo status={v.status} />
                      </td>
                      <td>{formatarDataHora(v.criadoEm)}</td>
                    </tr>
                  ))}
                  {vinculos.data?.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-texto-secundario">
                        Nenhum vínculo.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </TabelaResponsiva>
          </Cartao>
        )}
      </div>

      <Modal aberto={mfaAberto} aoFechar={() => setMfaAberto(false)} titulo="Ativar verificação em duas etapas">
        <ConfigurarMfa
          aoConcluir={async () => {
            setMfaAberto(false);
            await recarregar();
          }}
        />
      </Modal>
      <DesativarMfa aberto={desativando} aoFechar={() => setDesativando(false)} aoConcluir={recarregar} />
    </>
  );
}

function TrocarSenha() {
  const [f, setF] = useState({ atual: '', nova: '', confirmacao: '' });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const toast = useToast();

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post<{ mensagem: string }>('/auth/senha/alterar', { senhaAtual: f.atual, novaSenha: f.nova });
      toast('sucesso', r.mensagem);
      setF({ atual: '', nova: '', confirmacao: '' });
    } catch (err) {
      setErro(mensagemErro(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <p className="font-medium text-texto">Trocar senha</p>
      {erro && <Alerta tipo="erro">{erro}</Alerta>}
      <Campo rotulo="Senha atual" type="password" autoComplete="current-password" value={f.atual} onChange={(e) => setF({ ...f, atual: e.target.value })} />
      <div>
        <Campo rotulo="Nova senha" type="password" autoComplete="new-password" value={f.nova} onChange={(e) => setF({ ...f, nova: e.target.value })} />
        {f.nova && <IndicadorSenha senha={f.nova} />}
      </div>
      <Campo rotulo="Confirme a nova senha" type="password" autoComplete="new-password" value={f.confirmacao} onChange={(e) => setF({ ...f, confirmacao: e.target.value })} erro={f.confirmacao && f.confirmacao !== f.nova ? 'As senhas não conferem.' : null} />
      <Botao type="submit" carregando={enviando} disabled={!f.atual || problemasSenha(f.nova).length > 0 || f.nova !== f.confirmacao}>
        Alterar senha
      </Botao>
      <p className="text-xs text-texto-secundario">Ao trocar a senha, outras sessões abertas em outros dispositivos serão encerradas.</p>
    </form>
  );
}

function DesativarMfa({ aberto, aoFechar, aoConcluir }: { aberto: boolean; aoFechar: () => void; aoConcluir: () => Promise<unknown> }) {
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Desativar verificação em duas etapas"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao
            variante="perigo"
            carregando={enviando}
            disabled={!senha || codigo.length !== 6}
            onClick={async () => {
              setErro(null);
              setEnviando(true);
              try {
                await api.post('/auth/mfa/desativar', { senha, codigo });
                await aoConcluir();
                aoFechar();
              } catch (e) {
                setErro(mensagemErro(e));
              } finally {
                setEnviando(false);
              }
            }}
          >
            Desativar
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
        <Campo rotulo="Senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} />
        <Campo rotulo="Código do aplicativo" inputMode="numeric" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} />
      </div>
    </Modal>
  );
}
