import { useEffect, useRef, type RefObject } from 'react';
import { REDE, ajustarParticulas, avancar, hexParaRgb, ligacoes, opacidadeLigacao, type Particula, type Ponto } from '../lib/redeParticulas';
import { VEU_TELA_PUBLICA } from '../lib/tema';
import { useTema } from '../lib/preferenciaTema';

/** O véu cobre a área protegida e esmaece nesta margem em volta dela (px). */
const MARGEM_VEU_PX = 80;

/**
 * Painel da marca nas telas públicas (D333): rede de pontos ligados por linhas finas que reage ao mouse.
 * Canvas atrás do conteúdo do painel, do tamanho dele, sem eventos (pointer-events: none) e oculto para leitores de tela.
 * - Só no computador: no celular e no tablet o painel é uma faixa estreita e o canvas não aparece (estado "oculto").
 * - Pausa quando a aba não está visível (estado "pausado").
 * - Com "reduzir movimento" no sistema, desenha um quadro estático e ignora o mouse (estado "estatico").
 * - Acompanha o tamanho do painel (densidade proporcional à área, nitidez em telas de alta densidade).
 * - Véu: na área do elemento `protegido` (a logo e os textos do painel), o próprio canvas apaga as partículas
 *   (composição "destination-out", opacidade VEU_TELA_PUBLICA), esmaecendo na margem de 80 px. Onde não
 *   há partícula nada muda, então o fundo fica com a cor exata do token, sem faixas.
 * O estado atual fica em data-estado e a área do véu em data-veu ("x,y,largura,altura", a partir do canto do painel), para
 * os testes.
 */
