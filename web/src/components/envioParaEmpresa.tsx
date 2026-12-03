import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { ErroApi } from '../lib/api';
import { ocultarCnpj } from '../lib/formato';
import { useAuth } from '../auth/AuthContext';
import type { EmpresaAcesso } from '../lib/tipos';
import { Alerta, Botao, cx, Modal } from './ui';

/**
 * Isolamento entre empresas na ENTRADA de documentos pelo cliente:
 * 1. a empresa aberta aparece em destaque (razão social + CNPJ oculto) onde se envia;
 * 2. antes de enviar, a pessoa confirma: "Enviar para <RAZÃO SOCIAL> – CNPJ <oculto>?";
 * 3. se o PDF trouxer o CNPJ de OUTRA empresa, o servidor responde CNPJ_DE_OUTRA_EMPRESA (nada é
 *    gravado) e a tela pede confirmação explícita — não bloqueia, porque pode ser documento de
 *    fornecedor. Confirmado, reenvia com `confirmarCnpjDivergente` e a auditoria registra.
 */
export type PerguntaEnvio = { tipo: 'empresa'; arquivos: string[] } | { tipo: 'cnpj'; arquivo: string; mensagem: string };

interface PerguntaAberta {
  p: PerguntaEnvio;
  responder: (ok: boolean) => void;
}

export function useEnvioParaEmpresa(empresaId: string) {
  const { sessao } = useAuth();
  const empresa = sessao?.empresas.find((e) => e.id === empresaId) ?? null;
  const [pergunta, setPergunta] = useState<PerguntaAberta | null>(null);

  function perguntar(p: PerguntaEnvio) {
    return new Promise<boolean>((resolve) =>
      setPergunta({
        p,
        responder: (ok) => {
          setPergunta(null);
          resolve(ok);
        },
      }),
    );
  }

  /** Passo 2: confirma a empresa de destino (uma vez para os arquivos escolhidos juntos). */
  const confirmarEmpresa = (arquivos: File[]) => perguntar({ tipo: 'empresa', arquivos: arquivos.map((a) => a.name) });

  /**
   * Passo 3: envia; se o servidor avisar que o PDF é de outra empresa, pergunta e reenvia com a confirmação.
   * Devolve null se a pessoa desistir.
   */
  async function enviarComAviso<T>(arquivo: File, enviar: (confirmarCnpjDivergente: boolean) => Promise<T>, antesDePerguntar?: () => void): Promise<T | null> {
    try {
      return await enviar(false);
    } catch (e) {
      if (!(e instanceof ErroApi) || e.codigo !== 'CNPJ_DE_OUTRA_EMPRESA') throw e;
      antesDePerguntar?.();
      if (!(await perguntar({ tipo: 'cnpj', arquivo: arquivo.name, mensagem: e.message }))) return null;
      return await enviar(true);
    }
  }

  return { empresa, pergunta, confirmarEmpresa, enviarComAviso };
}

/** Destaque da empresa que vai receber o documento. */
export function EmpresaDoEnvio({ empresa, className }: { empresa: EmpresaAcesso | null; className?: string }) {
  if (!empresa) return null;
  return (
    <div className={cx('flex items-start gap-3 rounded-lg border border-destaque/40 bg-destaque-suave px-4 py-3', className)} data-testid="empresa-do-envio">
      <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-destaque" aria-hidden />
      <div className="min-w-0">
        <p className="text-xs font-semibold tracking-wide text-texto-secundario uppercase">Os documentos enviados aqui vão para</p>
        <p className="font-semibold break-words text-texto">{empresa.razaoSocial}</p>
        <p className="text-sm text-texto-secundario">CNPJ {ocultarCnpj(empresa.cnpj)}</p>
      </div>
    </div>
  );
}

function textos(empresa: EmpresaAcesso | null, p: PerguntaEnvio) {
  const destino = empresa ? `${empresa.razaoSocial} – CNPJ ${ocultarCnpj(empresa.cnpj)}` : 'esta empresa';
  return p.tipo === 'empresa'
    ? { titulo: 'Confirmar envio', pergunta: `Enviar para ${destino}?`, sim: 'Enviar', nao: 'Cancelar' }
    : { titulo: 'Documento de outra empresa?', pergunta: `Enviar "${p.arquivo}" para ${destino} mesmo assim?`, sim: 'Enviar mesmo assim', nao: 'Não enviar' };
}

/** Conteúdo da pergunta, para usar dentro de um modal que já está aberto (ex.: "Enviar outro documento"). */
export function CorpoPerguntaEnvio({ empresa, pergunta }: { empresa: EmpresaAcesso | null; pergunta: PerguntaAberta }) {
  const t = textos(empresa, pergunta.p);
  return (
    <div className="space-y-3" data-testid="pergunta-envio" data-tipo={pergunta.p.tipo}>
      {pergunta.p.tipo === 'cnpj' && (
        <Alerta tipo="aviso" titulo="Este arquivo parece ser de outra empresa">
          {pergunta.p.mensagem}
        </Alerta>
      )}
      <p className="font-medium text-texto">{t.pergunta}</p>
      {pergunta.p.tipo === 'empresa' && (
        <ul className="list-inside list-disc text-sm break-all text-texto-secundario">
          {pergunta.p.arquivos.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {pergunta.p.tipo === 'cnpj' && <p className="text-sm text-texto-secundario">Se for um documento de fornecedor ou de terceiro, pode enviar. O envio fica registrado.</p>}
    </div>
  );
}

export function BotoesPerguntaEnvio({ empresa, pergunta }: { empresa: EmpresaAcesso | null; pergunta: PerguntaAberta }) {
  const t = textos(empresa, pergunta.p);
  return (
    <>
      <Botao variante="secundario" onClick={() => pergunta.responder(false)}>
        {t.nao}
      </Botao>
      <Botao onClick={() => pergunta.responder(true)}>{t.sim}</Botao>
    </>
  );
}

/** A pergunta num modal próprio (envio direto pela lista de documentos solicitados). */
export function ModalPerguntaEnvio({ empresa, pergunta }: { empresa: EmpresaAcesso | null; pergunta: PerguntaAberta | null }) {
  if (!pergunta) return null;
  return (
    <Modal aberto aoFechar={() => pergunta.responder(false)} titulo={textos(empresa, pergunta.p).titulo} rodape={<BotoesPerguntaEnvio empresa={empresa} pergunta={pergunta} />}>
      <CorpoPerguntaEnvio empresa={empresa} pergunta={pergunta} />
    </Modal>
  );
}
