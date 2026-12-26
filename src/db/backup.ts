// Cópias de segurança, em duas camadas:
// 1. Versões guardadas no próprio navegador (automáticas, em qualquer navegador):
//    a planilha como foi aberta e, a cada 4 horas de uso, como foi salva. As 20 últimas.
// 2. Cópias num arquivo de verdade, numa pasta escolhida (Chrome e Edge): uma por dia,
//    com data no nome, guardando as 30 últimas. Nos outros navegadores, "Baixar cópia".
import { store } from './store';
import { idbGet, idbSet } from './idb';
import { aoAbrir, aoSalvar, baixar, carregar, serializarAtual } from './file';
import { diffDays, safeFileName, todayISO } from '../lib/format';
import { MODO_APARELHO } from './aparelho';

export const suportaPasta = typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

const MAX_VERSOES = 20;
const INTERVALO_VERSAO = 4 * 60 * 60 * 1000;
const INTERVALO_PASTA = 20 * 60 * 60 * 1000;
const MAX_NA_PASTA = 30;

function base(): string {
  return safeFileName(store.file.fileName.replace(/\.(tena|compasso)$/i, '') || store.meta('nome') || 'Minhas finanças');
}

function carimbo(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}h${p(d.getMinutes())}`;
}

// ---------- versões no navegador ----------

export interface Versao {
  quando: number;
  bytes: Uint8Array;
  tamanho: number;
  motivo: string;
}

async function guardar(bytes: Uint8Array, motivo: string, forcar: boolean) {
  if (!store.isOpen || store.file.isExample) return;
  const chave = `versoes:${base()}`;
  const lista = (await idbGet<Versao[]>(chave)) ?? [];
  const ultima = lista[lista.length - 1];
  if (!forcar && ultima && Date.now() - ultima.quando < INTERVALO_VERSAO) return;
  lista.push({ quando: Date.now(), bytes, tamanho: bytes.length, motivo });
  while (lista.length > MAX_VERSOES) lista.shift();
  await idbSet(chave, lista);
}

export async function guardarVersao(motivo: string, forcar = false) {
  if (!store.isOpen || store.file.isExample) return;
  await guardar(await serializarAtual(), motivo, forcar);
}

export async function listarVersoes(): Promise<Versao[]> {
  if (!store.isOpen || store.file.isExample) return [];
  return [...((await idbGet<Versao[]>(`versoes:${base()}`)) ?? [])].reverse();
}

/** Volta a planilha para uma versão guardada (a situação atual vira uma versão antes). */
export async function restaurarVersao(v: Versao): Promise<boolean> {
  await guardarVersao('antes de restaurar', true);
  const { fileName, handle } = store.file;
  const ok = await carregar(v.bytes, fileName, handle);
  if (ok) {
    // No celular, a versão restaurada já fica guardada no aparelho; no computador, a pessoa confere e salva.
    if (MODO_APARELHO) store.markDirty();
    else {
      store.dirty = true;
      store.emit();
    }
  }
  return ok;
}

// ---------- cópias numa pasta ----------

let pastaNaMemoria: FileSystemDirectoryHandle | undefined;

export async function pastaBackup(): Promise<FileSystemDirectoryHandle | undefined> {
  if (!suportaPasta) return undefined;
  if (!pastaNaMemoria) pastaNaMemoria = await idbGet<FileSystemDirectoryHandle>('pasta-backup');
  return pastaNaMemoria;
}

export async function ultimoBackup(): Promise<number | undefined> {
  if (!store.isOpen) return undefined;
  return idbGet<number>(`backup:${base()}`);
}

export type ResultadoBackup = 'ok' | 'sem-pasta' | 'sem-permissao' | 'erro' | 'exemplo';

export async function copiarParaPasta(interativo: boolean): Promise<ResultadoBackup> {
  if (!store.isOpen || store.file.isExample) return 'exemplo';
  const pasta = await pastaBackup();
  if (!pasta) return 'sem-pasta';
  try {
    let perm = pasta.queryPermission ? await pasta.queryPermission({ mode: 'readwrite' }) : 'granted';
    if (perm !== 'granted' && interativo && pasta.requestPermission) perm = await pasta.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') return 'sem-permissao';
    const nome = `${base()} ${carimbo()}.tena`;
    const fh = await pasta.getFileHandle(nome, { create: true });
    const w = await fh.createWritable();
    await w.write((await serializarAtual()) as BufferSource);
    await w.close();
    // Guarda só as cópias mais recentes desta planilha.
    const prefixo = `${base()} `;
    const nomes: string[] = [];
    for await (const [n, h] of (pasta as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (h.kind === 'file' && n.startsWith(prefixo) && /\d{4}-\d{2}-\d{2} \d{2}h\d{2}\.tena$/.test(n)) nomes.push(n);
    }
    nomes.sort();
    for (const n of nomes.slice(0, Math.max(0, nomes.length - MAX_NA_PASTA))) await pasta.removeEntry(n);
    await idbSet(`backup:${base()}`, Date.now());
    store.emit();
    return 'ok';
  } catch {
    return 'erro';
  }
}

export async function escolherPasta(): Promise<ResultadoBackup | 'cancelado'> {
  if (!window.showDirectoryPicker) return 'erro';
  let pasta: FileSystemDirectoryHandle;
  try {
    pasta = await window.showDirectoryPicker({ id: 'tena-backup', mode: 'readwrite' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return 'cancelado';
    return 'erro';
  }
  pastaNaMemoria = pasta;
  await idbSet('pasta-backup', pasta);
  return copiarParaPasta(true);
}

/** Navegadores sem acesso a pastas: baixa uma cópia com a data no nome. */
export async function baixarCopia() {
  if (!store.isOpen || store.file.isExample) return;
  const bytes = await serializarAtual();
  baixar(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), `${base()} ${carimbo()}.tena`);
  await idbSet(`backup:${base()}`, Date.now());
  store.emit();
}

/** Anota que uma cópia da planilha `nome` foi enviada para fora do aparelho (zera o lembrete do Início). */
export async function registrarCopiaFeita(nome: string) {
  const b = safeFileName(nome.replace(/\.(tena|compasso)$/i, '') || store.meta('nome') || 'Minhas finanças');
  await idbSet(`backup:${b}`, Date.now());
  store.emit();
}

/** Dias desde a última cópia (ou desde a criação, se nunca houve). Null quando não faz sentido avisar. */
export async function diasSemCopia(): Promise<number | null> {
  if (!store.isOpen || store.file.isExample) return null;
  if (!Number(store.value('SELECT count(*) FROM lancamentos'))) return null;
  const ult = await ultimoBackup();
  if (ult) return Math.floor((Date.now() - ult) / 86400000);
  const criado = store.meta('criado_em', '').slice(0, 10);
  const dias = criado ? diffDays(criado, todayISO()) : 0;
  return dias >= 3 ? dias : null;
}

// ---------- automático ----------

let iniciado = false;
export function iniciarCopiasAutomaticas() {
  if (iniciado) return;
  iniciado = true;
  aoAbrir((bytes) => void guardar(bytes, 'ao abrir', false));
  aoSalvar(() => {
    void guardarVersao('salvamento');
    if (!suportaPasta) return;
    void ultimoBackup().then((ult) => {
      if (!ult || Date.now() - ult > INTERVALO_PASTA) void copiarParaPasta(false);
    });
  });
}
