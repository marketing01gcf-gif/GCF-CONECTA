import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Copy, KeyRound } from 'lucide-react';
import { api, mensagemErro } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
import type { Sessao } from '../lib/tipos';
import { problemasSenha, type PerfilInterno } from '@shared/dominio';
import { Alerta, Botao, Campo, Checkbox, Modal, cx } from './ui';
import { IndicadorSenha } from '../pages/auth/IndicadorSenha';

/** Pessoa cuja senha será redefinida (linha de Usuários, Acessos de clientes ou da ficha da empresa). */
export interface AlvoSenha {
  id: string;
  nome: string;
  email: string;
  tipo: 'INTERNO' | 'EXTERNO';
  perfilInterno?: PerfilInterno | null;
  /** ATIVO | BLOQUEADO | REVOGADO — se informado, avisa quando a pessoa ainda não consegue entrar */
  status?: string;
}

/**
 * Espelha as regras do servidor (POST /interno/usuarios/:id/senha-temporaria) só para mostrar ou esconder o botão:
 * só o Administrador (D601), e nunca para si mesmo (usa "Meu perfil"). D613 — o Supervisor, só de usuário do perfil Fiscal.
 */
export function podeRedefinirSenha(sessao: Sessao | null, alvo: Pick<AlvoSenha, 'id' | 'tipo' | 'perfilInterno'>): boolean {
  if (!sessao || sessao.usuario.tipo !== 'INTERNO' || sessao.usuario.id === alvo.id) return false;
  if (sessao.capacidades.includes('usuario.redefinirSenha')) return true;
  return sessao.capacidades.includes('usuario.gerenciarFiscal') && alvo.tipo === 'INTERNO' && alvo.perfilInterno === 'FISCAL';
}

/** Botão "Redefinir senha" + janela. Some quando quem está logado não pode redefinir a senha desta pessoa. */
export function BotaoRedefinirSenha({ usuario, tamanho = 'sm', variante = 'secundario', className }: { usuario: AlvoSenha; tamanho?: 'sm' | 'md'; variante?: 'primario' | 'secundario'; className?: string }) {
  const { sessao } = useAuth();
  const [aberto, setAberto] = useState(false);
  if (!podeRedefinirSenha(sessao, usuario)) return null;
  return (
    // A janela vai para o <body> (fora da tabela), mas os cliques nela não chegam à linha (que pode abrir outra janela)
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <Botao tamanho={tamanho} variante={variante} icone={<KeyRound className="h-3.5 w-3.5" />} onClick={() => setAberto(true)} className={cx('whitespace-nowrap', className)} data-testid="redefinir-senha">
        Redefinir senha
      </Botao>
      {aberto && createPortal(<ModalRedefinirSenha usuario={usuario} aoFechar={() => setAberto(false)} />, document.body)}
    </span>
  );
}

interface Resultado {
  modo: 'GERADA' | 'DIGITADA';
  sessoesEncerradas: number;
  /** Só quando gerada; existe apenas na memória desta janela (some ao fechar) */
  senhaTemporaria?: string;
}

function OpcaoModo({ valor, atual, aoEscolher, titulo, descricao }: { valor: 'GERAR' | 'DIGITAR'; atual: string; aoEscolher: (v: 'GERAR' | 'DIGITAR') => void; titulo: string; descricao: ReactNode }) {
  const marcado = atual === valor;
  return (
    <label className={cx('flex cursor-pointer items-start gap-3 rounded-lg border p-3', marcado ? 'border-destaque-texto ring-1 ring-destaque' : 'border-borda-forte hover:bg-superficie-elevada')}>
      <input type="radio" name="modo-senha" value={valor} checked={marcado} onChange={() => aoEscolher(valor)} className="mt-0.5" />
      <span>
        <span className="block text-sm font-medium text-texto">{titulo}</span>
        <span className="block text-xs text-texto-secundario">{descricao}</span>
      </span>
    </label>
  );
}

