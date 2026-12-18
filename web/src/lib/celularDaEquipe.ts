import { createContext, useContext } from 'react';

/**
 * D336 / D341 — celular (até 767 px) da equipe: Gestor, Administrador (D336) e Fiscal (D341). Quem diz é o Layout; os
 * componentes comuns consultam aqui para trocar de forma (título no topo, filtros em folha, listas em cartões, abas em
 * "Seção" ou botões, janelas em tela cheia). Fora do celular e para o cliente, é sempre `false`: nada muda.
 */
export const CelularDaEquipe = createContext(false);
export const useCelularDaEquipe = () => useContext(CelularDaEquipe);

/** O lugar do título na barra do topo, no celular da equipe (`null` nos outros casos: o título fica na página). */
export const TopoDaTela = createContext<HTMLElement | null>(null);