export function FundoParticulas({ protegido }: { protegido?: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // A cor da rede é a "particula" do tema em uso: ao trocar de tema, a rede é refeita com a cor nova
  const { aplicado: tema } = useTema();

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const cor = hexParaRgb(getComputedStyle(document.documentElement).getPropertyValue('--color-particula'));
    const movimentoReduzido = window.matchMedia('(prefers-reduced-motion: reduce)');
    let largura = 0;
    let altura = 0;
    let particulas: Particula[] = [];
    let mouse: Ponto | null = null;
    let quadro = 0;
    let ultimo = 0;
    let mascara: HTMLCanvasElement | null = null;
    let chaveMascara = '';

    /** Máscara do véu: retângulo opaco com bordas em degradê (horizontal × vertical). */
    const criarMascara = (x: number, y: number, w: number, h: number) => {
      const m = document.createElement('canvas');
      m.width = Math.max(1, Math.round(largura));
      m.height = Math.max(1, Math.round(altura));
      const g = m.getContext('2d');
      if (!g) return null;
      const degrade = (x0: number, y0: number, x1: number, y1: number, borda: number) => {
        const d = g.createLinearGradient(x0, y0, x1, y1);
        d.addColorStop(0, 'rgba(0,0,0,0)');
        d.addColorStop(borda, '#000');
        d.addColorStop(1 - borda, '#000');
        d.addColorStop(1, 'rgba(0,0,0,0)');
        return d;
      };
      g.fillStyle = degrade(x, 0, x + w, 0, Math.min(0.5, MARGEM_VEU_PX / w));
      g.fillRect(x, y, w, h);
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = degrade(0, y, 0, y + h, Math.min(0.5, MARGEM_VEU_PX / h));
      g.fillRect(x, y, w, h);
      return m;
    };

    const aplicarVeu = () => {
      const el = protegido?.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const c = canvas.getBoundingClientRect();
      const area = [r.left - c.left - MARGEM_VEU_PX, r.top - c.top - MARGEM_VEU_PX, r.width + 2 * MARGEM_VEU_PX, r.height + 2 * MARGEM_VEU_PX].map(Math.round);
      const chave = `${area.join(',')}|${largura}x${altura}`;
      if (chave !== chaveMascara) {
        chaveMascara = chave;
        mascara = criarMascara(area[0], area[1], area[2], area[3]);
        canvas.dataset.veu = area.join(',');
      }
      if (!mascara) return;
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = VEU_TELA_PUBLICA;
      ctx.drawImage(mascara, 0, 0, largura, altura);
      ctx.restore();
    };

    const desenhar = () => {
      ctx.clearRect(0, 0, largura, altura);
      ctx.lineWidth = 1;
      for (const l of ligacoes(particulas)) {
        const a = particulas[l.a];
        const b = particulas[l.b];
        ctx.strokeStyle = `rgba(${cor}, ${l.opacidade.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      if (mouse) {
        for (const p of particulas) {
          const opacidade = opacidadeLigacao(Math.hypot(p.x - mouse.x, p.y - mouse.y), REDE.distanciaMouse, REDE.opacidadeLinhaMouse);
          if (opacidade <= 0) continue;
          ctx.strokeStyle = `rgba(${cor}, ${opacidade.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(mouse.x, mouse.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }
      }
      ctx.fillStyle = `rgba(${cor}, ${REDE.opacidadePonto})`;
      for (const p of particulas) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.raio, 0, Math.PI * 2);
        ctx.fill();
      }
      aplicarVeu();
    };
    /** Parado (estático ou pausado): redesenha quando o conteúdo muda de lugar ou de tamanho. */
    const redesenharSeParado = () => {
      if (!quadro && largura && altura) desenhar();
    };

    const passoDoQuadro = (agora: number) => {
      const passo = ultimo ? (agora - ultimo) / (1000 / 60) : 1;
      ultimo = agora;
      avancar(particulas, largura, altura, mouse, passo);
      desenhar();
      quadro = requestAnimationFrame(passoDoQuadro);
    };

    const atualizarEstado = () => {
      cancelAnimationFrame(quadro);
      quadro = 0;
      ultimo = 0;
      if (!largura || !altura) {
        canvas.dataset.estado = 'oculto';
      } else if (movimentoReduzido.matches) {
        mouse = null;
        canvas.dataset.estado = 'estatico';
        desenhar();
      } else if (document.visibilityState !== 'visible') {
        canvas.dataset.estado = 'pausado';
      } else {
        canvas.dataset.estado = 'animado';
        quadro = requestAnimationFrame(passoDoQuadro);
      }
    };

    const redimensionar = () => {
      const densidade = Math.min(window.devicePixelRatio || 1, 2);
      largura = canvas.clientWidth;
      altura = canvas.clientHeight;
      canvas.width = Math.round(largura * densidade);
      canvas.height = Math.round(altura * densidade);
      ctx.setTransform(densidade, 0, 0, densidade, 0, 0);
      if (largura && altura) particulas = ajustarParticulas(particulas, largura, altura);
      atualizarEstado(); // aparece, some ou redesenha no novo tamanho
    };

    const aoMover = (e: PointerEvent) => {
      if (movimentoReduzido.matches) return;
      const c = canvas.getBoundingClientRect();
      mouse = { x: e.clientX - c.left, y: e.clientY - c.top };
    };
    const aoSair = () => {
      mouse = null;
    };

    redimensionar();
    // O tamanho que vale é o do painel: muda com a janela e ao passar de faixa (celular) para coluna (computador)
    const observador = new ResizeObserver((entradas) => (entradas.some((e) => e.target === canvas) ? redimensionar() : redesenharSeParado()));
    observador.observe(canvas);
    if (protegido?.current) observador.observe(protegido.current);
    window.addEventListener('pointermove', aoMover, { passive: true });
    document.documentElement.addEventListener('pointerleave', aoSair);
    window.addEventListener('blur', aoSair);
    document.addEventListener('visibilitychange', atualizarEstado);
    movimentoReduzido.addEventListener('change', atualizarEstado);
    return () => {
      cancelAnimationFrame(quadro);
      observador.disconnect();
      window.removeEventListener('pointermove', aoMover);
      document.documentElement.removeEventListener('pointerleave', aoSair);
      window.removeEventListener('blur', aoSair);
      document.removeEventListener('visibilitychange', atualizarEstado);
      movimentoReduzido.removeEventListener('change', atualizarEstado);
    };
  }, [protegido, tema]);

  return <canvas ref={ref} aria-hidden="true" data-testid="fundo-particulas" className="pointer-events-none absolute inset-0 hidden h-full w-full lg:block" />;
}
