import { useRef, useState, type DragEvent } from 'react';
import { Download, Eye, FileText, UploadCloud, X } from 'lucide-react';
import { formatarTamanho } from '../lib/formato';
import { Botao, cx } from './ui';

export const EXTENSOES_ACEITAS = '.pdf,.png,.jpg,.jpeg,.gif,.webp,.xml,.xls,.xlsx,.csv,.ofx,.txt,.zip';
export const TIPOS_DESCRICAO = 'PDF, imagens, XML, XLS/XLSX, CSV, OFX, TXT ou ZIP';
const PREVIA = /\.(pdf|png|jpe?g|gif|webp)$/i;

/** Área de envio com arrastar e soltar + botão "Selecionar arquivo". */
export function AreaUpload({
  aoSelecionar,
  multiplo = false,
  desabilitado = false,
  texto = 'Arraste o arquivo aqui',
  compacto = false,
}: {
  aoSelecionar: (arquivos: File[]) => void;
  multiplo?: boolean;
  desabilitado?: boolean;
  texto?: string;
  compacto?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [arrastando, setArrastando] = useState(false);
  const [vazios, setVazios] = useState<string[]>([]);

  // D539 — arquivo de 0 B é avisado aqui, na escolha: o servidor só o recusaria no envio
  const receber = (lista: File[]) => {
    setVazios(lista.filter((a) => a.size === 0).map((a) => a.name));
    const comConteudo = lista.filter((a) => a.size > 0);
    if (comConteudo.length) aoSelecionar(comConteudo);
  };

  const soltar = (e: DragEvent) => {
    e.preventDefault();
    setArrastando(false);
    if (desabilitado) return;
    const lista = Array.from(e.dataTransfer.files);
    if (lista.length) receber(multiplo ? lista : lista.slice(0, 1));
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!desabilitado) setArrastando(true);
      }}
      onDragLeave={() => setArrastando(false)}
      onDrop={soltar}
      className={cx(
        'flex flex-col items-center justify-center rounded-xl border-2 border-dashed text-center transition',
        compacto ? 'gap-2 px-3 py-4' : 'gap-3 px-4 py-8',
        arrastando ? 'border-destaque-texto bg-destaque-suave' : 'border-borda-controle bg-superficie-elevada',
        desabilitado && 'opacity-60',
      )}
    >
      <UploadCloud className={cx('text-destaque', compacto ? 'h-6 w-6' : 'h-9 w-9')} aria-hidden />
      <div>
        <p className="text-sm font-medium text-texto">{texto}</p>
        <p className="text-xs text-texto-secundario">ou</p>
      </div>
      <Botao variante="secundario" tamanho={compacto ? 'sm' : 'md'} disabled={desabilitado} onClick={() => input.current?.click()}>
        Selecionar arquivo{multiplo ? 's' : ''}
      </Botao>
      <p className="text-xs text-texto-terciario">{TIPOS_DESCRICAO}</p>
      {vazios.length > 0 && (
        <p role="alert" className="text-sm font-medium break-words text-perigo" data-testid="arquivo-vazio">
          {vazios.length === 1 ? `O arquivo "${vazios[0]}" está vazio (0 B) e não foi anexado.` : `${vazios.length} arquivos estão vazios (0 B) e não foram anexados: ${vazios.join(', ')}.`} Gere o arquivo de novo e anexe outra vez.
        </p>
      )}
      <input
        ref={input}
        type="file"
        className="hidden"
        multiple={multiplo}
        accept={EXTENSOES_ACEITAS}
        onChange={(e) => {
          const lista = Array.from(e.target.files ?? []);
          if (lista.length) receber(lista);
          e.target.value = '';
        }}
      />
    </div>
  );
}

export function ListaArquivosSelecionados({ arquivos, aoRemover }: { arquivos: File[]; aoRemover: (i: number) => void }) {
  if (!arquivos.length) return null;
  return (
    <ul className="mt-2 space-y-1">
      {arquivos.map((a, i) => (
        <li key={`${a.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-superficie-elevada px-3 py-1.5 text-sm">
          <span className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-texto-terciario" />
            <span className="truncate">{a.name}</span>
            <span className="shrink-0 text-xs text-texto-terciario">{formatarTamanho(a.size)}</span>
          </span>
          <button type="button" onClick={() => aoRemover(i)} className="rounded p-1 text-texto-terciario hover:bg-borda" aria-label={`Remover ${a.name}`}>
            <X className="h-4 w-4" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export interface ArquivoInfo {
  id: string;
  nome: string;
  tamanho: number;
  removido?: boolean;
  criadoEm?: string;
  enviadoPor?: string | null;
}

/** Botões de download/visualização de um arquivo (endpoint autenticado). */
export function AcoesArquivo({ url, nome, previa = true, compacto, aoAbrir }: { url: string; nome: string; previa?: boolean; compacto?: boolean; aoAbrir?: () => void }) {
  const podePrevia = previa && PREVIA.test(nome);
  return (
    <span className="inline-flex items-center gap-1">
      {podePrevia && (
        <a href={`${url}?inline=1`} target="_blank" rel="noopener noreferrer" onClick={aoAbrir} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-destaque hover:bg-destaque-suave" title={`Visualizar ${nome}`}>
          <Eye className="h-3.5 w-3.5" /> {!compacto && 'Ver'}
        </a>
      )}
      <a href={url} onClick={aoAbrir} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-destaque hover:bg-destaque-suave" title={`Baixar ${nome}`} download>
        <Download className="h-3.5 w-3.5" /> {!compacto && 'Baixar'}
      </a>
    </span>
  );
}
