import { useEffect, useRef, type RefObject } from 'react';
import { REDE, ajustarParticulas, avancar, hexParaRgb, ligacoes, opacidadeLigacao, type Particula, type Ponto } from '../lib/redeParticulas';
import { VEU_TELA_PUBLICA } from '../lib/tema';
import { useTema } from '../lib/preferenciaTema';

/** O véu cobre a área protegida e esmaece nesta margem em volta dela (px). */
const MARGEM_VEU_PX = 80;

/**
 * Fundo das telas públicas: rede de pontos ligados por linhas finas que reage ao mouse.
 * Canvas fixo atrás do conteúdo, sem eventos (pointer-events: none) e oculto para leitores de tela.
 * - Pausa quando a aba não está visível (estado "pausado").
 * - Com "reduzir movimento" no sistema, desenha um quadro estático e ignora o mouse (estado "estatico").
 * - Acompanha o tamanho da janela (densidade proporcional à área, nitidez em telas de alta densidade).
 * - Véu: na área do elemento `protegido` (o conteúdo da tela), o próprio canvas apaga as partículas
 *   (composição "destination-out", opacidade VEU_TELA_PUBLICA), esmaecendo na margem de 80 px. Onde não
 *   há partícula nada muda, então o fundo fica com a cor exata do token, sem faixas.
 * O estado atual fica em data-estado e a área do véu em data-veu ("x,y,largura,altura"), para os testes.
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
      const area = [r.left - MARGEM_VEU_PX, r.top - MARGEM_VEU_PX, r.width + 2 * MARGEM_VEU_PX, r.height + 2 * MARGEM_VEU_PX].map(Math.round);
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
      if (!quadro) desenhar();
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
      if (movimentoReduzido.matches) {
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
      largura = window.innerWidth;
      altura = window.innerHeight;
      canvas.width = Math.round(largura * densidade);
      canvas.height = Math.round(altura * densidade);
      ctx.setTransform(densidade, 0, 0, densidade, 0, 0);
      particulas = ajustarParticulas(particulas, largura, altura);
      if (!quadro) desenhar(); // parado (estático ou pausado): redesenha no novo tamanho
    };

    const aoMover = (e: PointerEvent) => {
      if (!movimentoReduzido.matches) mouse = { x: e.clientX, y: e.clientY };
    };
    const aoSair = () => {
      mouse = null;
    };

    redimensionar();
    atualizarEstado();
    const observador = protegido?.current && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(redesenharSeParado) : null;
    if (observador && protegido?.current) observador.observe(protegido.current);
    window.addEventListener('scroll', redesenharSeParado, { passive: true });
    window.addEventListener('resize', redimensionar);
    window.addEventListener('pointermove', aoMover, { passive: true });
    document.documentElement.addEventListener('pointerleave', aoSair);
    window.addEventListener('blur', aoSair);
    document.addEventListener('visibilitychange', atualizarEstado);
    movimentoReduzido.addEventListener('change', atualizarEstado);
    return () => {
      cancelAnimationFrame(quadro);
      observador?.disconnect();
      window.removeEventListener('scroll', redesenharSeParado);
      window.removeEventListener('resize', redimensionar);
      window.removeEventListener('pointermove', aoMover);
      document.documentElement.removeEventListener('pointerleave', aoSair);
      window.removeEventListener('blur', aoSair);
      document.removeEventListener('visibilitychange', atualizarEstado);
      movimentoReduzido.removeEventListener('change', atualizarEstado);
    };
  }, [protegido, tema]);

  return <canvas ref={ref} aria-hidden="true" data-testid="fundo-particulas" className="pointer-events-none fixed inset-0 h-full w-full" />;
}
