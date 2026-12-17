import { createContext, useContext } from 'react';

/**
 * D336 — celular (até 767 px) na área de gestão (Gestor e Administrador). Quem diz é o Layout; os componentes comuns
 * consultam aqui para trocar de forma (título no topo, filtros em folha, listas em cartões). Fora da área, é sempre
 * `false`: o Fiscal e o cliente não mudam.
 */
export const CelularDaGestao = createContext(false);
export const useCelularDaGestao = () => useContext(CelularDaGestao);

/** O lugar do título na barra do topo, no celular da gestão (`null` nos outros casos: o título fica na página). */
export const TopoDaTela = createContext<HTMLElement | null>(null);
