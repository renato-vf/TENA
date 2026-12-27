// Gestos do celular, feitos aqui porque um app da tela de início não tem histórico de páginas para o
// gesto do próprio iPhone usar (e assim os dois nunca se misturam):
//   • arrastar da borda esquerda para o meio volta (tela, janela ou passo), acompanhando o dedo;
//   • puxar uma folha para baixo, pelo título, fecha.
// Tudo é interativo: soltar no começo desiste; soltar depois de um terço da tela, ou com um
// movimento rápido, confirma.
import { flushSync } from 'react-dom';
import { aoAbrirTelaInterna, camadaDeCima, desfazerCamada, porRolagens, type Camada } from './voltar';
import { ehCelular } from './celular';
import { ehToque } from './teclado';

/** Onde o gesto começa: até esta distância da borda esquerda. */
const BORDA = 32;
/**
 * Até aqui ainda é um toque: o dedo nunca fica parado de verdade. No iPhone, segurar um "touchmove"
 * cancela o clique, então nada é segurado antes disso (nem o gesto começa, nem a página é travada).
 * Fica abaixo dos 10 px com que o próprio iPhone começa a rolar.
 */
const FOLGA = 8;
/** A curva com que as telas do iPhone deslizam. */
const CURVA = 'cubic-bezier(0.32, 0.72, 0, 1)';

const raiz = document.documentElement;
const paradinho = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

interface Arrasto {
  mover: (d: number) => void;
  /** Vai até o fim e faz a ação. */
  concluir: (d: number, vel: number) => void;
  /** Volta para o lugar, sem fazer nada. */
  desistir: (d: number) => void;
}

let ocupado = false; // uma transição por vez

