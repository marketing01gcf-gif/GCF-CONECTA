import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { api, mensagemErro, qs } from '../lib/api';
import { formatarDataHora } from '../lib/formato';
import type { Notificacao, Paginado } from '../lib/tipos';
import { ItensDoAviso, lerItensDoAviso, useEnriquecimentoDoAviso } from './itensDoAviso';
import { Alerta, Botao, Modal } from './ui';

/** Já mostrado nesta sessão do navegador (aba): a janela não abre de novo; sai ao "Sair". */
const CHAVE_AVISOS_VISTOS = 'gcf:avisos-ao-entrar';
const MAXIMO = 5;

function jaVistoNestaSessao() {
  try {
    return sessionStorage.getItem(CHAVE_AVISOS_VISTOS) === 'visto';
  } catch {
    return true; // sem armazenamento, melhor não insistir com a janela
  }
}

function marcarVistoNestaSessao() {
  try {
    sessionStorage.setItem(CHAVE_AVISOS_VISTOS, 'visto');
  } catch {
    /* armazenamento indisponível */
  }
}

/** Ao sair, a próxima entrada nesta aba volta a mostrar os avisos não lidos. */
export function esquecerAvisosAoEntrar() {
  try {
    sessionStorage.removeItem(CHAVE_AVISOS_VISTOS);
    for (const chave of Object.keys(sessionStorage)) if (chave.startsWith(PREFIXO_CLIENTE)) sessionStorage.removeItem(chave);
  } catch {
    /* armazenamento indisponível */
  }
}

/**
 * Marca de sessão "avisos dispensados": a janela da equipe grava depois de mostrar. A do cliente (D257) NUNCA grava;
 * só os roteiros automáticos (e2e) a usam, para a janela não cobrir as telas que eles testam.
 */
export function avisosDispensadosNestaSessao() {
  return jaVistoNestaSessao();
}

/** D257: notificações MOSTRADAS ao cliente nesta sessão da aba, por empresa (a janela volta enquanto houver não lidas entre elas). */
const PREFIXO_CLIENTE = 'gcf:avisos-cliente:';

export function lerMostradasCliente(empresaId: string): Notificacao[] | null {
  try {
    const v = sessionStorage.getItem(PREFIXO_CLIENTE + empresaId);
    return v ? (JSON.parse(v) as Notificacao[]) : null;
  } catch {
    return null;
  }
}

export function guardarMostradasCliente(empresaId: string, itens: Notificacao[]) {
  try {
    sessionStorage.setItem(PREFIXO_CLIENTE + empresaId, JSON.stringify(itens));
  } catch {
    /* armazenamento indisponível: a janela vale só enquanto a tela estiver aberta */
  }
}

/**
 * Ajustes do supervisor, item 7 — depois de entrar, se houver notificações não lidas, abre uma janela com até 5
 * delas, "Ver todas" e "Marcar como lidas". Uma vez por sessão. Desde a D257 esta janela é só da EQUIPE; a do
 * cliente (que não pode ser fechada) está em `avisosCliente.tsx`. Não mexe em push/PWA.
 */
export function AvisosAoEntrar({ cliente, empresaId }: { cliente: boolean; empresaId: string | null }) {
  const qc = useQueryClient();
  const [verificado, setVerificado] = useState(jaVistoNestaSessao);
  const [avisos, setAvisos] = useState<{ itens: Notificacao[]; total: number; empresaId: string | null } | null>(null);
  const pronto = !verificado && (!cliente || !!empresaId);

  const { data } = useQuery({
    queryKey: ['notificacoes', 'ao-entrar', empresaId],
    queryFn: () => api.get<Paginado<Notificacao> & { naoLidas: number }>(`/notificacoes${qs({ pagina: 1, porPagina: MAXIMO, naoLidas: true, empresaId })}`, { passiva: true }),
    enabled: pronto,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!pronto || !data) return;
    // Verificado uma vez nesta sessão, com ou sem avisos: a janela não volta a abrir sozinha
    marcarVistoNestaSessao();
    setVerificado(true);
    if (data.itens.length > 0) setAvisos({ itens: data.itens, total: data.total, empresaId });
  }, [pronto, data, empresaId]);

  const marcarLidas = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await api.post(`/notificacoes/${id}/lida${qs({ empresaId: avisos?.empresaId })}`);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notificacoes'] });
      setAvisos(null);
    },
  });

  if (!avisos) return null;
  return <JanelaAvisos avisos={avisos} marcarLidas={marcarLidas} aoFechar={() => setAvisos(null)} />;
}

