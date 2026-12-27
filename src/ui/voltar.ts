// "Voltar" como no iPhone. Uma pilha só guarda todos os lugares de onde dá para voltar: cada tela
// visitada, cada tela dentro de outra (um relatório, uma parte das Configurações), cada janela aberta
// e cada passo dentro de uma janela. O gesto da borda esquerda (gestos.ts) e o botão "‹" tiram sempre
// o que está por cima.
//
// Não usa o histórico do navegador: sem entradas nele, o gesto do próprio iPhone não começa, e os dois
// nunca disputam o mesmo dedo.
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore, type SetStateAction } from 'react';
import { ehToque } from './teclado';

/** Como a tela estava ao sair dela: é o que aparece por baixo enquanto o dedo arrasta para voltar. */
export interface Foto {
  no: HTMLElement;
  topo: number;
  esquerda: number;
  largura: number;
  /** Largura da janela na hora da foto: se o aparelho girou, a foto não serve mais. */
  janela: number;
  /** Rolagem de cada parte (carteira de cartões, tabelas largas): vale depois de pôr na tela. */
  rolagens: Rolagem[];
}

export interface Rolagem {
  no: Element;
  x: number;
  y: number;
}

export interface Camada {
  /** tela: desliza inteira, com a anterior por baixo. janela: a folha sai para o lado. passo: só o miolo da janela anda. */
  tipo: 'tela' | 'janela' | 'passo';
  voltar: () => void;
  /** O que anda com o dedo numa janela. */
  alvo?: () => HTMLElement | null;
  /** Fecha a janela de vez (puxar a folha para baixo). */
  fechar?: () => void;
  /** Tem coisa preenchida: o dedo sente resistência, a folha volta para o lugar e só então vem a pergunta. */
  presa?: () => boolean;
  foto?: Foto | null;
  /** Rolagem da página para onde se volta. */
  rolagem?: number;
  /** Tela visitada: sai da pilha ao voltar (janelas e telas internas saem sozinhas, ao desmontar). */
  visita?: boolean;
}

const MAX_VISITAS = 30;
const MAX_FOTOS = 4; // só as últimas telas guardam foto; as mais antigas voltam sem ela
let pilha: Camada[] = [];
const ouvintes = new Set<() => void>();

function mudou() {
  ouvintes.forEach((f) => f());
}

function ouvir(fn: () => void) {
  ouvintes.add(fn);
  return () => {
    ouvintes.delete(fn);
  };
}

function empilhar(c: Camada) {
  pilha = [...pilha, c];
  const visitas = pilha.filter((x) => x.visita);
  if (visitas.length > MAX_VISITAS) pilha = pilha.filter((x) => x !== visitas[0]);
  const comFoto = pilha.filter((x) => x.foto);
  for (const velha of comFoto.slice(0, -MAX_FOTOS)) velha.foto = null;
  mudou();
}

function tirar(c: Camada) {
  if (!pilha.includes(c)) return;
  pilha = pilha.filter((x) => x !== c);
  mudou();
}

/** O que o gesto de voltar vai tirar agora. */
export function camadaDeCima(): Camada | null {
  return pilha[pilha.length - 1] ?? null;
}

/** Diz se há tela anterior, para mostrar o botão "‹". */
export function useTemVolta(): boolean {
  return useSyncExternalStore(ouvir, () => pilha.some((c) => c.tipo === 'tela'), () => false);
}

/** Volta (sem animação): desfaz a camada e tira da pilha se for uma tela visitada. */
export function desfazerCamada(c: Camada) {
  if (c.visita) tirar(c);
  c.voltar();
}

// ---------- o que cada tela lembra ----------
// Filtro, cartão escolhido, aba: ao voltar para uma tela, ela está como foi deixada. Ao abrir de novo
// pelo menu, começa limpa.
let daTela = new Map<string, unknown>();

/** Como useState, mas o valor volta junto quando a pessoa volta para a tela. */
export function useDaTela<T>(chave: string, inicial: T | (() => T)): [T, (v: SetStateAction<T>) => void] {
  const [v, setV] = useState<T>(() => (daTela.has(chave) ? (daTela.get(chave) as T) : typeof inicial === 'function' ? (inicial as () => T)() : inicial));
  const mudar = useCallback(
    (n: SetStateAction<T>) =>
      setV((antes) => {
        const novo = typeof n === 'function' ? (n as (a: T) => T)(antes) : n;
        daTela.set(chave, novo);
        return novo;
      }),
    [chave],
  );
  return [v, mudar];
}

/** Esquece um valor guardado (ex.: as linhas de um passo do tutorial que já foram salvas) ou todos. */
export function esquecerDaTela(chave?: string) {
  if (chave) daTela.delete(chave);
  else daTela.clear();
}

/** Chame ao trocar de tela, antes da troca: guarda a volta (com a foto, a rolagem e o que ela lembra). */
export function sairDaTela(voltar: () => void) {
  const lembra = daTela;
  empilhar({
    tipo: 'tela',
    visita: true,
    foto: fotografar(),
    rolagem: window.scrollY,
    voltar: () => {
      daTela = lembra;
      voltar();
    },
  });
  daTela = new Map();
}

/** Outra planilha foi aberta: nada do que foi visitado antes vale mais. */
export function esquecerVisitas() {
  pilha = pilha.filter((x) => !x.visita);
  daTela = new Map();
}

// ---------- a foto da tela ----------

const ROLAM = '.cc-lista, .tabs, .tabela-scroll, table.grade, .modal-body, .painel, .busca-lista';

