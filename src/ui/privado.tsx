// O olho da barra de cima: esconde os valores quando alguém está olhando. Vale para o app inteiro e
// fica guardado neste aparelho. Quem borra é o CSS (:root[data-privado='1']); aqui fica o que marca
// cada valor, para nenhum escapar no meio de uma frase:
//   <Money v={…}/> ou class="num"  um valor sozinho
//   <Vlr v={…}/>                   um valor dentro de uma frase
//   comValores(texto)              um texto pronto (aviso, pergunta, resposta do Tena AI)
//   <text className="v">           um valor num gráfico
import { Fragment, useSyncExternalStore, type ReactNode } from 'react';
import { fmtBRL } from '../lib/format';

const CHAVE = 'tena:privado';
const ouvintes = new Set<() => void>();
let privado = false;
try {
  privado = localStorage.getItem(CHAVE) === '1';
} catch {
  /* preferência só desta sessão */
}

function aplicar() {
  document.documentElement.dataset.privado = privado ? '1' : '';
}
aplicar();

export function alternarPrivado() {
  privado = !privado;
  aplicar();
  try {
    localStorage.setItem(CHAVE, privado ? '1' : '0');
  } catch {
    /* preferência só desta sessão */
  }
  ouvintes.forEach((f) => f());
}

function ouvir(fn: () => void) {
  ouvintes.add(fn);
  return () => {
    ouvintes.delete(fn);
  };
}

/** Os valores estão escondidos? */
export function usePrivado(): boolean {
  return useSyncExternalStore(ouvir, () => privado);
}

/** Um valor no meio de uma frase. */
export function Vlr({ v }: { v: number | null | undefined }) {
  return <span className="vlr">{fmtBRL(v)}</span>;
}

const VALOR = /((?:[+−-]\s?)?R\$\s?[−-]?\d[\d.]*(?:,\d{1,2})?(?:\s(?:mil|mi|bi)\b)?)/;

/** Um texto já escrito, com cada valor em dinheiro separado para poder ser escondido. */
export function comValores(texto: ReactNode): ReactNode {
  if (typeof texto !== 'string' || !texto.includes('R$')) return texto;
  // Com um grupo na expressão, o split devolve texto e valor alternados.
  return texto.split(VALOR).map((t, i) => (i % 2 ? <span key={i} className="vlr">{t}</span> : <Fragment key={i}>{t}</Fragment>));
}

/**
 * O borrão dos gráficos. No Safari, o blur() do CSS não vale para textos dentro de um SVG (os valores do
 * eixo continuavam à mostra no iPhone); um filtro do próprio SVG vale em todos os navegadores.
 */
export function BorraoDosGraficos() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <filter id="borrao" x="-40%" y="-120%" width="180%" height="340%">
        <feGaussianBlur stdDeviation="5.5" />
      </filter>
    </svg>
  );
}
