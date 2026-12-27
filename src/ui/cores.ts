// Cor de destaque: a partir de uma cor escolhida, monta a paleta inteira do app
// (cor principal, versão viva, tons do painel do Início, botões e textos por cima),
// conferindo o contraste de cada combinação no tema claro e no escuro.

type RGB = [number, number, number];
type HSL = [number, number, number];

export function hexRgb(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function rgbHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
}

function rgbHsl([r, g, b]: RGB): HSL {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslRgb([h, s, l]: HSL): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

const hsl = (h: number, s: number, l: number) => rgbHex(hslRgb([h, Math.min(1, Math.max(0, s)), Math.min(1, Math.max(0, l))]));

/** Luminância relativa (WCAG). */
export function luminancia(hex: string): number {
  const rgb = hexRgb(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste entre duas cores (1 a 21). */
export function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const ESCURO_TEXTO = '#06171b';
const BRANCO = '#ffffff';
const SUPERFICIE_ESCURA = '#082429';

/**
 * Versão viva legível: ajusta a luminosidade o mínimo necessário para que o texto por cima
 * (branco ou quase preto, o que pedir menos mudança) tenha contraste de leitura (4,5:1).
 */
function vivaLegivel(h: number, s: number, l: number): [string, string] {
  let le = l;
  let escura = hsl(h, s, le);
  while (contraste(escura, BRANCO) < 4.6 && le > 0.05) escura = hsl(h, s, (le -= 0.01));
  let lc = l;
  let clara = hsl(h, s, lc);
  while (contraste(clara, ESCURO_TEXTO) < 4.6 && lc < 0.97) clara = hsl(h, s, (lc += 0.01));
  return l - le <= lc - l ? [escura, BRANCO] : [clara, ESCURO_TEXTO];
}

/** Texto que fica melhor por cima de uma cor: quase preto ou branco. */
export function textoSobre(fundo: string): string {
  return contraste(fundo, ESCURO_TEXTO) >= contraste(fundo, BRANCO) ? ESCURO_TEXTO : BRANCO;
}

export interface Paleta {
  accent: string;
  accentText: string;
  broto: string;
  brotoText: string;
  switchOn: string;
  tinta: string;
  hzA: string;
  hzB: string;
  hzC: string;
  hzLuz: string;
  /** Fundos, bordas e cinzas com um leve tom da cor (só nas cores escolhidas; a marca usa os do CSS). */
  neutros?: Record<string, string>;
}

/** A identidade do Trifena (petróleo e verde-folha). */
export const PALETA_MARCA: Record<'claro' | 'escuro', Paleta> = {
  claro: { accent: '#02505b', accentText: '#ffffff', broto: '#2fd07f', brotoText: '#03261c', switchOn: '#1fbf6f', tinta: '#003d50', hzA: '#04505b', hzB: '#033a44', hzC: '#022730', hzLuz: 'rgba(10, 143, 134, 0.38)' },
  escuro: { accent: '#2fd07f', accentText: '#022c1f', broto: '#2fd07f', brotoText: '#03261c', switchOn: '#1fbf6f', tinta: '#e9f5f3', hzA: '#04505b', hzB: '#033a44', hzC: '#022730', hzLuz: 'rgba(10, 143, 134, 0.38)' },
};

/** Monta a paleta de uma cor escolhida. */
export function paletaDestaque(cor: string, escuro: boolean): Paleta {
  const rgb = hexRgb(cor);
  if (!rgb) return PALETA_MARCA[escuro ? 'escuro' : 'claro'];
  const [h, s0, l0] = rgbHsl(rgb);
  // Cinzas continuam cinzas; as demais cores ganham a saturação de uma cor "viva".
  const cinza = s0 < 0.22;
  const sViva = cinza ? s0 : Math.min(0.92, Math.max(0.55, s0));

  // Principal no claro: a cor escolhida, escurecida até ler bem com texto branco e sobre o branco.
  let l = l0;
  let principal = hsl(h, s0, l);
  while (contraste(principal, BRANCO) < 4.6 && l > 0.06) principal = hsl(h, s0, (l -= 0.01));

  // Versão viva (o "+", o botão do painel, os brilhos), com texto legível por cima.
  const [broto, brotoTexto] = vivaLegivel(h, sViva, cinza ? 0.62 : 0.55);

  // Interruptor ligado: precisa se separar da bolinha branca.
  let ls = 0.45;
  let interruptor = hsl(h, sViva, ls);
  while (contraste(interruptor, BRANCO) < 3 && ls > 0.2) interruptor = hsl(h, sViva, (ls -= 0.02));

  // Painel do Início: tons bem escuros da mesma cor (o texto por cima é branco).
  const sp = Math.min(0.9, s0);
  const painel = { hzA: hsl(h, sp, 0.19), hzB: hsl(h, sp, 0.14), hzC: hsl(h, sp, 0.1) };
  const [lr, lg, lb] = hslRgb([h, Math.min(1, sViva), 0.38]);
  const hzLuz = `rgba(${Math.round(lr)}, ${Math.round(lg)}, ${Math.round(lb)}, 0.38)`;

  if (!escuro) {
    return { accent: principal, accentText: BRANCO, broto, brotoText: brotoTexto, switchOn: interruptor, tinta: hsl(h, Math.min(0.85, s0), 0.17), ...painel, hzLuz, neutros: neutros(h, s0, false) };
  }
  // No escuro: a versão clara da cor, clareada até ler bem sobre o fundo escuro.
  let le = cinza ? 0.7 : 0.6;
  let claro = hsl(h, sViva, le);
  // Lê bem sobre o fundo escuro e com texto quase preto por cima.
  while ((contraste(claro, SUPERFICIE_ESCURA) < 4.6 || contraste(claro, ESCURO_TEXTO) < 4.6) && le < 0.95) claro = hsl(h, sViva, (le += 0.01));
  return { accent: claro, accentText: ESCURO_TEXTO, broto: claro, brotoText: ESCURO_TEXTO, switchOn: interruptor, tinta: hsl(h, Math.min(0.45, s0), 0.93), ...painel, hzLuz, neutros: neutros(h, s0, true) };
}

/** Ajusta a luminosidade até o texto ler bem (contraste mínimo) sobre todos os fundos indicados. */
function legivel(h: number, s: number, l: number, fundos: string[], minimo: number, passo: number): string {
  let cor = hsl(h, s, l);
  let n = 0;
  while (fundos.some((f) => contraste(cor, f) < minimo) && n++ < 60) cor = hsl(h, s, (l += passo));
  return cor;
}

function rgba(hex: string, a: number): string {
  const [r, g, b] = hexRgb(hex) ?? [0, 0, 0];
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** Fundos e textos neutros com um leve tom da cor escolhida, sempre com contraste de leitura. */
function neutros(h: number, s0: number, escuro: boolean): Record<string, string> {
  const t = Math.min(s0, 0.28);
  if (!escuro) {
    const bg = hsl(h, t * 0.55, 0.945);
    const s2 = hsl(h, t * 0.7, 0.972);
    const s3 = hsl(h, t * 0.55, 0.925);
    const texto = legivel(h, Math.min(0.55, s0), 0.13, [BRANCO, bg, s3], 12, -0.01);
    const fundosTexto = [BRANCO, bg, s2, s3];
    return {
      '--bg': bg, '--surface': BRANCO, '--surface-2': s2, '--surface-3': s3,
      '--border': hsl(h, t * 0.5, 0.9), '--border-strong': hsl(h, t * 0.45, 0.82),
      '--line': rgba(texto, 0.07), '--text': texto,
      '--muted': legivel(h, Math.min(0.2, s0), 0.36, fundosTexto, 4.8, -0.01),
      '--faint': legivel(h, Math.min(0.16, s0), 0.41, fundosTexto, 4.6, -0.01),
    };
  }
  const bg = hsl(h, t, 0.065);
  const sup = hsl(h, t, 0.095);
  const s2 = hsl(h, t, 0.125);
  const s3 = hsl(h, t, 0.155);
  const fundosTexto = [bg, sup, s2, s3];
  return {
    '--bg': bg, '--surface': sup, '--surface-2': s2, '--surface-3': s3,
    '--border': hsl(h, t, 0.15), '--border-strong': hsl(h, t, 0.23),
    '--line': 'rgba(255, 255, 255, 0.06)',
    '--text': legivel(h, Math.min(0.25, s0), 0.92, fundosTexto, 12, 0.01),
    '--muted': legivel(h, Math.min(0.16, s0), 0.72, fundosTexto, 5, 0.01),
    '--faint': legivel(h, Math.min(0.12, s0), 0.63, fundosTexto, 4.6, 0.01),
    '--glass': rgba(sup, 0.6), '--glass-strong': rgba(s2, 0.9),
  };
}

const VARS_NEUTRAS = ['--bg', '--surface', '--surface-2', '--surface-3', '--border', '--border-strong', '--line', '--text', '--muted', '--faint', '--glass', '--glass-strong'];

/** Aplica a paleta nas variáveis do CSS. */
export function aplicarPaleta(p: Paleta) {
  const s = document.documentElement.style;
  s.setProperty('--accent', p.accent);
  s.setProperty('--accent-text', p.accentText);
  s.setProperty('--broto', p.broto);
  s.setProperty('--broto-text', p.brotoText);
  s.setProperty('--switch-on', p.switchOn);
  s.setProperty('--marca-tinta', p.tinta);
  s.setProperty('--hz-a', p.hzA);
  s.setProperty('--hz-b', p.hzB);
  s.setProperty('--hz-c', p.hzC);
  s.setProperty('--hz-luz', p.hzLuz);
  for (const v of VARS_NEUTRAS) s.removeProperty(v);
  for (const [k, v] of Object.entries(p.neutros ?? {})) s.setProperty(k, v);
}

export function limparPaleta() {
  const s = document.documentElement.style;
  for (const v of ['--accent', '--accent-text', '--broto', '--broto-text', '--switch-on', '--marca-tinta', '--hz-a', '--hz-b', '--hz-c', '--hz-luz', ...VARS_NEUTRAS]) s.removeProperty(v);
}

/** Nomes das cores da paleta (para leitores de tela e dicas). */
export const NOMES_CORES: Record<string, string> = {
  '#02505b': 'Petróleo (cor do Trifena)',
  '#2563eb': 'Azul',
  '#16a34a': 'Verde',
  '#ea580c': 'Laranja',
  '#7c3aed': 'Roxo',
  '#dc2626': 'Vermelho',
  '#0891b2': 'Azul-piscina',
  '#ca8a04': 'Mostarda',
  '#be185d': 'Framboesa',
  '#0d9488': 'Verde-água',
  '#4f46e5': 'Anil',
  '#65a30d': 'Verde-oliva',
  '#475569': 'Grafite',
};
