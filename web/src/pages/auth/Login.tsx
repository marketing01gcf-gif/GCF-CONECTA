import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { NOME_SISTEMA, ROTA_LOGIN, TITULO_LOGIN_EQUIPE, type ContextoLogin } from '@shared/dominio';
import { ErroApi, api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { Alerta, Botao, Campo } from '../../components/ui';
import { TelaPublica } from './TelaPublica';

interface Erro {
  mensagem: string;
  /** Senha certa na tela errada (8.2): a tela de login certa. */
  rotaCerta?: string;
}

/**
 * Login (8.2): a mesma tela para os dois públicos, em endereços separados —
 * cliente em /login e equipe em /equipe/login. O servidor confere a tela depois da senha.
 */
export function Login({ contexto }: { contexto: ContextoLogin }) {
  const equipe = contexto === 'EQUIPE';
  const local = useLocation();
  const [email, setEmail] = useState(() => (local.state as { email?: string } | null)?.email ?? '');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<Erro | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { recarregar, esquecerSaida } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const expirada = params.get('expirada') === '1';
  const voltar = params.get('voltar');

  useEffect(() => {
    document.title = equipe ? TITULO_LOGIN_EQUIPE : NOME_SISTEMA;
  }, [equipe]);
  useEffect(esquecerSaida, [esquecerSaida]);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post<{ mfaRequerido: boolean }>('/auth/login', { email, senha, contexto });
      await recarregar();
      // Sem MFA, a moldura das telas públicas leva ao destino quando a sessão chega (App.tsx, Publica)
      if (r.mfaRequerido) navigate(`/mfa${voltar ? `?voltar=${encodeURIComponent(voltar)}` : ''}`, { replace: true });
    } catch (err) {
      const rotaCerta = err instanceof ErroApi && err.codigo === 'CONTEXTO_INCORRETO' ? (err.detalhes as { rota?: string } | undefined)?.rota : undefined;
      setErro({ mensagem: mensagemErro(err), rotaCerta });
      if (rotaCerta) setSenha('');
    } finally {
      setEnviando(false);
    }
  }

  const rodape = equipe ? (
    <>
      É cliente do GCF?{' '}
      <Link to={ROTA_LOGIN.CLIENTE} className="link">
        Entre pela área do cliente
      </Link>
    </>
  ) : (
    <>
      Ainda não tem conta?{' '}
      <Link to="/cadastro" className="link">
        Cadastre-se
      </Link>
      <p className="mt-3 text-xs">
        <Link to={ROTA_LOGIN.EQUIPE} className="text-texto-terciario hover:underline">
          Acesso da equipe GCF
        </Link>
      </p>
    </>
  );

  return (
    <TelaPublica
      marca={equipe ? TITULO_LOGIN_EQUIPE : undefined}
      titulo="Entrar"
      subtitulo={equipe ? 'Acesso restrito à equipe do Grupo Conceito Fiscal.' : 'Acompanhe as rotinas fiscais das suas empresas.'}
      rodape={rodape}
    >
      <form onSubmit={entrar} className="space-y-4" noValidate data-testid={`login-${equipe ? 'equipe' : 'cliente'}`}>
        {expirada && <Alerta tipo="aviso">Sua sessão expirou por inatividade. Entre novamente.</Alerta>}
        {erro && (
          <div data-testid={erro.rotaCerta ? 'aviso-tela-de-login' : undefined}>
            <Alerta tipo={erro.rotaCerta ? 'aviso' : 'erro'}>
              {erro.mensagem}
              {erro.rotaCerta && (
                <Link
                  to={`${erro.rotaCerta}${voltar ? `?voltar=${encodeURIComponent(voltar)}` : ''}`}
                  state={{ email }}
                  className="mt-2 block font-semibold link"
                >
                  {erro.rotaCerta === ROTA_LOGIN.EQUIPE ? 'Ir para o login da equipe' : 'Ir para o login do cliente'}
                </Link>
              )}
            </Alerta>
          </div>
        )}
        <Campo rotulo="E-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} obrigatorio autoFocus={!email} />
        <Campo rotulo="Senha" type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} obrigatorio autoFocus={!!email} />
        <div className="flex justify-end">
          <Link to={equipe ? '/esqueci-senha?origem=equipe' : '/esqueci-senha'} className="text-sm link">
            Esqueci minha senha
          </Link>
        </div>
        <Botao type="submit" className="w-full" tamanho="lg" carregando={enviando} disabled={!email || !senha}>
          Entrar
        </Botao>
      </form>
    </TelaPublica>
  );
}
