import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ErroApi, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { problemasSenha } from '@shared/dominio';
import { mascararTelefone } from '../../lib/formato';
import { Alerta, Botao, Campo, Checkbox } from '../../components/ui';
import { TelaPublica } from './TelaPublica';
import { IndicadorSenha } from './IndicadorSenha';

export function Cadastro() {
  const [f, setF] = useState({ nome: '', email: '', telefone: '', senha: '', confirmacao: '' });
  const [aceite, setAceite] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { recarregar } = useAuth();
  const navigate = useNavigate();

  const problemas = problemasSenha(f.senha);
  const confirmacaoErrada = f.confirmacao.length > 0 && f.confirmacao !== f.senha;
  const podeEnviar = f.nome.trim().length >= 3 && f.email && problemas.length === 0 && f.senha === f.confirmacao && aceite;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      await api.post('/auth/cadastro', { nome: f.nome, email: f.email, telefone: f.telefone || null, senha: f.senha, aceiteTermos: aceite });
      await recarregar();
      navigate('/solicitar-acesso', { replace: true });
    } catch (err) {
      setErro(err instanceof ErroApi && err.status === 409 ? err.message : mensagemErro(err));
    } finally {
      setEnviando(false);
    }
  }

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((v) => ({ ...v, [k]: k === 'telefone' ? mascararTelefone(e.target.value) : e.target.value }));

  return (
    <TelaPublica
      titulo="Criar conta"
      subtitulo="Depois do cadastro, você poderá solicitar acesso às suas empresas."
      rodape={
        <>
          Já tem conta?{' '}
          <Link to="/login" className="link">
            Entrar
          </Link>
        </>
      }
    >
      <form onSubmit={enviar} className="space-y-4" noValidate>
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
        <Campo rotulo="Nome completo" autoComplete="name" value={f.nome} onChange={set('nome')} obrigatorio />
        <Campo rotulo="E-mail" type="email" autoComplete="email" value={f.email} onChange={set('email')} obrigatorio />
        <Campo rotulo="Telefone (opcional)" type="tel" autoComplete="tel" value={f.telefone} onChange={set('telefone')} placeholder="(98) 99999-9999" />
        <div>
          <Campo rotulo="Senha" type="password" autoComplete="new-password" value={f.senha} onChange={set('senha')} obrigatorio />
          <IndicadorSenha senha={f.senha} />
        </div>
        <Campo rotulo="Confirme a senha" type="password" autoComplete="new-password" value={f.confirmacao} onChange={set('confirmacao')} erro={confirmacaoErrada ? 'As senhas não conferem.' : null} obrigatorio />
        <Checkbox
          checked={aceite}
          onChange={(e) => setAceite(e.target.checked)}
          rotulo={
            <>
              Li e aceito o{' '}
              <Link to="/termos" target="_blank" className="link">
                termo de uso e a política de privacidade
              </Link>
              .
            </>
          }
        />
        <Botao type="submit" className="w-full" tamanho="lg" carregando={enviando} disabled={!podeEnviar}>
          Criar conta
        </Botao>
      </form>
    </TelaPublica>
  );
}
