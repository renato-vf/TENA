// O Trifena instalado na tela de início do iPhone (ou de outro celular).
// Ali o navegador não deixa gravar num arquivo escolhido, então a planilha fica guardada
// dentro do próprio app, neste aparelho, e é salva sozinha a cada mudança. Para levar ao
// computador ou guardar uma cópia, "Enviar cópia" usa o menu de compartilhar do sistema
// (Google Drive, WhatsApp, Arquivos). Importar faz o caminho de volta.
import { idbGet, idbSet } from './idb';

/**
 * Liga quando a página veio do pacote para instalar (a marca "tena-app" no <head>) e o navegador
 * não grava em arquivos escolhidos. No computador, com Chrome ou Edge, o Trifena segue com arquivos.
 */
export const MODO_APARELHO =
  typeof document !== 'undefined' &&
  !!document.querySelector('meta[name="tena-app"]') &&
  typeof window.showSaveFilePicker !== 'function';

function qualAparelho(): 'iPhone' | 'iPad' | 'celular' {
  if (typeof navigator === 'undefined') return 'celular';
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  return 'celular';
}

/** "iPhone", "iPad" ou "celular", para os textos. */
export const APARELHO = qualAparelho();
/** "neste iPhone", "neste iPad" ou "neste celular". */
export const NESTE = `neste ${APARELHO}`;

/** Aberto como app (pelo ícone da tela de início), e não numa aba do navegador. */
export function abertoComoApp(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

// ---------- por onde o app começa ----------
/** "inicial": a tela inicial, com a última planilha para abrir (padrão). "planilha": entra direto nela. */
export type Abertura = 'inicial' | 'planilha';
const CHAVE_ABERTURA = 'tena:abertura';

/** Fica guardada no aparelho, e não na planilha: é lida antes de qualquer uma abrir. */
export function abertura(): Abertura {
  try {
    return localStorage.getItem(CHAVE_ABERTURA) === 'planilha' ? 'planilha' : 'inicial';
  } catch {
    return 'inicial';
  }
}

export function definirAbertura(v: Abertura) {
  try {
    localStorage.setItem(CHAVE_ABERTURA, v);
  } catch {
    /* sem onde guardar: fica o padrão */
  }
}

export interface NoAparelho {
  /** Nome da planilha, sem data (ex.: "Minhas finanças.tena"). */
  nome: string;
  /** Exatamente como iria para um arquivo .tena (criptografado, se houver senha). */
  bytes: Uint8Array;
  /** Quando foi guardada pela última vez. */
  quando: number;
}

const CHAVE = 'aparelho';
const CHAVE_ANTERIOR = 'aparelho:anterior';

export const lerDoAparelho = () => idbGet<NoAparelho>(CHAVE);
export const escreverNoAparelho = (v: NoAparelho) => idbSet(CHAVE, v);
/** A planilha que estava aqui antes da última troca (importar ou criar outra). */
export const lerAnterior = () => idbGet<NoAparelho>(CHAVE_ANTERIOR);
export const guardarAnterior = (v: NoAparelho) => idbSet(CHAVE_ANTERIOR, v);

const DATA_NO_FIM = /\s+\d{4}-\d{2}-\d{2}(?:\s+\d{2}h\d{2})?$/;

/** Tira a data que as cópias levam no nome: "Minhas finanças 2026-12-26.tena" vira "Minhas finanças.tena". */
export function semData(nome: string): string {
  const ext = /\.(tena|compasso)$/i.exec(nome)?.[0] ?? '';
  const base = nome.slice(0, nome.length - ext.length).replace(DATA_NO_FIM, '').trim();
  return `${base || 'Minhas finanças'}${ext ? '.tena' : ''}`;
}

/** Nome da cópia enviada: o nome da planilha com a data de hoje, para saber qual é a mais nova. */
export function nomeDaCopia(nome: string, d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const base = semData(nome).replace(/\.(tena|compasso)$/i, '');
  return `${base} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.tena`;
}

/** Pede ao sistema para não apagar os dados do app quando faltar espaço. */
export function pedirArmazenamentoDuradouro() {
  try {
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    /* navegador sem esse pedido */
  }
}
