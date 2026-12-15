import { useSyncExternalStore } from 'react';

/**
 * Tema claro ou escuro (ajustes do supervisor, item 9): Claro, Escuro ou Automático (segue o sistema), salvo neste
 * navegador. Quem nunca escolheu fica no claro (D309); a escolha já salva continua valendo. O <html> recebe data-tema="claro" ou
 * "escuro"; as cores saem das variáveis CSS de index.css (nenhum componente duplicado).
 * Antes de o app carregar, /tema-inicial.js (web/public) aplica a mesma regra, para a tela não piscar no tema errado.
 */
export type EscolhaTema = 'claro' | 'escuro' | 'automatico';
export type TemaAplicado = 'claro' | 'escuro';

export const CHAVE_TEMA = 'gcf:tema';
export const OPCOES_TEMA: { valor: EscolhaTema; rotulo: string }[] = [
  { valor: 'claro', rotulo: 'Claro' },
  { valor: 'escuro', rotulo: 'Escuro' },
  { valor: 'automatico', rotulo: 'Automático' },
];

const sistemaClaro = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

function lerEscolha(): EscolhaTema {
  try {
    const salvo = window.localStorage.getItem(CHAVE_TEMA);
    if (salvo === 'claro' || salvo === 'escuro' || salvo === 'automatico') return salvo;
  } catch {
    /* armazenamento indisponível */
  }
  return 'claro';
}

const resolver = (e: EscolhaTema): TemaAplicado => (e === 'claro' || (e === 'automatico' && !!sistemaClaro?.matches) ? 'claro' : 'escuro');

let escolha: EscolhaTema = lerEscolha();
let aplicado: TemaAplicado = resolver(escolha);
const ouvintes = new Set<() => void>();

function aplicar() {
  aplicado = resolver(escolha);
  document.documentElement.setAttribute('data-tema', aplicado);
  for (const avisar of ouvintes) avisar();
}

if (typeof window !== 'undefined') {
  aplicar();
  // Automático: acompanha a troca de tema do sistema com a tela aberta
  sistemaClaro?.addEventListener('change', () => {
    if (escolha === 'automatico') aplicar();
  });
  // A escolha feita em outra aba vale nesta também
  window.addEventListener('storage', (e) => {
    if (e.key !== CHAVE_TEMA) return;
    escolha = lerEscolha();
    aplicar();
  });
}

export function escolherTema(nova: EscolhaTema) {
  escolha = nova;
  try {
    window.localStorage.setItem(CHAVE_TEMA, nova);
  } catch {
    /* sem armazenamento: vale só até recarregar */
  }
  aplicar();
}

function assinar(avisar: () => void) {
  ouvintes.add(avisar);
  return () => ouvintes.delete(avisar);
}

/** Escolha do usuário (Claro/Escuro/Automático) e o tema em uso agora. */
export function useTema() {
  const atual = useSyncExternalStore(assinar, () => escolha);
  const emUso = useSyncExternalStore(assinar, () => aplicado);
  return { escolha: atual, aplicado: emUso, escolher: escolherTema };
}
