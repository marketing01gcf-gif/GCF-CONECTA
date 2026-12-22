/**
 * Medidas do celular, iguais para todos os perfis (roteiros 50, 55 e 71): rolagem lateral, toques de 44 px (contando a
 * área estendida), campos com letra de 16 px, título no topo, barra de baixo e tabelas em cartões. Roda na página.
 */
export const MEDIR = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden="true"]'); };
  const nome = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('data-testid') || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 40);
  const doc = document.documentElement;
  const rolagemInterna = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || !['auto', 'scroll'].includes(getComputedStyle(el).overflowX)) continue;
    if (el.scrollWidth > el.clientWidth + 3) rolagemInterna.push((el.getAttribute('data-testid') || el.className || el.tagName).toString().slice(0, 50));
  }
  const alvosPequenos = [];
  for (const el of document.querySelectorAll('button, a[href], select, summary, [role=button], [role=tab], input:not([type=hidden]), textarea')) {
    if (!vis(el)) continue;
    const alvo = el.matches('input[type=checkbox], input[type=radio]') ? el.closest('label') || el : el;
    const r = alvo.getBoundingClientRect();
    let w = r.width, h = r.height;
    const depois = getComputedStyle(alvo, '::after');
    if (depois.content !== 'none' && depois.position === 'absolute') {
      let bloco = alvo;
      while (bloco && getComputedStyle(bloco).position === 'static') bloco = bloco.parentElement;
      const b = (bloco || alvo).getBoundingClientRect();
      const n = (v) => parseFloat(v) || 0;
      w = Math.max(w, b.width - n(depois.left) - n(depois.right));
      h = Math.max(h, b.height - n(depois.top) - n(depois.bottom));
    }
    if (h < 43.5 || (!el.matches('input, select, textarea') && w < 43.5)) alvosPequenos.push(nome(el) + ' ' + Math.round(w) + 'x' + Math.round(h));
  }
  const camposPequenos = [];
  for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')) {
    if (vis(el) && parseFloat(getComputedStyle(el).fontSize) < 16) camposPequenos.push(nome(el));
  }
  const barra = document.querySelector('.barra-inferior');
  return {
    rolagemDaPagina: doc.scrollWidth - doc.clientWidth,
    rolagemInterna,
    alvosPequenos: [...new Set(alvosPequenos)],
    camposPequenos: [...new Set(camposPequenos)],
    tituloNoTopo: !!document.querySelector('[data-testid="titulo-do-topo"] h1, main h1'),
    barraDeBaixo: !!barra && vis(barra),
    tabelasForaDosCartoes: [...document.querySelectorAll('table.tabela')].filter((t) => vis(t) && !t.closest('.cartoes-celular')).length,
  };
})()`;