/** Cópia fiel: o que foi escolhido nos campos e a rolagem de cada parte não vêm no cloneNode. */
export function copiarTudo(de: Element, rolagens: Rolagem[]): Element {
  const copia = de.cloneNode(true) as Element;
  const campos = copia.querySelectorAll('select, input, textarea');
  de.querySelectorAll('select, input, textarea').forEach((el, i) => {
    const c = campos[i];
    if (el instanceof HTMLSelectElement && c instanceof HTMLSelectElement) c.selectedIndex = el.selectedIndex;
    else if (el instanceof HTMLTextAreaElement && c instanceof HTMLTextAreaElement) c.value = el.value;
    else if (el instanceof HTMLInputElement && c instanceof HTMLInputElement && el.type !== 'file') c.value = el.value;
  });
  const rolam = [copia, ...Array.from(copia.querySelectorAll(ROLAM))];
  [de, ...Array.from(de.querySelectorAll(ROLAM))].forEach((el, i) => {
    if (el.scrollLeft > 0 || el.scrollTop > 0) rolagens.push({ no: rolam[i], x: el.scrollLeft, y: el.scrollTop });
  });
  return copia;
}

/** Depois de a cópia entrar na página, põe cada parte rolada como estava. */
export function porRolagens(rolagens: Rolagem[]) {
  for (const r of rolagens) {
    r.no.scrollLeft = r.x;
    r.no.scrollTop = r.y;
  }
}

/** Copia só o que está à vista: o resto vira um espaço vazio da mesma altura (fotografar fica leve). */
function copiarVisivel(de: Element, para: Element, fundo: number, rolagens: Rolagem[]) {
  const alto = window.innerHeight;
  for (const filho of Array.from(de.childNodes)) {
    if (!(filho instanceof HTMLElement)) {
      para.appendChild(filho instanceof Element ? copiarTudo(filho, rolagens) : filho.cloneNode(true));
      continue;
    }
    if (filho.classList.contains('overlay')) continue;
    const r = filho.getBoundingClientRect();
    if (r.height > 0 && (r.bottom < -80 || r.top > alto + 80)) {
      const vazio = filho.cloneNode(false) as HTMLElement;
      Object.assign(vazio.style, { height: `${r.height}px`, minHeight: '0', flex: 'none', boxSizing: 'border-box' });
      para.appendChild(vazio);
    } else if (fundo > 0 && filho.childElementCount > 6 && !filho.matches(ROLAM)) {
      const casca = filho.cloneNode(false) as HTMLElement;
      copiarVisivel(filho, casca, fundo - 1, rolagens);
      para.appendChild(casca);
    } else para.appendChild(copiarTudo(filho, rolagens));
  }
}

function fotografar(): Foto | null {
  if (!ehToque()) return null;
  const el = document.querySelector<HTMLElement>('.main > .content');
  if (!el) return null;
  try {
    const r = el.getBoundingClientRect();
    const no = el.cloneNode(false) as HTMLElement;
    const rolagens: Rolagem[] = [];
    copiarVisivel(el, no, 3, rolagens);
    no.querySelectorAll('.cascata').forEach((c) => c.classList.remove('cascata'));
    return { no, topo: r.top, esquerda: r.left, largura: r.width, janela: window.innerWidth, rolagens };
  } catch {
    return null;
  }
}

/** A foto tirada antes de entrar numa tela interna (relatório, parte das Configurações). */
let guardada: { foto: Foto | null; rolagem: number } | null = null;

/** Chame logo antes de abrir uma tela dentro de outra: guarda como a de fora estava e sobe para o começo. */
export function antesDeEntrar() {
  guardada = { foto: fotografar(), rolagem: window.scrollY };
  window.scrollTo(0, 0);
}

/** Quem anima a chegada de uma tela interna (gestos.ts se registra aqui). */
let animarChegada: (() => void) | null = null;
export function aoAbrirTelaInterna(fn: () => void) {
  animarChegada = fn;
}

// ---------- para os componentes ----------

type Opcoes = Pick<Camada, 'alvo' | 'fechar' | 'presa'> & { tipo?: Camada['tipo'] };

/**
 * Enquanto `ativo`, o gesto de voltar (e o "‹") chama `voltar` em vez de sair da tela.
 * Janelas usam tipo 'janela' (ou 'passo') e dizem qual elemento anda com o dedo.
 */
export function useVoltar(ativo: boolean, voltar: () => void, opcoes: Opcoes = {}) {
  const atual = useRef({ voltar, opcoes });
  atual.current = { voltar, opcoes };
  const camada = useRef<Camada | null>(null);
  useLayoutEffect(() => {
    if (!ativo) return;
    const tipo = atual.current.opcoes.tipo ?? 'tela';
    const c: Camada = {
      tipo,
      voltar: () => atual.current.voltar(),
      alvo: () => atual.current.opcoes.alvo?.() ?? null,
      presa: () => atual.current.opcoes.presa?.() ?? false,
      foto: tipo === 'tela' ? guardada?.foto : null,
      rolagem: tipo === 'tela' ? guardada?.rolagem ?? 0 : undefined,
    };
    const veioDeFora = tipo === 'tela' && !!guardada;
    if (tipo === 'tela') guardada = null;
    camada.current = c;
    empilhar(c);
    if (veioDeFora) animarChegada?.();
    return () => {
      camada.current = null;
      tirar(c);
    };
  }, [ativo]);
  // O tipo pode mudar com a janela aberta (no 1º passo, voltar fecha; nos outros, volta um passo).
  useLayoutEffect(() => {
    if (!camada.current) return;
    camada.current.tipo = opcoes.tipo ?? 'tela';
    camada.current.fechar = opcoes.fechar ? () => atual.current.opcoes.fechar?.() : undefined;
  });
}
