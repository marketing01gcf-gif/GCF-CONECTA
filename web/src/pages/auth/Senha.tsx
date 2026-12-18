import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, mensagemErro } from '../../lib/api';
import { ROTA_LOGIN, problemasSenha } from '@shared/dominio';
import { Alerta, Botao, Campo } from '../../components/ui';
import { TelaPublica } from './TelaPublica';
import { IndicadorSenha } from './IndicadorSenha';

export function EsqueciSenha() {
  const [params] = useSearchParams();
  const voltarPara = params.get('origem') === 'equipe' ? ROTA_LOGIN.EQUIPE : ROTA_LOGIN.CLIENTE;
  const [email, setEmail] = useState('');
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post<{ mensagem: string }>('/auth/senha/esqueci', { email });
      setMensagem(r.mensagem);
    } catch (err) {
      setErro(mensagemErro(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <TelaPublica titulo="Recuperar senha" subtitulo="Informe seu e-mail para receber o link de redefinição." rodape={<Link to={voltarPara} className="link">Voltar para o login</Link>}>
      {mensagem ? (
        <Alerta tipo="sucesso">{mensagem}</Alerta>
      ) : (
        <form onSubmit={enviar} className="space-y-4">
          {erro && <Alerta tipo="erro">{erro}</Alerta>}
          <Campo rotulo="E-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} obrigatorio autoFocus />
          <Botao type="submit" className="w-full" carregando={enviando} disabled={!email}>
            Enviar link
          </Botao>
        </form>
      )}
    </TelaPublica>
  );
}

export function RedefinirSenha() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [ok, setOk] = useState(false);
  const navigate = useNavigate();

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post<{ rotaLogin?: string }>('/auth/senha/redefinir', { token, senha });
      setOk(true);
      // Leva ao login certo (cliente ou equipe), informado pelo servidor
      setTimeout(() => navigate(r.rotaLogin ?? ROTA_LOGIN.CLIENTE), 2500);
    } catch (err) {
      setErro(mensagemErro(err));
    } finally {
      setEnviando(false);
    }
  }

  if (!token) {
    return (
      <TelaPublica titulo="Link inválido">
        <Alerta tipo="erro">O link de redefinição está incompleto. Solicite um novo.</Alerta>
        <Link to="/esqueci-senha" className="mt-4 inline-block link">Solicitar novo link</Link>
      </TelaPublica>
    );
  }

  return (
    <TelaPublica titulo="Definir nova senha">
      {ok ? (
        <Alerta tipo="sucesso">Senha definida com sucesso. Redirecionando para o login...</Alerta>
      ) : (
        <form onSubmit={enviar} className="space-y-4">
          {erro && <Alerta tipo="erro">{erro}</Alerta>}
          <div>
            <Campo rotulo="Nova senha" type="password" autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} obrigatorio autoFocus />
            <IndicadorSenha senha={senha} />
          </div>
          <Campo rotulo="Confirme a nova senha" type="password" autoComplete="new-password" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} erro={confirmacao && confirmacao !== senha ? 'As senhas não conferem.' : null} obrigatorio />
          <Botao type="submit" className="w-full" carregando={enviando} disabled={problemasSenha(senha).length > 0 || senha !== confirmacao}>
            Salvar nova senha
          </Botao>
        </form>
      )}
    </TelaPublica>
  );
}
