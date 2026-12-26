// Navegação entre abas a partir de qualquer tela (ex.: da fatura no mês para o cartão).
export type Tela = 'inicio' | 'assistente' | 'mes' | 'extrato' | 'cartoes' | 'financiamentos' | 'metas' | 'memorias' | 'ano' | 'lancamentos' | 'fixas' | 'config';

/** Abre o tutorial de primeiros passos (opcionalmente num passo). */
export function abrirTutorial(passo?: string) {
  window.dispatchEvent(new CustomEvent('tena:tutorial', { detail: passo ?? 'inicio' }));
}

export function irPara(tela: Tela, extra?: { cartaoId?: number; fatura?: string; relatorio?: number }) {
  try {
    if (extra?.relatorio) sessionStorage.setItem('tena:relatorio', String(extra.relatorio));
    if (extra?.cartaoId) sessionStorage.setItem('tena:cartao', String(extra.cartaoId));
    if (extra?.fatura) sessionStorage.setItem('tena:fatura', extra.fatura);
  } catch {
    /* sem sessionStorage: abre no cartão padrão */
  }
  window.dispatchEvent(new CustomEvent('tena:ir', { detail: tela }));
}

// ---------- voltar ao mesmo lugar ----------
// Quando a planilha é recarregada (ela mudou no outro computador), a pessoa continua
// na mesma aba e no mesmo mês em que estava.
export interface Lugar {
  tela?: Tela;
  ym?: string;
  ano?: number;
}
export const lugarAtual: Lugar = {};
let retomada: Lugar | null = null;

export function prepararRetomada() {
  retomada = { ...lugarAtual };
}

/** O lugar a retomar (lido uma vez ao montar as telas). */
export function lugarARetomar(): Lugar | null {
  return retomada;
}

export function limparRetomada() {
  retomada = null;
}
