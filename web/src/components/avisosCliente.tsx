import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Bell, CheckCircle2, ChevronRight, LogOut } from 'lucide-react';
import { ROTA_LOGIN } from '@shared/dominio';
import { api, mensagemErro, qs } from '../lib/api';
import { formatarDataHora } from '../lib/formato';
import type { Notificacao, Paginado } from '../lib/tipos';
import { useAuth } from '../auth/AuthContext';
import { avisosDispensadosNestaSessao, guardarMostradasCliente, lerMostradasCliente } from './avisosAoEntrar';
import { Alerta, Botao, Modal } from './ui';

const MAXIMO = 5;

/** Rótulo do botão "Ir para …" pelo link do aviso. */
function rotuloIrPara(link: string) {
  if (link.includes('/rotinas/')) return 'Ir para a rotina';
  if (/aba=pedidos/.test(link)) return 'Ver o que foi pedido';
  if (link.includes('/documentos')) return 'Ir para Documentos';
  return 'Ir para a página do aviso';
}

/** Elementos que recebem foco dentro da janela flutuante (Tab circula só nela enquanto estiver aberta). */
const FOCAVEIS_JANELA = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * D257 — CLIENTE: as notificações não lidas ao entrar NÃO podem ser fechadas.
 * - Até 5 não lidas da EMPRESA ABERTA (escopo ?empresaId=, o mesmo do sino): são as "mostradas" desta sessão.
 * - Sem X, Esc, clique fora, "Fechar" e "Marcar como lidas". **Sair** fica dentro da janela (não prende o cliente).
 * - A janela volta na próxima tela enquanto houver não lidas dentre as mostradas; quando todas forem confirmadas, some.
 * Confirmação de leitura: clicar numa notificação abre uma JANELA FLUTUANTE por cima (também sem X/Esc/clique fora)
 * com o título, a data e o TEXTO COMPLETO; "Li e estou ciente" marca como lida e grava a confirmação (quem, quando,
 * empresa — auditado no servidor). Não navega nesse momento: com link, depois de confirmar aparece "Ir para …"
 * (opcional) e "Voltar à lista"; sem link, volta direto para a lista, com a próxima não lida.
 */