/** Janela "Redefinir senha": senha temporária gerada (mostrada UMA vez, com Copiar) ou digitada. */
export function ModalRedefinirSenha({ usuario, aoFechar }: { usuario: AlvoSenha; aoFechar: () => void }) {
  const qc = useQueryClient();
  // D613 — digitar a senha é só de quem tem a permissão completa (o Administrador); o Supervisor só gera
  const podeDigitar = useAuth().tem('usuario.redefinirSenha');
  const [modo, setModo] = useState<'GERAR' | 'DIGITAR'>('GERAR');
  const [senha, setSenha] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [falhaCopia, setFalhaCopia] = useState(false);

  // Sem useMutation de propósito: a senha gerada não fica guardada em nenhum cache, só nesta janela
  async function confirmar() {
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post<Resultado>(`/interno/usuarios/${usuario.id}/senha-temporaria`, modo === 'GERAR' ? { modo } : { modo, senha });
      setResultado(r);
      setSenha('');
      qc.invalidateQueries({ queryKey: ['interno', 'usuarios'] });
      qc.invalidateQueries({ queryKey: ['interno', 'usuario', usuario.id] });
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setEnviando(false);
    }
  }

  async function copiar() {
    if (!resultado?.senhaTemporaria) return;
    try {
      if (!navigator.clipboard) throw new Error('sem área de transferência');
      await navigator.clipboard.writeText(resultado.senhaTemporaria);
      setCopiado(true);
      setFalhaCopia(false);
    } catch {
      setFalhaCopia(true);
    }
  }

  // A senha gerada não aparece de novo: confirma antes de fechar sem ter copiado
  const fechar = () => {
    if (resultado?.senhaTemporaria && !copiado && !window.confirm('A senha temporária não aparece de novo. Fechar mesmo assim?')) return;
    aoFechar();
  };

  const senhaInvalida = modo === 'DIGITAR' && problemasSenha(senha).length > 0;

  return (
    <Modal
      aberto
      aoFechar={fechar}
      titulo="Redefinir senha"
      rodape={
        resultado ? (
          <Botao onClick={fechar}>Fechar</Botao>
        ) : (
          <>
            <Botao variante="secundario" onClick={aoFechar}>
              Cancelar
            </Botao>
            <Botao carregando={enviando} disabled={senhaInvalida} onClick={confirmar} data-testid="confirmar-redefinir-senha">
              Redefinir senha
            </Botao>
          </>
        )
      }
    >
      {resultado ? (
        <div className="space-y-4">
          <Alerta tipo="sucesso" titulo="Senha redefinida">
            <strong>{usuario.nome}</strong> vai trocar a senha no próximo acesso.{' '}
            {resultado.sessoesEncerradas === 0
              ? 'Não havia sessões abertas.'
              : resultado.sessoesEncerradas === 1
                ? 'A sessão aberta foi encerrada.'
                : `As ${resultado.sessoesEncerradas} sessões abertas foram encerradas.`}
          </Alerta>
          {resultado.senhaTemporaria ? (
            <div className="space-y-3 text-center">
              <p className="text-sm text-texto-secundario">
                Envie esta senha temporária à pessoa por um canal seguro. Ela aparece <strong>somente agora</strong>.
              </p>
              <p className="rounded-xl bg-destaque-suave px-3 py-4 font-mono text-xl font-bold tracking-wider break-all text-destaque select-all" data-testid="senha-temporaria">
                {resultado.senhaTemporaria}
              </p>
              <Botao variante="secundario" tamanho="sm" icone={copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} onClick={copiar} data-testid="copiar-senha">
                {copiado ? 'Copiada' : 'Copiar'}
              </Botao>
              {falhaCopia && <Alerta tipo="aviso">Não foi possível copiar automaticamente. Selecione a senha acima e copie.</Alerta>}
            </div>
          ) : (
            <p className="text-sm text-texto-secundario">Informe à pessoa, por um canal seguro, a senha que você digitou. Ela não fica registrada no sistema.</p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {erro && <Alerta tipo="erro">{erro}</Alerta>}
          <p className="text-sm text-texto">
            Senha de <strong>{usuario.nome}</strong> <span className="break-all text-texto-secundario">({usuario.email})</span>
          </p>
          <fieldset className="space-y-2">
            <legend className="sr-only">Como definir a senha temporária</legend>
            <OpcaoModo valor="GERAR" atual={modo} aoEscolher={setModo} titulo="Gerar senha temporária (recomendado)" descricao="O sistema cria uma senha forte; você copia e envia à pessoa." />
            {podeDigitar && <OpcaoModo valor="DIGITAR" atual={modo} aoEscolher={setModo} titulo="Digitar uma senha" descricao="Você escolhe a senha temporária." />}
          </fieldset>
          {modo === 'DIGITAR' && (
            <div>
              <Campo rotulo="Senha temporária" type={mostrar ? 'text' : 'password'} autoComplete="new-password" spellCheck={false} value={senha} onChange={(e) => setSenha(e.target.value)} obrigatorio />
              <IndicadorSenha senha={senha} />
              <Checkbox rotulo="Mostrar senha" checked={mostrar} onChange={(e) => setMostrar(e.target.checked)} className="mt-2" />
            </div>
          )}
          <Alerta tipo="info">
            <ul className="list-disc space-y-0.5 pl-4">
              <li>A pessoa terá de trocar a senha no próximo acesso.</li>
              <li>Todas as sessões abertas dela serão encerradas agora.</li>
              <li>A verificação em duas etapas, se estiver ativa, continua valendo.</li>
            </ul>
          </Alerta>
          {usuario.status && usuario.status !== 'ATIVO' && <Alerta tipo="aviso">Este acesso está bloqueado ou revogado: a pessoa só consegue entrar depois de reativada.</Alerta>}
        </div>
      )}
    </Modal>
  );
}
