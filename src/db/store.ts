// O "store" guarda o banco aberto (o arquivo .tena carregado na memória)
// e avisa as telas quando algo muda. Toda alteração passa por mutate(), que
// grava um ponto de desfazer e marca o arquivo como alterado.
import { useSyncExternalStore } from 'react';
import initSqlJs from 'sql.js/dist/sql-wasm-inline.js';
import type { Database, SqlJsStatic, SqlValue } from 'sql.js';
import { migrate, META_PADRAO } from './schema';

export type Row = Record<string, any>;

let sqlPromise: Promise<SqlJsStatic> | null = null;
export function loadSQL(): Promise<SqlJsStatic> {
  if (!sqlPromise) sqlPromise = initSqlJs();
  return sqlPromise;
}

const MAX_DESFAZER = 60;
/** Memória que as cópias do desfazer podem ocupar: o iPhone fecha primeiro os apps que ocupam mais. */
const MAX_BYTES_DESFAZER = 24 * 1024 * 1024;

/**
 * O banco vive só na memória e só este app mexe nele: sem estes ajustes, o SQLite confere a cada consulta se outro
 * programa deixou o arquivo pela metade (e é isso que mais custa). Valem só para a conexão; nada muda no arquivo.
 */
function ajustar(db: Database): Database {
  db.exec('PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF; PRAGMA temp_store = MEMORY;');
  return db;
}

export interface FileInfo {
  fileName: string;
  handle: FileSystemFileHandle | null;
  isExample: boolean;
}

class Store {
  SQL: SqlJsStatic | null = null;
  db: Database | null = null;
  version = 0;
  /** Sobe a cada mudança nos dados (gravação, desfazer/refazer, abrir outro arquivo). Cálculos guardados em memória usam isso para saber quando refazer. */
  revisao = 0;
  /** Muda a cada planilha aberta (para as telas recomeçarem do zero). */
  sessao = 0;
  dirty = false;
  /** Sobe a cada mudança que precisa ser gravada (para saber se algo mudou durante uma gravação). */
  mudancas = 0;
  saving = false;
  lastSavedAt: Date | null = null;
  saveError: string | null = null;
  file: FileInfo = { fileName: '', handle: null, isExample: false };
  crypto: { key: CryptoKey; salt: Uint8Array } | null = null;
  private undoStack: Uint8Array[] = [];
  private redoStack: Uint8Array[] = [];
  /** O que já foi lido desde a última mudança (veja all). */
  private lidos = new Map<string, readonly unknown[]>();
  private lidosEm = -1;
  private listeners = new Set<() => void>();
  private changeHooks = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getVersion = () => this.version;

  emit() {
    this.version++;
    this.listeners.forEach((f) => f());
  }

  onChange(fn: () => void) {
    this.changeHooks.add(fn);
    return () => this.changeHooks.delete(fn);
  }

  get isOpen() {
    return this.db !== null;
  }

  // ---------- consultas ----------
  /**
   * As linhas de uma consulta. Ficam guardadas até a próxima mudança nos dados: uma tela repete muitas consultas e se
   * redesenha várias vezes sem nada ter mudado. Por isso ninguém pode alterar o que recebe (o tipo não deixa).
   */
  all<T = Row>(sql: string, params: SqlValue[] = []): readonly Readonly<T>[] {
    if (!this.db) return [];
    if (this.lidosEm !== this.revisao || this.lidos.size > 600) {
      this.lidos.clear();
      this.lidosEm = this.revisao;
    }
    const chave = params.length ? `${sql}\n${JSON.stringify(params)}` : sql;
    let linhas = this.lidos.get(chave) as readonly T[] | undefined;
    if (!linhas) {
      linhas = this.consultar<T>(this.db, sql, params);
      this.lidos.set(chave, linhas);
    }
    return linhas;
  }

  private consultar<T>(db: Database, sql: string, params: SqlValue[]): T[] {
    const stmt = db.prepare(sql);
    try {
      stmt.bind(params);
      const out: T[] = [];
      while (stmt.step()) out.push(stmt.getAsObject() as T);
      return out;
    } finally {
      stmt.free();
    }
  }

  get<T = Row>(sql: string, params: SqlValue[] = []): Readonly<T> | undefined {
    return this.all<T>(sql, params)[0];
  }

  value(sql: string, params: SqlValue[] = []): any {
    const row = this.get(sql, params);
    if (!row) return undefined;
    return Object.values(row)[0];
  }

  run(sql: string, params: SqlValue[] = []) {
    if (!this.db) throw new Error('Nenhuma planilha aberta');
    this.db.run(sql, params);
    this.revisao++;
  }

  insert(sql: string, params: SqlValue[] = []): number {
    this.run(sql, params);
    return Number(this.value('SELECT last_insert_rowid()'));
  }

