// Tema, tamanho da letra e cor de destaque, aplicados na página inteira.
import { store } from '../db/store';
import { aplicarPaleta, limparPaleta, PALETA_MARCA, paletaDestaque } from './cores';

const raiz = document.documentElement;
const sistemaEscuro = () => !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;

/** Letra escolhida na janela "Nova planilha", antes de existir planilha para guardar a escolha. */
let fonteEmTeste: string | null = null;

let lembrada = '';

/** Guarda o tema e a letra para a próxima abertura (o index.html aplica antes do primeiro desenho). */
function lembrar(tema: string, fonte: string) {
  const v = JSON.stringify({ tema, fonte });
  if (v === lembrada) return;
  lembrada = v;
  try {
    localStorage.setItem('tena:aparencia', v);
  } catch {
    /* sem onde guardar: abre no tema do aparelho */
  }
}

export function aplicarAparencia() {
  if (!store.isOpen) {
    raiz.dataset.theme = sistemaEscuro() ? 'dark' : 'light';
    raiz.dataset.fonte = fonteEmTeste ?? 'normal';
    limparPaleta();
    return;
  }
  const tema = store.meta('tema');
  if (!store.file.isExample) lembrar(tema, store.meta('fonte'));
  const escuro = tema === 'escuro' || (tema === 'sistema' && sistemaEscuro());
  raiz.dataset.theme = escuro ? 'dark' : 'light';
  raiz.dataset.fonte = store.meta('fonte');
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
