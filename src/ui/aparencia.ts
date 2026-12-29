// Tema, tamanho da letra e cor de destaque, aplicados na página inteira.
import { store } from '../db/store';
import { aplicarPaleta, limparPaleta, PALETA_MARCA, paletaDestaque } from './cores';

const raiz = document.documentElement;
const sistemaEscuro = () => !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;

/** Letra escolhida na janela "Nova planilha", antes de existir planilha para guardar a escolha. */
let fonteEmTeste: string | null = null;

interface Lembrada {
  tema?: string;
  fonte?: string;
}

/** O tema e a letra da última planilha aberta: valem na tela inicial e no primeiro desenho (index.html). */
function lerLembrada(): Lembrada {
  try {
    return (JSON.parse(localStorage.getItem('tena:aparencia') ?? '{}') as Lembrada) ?? {};
  } catch {
    return {};
  }
}
let lembrada = lerLembrada();

function lembrar(tema: string, fonte: string) {
  if (lembrada.tema === tema && lembrada.fonte === fonte) return;
  lembrada = { tema, fonte };
  try {
    localStorage.setItem('tena:aparencia', JSON.stringify(lembrada));
  } catch {
    /* sem onde guardar: abre no tema do aparelho */
  }
}

function porTema(tema: string, fonte: string): boolean {
  const escuro = tema === 'escuro' || (tema !== 'claro' && sistemaEscuro());
  const nome = escuro ? 'dark' : 'light';
  if (raiz.dataset.theme !== nome) raiz.dataset.theme = nome;
  if (raiz.dataset.fonte !== fonte) raiz.dataset.fonte = fonte;
  return escuro;
}

export function aplicarAparencia() {
  if (!store.isOpen) {
    porTema(lembrada.tema ?? 'sistema', fonteEmTeste ?? lembrada.fonte ?? 'normal');
    limparPaleta();
    return;
  }
  const tema = store.meta('tema');
  const fonte = store.meta('fonte');
  if (!store.file.isExample) lembrar(tema, fonte);
  const escuro = porTema(tema, fonte);
  // Cor da marca (petróleo; no escuro, o verde da folha) ou a paleta montada a partir da cor escolhida.
  // Cores padrão de versões antigas (azul e verde-água) só valem como escolha se a pessoa escolheu de fato.
  const d = (store.meta('destaque') || '').toLowerCase();
  const escolhida = store.meta('destaque_escolhido') === '1';
  const marca = !d || d === '#02505b' || (!escolhida && ['#0f766e', '#2563eb'].includes(d));
  aplicarPaleta(marca ? PALETA_MARCA[escuro ? 'escuro' : 'claro'] : paletaDestaque(d, escuro));
}

/** Mostra a letra na hora, enquanto a pessoa escolhe (null volta ao normal). */
export function experimentarFonte(fonte: string | null) {
  fonteEmTeste = fonte;
  aplicarAparencia();
}
