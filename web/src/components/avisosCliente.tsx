import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCircle2, LogOut } from 'lucide-react';
import { ROTA_LOGIN } from '@shared/dominio';
import { api, mensagemErro, qs } from '../lib/api';
import { formatarDataHora } from '../lib/formato';
import type { Notificacao, Paginado } from '../lib/tipos';
import { useAuth } from '../auth/AuthContext';
import { avisosDispensadosNestaSessao, guardarMostradasCliente, lerMostradasCliente } from './avisosAoEntrar';
import { Alerta, Badge, Botao, Modal } from './ui';

const MAXIMO = 5;

/**
 * D257 — CLIENTE: as notificações não lidas ao entrar NÃO podem ser fechadas.
 * - Até 5 não lidas da EMPRESA ABERTA (escopo ?empresaId=, o mesmo do sino): são as "mostradas" desta sessão.
 * - Sem X, Esc, clique fora, "Fechar" e "Marcar como lidas". Cada notificação tem **Abrir**: marca como lida e leva
 *   ao link. Sem link, mostra o texto completo dentro da janela (e marca como lida).
 * - A janela volta na próxima tela enquanto houver não lidas dentre as mostradas; quando todas forem abertas, some.
 * - Não prende o cliente: **Sair** fica dentro da janela.
 */
export function AvisosObrigatoriosCliente({ empresaId }: { empresaId: string | null }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const local = useLocation();
  const { sair } = useAuth();
  const [pendentes, setPendentes] = useState<Notificacao[]>([]);
  const [outras, setOutras] = useState(0);
  // Abertas dentro da janela (as sem link): o texto completo fica à mostra
  const [abertas, setAbertas] = useState<Set<string>>(new Set());
  const [visivel, setVisivel] = useState(false);
  const [abrindo, setAbrindo] = useState<string | null>(null);
  const [erro, setErro] = useState<unknown>(null);

  // A cada tela (location.key muda até ao navegar para o mesmo endereço) confere as não lidas dentre as mostradas
  useEffect(() => {
    if (!empresaId || avisosDispensadosNestaSessao()) {
      setVisivel(false);
      return;
    }
    let cancelado = false;
    (async () => {
      let mostradas = lerMostradasCliente(empresaId);
      const naoLidas = await api.get<Paginado<Notificacao>>(`/notificacoes${qs({ pagina: 1, porPagina: mostradas ? 200 : MAXIMO, naoLidas: true, empresaId })}`, { passiva: true });
      if (cancelado) return;
      if (!mostradas) {
        mostradas = naoLidas.itens.slice(0, MAXIMO);
        guardarMostradasCliente(empresaId, mostradas);
      }
      const aindaNaoLidas = new Set(naoLidas.itens.map((n) => n.id));
      const restantes = mostradas.filter((n) => aindaNaoLidas.has(n.id));
      if (restantes.length === 0) {
        if (mostradas.length) guardarMostradasCliente(empresaId, []);
        setVisivel(false);
        return;
      }
      setPendentes(restantes);
      setOutras(Math.max(0, naoLidas.total - restantes.length));
      setAbertas(new Set());
      setErro(null);
      setVisivel(true);
    })().catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, [empresaId, local.key]);

  if (!visivel || !empresaId || pendentes.length === 0) return null;

  const naoAbertas = pendentes.filter((n) => !abertas.has(n.id));
  const abrir = async (n: Notificacao) => {
    setAbrindo(n.id);
    setErro(null);
    try {
      await api.post(`/notificacoes/${n.id}/lida${qs({ empresaId })}`);
      void qc.invalidateQueries({ queryKey: ['notificacoes'] });
      if (n.link) {
        setVisivel(false);
        navigate(n.link);
      } else {
        setAbertas((atual) => new Set(atual).add(n.id));
      }
    } catch (e) {
      setErro(e);
    } finally {
      setAbrindo(null);
    }
  };
  const concluir = () => {
    guardarMostradasCliente(empresaId, []);
    setVisivel(false);
  };

  return (
    <Modal
      aberto
      fechavel={false}
      aoFechar={() => undefined}
      testid="avisos-obrigatorios"
      titulo={
        <span className="inline-flex items-center gap-2">
          <Bell className="h-5 w-5 text-destaque" aria-hidden />
          {naoAbertas.length === 0
            ? 'Notificações lidas'
            : naoAbertas.length === 1
              ? 'Você tem 1 notificação não lida'
              : `Você tem ${naoAbertas.length} notificações não lidas`}
        </span>
      }
      rodape={
        <>
          <Botao variante="fantasma" icone={<LogOut className="h-4 w-4" />} onClick={() => void sair(ROTA_LOGIN.CLIENTE)} data-testid="avisos-sair">
            Sair
          </Botao>
          {naoAbertas.length === 0 && (
            <Botao onClick={concluir} data-testid="avisos-continuar">
              Continuar
            </Botao>
          )}
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-texto-secundario">
          {naoAbertas.length === 0 ? 'Você já abriu todas. Toque em "Continuar" para seguir.' : 'Para continuar, abra cada notificação. Ela será marcada como lida.'}
        </p>
        {!!erro && <Alerta tipo="erro">{mensagemErro(erro)}</Alerta>}
        <ul className="divide-y divide-borda rounded-lg border border-borda">
          {pendentes.map((n) => {
            const aberta = abertas.has(n.id);
            return (
              <li key={n.id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-start sm:justify-between" data-testid="aviso-obrigatorio">
                <div className="min-w-0">
                  <span className="block text-sm font-medium text-texto">{n.titulo}</span>
                  <span className={aberta ? 'mt-0.5 block text-sm whitespace-pre-line text-texto' : 'mt-0.5 line-clamp-2 block text-xs whitespace-pre-line text-texto-secundario'} data-testid={aberta ? 'aviso-texto-completo' : undefined}>
                    {n.mensagem}
                  </span>
                  <span className="mt-0.5 block text-xs text-texto-terciario">
                    {n.empresa ? `${n.empresa.razaoSocial} · ` : ''}
                    {formatarDataHora(n.criadoEm)}
                  </span>
                </div>
                {aberta ? (
                  <Badge cor="verde">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Lida
                  </Badge>
                ) : (
                  <Botao tamanho="sm" className="shrink-0" carregando={abrindo === n.id} onClick={() => void abrir(n)} aria-label={`Abrir: ${n.titulo}`} data-testid="aviso-abrir">
                    Abrir
                  </Botao>
                )}
              </li>
            );
          })}
        </ul>
        {outras > 0 && <p className="text-xs text-texto-terciario">Você tem mais {outras} no sino de notificações.</p>}
      </div>
    </Modal>
  );
}
