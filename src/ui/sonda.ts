// Ver o valor de um ponto do gráfico. Com o mouse, é só passar por cima. Com o dedo, um toque curto ou
// andar para os lados: quem está rolando a página passa por cima do gráfico sem acender nada.
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { camadaDeCima } from './voltar';

/** Até aqui ainda é um toque (o dedo nunca fica parado de verdade). */
const FOLGA = 8;
/** A faixa da borda esquerda onde começa o gesto de voltar. */
const BORDA = 32;
/** Quanto o valor fica na tela depois que o dedo sai. */
const FICA = 3200;

interface Dedo {
  id: number;
  x: number;
  y: number;
  /** Já se sabe que o dedo está percorrendo o gráfico. */
  vendo: boolean;
}

/** `achar` diz qual ponto está naquela posição da tela. Espalhe `sonda` no elemento do gráfico (com touch-action: pan-y). */
export function useSonda(achar: (x: number) => number) {
  const [sel, setSel] = useState<number | null>(null);
  const dedo = useRef<Dedo | null>(null);
  const apagar = useRef(0);
  useEffect(() => () => window.clearTimeout(apagar.current), []);
  const mostrar = (x: number) => {
    window.clearTimeout(apagar.current);
    setSel(achar(x));
  };
  const soltar = () => {
    dedo.current = null;
    window.clearTimeout(apagar.current);
    apagar.current = window.setTimeout(() => setSel(null), FICA);
  };
  const sonda = {
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === 'mouse') mostrar(e.clientX);
      else dedo.current = { id: e.pointerId, x: e.clientX, y: e.clientY, vendo: false };
    },
    onPointerMove: (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return mostrar(e.clientX);
      const d = dedo.current;
      if (!d || d.id !== e.pointerId) return;
      if (!d.vendo) {
        const dx = Math.abs(e.clientX - d.x);
        const dy = Math.abs(e.clientY - d.y);
        if (Math.max(dx, dy) < FOLGA) return;
        // Subindo ou descendo, é a página que rola; da borda para o meio, é o gesto de voltar.
        if (dy >= dx || (d.x <= BORDA && camadaDeCima())) {
          dedo.current = null;
          return;
        }
        d.vendo = true;
      }
      mostrar(e.clientX);
    },
    onPointerUp: (e: PointerEvent) => {
      const d = dedo.current;
      if (!d || d.id !== e.pointerId) return;
      if (!d.vendo) mostrar(e.clientX);
      soltar();
    },
    // O navegador assumiu o dedo (começou a rolar): se nada tinha acendido, nada acende.
    onPointerCancel: () => (dedo.current?.vendo ? soltar() : (dedo.current = null)),
    onPointerLeave: (e: PointerEvent) => {
      if (e.pointerType === 'mouse') setSel(null);
    },
  };
  return { sel, setSel, sonda };
}
