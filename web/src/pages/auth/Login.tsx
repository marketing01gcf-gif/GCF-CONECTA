import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { Alerta, Botao, Campo } from '../../components/ui';
import { TelaPublica } from './TelaPublica';

export function Login() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { recarregar } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const expirada = params.get('expirada') === '1';

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post<{ mfaRequerido: boolean }>('/auth/login', { email, senha });
      await recarregar();
      const voltar = params.get('voltar');
      navigate(r.mfaRequerido ? `/mfa${voltar ? `?voltar=${encodeURIComponent(voltar)}` : ''}` : voltar || '/', { replace: true });
    } catch (err) {
      setErro(mensagemErro(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <TelaPublica
      titulo="Entrar"
      subtitulo="Acompanhe as rotinas fiscais das suas empresas."
      rodape={
        <>
          Ainda não tem conta?{' '}
          <Link to="/cadastro" className="link">
            Cadastre-se
          </Link>
        </>
      }
    >
      <form onSubmit={entrar} className="space-y-4" noValidate>
        {expirada && <Alerta tipo="aviso">Sua sessão expirou por inatividade. Entre novamente.</Alerta>}
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
        <Campo rotulo="E-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} obrigatorio autoFocus />
        <Campo rotulo="Senha" type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} obrigatorio />
        <div className="flex justify-end">
          <Link to="/esqueci-senha" className="text-sm link">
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