export function AvisosObrigatoriosCliente({ empresaId }: { empresaId: string | null }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const local = useLocation();
  const { sair } = useAuth();
  const [pendentes, setPendentes] = useState<Notificacao[]>([]);
  const [outras, setOutras] = useState(0);
  const [visivel, setVisivel] = useState(false);
  // Notificação aberta na janela flutuante e se a leitura dela já foi confirmada
  const [aberta, setAberta] = useState<Notificacao | null>(null);
  const [confirmada, setConfirmada] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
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
      setAberta(null);
      setConfirmada(false);
      setErro(null);
      setVisivel(true);
    })().catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, [empresaId, local.key]);

  // Com a janela flutuante aberta, o Tab circula só nela (a lista por baixo também prende o foco; esta vem antes)
  useEffect(() => {
    if (!aberta) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const janela = document.querySelector<HTMLElement>('[data-testid="aviso-janela"]');
      if (!janela) return;
      e.stopPropagation();
      e.preventDefault();
      const lista = [...janela.querySelectorAll<HTMLElement>(FOCAVEIS_JANELA)].filter((el) => el.getClientRects().length > 0);
      if (lista.length === 0) return;
      const i = lista.indexOf(document.activeElement as HTMLElement);
      const proximo = e.shiftKey ? (i <= 0 ? lista.length - 1 : i - 1) : i === -1 || i === lista.length - 1 ? 0 : i + 1;
      lista[proximo].focus();
    };
    document.addEventListener('keydown', tecla, true);
    return () => document.removeEventListener('keydown', tecla, true);
  }, [aberta]);

  // Depois de confirmar (aviso com link), o foco vai para "Ir para …"
  useEffect(() => {
    if (!confirmada) return;
    const t = setTimeout(() => document.querySelector<HTMLElement>('[data-testid="aviso-ir-para"]')?.focus(), 0);
    return () => clearTimeout(t);
  }, [confirmada]);

  if (!visivel || !empresaId || (pendentes.length === 0 && !aberta)) return null;

  const concluir = () => {
    guardarMostradasCliente(empresaId, []);
    setAberta(null);
    setConfirmada(false);
    setVisivel(false);
  };
  const abrir = (n: Notificacao) => {
    setErro(null);
    setConfirmada(false);
    setAberta(n);
  };
  const confirmar = async () => {
    if (!aberta) return;
    setConfirmando(true);
    setErro(null);
    try {
      await api.post(`/cliente/empresas/${empresaId}/notificacoes/${aberta.id}/confirmar-leitura`);
      void qc.invalidateQueries({ queryKey: ['notificacoes'] });
      const resto = pendentes.filter((n) => n.id !== aberta.id);
      setPendentes(resto);
      if (aberta.link) {
        setConfirmada(true);
      } else if (resto.length === 0) {
        concluir();
      } else {
        setAberta(null);
      }
    } catch (e) {
      setErro(e);
    } finally {
      setConfirmando(false);
    }
  };
  const voltar = () => {
    if (pendentes.length === 0) return concluir();
    setAberta(null);
    setConfirmada(false);
  };
  const irPara = (link: string) => {
    // Fecha as duas janelas; se ainda houver não lidas dentre as mostradas, a lista volta na próxima tela
    if (pendentes.length === 0) guardarMostradasCliente(empresaId, []);
    setAberta(null);
    setConfirmada(false);
    setVisivel(false);
    navigate(link);
  };

  const janelaFlutuante = aberta && (
    // Vem ANTES da lista no DOM (para fechar as duas sem deixar a rolagem da página travada) e fica por cima pelo z-index
    <div className="relative z-[60]">
      <Modal
        aberto
        fechavel={false}
        aoFechar={() => undefined}
        testid="aviso-janela"
        titulo={aberta.titulo}
        rodape={
          confirmada ? (
            <>
              <Botao variante="secundario" className="min-h-11" onClick={voltar} data-testid="aviso-voltar">
                {pendentes.length === 0 ? 'Continuar' : 'Voltar à lista'}
              </Botao>
              {aberta.link && (
                <Botao className="min-h-11" icone={<ArrowRight className="h-4 w-4" />} onClick={() => irPara(aberta.link!)} data-testid="aviso-ir-para">
                  {rotuloIrPara(aberta.link)}
                </Botao>
              )}
            </>
          ) : (
            <Botao className="min-h-11" icone={<CheckCircle2 className="h-4 w-4" />} carregando={confirmando} onClick={() => void confirmar()} data-testid="aviso-confirmar">
              Li e estou ciente
            </Botao>
          )
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-texto-terciario" data-testid="aviso-data">
            {aberta.empresa ? `${aberta.empresa.razaoSocial} · ` : ''}
            {formatarDataHora(aberta.criadoEm)}
          </p>
          <p className="text-sm break-words whitespace-pre-line text-texto" data-testid="aviso-texto-completo">
            {aberta.mensagem}
          </p>
          {!!erro && <Alerta tipo="erro">{mensagemErro(erro)}</Alerta>}
          {confirmada && <Alerta tipo="sucesso">Leitura confirmada.</Alerta>}
        </div>
      </Modal>
    </div>
  );

  return (
    <>
      {janelaFlutuante}
      <Modal
        aberto
        fechavel={false}
        aoFechar={() => undefined}
        testid="avisos-obrigatorios"
        titulo={
          <span className="inline-flex items-center gap-2">
            <Bell className="h-5 w-5 text-destaque" aria-hidden />
            {pendentes.length === 0 ? 'Notificações lidas' : pendentes.length === 1 ? 'Você tem 1 notificação não lida' : `Você tem ${pendentes.length} notificações não lidas`}
          </span>
        }
        rodape={
          <Botao variante="fantasma" className="min-h-11" icone={<LogOut className="h-4 w-4" />} onClick={() => void sair(ROTA_LOGIN.CLIENTE)} data-testid="avisos-sair">
            Sair
          </Botao>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-texto-secundario">
            {pendentes.length === 0 ? 'Você já confirmou a leitura de todas.' : 'Para continuar, abra cada notificação, leia o texto e toque em "Li e estou ciente".'}
          </p>
          {pendentes.length > 0 && (
            <ul className="divide-y divide-borda rounded-lg border border-borda">
              {pendentes.map((n) => (
                <li key={n.id} data-testid="aviso-obrigatorio">
                  <button
                    type="button"
                    onClick={() => abrir(n)}
                    className="flex min-h-11 w-full items-center gap-3 px-3 py-3 text-left hover:bg-superficie-elevada focus-visible:bg-superficie-elevada"
                    aria-label={`Abrir e ler: ${n.titulo}`}
                    data-testid="aviso-abrir"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium break-words text-texto">{n.titulo}</span>
                      <span className="mt-0.5 line-clamp-2 block text-xs break-words text-texto-secundario">{n.mensagem}</span>
                      <span className="mt-0.5 block text-xs text-texto-terciario">
                        {n.empresa ? `${n.empresa.razaoSocial} · ` : ''}
                        {formatarDataHora(n.criadoEm)}
                      </span>
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-texto-terciario" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {outras > 0 && <p className="text-xs text-texto-terciario">Você tem mais {outras} no sino de notificações.</p>}
        </div>
      </Modal>
    </>
  );
}
