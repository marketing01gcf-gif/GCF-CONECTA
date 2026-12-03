import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { NOME_SISTEMA, TERMO_VERSAO_ATUAL } from '@shared/dominio';
import { useAuth } from '../../auth/AuthContext';
import { api, mensagemErro } from '../../lib/api';
import { Alerta, Botao } from '../../components/ui';
import { LogoGCF } from '../../components/LogoGCF';

/**
 * Texto-base do termo de uso e da política de privacidade.
 * ATENÇÃO: conteúdo provisório — deve ser revisado pelo jurídico/DPO do GCF
 * antes da produção. Ao alterar o texto, atualize TERMO_VERSAO_ATUAL em shared/dominio.ts
 * para que os usuários aceitem a nova versão no próximo acesso.
 */
export function Termos() {
  const { sessao, recarregar } = useAuth();
  const navigate = useNavigate();
  const [erro, setErro] = useState<string | null>(null);
  const precisaAceitar = !!sessao && !sessao.termoAtualizado;

  return (
    <div className="min-h-screen bg-superficie-elevada px-4 py-10">
      <article className="mx-auto max-w-3xl rounded-2xl border border-borda bg-superficie p-6 shadow-sm sm:p-10">
        <Link to="/" className="mb-6 flex items-center gap-3">
          <LogoGCF tamanho="pequeno" />
          <span className="font-semibold tracking-wide text-destaque uppercase">{NOME_SISTEMA}</span>
        </Link>
        <h1 className="text-2xl font-bold text-texto">Termo de uso e política de privacidade</h1>
        <p className="mt-1 text-sm text-texto-secundario">Versão {TERMO_VERSAO_ATUAL}</p>

        <div className="mt-6 space-y-4 text-sm leading-relaxed text-texto">
          <h2 className="text-base font-semibold text-texto">1. Finalidade do portal</h2>
          <p>
            O {NOME_SISTEMA} é disponibilizado pelo Grupo Conceito Fiscal (GCF) para que seus clientes acompanhem as rotinas fiscais das
            empresas atendidas, enviem documentos solicitados, consultem e baixem guias e entregas, e confirmem o recebimento.
          </p>
          <h2 className="text-base font-semibold text-texto">2. Acesso e responsabilidades</h2>
          <p>
            O acesso é pessoal e intransferível. Cada usuário só visualiza as empresas para as quais o escritório autorizou o acesso, com o perfil definido.
            Mantenha sua senha em sigilo e comunique o escritório em caso de suspeita de uso indevido.
          </p>
          <h2 className="text-base font-semibold text-texto">3. Dados pessoais tratados (LGPD)</h2>
          <p>
            Tratamos nome, e-mail, telefone, registros de acesso (data, hora, IP e navegador) e os documentos enviados, com a finalidade de prestar os serviços
            contábeis e fiscais contratados, cumprir obrigações legais e garantir a segurança do portal.
          </p>
          <h2 className="text-base font-semibold text-texto">4. Guarda e segurança</h2>
          <p>
            Os arquivos são armazenados com controle de acesso, e toda visualização, envio e download é registrado. Os documentos são mantidos pelo prazo
            necessário ao cumprimento das obrigações legais e fiscais.
          </p>
          <h2 className="text-base font-semibold text-texto">5. Direitos do titular</h2>
          <p>
            Você pode solicitar confirmação, acesso, correção ou eliminação de dados pessoais, nos limites da lei, pelos canais de atendimento do escritório.
          </p>
          <Alerta tipo="aviso">Texto provisório — a versão definitiva será fornecida pelo escritório.</Alerta>
        </div>

        {precisaAceitar && (
          <div className="mt-8 border-t border-borda pt-6">
            {erro && <Alerta tipo="erro" className="mb-3">{erro}</Alerta>}
            <p className="mb-3 text-sm text-texto-secundario">O termo foi atualizado. Para continuar usando o portal, confirme a leitura e o aceite.</p>
            <Botao
              onClick={async () => {
                try {
                  await api.post('/auth/termo/aceitar');
                  await recarregar();
                  navigate('/', { replace: true });
                } catch (e) {
                  setErro(mensagemErro(e));
                }
              }}
            >
              Li e aceito
            </Botao>
          </div>
        )}
      </article>
    </div>
  );
}
