import { cx } from './ui';

/**
 * Logo do Grupo Conceito Fiscal — o ÚNICO lugar do sistema que aponta para o arquivo da marca.
 * Telas de login (cliente e equipe), cabeçalho e menu das áreas logadas, tela de carregamento, páginas de erro
 * e o termo de uso usam este componente; o favicon é gerado a partir do mesmo arquivo (`npm run favicon`).
 *
 * Trocar pelo arquivo original (PNG transparente ou SVG): coloque o arquivo em web/public/marca/, mude
 * ARQUIVO_LOGO (e TAMANHO_ORIGINAL_LOGO, se for PNG; SVG não tem limite) e rode `npm run favicon`.
 *
 * Regras da marca: a imagem não é redesenhada, recolorida, distorcida nem recortada. Ela vai dentro de um
 * selo claro de cantos arredondados (contraste com o tema escuro) e nunca é exibida maior que o tamanho
 * original. Os tamanhos usados ficam abaixo da metade do original (≤ 75 px), para continuar nítida também
 * em telas de alta densidade (2x).
 */
export const ARQUIVO_LOGO = '/marca/logo-gcf.jpg';
/** Largura real do arquivo, em px (a imagem atual é 150x150). `null` para SVG. */
export const TAMANHO_ORIGINAL_LOGO: number | null = 150;

/**
 * D523 — a mesma marca em PNG transparente, sem o selo, como no sistema de ponto: por extenso (uma para fundo claro, outra
 * para fundo escuro) e só o símbolo (menu recolhido e barra do celular).
 */
const MARCA = { claro: '/marca/logo-gcf-claro.png', escuro: '/marca/logo-gcf-escuro.png', simbolo: '/marca/logo-gcf-simbolo.png' } as const;

/** `fundo`: "escuro" no menu (sempre tinta); "tema" acompanha o tema da página. */
export function MarcaGCF({ fundo = 'tema', simbolo, className }: { fundo?: 'escuro' | 'tema'; simbolo?: boolean; className?: string }) {
  const imagem = (arquivo: string, classe?: string) => <img src={arquivo} alt="Grupo Conceito Fiscal" width={simbolo ? 512 : 642} height={simbolo ? 512 : 215} className={cx('block w-auto max-w-none object-contain', className, classe)} decoding="async" draggable={false} />;
  return (
    <span className="inline-flex shrink-0 items-center" data-testid="logo-gcf">
      {simbolo ? (
        imagem(MARCA.simbolo)
      ) : fundo === 'escuro' ? (
        imagem(MARCA.escuro)
      ) : (
        <>
          {imagem(MARCA.claro, 'marca-no-claro')}
          {imagem(MARCA.escuro, 'marca-no-escuro')}
        </>
      )}
    </span>
  );
}

/** `publica` (D333): 56 px na faixa do celular e 72 px no painel do computador, pela largura da tela. */
const TAMANHOS = { pequeno: 40, medio: 56, grande: 72, publica: 72 } as const;
export type TamanhoLogo = keyof typeof TAMANHOS;

export function LogoGCF({ tamanho = 'medio', className }: { tamanho?: TamanhoLogo; className?: string }) {
  const px = TAMANHO_ORIGINAL_LOGO === null ? TAMANHOS[tamanho] : Math.min(TAMANHOS[tamanho], TAMANHO_ORIGINAL_LOGO);
  return (
    <span className={cx('selo-logo inline-flex shrink-0 items-center justify-center rounded-lg bg-selo-marca p-1 ring-1 ring-black/10', className)} data-testid="logo-gcf">
      <img src={ARQUIVO_LOGO} alt="Grupo Conceito Fiscal" width={px} height={px} className={cx('block h-auto max-w-none rounded-md object-contain', tamanho === 'publica' && 'w-14 lg:w-18')} style={tamanho === 'publica' ? undefined : { width: px }} decoding="async" draggable={false} />
    </span>
  );
}
