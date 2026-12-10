import { CheckCheck } from 'lucide-react';
import { formatarDataHora } from '../lib/formato';
import { Cartao } from './ui';

/**
 * Confirmação de leitura dos avisos ao cliente (tela da rotina da equipe).
 * "Lido" = o cliente confirmou com "Li e estou ciente" (leituraConfirmadaEm). A visibilidade é a da rotina:
 * o Fiscal de outra carteira já recebe 404 na rotina; Gestor e Administrador veem tudo.
 */
export interface LeituraCliente {
  id: string;
  titulo: string;
  criadoEm: string;
  usuario: { id: string; nome: string };
  lidaEm: string | null;
  leituraConfirmadaEm: string | null;
  itensIds: string[];
}

/** Uma linha por destinatário: "Lido pelo cliente: <nome> · <data e hora>" ou "Ainda não lido pelo cliente (<nome>)". */
function LinhaLeitura({ l }: { l: LeituraCliente }) {
  return l.leituraConfirmadaEm ? (
    <p className="flex items-start gap-1.5 text-sm text-texto" data-testid="leitura-cliente">
      <CheckCheck className="mt-0.5 h-4 w-4 shrink-0 text-sucesso" aria-hidden />
      <span>
        Lido pelo cliente: {l.usuario.nome} · {formatarDataHora(l.leituraConfirmadaEm)}
      </span>
    </p>
  ) : (
    <p className="text-sm text-texto-secundario" data-testid="leitura-cliente">
      Ainda não lido pelo cliente ({l.usuario.nome})
    </p>
  );
}

/** Bloco "Avisos ao cliente": agrupa por aviso (mesmo título e mesmo minuto de envio). */
export function AvisosAoCliente({ leituras }: { leituras?: LeituraCliente[] }) {
  if (!leituras?.length) return null;
  const grupos = new Map<string, LeituraCliente[]>();
  for (const l of leituras) {
    const chave = `${l.titulo}|${l.criadoEm.slice(0, 16)}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), l]);
  }
  return (
    <div data-testid="avisos-ao-cliente">
      <Cartao titulo="Avisos ao cliente">
        <ul className="space-y-4">
          {[...grupos.entries()].map(([chave, ls]) => (
            <li key={chave} className="min-w-0">
              <p className="font-medium wrap-break-word text-texto">{ls[0].titulo}</p>
              <p className="text-xs text-texto-secundario">enviado em {formatarDataHora(ls[0].criadoEm)}</p>
              <div className="mt-1 space-y-0.5">
                {ls.map((l) => (
                  <LinhaLeitura key={l.id} l={l} />
                ))}
              </div>
            </li>
          ))}
        </ul>
      </Cartao>
    </div>
  );
}

/** Linha pequena no item (guia/entrega ou pedido de documento) ligado a algum aviso; sem aviso ligado, nada. */
export function LeituraClienteItem({ itemId, leituras }: { itemId: string; leituras?: LeituraCliente[] }) {
  const ligadas = (leituras ?? []).filter((l) => l.itensIds.includes(itemId));
  if (!ligadas.length) return null;
  // Uma confirmação por pessoa (a mais recente: a lista chega dos avisos mais novos para os mais antigos)
  const porPessoa = new Map<string, LeituraCliente>();
  for (const l of ligadas) if (l.leituraConfirmadaEm && !porPessoa.has(l.usuario.id)) porPessoa.set(l.usuario.id, l);
  const confirmadas = [...porPessoa.values()];
  return confirmadas.length ? (
    <p className="mt-1 flex items-start gap-1 text-xs text-texto-secundario" data-testid="leitura-cliente-item">
      <CheckCheck className="mt-px h-3.5 w-3.5 shrink-0 text-sucesso" aria-hidden />
      <span>Lido pelo cliente: {confirmadas.map((l) => `${l.usuario.nome} · ${formatarDataHora(l.leituraConfirmadaEm)}`).join('; ')}</span>
    </p>
  ) : (
    <p className="mt-1 text-xs text-texto-secundario" data-testid="leitura-cliente-item">
      Ainda não lido pelo cliente
    </p>
  );
}
