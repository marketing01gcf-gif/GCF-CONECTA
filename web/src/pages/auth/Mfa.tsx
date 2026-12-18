import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { Alerta, Botao, Campo } from '../../components/ui';
import { TelaPublica } from './TelaPublica';
import { ROTA_LOGIN, contextoDoTipo, destinoAposLogin } from '@shared/dominio';

/** Segunda etapa do login: código do aplicativo autenticador. */
export function VerificarMfa() {
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { recarregar, sair, sessao } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Ao sair, volta à tela de login de onde a pessoa veio (cliente ou equipe)
  const rotaLogin = ROTA_LOGIN[contextoDoTipo(sessao?.usuario.tipo ?? 'EXTERNO')];
  // Código verificado: vai ao endereço pedido quando a sessão atualizada chega à tela
  if (sessao && !sessao.mfaPendente) return <Navigate to={destinoAposLogin(params.get('voltar'))} replace />;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      await api.post('/auth/mfa/verificar', { codigo });
      await recarregar(); // a tela segue sozinha quando a sessão chega (abaixo)
    } catch (err) {
      setErro(mensagemErro(err));
      setCodigo('');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <TelaPublica titulo="Verificação em duas etapas" subtitulo="Digite o código de 6 dígitos exibido no seu aplicativo autenticador.">
      <form onSubmit={enviar} className="space-y-4">
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
        <Campo
          rotulo="Código"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))}
          className="[&_input]:text-center [&_input]:text-2xl [&_input]:tracking-[0.4em]"
          autoFocus
        />
        <Botao type="submit" className="w-full" carregando={enviando} disabled={codigo.length !== 6}>
          Verificar
        </Botao>
        <Botao
          variante="fantasma"
          className="w-full"
          onClick={async () => {
            await sair();
            navigate(rotaLogin);
          }}
        >
          Cancelar e sair
        </Botao>
      </form>
    </TelaPublica>
  );
}

/** Configuração do MFA (usada no perfil e quando o MFA é obrigatório). */
export function ConfigurarMfa({ aoConcluir }: { aoConcluir: () => void }) {
  const [dados, setDados] = useState<{ qrCode: string; segredo: string } | null>(null);
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function iniciar() {
    setErro(null);
    setCarregando(true);
    try {
      setDados(await api.post<{ qrCode: string; segredo: string }>('/auth/mfa/configurar'));
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setCarregando(false);
    }
  }

  async function ativar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      await api.post('/auth/mfa/ativar', { codigo });
      aoConcluir();
    } catch (err) {
      setErro(mensagemErro(err));
    } finally {
      setCarregando(false);
    }
  }

  if (!dados) {
    return (
      <div className="space-y-3">
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
        <p className="text-sm text-texto-secundario">
          Use um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Authy etc.) para gerar códigos temporários a cada login.
        </p>
        <Botao onClick={iniciar} carregando={carregando}>
          Configurar verificação em duas etapas
        </Botao>
      </div>
    );
  }

  return (
    <form onSubmit={ativar} className="space-y-4">
      {erro && <Alerta tipo="erro">{erro}</Alerta>}
      <ol className="list-decimal space-y-1 pl-5 text-sm text-texto-secundario">
        <li>Abra o aplicativo autenticador e escaneie o QR Code abaixo.</li>
        <li>Digite o código de 6 dígitos gerado pelo aplicativo.</li>
      </ol>
      <div className="flex flex-col items-center gap-2">
        <img src={dados.qrCode} alt="QR Code para o aplicativo autenticador" className="h-48 w-48 rounded-lg border border-borda" />
        <p className="text-xs text-texto-secundario">
          Sem câmera? Digite a chave: <code className="rounded bg-superficie-elevada px-1 font-mono">{dados.segredo.match(/.{1,4}/g)?.join(' ')}</code>
        </p>
      </div>
      <Campo rotulo="Código" inputMode="numeric" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} />
      <Botao type="submit" carregando={carregando} disabled={codigo.length !== 6}>
        Ativar
      </Botao>
    </form>
  );
}

export function MfaObrigatorio() {
  const { recarregar, sair, sessao } = useAuth();
  const navigate = useNavigate();
  // Configurado: segue quando a sessão atualizada chega à tela
  if (sessao && !sessao.mfaConfiguracaoObrigatoria) return <Navigate to="/" replace />;
  return (
    <TelaPublica titulo="Ative a verificação em duas etapas" subtitulo="Por segurança, o escritório exige verificação em duas etapas para a equipe interna.">
      <ConfigurarMfa
        aoConcluir={async () => {
          await recarregar();
        }}
      />
      <Botao
        variante="fantasma"
        className="mt-4 w-full"
        onClick={async () => {
          await sair();
          navigate(ROTA_LOGIN.EQUIPE); // exigência só da equipe interna
        }}
      >
        Sair
      </Botao>
    </TelaPublica>
  );
}
