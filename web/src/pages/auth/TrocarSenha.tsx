import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { Alerta, Botao, Campo } from '../../components/ui';
import { TelaCarregamento } from '../../components/TelasSistema';
import { TelaPublica } from './TelaPublica';
import { IndicadorSenha } from './IndicadorSenha';
import { ROTA_LOGIN, contextoDoTipo, destinoAposLogin, problemasSenha } from '@shared/dominio';

/**
 * Troca obrigatória da senha temporária (definida por Gestor/Administrador em "Redefinir senha").
 * Vem depois do código do MFA (se a pessoa tiver) e antes de qualquer outra tela.
 */
export function TrocarSenhaObrigatoria() {
  const { sessao, carregando, recarregar, sair, destinoSaida } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [f, setF] = useState({ temporaria: '', nova: '', confirmacao: '' });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const voltar = params.get('voltar');

  if (carregando) return <TelaCarregamento texto="Verificando sessão..." />;
  if (!sessao) return <Navigate to={destinoSaida ?? ROTA_LOGIN.CLIENTE} replace />;
  if (sessao.mfaPendente) return <Navigate to={`/mfa${voltar ? `?voltar=${encodeURIComponent(voltar)}` : ''}`} replace />;
  // Senha trocada: segue ao endereço pedido quando a sessão atualizada chega à tela
  if (!sessao.trocaSenhaObrigatoria) return <Navigate to={destinoAposLogin(voltar)} replace />;

  const rotaLogin = ROTA_LOGIN[contextoDoTipo(sessao.usuario.tipo)];
  const igualTemporaria = !!f.nova && f.nova === f.temporaria;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      await api.post('/auth/senha/alterar', { senhaAtual: f.temporaria, novaSenha: f.nova });
      await recarregar(); // a tela segue sozinha quando a sessão chega (acima)
    } catch (err) {
      setErro(mensagemErro(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <TelaPublica titulo="Crie sua nova senha" subtitulo="O escritório definiu uma senha temporária para você. Por segurança, troque-a por uma senha só sua antes de continuar.">
      <form onSubmit={enviar} className="space-y-4">
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
        <Campo rotulo="Senha temporária" type="password" autoComplete="current-password" value={f.temporaria} onChange={(e) => setF({ ...f, temporaria: e.target.value })} obrigatorio autoFocus />
        <div>
          <Campo
            rotulo="Nova senha"
            type="password"
            autoComplete="new-password"
            value={f.nova}
            onChange={(e) => setF({ ...f, nova: e.target.value })}
            erro={igualTemporaria ? 'A nova senha deve ser diferente da senha temporária.' : null}
            obrigatorio
          />
          <IndicadorSenha senha={f.nova} />
        </div>
        <Campo
          rotulo="Confirme a nova senha"
          type="password"
          autoComplete="new-password"
          value={f.confirmacao}
          onChange={(e) => setF({ ...f, confirmacao: e.target.value })}
          erro={f.confirmacao && f.confirmacao !== f.nova ? 'As senhas não conferem.' : null}
          obrigatorio
        />
        <Botao type="submit" className="w-full" carregando={enviando} disabled={!f.temporaria || problemasSenha(f.nova).length > 0 || f.nova !== f.confirmacao || igualTemporaria}>
          Salvar nova senha
        </Botao>
        <Botao
          variante="fantasma"
          className="w-full"
          onClick={async () => {
            await sair(rotaLogin);
            navigate(rotaLogin, { replace: true });
          }}
        >
          Sair
        </Botao>
      </form>
    </TelaPublica>
  );
}
