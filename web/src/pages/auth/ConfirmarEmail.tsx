import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, mensagemErro } from '../../lib/api';
import { ROTA_LOGIN } from '@shared/dominio';
import { useAuth } from '../../auth/AuthContext';
import { Alerta, Botao } from '../../components/ui';
import { TelaPublica } from './TelaPublica';

/**
 * 8.4 — Página do link de confirmação do e-mail. A confirmação só acontece no clique
 * (leitores automáticos de e-mail que "abrem" o link não confirmam nada sozinhos).
 */
export function ConfirmarEmail() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { sessao } = useAuth();
  const qc = useQueryClient();
  const [mensagem, setMensagem] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => api.post<{ mensagem: string }>('/auth/email/confirmar', { token }),
    onSuccess: (r) => {
      setMensagem(r.mensagem);
      qc.invalidateQueries({ queryKey: ['sessao'] });
    },
  });
  const voltar = sessao ? (
    <Link to="/" className="link">
      Ir para o portal
    </Link>
  ) : (
    <Link to={ROTA_LOGIN.CLIENTE} className="link">
      Ir para o login
    </Link>
  );

  if (!token) {
    return (
      <TelaPublica titulo="Link inválido" rodape={voltar}>
        <Alerta tipo="erro">O link de confirmação está incompleto. Entre no portal e peça um novo link.</Alerta>
      </TelaPublica>
    );
  }
  return (
    <TelaPublica titulo="Confirmar e-mail" subtitulo="Confirme que este e-mail é seu para concluir o cadastro." rodape={voltar}>
      {mensagem ? (
        <Alerta tipo="sucesso">{mensagem}</Alerta>
      ) : (
        <div className="space-y-4">
          {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
          <Botao className="w-full" carregando={m.isPending} disabled={m.isPending} onClick={() => m.mutate()} data-testid="confirmar-email">
            Confirmar meu e-mail
          </Botao>
        </div>
      )}
    </TelaPublica>
  );
}