function criar(classe: string): HTMLElement {
  const el = document.createElement('div');
  el.className = classe;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

/** Leva os elementos até o estado final com uma transição e avisa quando acabou. */
function deslizar(els: HTMLElement[], ms: number, final: () => void, fim: () => void) {
  if (paradinho() || ms <= 0 || !els.length) {
    final();
    fim();
    return;
  }
  for (const el of els) el.style.transition = `transform ${ms}ms ${CURVA}, opacity ${ms}ms ${CURVA}`;
  void els[0].offsetWidth; // começa a contar daqui
  final();
  window.setTimeout(fim, ms + 16);
}

const tempo = (falta: number, vel: number) => Math.round(Math.max(170, Math.min(340, falta / Math.max(vel, 1.15))));

/** O dedo puxa, mas a folha só cede um pouco. */
const resistir = (d: number) => 26 * Math.log1p(Math.max(0, d) / 26);

/** As animações de entrada já terminaram (uma tela para a qual se volta não "chega" de novo). */
function terminarEntradas(el: Element | null | undefined) {
  for (const a of el?.getAnimations?.({ subtree: true }) ?? []) {
    try {
      if (a.effect?.getComputedTiming().iterations !== Infinity) a.finish();
    } catch {
      /* animação sem fim definido: deixa como está */
    }
  }
}

/** Uma tela: ela sai para a direita e a foto da anterior aparece por baixo, como no iPhone. */
function arrastarTela(c: Camada): Arrasto {
  const W = window.innerWidth;
  const app = document.querySelector<HTMLElement>('.app');
  const andam = Array.from(document.querySelectorAll<HTMLElement>('.main > .content, [data-anda-junto]'));
  andam.forEach(terminarEntradas);
  const sob = criar('volta-sob');
  const escuro = criar('volta-escuro');
  const folha = criar('volta-folha');
  sob.inert = true;
  const f = c.foto && c.foto.janela === W ? c.foto : null;
  if (f) {
    Object.assign(f.no.style, { position: 'absolute', margin: '0', top: `${f.topo}px`, left: `${f.esquerda}px`, width: `${f.largura}px` });
    sob.append(f.no);
  }
  sob.append(escuro);
  raiz.classList.add('voltando');
  app?.append(sob, folha);
  if (f) porRolagens(f.rolagens);
  terminarEntradas(sob);
  const todos = [...andam, folha, sob, escuro];
  const por = (x: number) => {
    const p = Math.min(1, Math.max(0, x / W));
    for (const el of [...andam, folha]) el.style.transform = `translate3d(${x}px, 0, 0)`;
    sob.style.transform = `translate3d(${(p - 1) * 0.28 * W}px, 0, 0)`;
    escuro.style.opacity = String(1 - p);
  };
  const limpar = () => {
    for (const el of andam) {
      el.style.transform = '';
      el.style.transition = '';
    }
    sob.remove();
    folha.remove();
    raiz.classList.remove('voltando');
    ocupado = false;
  };
  return {
    mover: por,
    concluir: (x, vel) =>
      deslizar(todos, tempo(W - x, vel), () => por(W), () => {
        // Tudo no mesmo quadro: a tela anterior de verdade entra no lugar da foto, sem piscar.
        flushSync(() => desfazerCamada(c));
        limpar();
        window.scrollTo(0, c.rolagem ?? 0);
        terminarEntradas(document.querySelector('.main > .content'));
      }),
    desistir: (x) => deslizar(todos, tempo(x, 0.9), () => por(0), limpar),
  };
}

/** A folha de uma janela e o fundo escuro dela. */
function folhaDe(c: Camada) {
  const el = c.alvo?.()?.closest<HTMLElement>('.modal, .painel, .busca') ?? null;
  const fundo = el?.closest<HTMLElement>('.overlay, .painel-fundo') ?? null;
  if (el) terminarEntradas(el);
  return { el, fundo };
}

/** Janela que sai arrastada, para o lado ou para baixo; o fundo clareia junto. */
function arrastarFolha(c: Camada, eixo: 'x' | 'y'): Arrasto {
  const { el, fundo } = folhaDe(c);
  const total = eixo === 'x' ? window.innerWidth : (el?.getBoundingClientRect().height ?? 1) + 24;
  const presa = c.presa?.() ?? false;
  const acao = eixo === 'x' ? () => desfazerCamada(c) : () => c.fechar?.();
  const por = (d: number) => {
    const v = presa ? resistir(d) : d;
    if (el) el.style.transform = eixo === 'x' ? `translate3d(${v}px, 0, 0)` : `translate3d(0, ${v}px, 0)`;
    if (!presa) fundo?.style.setProperty('--escurece', String(1 - Math.min(1, d / total)));
  };
  const limpar = () => {
    if (el) {
      el.style.transform = '';
      el.style.transition = '';
    }
    fundo?.style.removeProperty('--escurece');
    ocupado = false;
  };
  const els = el ? [el] : [];
  return {
    mover: por,
    concluir: (d, vel) => {
      if (presa) {
        // Há algo preenchido: a folha volta para o lugar e a janela pergunta antes de sair.
        deslizar(els, 220, () => por(0), () => {
          limpar();
          acao();
        });
        return;
      }
      deslizar(els, tempo(total - d, vel), () => por(total), () => {
        if (fundo) fundo.dataset.semSaida = '1'; // já saiu: não precisa da animação de fechar
        flushSync(acao);
        if (fundo?.isConnected) delete fundo.dataset.semSaida;
        limpar();
      });
    },
    desistir: (d) => deslizar(els, tempo(d, 0.9), () => por(0), limpar),
  };
}

/** Um passo dentro da janela: só o miolo anda, e o passo anterior chega do outro lado. */
function arrastarPasso(c: Camada): Arrasto {
  const el = c.alvo?.() ?? null;
  const W = window.innerWidth;
  const por = (x: number) => {
    if (!el) return;
    el.style.transform = `translate3d(${x}px, 0, 0)`;
    el.style.opacity = String(1 - 0.75 * Math.min(1, x / W));
  };
  const limpar = () => {
    if (el) {
      el.style.transform = '';
      el.style.opacity = '';
      el.style.transition = '';
    }
    ocupado = false;
  };
  const els = el ? [el] : [];
  return {
    mover: por,
    concluir: (x, vel) =>
      deslizar(els, Math.round(tempo(W - x, vel) * 0.7), () => por(W), () => {
        flushSync(() => desfazerCamada(c));
        limpar();
        if (!paradinho()) el?.animate?.([{ transform: 'translateX(-22%)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: CURVA });
      }),
    desistir: (x) => deslizar(els, tempo(x, 0.9), () => por(0), limpar),
  };
}

function arrastoDe(c: Camada): Arrasto {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // o teclado desce junto
  return c.tipo === 'tela' ? arrastarTela(c) : c.tipo === 'passo' ? arrastarPasso(c) : arrastarFolha(c, 'x');
}

/** Abre uma tela como no iPhone: ela entra pela direita, por cima da anterior. Diz se animou. */
export function entrarDeslizando(): boolean {
  const c = camadaDeCima();
  if (!c?.foto || c.tipo !== 'tela' || ocupado || paradinho()) return false;
  ocupado = true;
  const a = arrastarTela(c);
  const W = window.innerWidth;
  a.mover(W);
  a.desistir(W); // vai de fora da tela até o lugar
  return true;
}

/** Volta com a mesma animação do gesto (botão "‹"). */
export function voltarAgora() {
  const c = camadaDeCima();
  if (!c || ocupado) return;
  ocupado = true;
  const a = arrastoDe(c);
  a.mover(0);
  a.concluir(0, 0);
}

// ---------- o dedo ----------

interface Dedo {
  id: number;
  x0: number;
  y0: number;
  eixo: 'x' | 'y';
  camada: Camada;
  arrasto: Arrasto | null;
  /** Últimas posições, para saber a velocidade ao soltar. */
  rastro: { d: number; t: number }[];
}

let dedo: Dedo | null = null;
/** O toque começou numa janela, fora da parte que rola: a página por trás não pode andar. Guarda onde ele começou. */
let travado: { x: number; y: number } | null = null;

/** Há algo que role (para cima, para baixo ou para os lados) entre o dedo e a janela? */
function temOQueRolar(alvo: Element | null): boolean {
  for (let el = alvo; el instanceof HTMLElement && !el.matches('.overlay, .painel-fundo'); el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth) continue;
    const cs = getComputedStyle(el);
    if (/auto|scroll/.test(cs.overflowY + cs.overflowX)) return true;
  }
  return false;
}

function aoTocar(e: TouchEvent) {
  if (dedo?.arrasto) {
    // Um segundo dedo no meio do gesto: desiste.
    if (e.touches.length > 1) soltar(false);
    return;
  }
  dedo = null;
  const alvo = e.target instanceof Element ? e.target : null;
  const t = e.touches[0];
  // Nos campos, quem manda é o próprio campo (mover o cursor, arrastar o controle das parcelas).
  const preso = e.touches.length === 1 && !!alvo?.closest('.overlay, .painel-fundo') && !alvo.closest('input, textarea, select') && !temOQueRolar(alvo);
  travado = preso ? { x: t.clientX, y: t.clientY } : null;
  if (e.touches.length !== 1 || ocupado || alvo?.closest('input[type="range"]')) return;
  const c = camadaDeCima();
  if (!c) return;
  if (t.clientX <= BORDA) {
    dedo = { id: t.identifier, x0: t.clientX, y0: t.clientY, eixo: 'x', camada: c, arrasto: null, rastro: [] };
    return;
  }
  if (c.tipo === 'tela' || !c.fechar || window.innerWidth > 600) return;
  // Puxar para baixo pelo título da folha; no menu, por qualquer parte (quando não há o que rolar).
  const folha = c.alvo?.()?.closest<HTMLElement>('.modal, .painel') ?? null;
  const pega = alvo?.closest('.modal-head, .painel');
  if (!folha || !pega || !folha.contains(pega) || alvo?.closest('input, textarea, select')) return;
  if (folha.classList.contains('painel') && folha.scrollTop > 0) return;
  dedo = { id: t.identifier, x0: t.clientX, y0: t.clientY, eixo: 'y', camada: c, arrasto: null, rastro: [] };
}

function aoMover(e: TouchEvent) {
  if (!dedo) {
    const m = e.touches[0];
    if (travado && m && e.cancelable && Math.hypot(m.clientX - travado.x, m.clientY - travado.y) >= FOLGA) e.preventDefault();
    return;
  }
  const t = Array.from(e.touches).find((x) => x.identifier === dedo!.id);
  if (!t) return;
  const dx = t.clientX - dedo.x0;
  const dy = t.clientY - dedo.y0;
  const d = dedo.eixo === 'x' ? dx : dy;
  const outro = dedo.eixo === 'x' ? dy : dx;
  if (!dedo.arrasto) {
    if ((Math.abs(outro) > FOLGA && Math.abs(outro) >= Math.abs(d)) || d < -FOLGA) {
      dedo = null; // está rolando a página: não é o gesto
      return;
    }
    if (d < FOLGA || d <= Math.abs(outro)) return;
    // A janela pode ter fechado entre o toque e o movimento, ou o navegador já começou a rolar com este dedo.
    if (camadaDeCima() !== dedo.camada || !e.cancelable) {
      dedo = null;
      return;
    }
    ocupado = true;
    dedo.arrasto = dedo.eixo === 'x' ? arrastoDe(dedo.camada) : arrastarFolha(dedo.camada, 'y');
  }
  if (e.cancelable) e.preventDefault(); // a página não rola junto
  const pos = Math.max(0, d - FOLGA); // a tela sai do lugar sem pulo
  dedo.rastro.push({ d: pos, t: e.timeStamp });
  if (dedo.rastro.length > 8) dedo.rastro.shift();
  dedo.arrasto.mover(pos);
}

function soltar(valendo: boolean) {
  const g = dedo;
  dedo = null;
  if (!g?.arrasto) return;
  const ult = g.rastro[g.rastro.length - 1] ?? { d: 0, t: 0 };
  const antes = g.rastro.find((r) => ult.t - r.t <= 90) ?? g.rastro[0] ?? ult;
  const vel = ult.t > antes.t ? (ult.d - antes.d) / (ult.t - antes.t) : 0; // px por ms
  const limite = g.eixo === 'x' ? window.innerWidth * 0.34 : Math.min(140, window.innerHeight * 0.18);
  const confirma = valendo && vel > -0.25 && (ult.d > limite || (vel > 0.3 && ult.d > 18));
  if (confirma && g.eixo === 'x') {
    try {
      localStorage.setItem('tena:dica-voltar', '1'); // já sabe voltar com o dedo: a dica não aparece
    } catch {
      /* sem onde guardar */
    }
  }
  if (confirma) g.arrasto.concluir(ult.d, vel);
  else g.arrasto.desistir(ult.d);
}

export function iniciarGestos() {
  if (!ehToque()) return;
  aoAbrirTelaInterna(() => ehCelular() && entrarDeslizando());
  document.addEventListener('touchstart', aoTocar, { passive: true });
  // Precisa existir desde o começo e poder cancelar: no iPhone, um "touchmove" posto depois não segura a rolagem.
  document.addEventListener('touchmove', aoMover, { passive: false });
  document.addEventListener(
    'touchend',
    (e) => {
      if (dedo && !Array.from(e.touches).some((t) => t.identifier === dedo!.id)) soltar(true);
    },
    { passive: true },
  );
  document.addEventListener('touchcancel', () => soltar(false), { passive: true });
}
