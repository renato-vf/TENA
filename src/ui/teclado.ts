// Teclado virtual do celular.
//
// No iPhone o teclado cobre a parte de baixo da tela sem encolher a página: tudo que
// é "fixo" (as janelas, a barra de baixo) continua medido pela tela inteira e fica
// escondido atrás do teclado, e o iOS passa a empurrar a página para cima e para
// baixo tentando mostrar o campo. Aqui acompanhamos a área que está de fato visível
// (visualViewport) e a publicamos em variáveis CSS, que as janelas usam para caber
// exatamente acima do teclado:
//   --vv-topo, --vv-esq, --vv-largura, --vv-altura
// Classes em <html>:
//   .toque      aparelho de toque (celular, tablet)
//   .digitando  um campo de texto está em foco num aparelho de toque
//   .teclado    o teclado está aberto e cobrindo parte da tela

const raiz = document.documentElement;
const consultaToque = window.matchMedia?.('(pointer: coarse)');

/** Aparelho de toque como entrada principal (celular, tablet sem mouse). */
export function ehToque(): boolean {
  return consultaToque?.matches ?? false;
}

const TIPOS_SEM_TECLADO = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image', 'hidden']);

/** Campo que abre o teclado ao receber o foco. */
export function abreTeclado(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) return !el.readOnly && !el.disabled && !TIPOS_SEM_TECLADO.has(el.type);
  return false;
}

let quadro = 0;
let vigia = 0;
let tecladoAberto = false;
const publicado = new Map<string, number>();

function publicar(nome: string, px: number) {
  const v = Math.round(px);
  if (publicado.get(nome) === v) return;
  publicado.set(nome, v);
  raiz.style.setProperty(nome, `${v}px`);
}

function sincronizar() {
  quadro = 0;
  const vv = window.visualViewport;
  const tela = raiz.clientHeight || window.innerHeight;
  const toque = ehToque();
  const digitando = toque && abreTeclado(document.activeElement);
  // No app da tela de início não há barras do navegador: sem campo em foco e sem zoom, a área visível é
  // a tela toda. O iOS 26 às vezes guarda o deslocamento do teclado depois que ele fecha; aqui ele não vale.
  const inteira = !digitando && raiz.classList.contains('como-app') && Math.abs((vv?.scale ?? 1) - 1) < 0.01;
  const altura = inteira ? tela : vv ? vv.height : window.innerHeight;
  publicar('--vv-topo', inteira || !vv ? 0 : vv.offsetTop);
  publicar('--vv-esq', inteira || !vv ? 0 : vv.offsetLeft);
  publicar('--vv-largura', inteira || !vv ? raiz.clientWidth || window.innerWidth : vv.width);
  publicar('--vv-altura', altura);
  raiz.classList.toggle('toque', toque);
  raiz.classList.toggle('digitando', digitando);
  // A página não encolhe (iPhone): a área visível fica bem menor que a tela.
  const aberto = digitando && altura < tela - 120;
  raiz.classList.toggle('teclado', aberto);
  if (aberto && !tecladoAberto) mostrarCampoAtivo();
  tecladoAberto = aberto;
  // Um campo que some da tela ainda em foco (a janela dele fechou) não avisa no Safari: confere de tempos em tempos.
  window.clearTimeout(vigia);
  if (digitando) vigia = window.setTimeout(agendar, 400);
}

function agendar() {
  if (!quadro) quadro = requestAnimationFrame(sincronizar);
}

/** Refaz as contas logo (ex.: uma janela com campo em foco acabou de fechar). */
export { agendar as conferirTeclado };

/**
 * Rola a janela (a parte de dentro, que tem rolagem) até o campo ficar inteiro à vista,
 * sem mexer na página por trás.
 */
