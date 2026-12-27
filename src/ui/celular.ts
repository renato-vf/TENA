// Tela de celular: a mesma largura em que o CSS troca o menu do lado pelo botão "Menu" (celular.css).
import { useSyncExternalStore } from 'react';
import { ehToque } from './teclado';

const consulta = typeof window !== 'undefined' ? window.matchMedia?.('(max-width: 600px)') : undefined;

export function ehCelular(): boolean {
  return consulta?.matches ?? false;
}

function ouvir(fn: () => void) {
  consulta?.addEventListener?.('change', fn);
  return () => consulta?.removeEventListener?.('change', fn);
}

/** Diz se a tela é de celular e redesenha quando isso muda (girar o aparelho, mudar a janela). */
export function useCelular(): boolean {
  return useSyncExternalStore(ouvir, ehCelular, () => false);
}

/**
 * No celular, a linha inteira de uma lista responde ao toque, menos o que tem ação própria nela (o círculo de pago,
 * o valor, o menu). Use no onClick da linha.
 */
export function toqueNaLinha(fn: () => void) {
  if (!ehCelular()) return undefined;
  return (e: { target: EventTarget; currentTarget: EventTarget }) => {
    const alvo = e.target as HTMLElement;
    if ((e.currentTarget as HTMLElement).contains(alvo) && !alvo.closest('button, input, .pop-alvo')) fn();
  };
}

/** Onde ficam "Enviar cópia", "Importar" e "Exportar": no botão Menu do celular ou no menu Arquivo. */
export function ondeArquivo(): string {
  return ehCelular() ? 'Menu' : 'Arquivo';
}

/** Como voltar atrás depois de excluir algo: o aviso com "Desfazer" serve nos dois; o atalho, só no computador. */
export function dicaDesfazer(): string {
  return ehToque() ? 'Dá para desfazer logo depois.' : 'Dá para desfazer com Ctrl+Z.';
}

/** "Toque" no celular, "clique" no computador (com a mesma maiúscula do começo). */
export function verboTocar(maiuscula = false): string {
  const v = ehToque() ? 'toque' : 'clique';
  return maiuscula ? v[0].toUpperCase() + v.slice(1) : v;
}