  meta(chave: string, padrao?: string): string {
    const v = this.value('SELECT valor FROM meta WHERE chave = ?', [chave]);
    if (v === undefined || v === null) return padrao ?? META_PADRAO[chave] ?? '';
    return String(v);
  }

  setMeta(chave: string, valor: string) {
    this.run('INSERT OR REPLACE INTO meta (chave, valor) VALUES (?, ?)', [chave, valor]);
  }

  /** Mostra o aviso de ano encerrado (o App liga isso a uma mensagem na tela). */
  avisarAnoFechado: () => void = () => {};

  // ---------- alterações ----------
  /** Executa uma alteração numa transação, com ponto de desfazer. */
  mutate<T>(fn: () => T, opts: { undoable?: boolean } = {}): T {
    const db = this.db;
    if (!db) throw new Error('Nenhuma planilha aberta');
    const undoable = opts.undoable !== false;
    const snapshot = undoable ? this.copiar() : null;
    db.exec('BEGIN');
    let result: T;
    try {
      result = fn();
      db.exec('COMMIT');
    } catch (e) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* nada */
      }
      this.revisao++;
      // Tentativa de mudar um ano encerrado: avisa e não altera nada.
      if (String(e instanceof Error ? e.message : e).includes('ANO_FECHADO')) {
        this.avisarAnoFechado();
        return undefined as T;
      }
      throw e;
    }
    if (snapshot) {
      this.undoStack.push(snapshot);
      const cabem = Math.max(10, Math.min(MAX_DESFAZER, Math.floor(MAX_BYTES_DESFAZER / snapshot.length)));
      if (this.undoStack.length > cabem) this.undoStack.splice(0, this.undoStack.length - cabem);
      this.redoStack = [];
    }
    this.markDirty();
    return result;
  }

  markDirty() {
    this.dirty = true;
    this.mudancas++;
    this.emit();
    this.changeHooks.forEach((f) => f());
  }

  /** Esquece o histórico de desfazer (usado depois de montar o exemplo). */
  limparHistorico() {
    this.undoStack = [];
    this.redoStack = [];
  }

  /** O que o próximo "desfazer" desfaz: muda a cada alteração que dá para desfazer (e a cada desfazer). */
  get pontoDesfazer(): unknown {
    return this.undoStack[this.undoStack.length - 1] ?? null;
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  get canRedo() {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    if (!this.db || !this.SQL || !this.undoStack.length) return false;
    const atual = this.copiar();
    const anterior = this.undoStack.pop()!;
    this.redoStack.push(atual);
    this.replaceDb(anterior);
    this.markDirty();
    return true;
  }

  redo(): boolean {
    if (!this.db || !this.SQL || !this.redoStack.length) return false;
    const atual = this.copiar();
    const proximo = this.redoStack.pop()!;
    this.undoStack.push(atual);
    this.replaceDb(proximo);
    this.markDirty();
    return true;
  }

  /** Os bytes do banco agora (o que vai para o arquivo .tena). */
  private copiar(): Uint8Array {
    const bytes = this.db!.export();
    ajustar(this.db!); // exportar fecha e abre a conexão
    return bytes;
  }

  private replaceDb(bytes: Uint8Array) {
    const old = this.db;
    this.db = ajustar(new this.SQL!.Database(bytes));
    this.revisao++;
    old?.close();
  }

  // ---------- abrir / fechar ----------
  async openBytes(bytes: Uint8Array | null, file: FileInfo, init?: (db: Database) => void) {
    const SQL = await loadSQL();
    this.SQL = SQL;
    const db = ajustar(bytes ? new SQL.Database(bytes) : new SQL.Database());
    try {
      if (init) init(db);
      else migrate(db);
      const ok = db.exec("SELECT count(*) FROM sqlite_master WHERE name IN ('lancamentos','secoes','contas')");
      if (!ok.length || Number(ok[0].values[0][0]) < 3) throw new Error('Este arquivo não é uma planilha do Trifena.');
    } catch (e) {
      db.close();
      throw e;
    }
    this.db?.close();
    this.db = db;
    this.sessao++;
    this.revisao++;
    this.file = file;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.saveError = null;
    this.lastSavedAt = null;
  }

  exportBytes(): Uint8Array {
    if (!this.db) throw new Error('Nenhuma planilha aberta');
    return this.copiar();
  }

  close() {
    this.db?.close();
    this.db = null;
    this.file = { fileName: '', handle: null, isExample: false };
    this.crypto = null;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.saving = false;
    this.lastSavedAt = null;
    this.saveError = null;
    this.emit();
  }
}

export const store = new Store();

/** Faz a tela redesenhar sempre que a planilha muda. */
export function useStore() {
  useSyncExternalStore(store.subscribe, store.getVersion);
  return store;
}