/** A janela em si (separada para o enriquecimento dos cartões só consultar quando ela abre). */
function JanelaAvisos({
  avisos,
  marcarLidas,
  aoFechar,
}: {
  avisos: { itens: Notificacao[]; total: number; empresaId: string | null };
  marcarLidas: UseMutationResult<void, Error, string[]>;
  aoFechar: () => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const enriquecimento = useEnriquecimentoDoAviso(avisos.itens);
  const fechar = aoFechar;
  const restantes = avisos.total - avisos.itens.length;

  return (
    <Modal
      aberto
      largura="lg"
      aoFechar={fechar}
      titulo={
        <span className="inline-flex items-center gap-2">
          <Bell className="h-5 w-5 text-destaque" aria-hidden />
          {avisos.total === 1 ? 'Você tem 1 notificação não lida' : `Você tem ${avisos.total} notificações não lidas`}
        </span>
      }
      rodape={
        <>
          <Botao variante="secundario" onClick={fechar}>
            Fechar
          </Botao>
          <Botao icone={<CheckCheck className="h-4 w-4" />} carregando={marcarLidas.isPending} onClick={() => marcarLidas.mutate(avisos.itens.map((n) => n.id))} data-testid="avisos-marcar-lidas">
            Marcar como lidas
          </Botao>
        </>
      }
    >
      <div className="space-y-3" data-testid="avisos-ao-entrar">
        {marcarLidas.error && <Alerta tipo="erro">{mensagemErro(marcarLidas.error)}</Alerta>}
        {/* Área de rolagem com altura máxima: o rodapé (Fechar / Marcar como lidas) fica sempre visível */}
        <div className="-mx-1 max-h-[min(60vh,36rem)] overflow-x-hidden overflow-y-auto px-1" data-testid="avisos-rolagem">
          <ul className="flex flex-col gap-3">
            {avisos.itens.map((n) => {
              const estruturado = !!lerItensDoAviso(n.mensagem);
              return (
                <li key={n.id} className="min-w-0 rounded-lg border border-borda p-3" data-testid="aviso-ao-entrar">
                  <button
                    type="button"
                    className="-m-1 block min-h-11 w-[calc(100%+0.5rem)] rounded-md p-1 text-left hover:bg-superficie-elevada"
                    onClick={() => {
                      // Abrir um aviso marca só ele como lido (como na tela de notificações)
                      void api.post(`/notificacoes/${n.id}/lida${qs({ empresaId: avisos.empresaId })}`).then(() => qc.invalidateQueries({ queryKey: ['notificacoes'] }));
                      fechar();
                      if (n.link) navigate(n.link);
                    }}
                  >
                    <span className="block text-sm font-semibold text-texto">{n.titulo}</span>
                    {!estruturado && <span className="mt-0.5 line-clamp-2 block text-xs break-words whitespace-pre-line text-texto-secundario">{n.mensagem}</span>}
                    <span className="mt-0.5 block text-xs text-texto-terciario">
                      {n.empresa ? `${n.empresa.razaoSocial} · ` : ''}
                      {formatarDataHora(n.criadoEm)}
                    </span>
                  </button>
                  {/* "Abrir rotina" fecha a janela como o "Fechar" (sem marcar como lida) e navega */}
                  {estruturado && <ItensDoAviso notificacao={n} enriquecimento={enriquecimento} aoAbrirRotina={fechar} />}
                </li>
              );
            })}
          </ul>
        </div>
        <p className="text-sm">
          {restantes > 0 && <span className="text-texto-secundario">E mais {restantes}. </span>}
          <Link to="/notificacoes" className="link" onClick={fechar} data-testid="avisos-ver-todas">
            Ver todas
          </Link>
        </p>
      </div>
    </Modal>
  );
}
