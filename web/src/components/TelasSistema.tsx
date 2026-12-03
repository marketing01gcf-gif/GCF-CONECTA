import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { LogoGCF } from './LogoGCF';
import { reportarErroTela } from '../lib/api';

/** Tela de carregamento do sistema (abertura e verificação da sessão): logo, indicador e texto. */
export function TelaCarregamento({ texto = 'Carregando...' }: { texto?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-fundo px-4 text-center" data-testid="tela-carregamento">
      <LogoGCF tamanho="medio" />
      <p role="status" className="flex items-center gap-2 text-sm text-texto-secundario">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {texto}
      </p>
    </div>
  );
}

/** Página de erro (endereço inexistente, falha inesperada): logo, título, explicação e ações. */
export function PaginaErro({ titulo, descricao, acoes, telaCheia }: { titulo: string; descricao?: ReactNode; acoes?: ReactNode; telaCheia?: boolean }) {
  return (
    <div className={telaCheia ? 'flex min-h-dvh items-center justify-center bg-fundo px-4 py-10' : 'flex justify-center py-10'} data-testid="pagina-erro">
      <div className="flex w-full max-w-md flex-col items-center rounded-2xl border border-borda bg-superficie p-6 text-center shadow-lg shadow-black/30 sm:p-8">
        <LogoGCF tamanho="medio" className="mb-4" />
        <h1 className="text-xl font-bold text-texto">{titulo}</h1>
        {descricao && <div className="mt-2 text-sm text-texto-secundario">{descricao}</div>}
        {acoes && <div className="mt-5 flex flex-wrap justify-center gap-2">{acoes}</div>}
      </div>
    </div>
  );
}

/** Falha inesperada ao desenhar a tela: mostra a página de erro em vez de uma tela em branco. */
export class LimiteErro extends Component<{ children: ReactNode }, { erro: boolean }> {
  state = { erro: false };

  static getDerivedStateFromError() {
    return { erro: true };
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    console.error('Falha ao desenhar a tela', erro, info.componentStack);
    reportarErroTela(erro, info.componentStack ?? undefined);
  }

  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <PaginaErro
        telaCheia
        titulo="Algo deu errado"
        descricao="Não foi possível mostrar esta tela. Recarregue a página; se o problema continuar, avise o escritório."
        acoes={
          <>
            <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-destaque px-4 py-2 text-sm font-medium text-sobre-destaque hover:bg-destaque-hover" onClick={() => window.location.reload()}>
              Recarregar a página
            </button>
            <a href="/" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-borda-forte bg-superficie-elevada px-4 py-2 text-sm font-medium text-texto hover:bg-borda">
              Ir para o início
            </a>
          </>
        }
      />
    );
  }
}