export function mostrarCampo(el: Element | null) {
  if (!(el instanceof HTMLElement)) return;
  const corpo = el.closest('.modal-body');
  if (!(corpo instanceof HTMLElement)) return;
  const c = corpo.getBoundingClientRect();
  // O campo e a dica logo abaixo dele.
  const bloco = (el.closest('.field') as HTMLElement | null) ?? el;
  const r = bloco.getBoundingClientRect();
  const folga = 12;
  let delta = 0;
  if (r.bottom > c.bottom - folga) delta = r.bottom - c.bottom + folga;
  if (r.top - delta < c.top + folga) delta = r.top - c.top - folga;
  if (Math.abs(delta) > 1) corpo.scrollBy({ top: delta, behavior: 'smooth' });
}

function mostrarCampoAtivo() {
  // Espera o teclado terminar de subir.
  setTimeout(() => mostrarCampo(document.activeElement), 60);
}

export function iniciarTeclado() {
  const vv = window.visualViewport;
  vv?.addEventListener('resize', agendar);
  vv?.addEventListener('scroll', agendar);
  window.addEventListener('resize', agendar);
  document.addEventListener('focusin', agendar);
  document.addEventListener('focusout', () => setTimeout(agendar, 0));
  consultaToque?.addEventListener?.('change', agendar);
  sincronizar();
}

// ---------- janelas ----------
const INTERATIVO =
  'input, textarea, select, button, a[href], label, summary, [role="button"], [role="switch"], [role="tab"], [role="option"], [role="radio"], [contenteditable="true"], [contenteditable=""]';

/** Fecha o teclado se um campo dentro de `caixa` estiver em foco. Diz se fechou. */
export function fecharTeclado(caixa: HTMLElement | null): boolean {
  const ativo = document.activeElement;
  if (!caixa || !abreTeclado(ativo) || !caixa.contains(ativo)) return false;
  ativo.blur();
  caixa.focus({ preventScroll: true });
  return true;
}

/** Um toque rápido numa parte "vazia" da janela fecha o teclado (como nos apps do celular). */
export function toqueFechaTeclado(caixa: HTMLElement | null, alvo: EventTarget | null) {
  if (!(alvo instanceof Element) || alvo.closest(INTERATIVO)) return;
  fecharTeclado(caixa);
}

function camposDeTexto(caixa: HTMLElement): HTMLElement[] {
  return Array.from(caixa.querySelectorAll<HTMLElement>('input, textarea')).filter(
    (el) => abreTeclado(el) && !el.closest('fieldset:disabled') && el.getClientRects().length > 0,
  );
}

/** No celular, a tecla Enter do teclado mostra "Seguinte" (há outro campo depois) ou "OK" (último). */
export function prepararCampos(caixa: HTMLElement | null) {
  if (!caixa || !ehToque()) return;
  const campos = camposDeTexto(caixa);
  campos.forEach((el, i) => {
    if (!(el instanceof HTMLInputElement)) return;
    if (el.hasAttribute('enterkeyhint') && el.dataset.dicaAuto !== '1') return; // o próprio campo já definiu
    el.setAttribute('enterkeyhint', i < campos.length - 1 ? 'next' : 'done');
    el.dataset.dicaAuto = '1';
  });
}

/** Ao focar um campo no celular. */
export function prepararCampo(caixa: HTMLElement | null, el: EventTarget | null) {
  if (!caixa || !ehToque() || !abreTeclado(el instanceof Element ? el : null)) return;
  prepararCampos(caixa);
  if (tecladoAberto) mostrarCampoAtivo();
}

/**
 * No celular, Enter num campo leva ao próximo; no último, fecha o teclado.
 * Campos que já tratam o Enter (salvar, avançar) chamam preventDefault e não passam por aqui.
 */
export function enterAvanca(caixa: HTMLElement | null, e: { key: string; defaultPrevented: boolean; target: EventTarget; preventDefault(): void; nativeEvent: KeyboardEvent }) {
  if (!caixa || e.key !== 'Enter' || e.defaultPrevented || e.nativeEvent.isComposing || !ehToque()) return;
  const alvo = e.target;
  if (!(alvo instanceof HTMLInputElement) || !abreTeclado(alvo)) return;
  const campos = camposDeTexto(caixa);
  const proximo = campos[campos.indexOf(alvo) + 1];
  e.preventDefault();
  if (proximo) proximo.focus();
  else fecharTeclado(caixa);
}
