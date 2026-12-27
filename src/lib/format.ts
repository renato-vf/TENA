// Formatação de dinheiro e datas (pt-BR). Valores de dinheiro são sempre
// guardados em centavos (inteiros) para que as somas sejam exatas.

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const num = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function fmtBRL(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return '—';
  return brl.format(cents / 100 || 0).replace(/ /g, ' ');
}

export function fmtNum(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return '';
  return num.format(cents / 100 || 0);
}

/** Converte o que a pessoa digitou ("1.234,56", "1234.5", "R$ 80") em centavos. */
export function parseMoney(input: string): number | null {
  let s = (input || '').trim().replace(/R\$/gi, '').replace(/\s/g, '');
  if (!s) return null;
  let negative = false;
  if (s.startsWith('-') || s.startsWith('−')) {
    negative = true;
    s = s.slice(1);
  }
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes('.')) {
    const last = s.split('.').pop() || '';
    if (last.length === 3 && s.split('.').length >= 2) s = s.replace(/\./g, '');
  }
  if (!/^\d*(\.\d*)?$/.test(s) || s === '.') return null;
  const value = Math.round(parseFloat(s) * 100);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

// ---------- datas ----------
// Datas como texto: 'AAAA-MM-DD'; meses como 'AAAA-MM'.

export const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];
export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const pad = (n: number) => String(n).padStart(2, '0');

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function ymOf(iso: string): string {
  return iso.slice(0, 7);
}

export function currentYm(): string {
  return ymOf(todayISO());
}

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

export function monthsBetween(a: string, b: string): number {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb * 12 + mb) - (ya * 12 + ma);
}

export function daysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function firstDay(ym: string): string {
  return `${ym}-01`;
}

export function lastDay(ym: string): string {
  return `${ym}-${pad(daysInMonth(ym))}`;
}

/** Dia do mês ajustado ao tamanho do mês (dia 31 em fevereiro vira 28/29). */
export function dateInMonth(ym: string, day: number): string {
  const d = Math.min(Math.max(1, Math.round(day) || 1), daysInMonth(ym));
  return `${ym}-${pad(d)}`;
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

export function diffDays(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

export function dayOf(iso: string): number {
  return Number(iso.slice(8, 10));
}

export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const nome = MESES[m - 1];
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${y}`;
}

export function monthName(ym: string): string {
  const m = Number(ym.slice(5, 7));
  const nome = MESES[m - 1];
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

export function monthShort(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MESES_CURTOS[m - 1]}/${String(y).slice(2)}`;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function fmtDayMonth(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

export function weekday(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return DIAS_SEMANA[new Date(y, m - 1, d).getDay()];
}

export function nowStamp(): string {
  const d = new Date();
  return `${todayISO()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function fmtTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function plural(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`;
}

/** Nome de arquivo seguro: só letras, números, espaço, ponto, hífen e sublinhado. */
export function safeFileName(name: string): string {
  const cleaned = (name || 'Minhas finanças')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} ._-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Minhas finanças';
}

/** "a", "a e b", "a, b e c". */
export function listaComE(itens: string[]): string {
  if (itens.length <= 1) return itens[0] ?? '';
  return `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}
