// Abrir, salvar e criar planilhas — como no Excel: cada planilha é um arquivo
// .tena que você guarda onde quiser (computador, pendrive, nuvem).
import { store } from './store';
import { popularNovo, type NovoArquivoOpcoes } from './schema';
import { materializarAoAbrir } from './ops';
import { sincronizarAoAbrir } from './cartoes';
import { criptografar, descriptografar, descriptografarComChave, derivarChave, isEncrypted, isSqlite, novoSalt } from './crypto';
import { idbDel, idbGet, idbSet } from './idb';
import { safeFileName } from '../lib/format';
import { escolher, pedirEnvio, pedirSenha, toast } from '../ui/servicos';
import { prepararRetomada } from '../ui/navegar';
import { finalizarExemplo, popularExemplo } from './exemplo';
import { APARELHO, escreverNoAparelho, guardarAnterior, lerAnterior, lerDoAparelho, MODO_APARELHO, NESTE, nomeDaCopia, semData, type NoAparelho } from './aparelho';

export const EXTENSAO = '.tena';
/** Arquivos da versão anterior (Compasso) continuam abrindo. */
export const EXTENSAO_ANTIGA = '.compasso';
const TIPOS: FilePickerAcceptType[] = [{ description: 'Planilha do Trifena', accept: { 'application/octet-stream': [EXTENSAO, EXTENSAO_ANTIGA] } }];

export const suportaArquivoDireto = typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';

// ---------- recentes ----------
export interface Recente {
  nome: string;
  handle: FileSystemFileHandle;
  quando: number;
}

export async function listarRecentes(): Promise<Recente[]> {
  if (!suportaArquivoDireto) return [];
  const lista = (await idbGet<Recente[]>('recentes')) ?? [];
  return lista.sort((a, b) => b.quando - a.quando);
}

async function lembrarRecente(handle: FileSystemFileHandle) {
  if (!suportaArquivoDireto) return;
  try {
    const lista = (await idbGet<Recente[]>('recentes')) ?? [];
    const filtrada: Recente[] = [];
    for (const r of lista) {
      let mesmo = false;
      try {
        mesmo = await r.handle.isSameEntry(handle);
      } catch {
        mesmo = r.nome === handle.name;
      }
      if (!mesmo) filtrada.push(r);
    }
    filtrada.unshift({ nome: handle.name, handle, quando: Date.now() });
    await idbSet('recentes', filtrada.slice(0, 8));
  } catch {
    /* sem recentes */
  }
}

export async function esquecerRecente(nome: string, quando: number) {
  const lista = (await idbGet<Recente[]>('recentes')) ?? [];
  await idbSet('recentes', lista.filter((r) => !(r.nome === nome && r.quando === quando)));
}

// ---------- recuperação de alterações não salvas ----------
export interface Recuperacao {
  nome: string;
  bytes: Uint8Array;
  quando: number;
  salvo: boolean;
}

let timerRecuperacao: ReturnType<typeof setTimeout> | null = null;
let timerAutosave: ReturnType<typeof setTimeout> | null = null;

store.onChange(() => {
  // No celular, a planilha guardada no aparelho já é a recuperação: grava logo depois de cada mudança.
  if (MODO_APARELHO) {
    agendarAutosave(400);
    return;
  }
  if (timerRecuperacao) clearTimeout(timerRecuperacao);
  timerRecuperacao = setTimeout(() => {
    void guardarRecuperacao(false);
  }, 700);
  if (timerAutosave) clearTimeout(timerAutosave);
  timerAutosave = setTimeout(() => {
    void autosalvar();
  }, 1500);
});

async function guardarRecuperacao(salvo: boolean) {
  if (!store.isOpen || store.file.isExample || MODO_APARELHO) return;
  try {
    const bytes = await serializar();
    await idbSet('recuperacao', { nome: store.file.fileName, bytes, quando: Date.now(), salvo } satisfies Recuperacao);
  } catch {
    /* ignora */
  }
}

export async function lerRecuperacao(): Promise<Recuperacao | undefined> {
  if (MODO_APARELHO) return undefined;
  const r = await idbGet<Recuperacao>('recuperacao');
  return r && !r.salvo ? r : undefined;
}

export async function descartarRecuperacao() {
  await idbDel('recuperacao');
}

export async function recuperar(r: Recuperacao): Promise<boolean> {
  const ok = await carregar(r.bytes, r.nome, null);
  if (ok) {
    store.dirty = true;
    store.emit();
    toast('Alterações recuperadas. Use "Salvar como" para guardar o arquivo.', 'info');
  }
  return ok;
}

// ---------- avisos para as cópias de segurança ----------
const ganchosSalvar = new Set<() => void>();
const ganchosAbrir = new Set<(bytes: Uint8Array) => void>();
/** Chamado depois de cada gravação bem-sucedida no arquivo. */
export function aoSalvar(fn: () => void) {
  ganchosSalvar.add(fn);
}
/** Chamado depois de abrir um arquivo, com os bytes exatamente como estavam nele. */
export function aoAbrir(fn: (bytes: Uint8Array) => void) {
  ganchosAbrir.add(fn);
}

// ---------- gravar ----------
/** O conteúdo atual, como seria gravado no arquivo (criptografado, se houver senha). */
export async function serializarAtual(): Promise<Uint8Array> {
  return serializar();
}

async function serializar(): Promise<Uint8Array> {
  const bytes = store.exportBytes();
  if (store.crypto) return criptografar(bytes, store.crypto.key, store.crypto.salt);
  return bytes;
}

function nomeSugerido(): string {
  const base = store.file.fileName.replace(/\.(tena|compasso)$/i, '') || store.meta('nome') || 'Minhas finanças';
  return `${safeFileName(base)}${EXTENSAO}`;
}

async function permissaoEscrita(handle: FileSystemFileHandle, pedir: boolean): Promise<boolean> {
  if (!handle.queryPermission) return true;
  const atual = await handle.queryPermission({ mode: 'readwrite' });
  if (atual === 'granted') return true;
  if (!pedir || !handle.requestPermission) return false;
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}

async function gravar(handle: FileSystemFileHandle, pedirPermissao: boolean, porCima = false): Promise<boolean> {
  const r = await emFila(() => gravarAgora(handle, pedirPermissao, porCima));
  if (r.mudanca) void resolverMudanca(handle, r.mudanca);
  return r.ok;
}

async function gravarAgora(handle: FileSystemFileHandle, pedirPermissao: boolean, porCima: boolean): Promise<{ ok: boolean; mudanca?: Mudanca }> {
  store.saving = true;
  store.emit();
  try {
    if (!(await permissaoEscrita(handle, pedirPermissao))) {
      store.saveError = 'Clique em Salvar para permitir a gravação no arquivo.';
      return { ok: false };
    }
    // O arquivo mudou em outro lugar (outro computador, pelo Google Drive)? Então não grava por cima.
    if (!porCima) {
      const m = await mudancaNoDisco(handle);
      if (m === 'em-transito') {
        agendarAutosave(4000);
        return { ok: false };
      }
      if (m) {
        store.saveError = MSG_MUDOU;
        return { ok: false, mudanca: m };
      }
    }
    const versao = store.version;
    const bytes = await serializar();
    const w = await handle.createWritable();
    await w.write(bytes as BufferSource);
    await w.close();
    await registrarDisco(handle, bytes);
    adiado = false;
    if (store.version === versao) store.dirty = false;
    store.lastSavedAt = new Date();
    store.saveError = null;
    void guardarRecuperacao(!store.dirty);
    ganchosSalvar.forEach((f) => f());
    return { ok: true };
  } catch (e) {
    store.saveError = e instanceof Error ? e.message : 'Não foi possível salvar.';
    return { ok: false };
  } finally {
    store.saving = false;
    store.emit();
  }
}

function agendarAutosave(ms: number) {
  if (timerAutosave) clearTimeout(timerAutosave);
  timerAutosave = setTimeout(() => void autosalvar(), ms);
}

async function autosalvar() {
  if (MODO_APARELHO) {
    if (store.isOpen && store.dirty && !store.file.isExample) await guardarNoAparelho();
    return;
  }
  if (!store.isOpen || !store.dirty || store.saving || decidindo || adiado) return;
  if (store.file.isExample || !store.file.handle) return;
  if (store.meta('autosave', '1') !== '1') return;
  await gravar(store.file.handle, false);
}

// ---------- celular: a planilha guardada no próprio aparelho ----------

/** Grava a planilha aberta no aparelho. As gravações entram numa fila: nenhuma passa por cima da outra. */
export function guardarNoAparelho(): Promise<boolean> {
  if (timerAutosave) clearTimeout(timerAutosave);
  return emFila(guardarNoAparelhoAgora);
}

async function guardarNoAparelhoAgora(): Promise<boolean> {
  if (!MODO_APARELHO || !store.isOpen || store.file.isExample) return false;
  const antes = store.mudancas;
  try {
    const bytes = await serializar();
    if (!(await escreverNoAparelho({ nome: semData(store.file.fileName), bytes, quando: Date.now() }))) throw new Error();
    if (store.mudancas === antes) store.dirty = false;
    store.lastSavedAt = new Date();
    store.saveError = null;
    ganchosSalvar.forEach((f) => f());
    return true;
  } catch {
    store.saveError = `Não foi possível guardar ${NESTE}.`;
    return false;
  } finally {
    store.emit();
    // Mudou algo enquanto gravava: grava de novo em seguida.
    if (store.dirty && !store.saveError) agendarAutosave(400);
  }
}

/** Abre a planilha guardada no aparelho (pede a senha, se houver). */
export async function abrirDoAparelho(): Promise<boolean> {
  const e = await lerDoAparelho();
  if (!e) return false;
  const ok = await carregar(e.bytes, e.nome, null);
  if (ok) {
    store.lastSavedAt = new Date(e.quando);
    store.emit();
  }
  return ok;
}

/**
 * Antes de trocar a planilha do aparelho por outra (importada ou nova): pergunta, oferece enviar
 * uma cópia antes e guarda a atual como "planilha anterior", que dá para restaurar.
 */
async function podeSubstituir(qual: string): Promise<boolean> {
  if (store.isOpen && !store.file.isExample && store.dirty) await guardarNoAparelho();
  const atual = await lerDoAparelho();
  if (!atual) return true;
  const nome = atual.nome.replace(/\.(tena|compasso)$/i, '');
  const r = await escolher<'trocar' | 'enviar'>({
    titulo: `Substituir a planilha ${NESTE}?`,
    mensagem: `${qual} vai ocupar o lugar de "${nome}", guardada ${NESTE} (última mudança ${quandoFoi(atual.quando)}). Se ainda não enviou uma cópia dela para fora do ${APARELHO}, envie antes.`,
    opcoes: [
      { valor: 'enviar', rotulo: 'Enviar uma cópia antes', descricao: 'Abre o menu de compartilhar com a planilha atual. Depois, é só tentar de novo.' },
      { valor: 'trocar', rotulo: 'Substituir', descricao: `"${nome}" fica guardada como planilha anterior, em Configurações › Senha e arquivo, até a próxima troca.`, perigo: true },
    ],
  });
  if (r === 'enviar') pedirEnvio();
  if (r !== 'trocar') return false;
  await guardarAnterior(atual);
  return true;
}

async function importarNoAparelho(): Promise<boolean> {
  const file = await escolherPorInput(false);
  if (!file) return false;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isEncrypted(bytes) && !isSqlite(bytes)) throw new Error('Este arquivo não é uma planilha do Trifena.');
  if (!(await podeSubstituir(`A planilha importada (${file.name})`))) return false;
  if (!(await carregar(bytes, file.name, null))) return false;
  const ok = await guardarNoAparelho();
  toast(ok ? `Planilha importada e guardada ${NESTE}.` : (store.saveError ?? 'Não foi possível guardar.'), ok ? 'ok' : 'erro');
  return true;
}

/** A planilha anterior (de antes da última troca), se houver. */
export const planilhaAnterior = lerAnterior;

/** Volta para a planilha anterior. A atual passa a ser a anterior, então dá para desfazer a troca. */
export async function restaurarAnterior(): Promise<boolean> {
  const anterior = await lerAnterior();
  if (!anterior) return false;
  if (store.isOpen && !store.file.isExample && store.dirty) await guardarNoAparelho();
  const atual = await lerDoAparelho();
  if (!(await carregar(anterior.bytes, anterior.nome, null))) return false;
  if (atual) await guardarAnterior(atual);
  await guardarNoAparelho();
  return true;
}

/** O que vai na cópia enviada: a planilha aberta (já gravada) ou, sem nada aberto, a guardada no aparelho. */
export async function copiaParaEnviar(): Promise<{ nome: string; bytes: Uint8Array; base: string } | null> {
  if (store.isOpen && !store.file.isExample) {
    if (MODO_APARELHO) await guardarNoAparelho();
    const bytes = await serializar();
    return { nome: nomeDaCopia(store.file.fileName), bytes, base: semData(store.file.fileName) };
  }
  const e: NoAparelho | undefined = MODO_APARELHO ? await lerDoAparelho() : undefined;
  return e ? { nome: nomeDaCopia(e.nome), bytes: e.bytes, base: e.nome } : null;
}

if (MODO_APARELHO && typeof window !== 'undefined') {
  // O sistema pode fechar o app a qualquer momento depois que ele sai da tela: grava o que faltar já.
  const agora = () => {
    if (store.isOpen && store.dirty && !store.file.isExample) void guardarNoAparelho();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') agora();
  });
  window.addEventListener('pagehide', agora);
}

export async function salvar(): Promise<boolean> {
  if (!store.isOpen) return false;
  if (MODO_APARELHO && !store.file.isExample) {
    const ok = await guardarNoAparelho();
    toast(ok ? `Guardado ${NESTE}.` : (store.saveError ?? 'Não foi possível guardar.'), ok ? 'ok' : 'erro');
    return ok;
  }
  if (store.file.isExample || !store.file.handle) return salvarComo();
  adiado = false;
  const ok = await gravar(store.file.handle, true);
  if (ok) toast('Planilha salva.');
  else if (store.saveError && store.saveError !== MSG_MUDOU) toast(store.saveError, 'erro');
  return ok;
}

export async function salvarComo(): Promise<boolean> {
  if (!store.isOpen) return false;
  if (MODO_APARELHO) {
    if (store.file.isExample) toast('O exemplo não é guardado. Crie a sua planilha para começar.', 'info');
    else pedirEnvio();
    return false;
  }
  const nome = nomeSugerido();
  if (window.showSaveFilePicker) {
    let handle: FileSystemFileHandle;
    try {
      handle = await window.showSaveFilePicker({ suggestedName: nome, types: TIPOS, id: 'tena' });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false;
      throw e;
    }
    store.file = { fileName: handle.name, handle, isExample: false };
    disco = null; // arquivo novo: não há o que conferir antes de gravar
    const ok = await gravar(handle, true);
    if (ok) {
      void lembrarRecente(handle);
      toast(`Salvo como ${handle.name}.`);
    }
    return ok;
  }
  // Navegadores sem acesso direto a arquivos: baixa o arquivo (vai para Downloads).
  const bytes = await serializar();
  baixar(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), nome);
  store.file = { fileName: nome, handle: null, isExample: false };
  store.dirty = false;
  store.lastSavedAt = new Date();
  store.emit();
  void guardarRecuperacao(true);
  ganchosSalvar.forEach((f) => f());
  toast(`Arquivo ${nome} baixado. Guarde-o onde quiser.`);
  return true;
}

export function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * No celular: manda o arquivo pelo menu de compartilhar (WhatsApp, Google Drive, Arquivos).
 * Se o sistema recusar abrir o menu (o toque "venceu" enquanto o arquivo era montado), oferece um botão.
 * Devolve null quando o celular não compartilha arquivos.
 */
export async function compartilharArquivo(arquivo: File): Promise<boolean | null> {
  if (!navigator.canShare?.({ files: [arquivo] })) return null;
  try {
    await navigator.share({ files: [arquivo] });
    return true;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotAllowedError') {
      toast(`${arquivo.name} está pronto.`, 'info', { rotulo: 'Enviar', fn: () => void navigator.share({ files: [arquivo] }).catch(() => undefined) }, 10000);
      return true;
    }
    return false;
  }
}

/** Salva um arquivo exportado (Excel, CSV): escolhe a pasta se o navegador permitir. */
export async function salvarExportacao(blob: Blob, nome: string, descricao: string, mime: string, extensao: string): Promise<boolean> {
  if (MODO_APARELHO) {
    const r = await compartilharArquivo(new File([blob], nome, { type: mime }));
    if (r !== null) return r;
  }
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: nome, types: [{ description: descricao, accept: { [mime]: [extensao] } }] });
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
      toast(`${handle.name} salvo.`);
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false;
    }
  }
  baixar(blob, nome);
  toast(`${nome} baixado.`);
  return true;
}

// ---------- abrir ----------
function escolherPorInput(filtrar = true): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    // No iPhone, um filtro com extensão desconhecida deixa os arquivos .tena cinzas (não dá para tocar).
    if (filtrar) input.accept = `${EXTENSAO},${EXTENSAO_ANTIGA},application/octet-stream`;
    input.style.display = 'none';
    input.onchange = () => {
      resolve(input.files?.[0] ?? null);
      input.remove();
    };
    input.oncancel = () => {
      resolve(null);
      input.remove();
    };
    document.body.appendChild(input);
    input.click();
  });
}

export async function abrirArquivo(): Promise<boolean> {
  if (MODO_APARELHO) return importarNoAparelho();
  if (window.showOpenFilePicker) {
    let handle: FileSystemFileHandle;
    try {
      [handle] = await window.showOpenFilePicker({ types: TIPOS, id: 'tena', multiple: false });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false;
      throw e;
    }
    const file = await handle.getFile();
    return carregar(new Uint8Array(await file.arrayBuffer()), file.name, handle, file);
  }
  const file = await escolherPorInput();
  if (!file) return false;
  return carregar(new Uint8Array(await file.arrayBuffer()), file.name, null);
}

export async function abrirRecente(r: Recente): Promise<boolean> {
  const handle = r.handle;
  if (handle.queryPermission && (await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    const p = await handle.requestPermission?.({ mode: 'readwrite' });
    if (p !== 'granted' && (await handle.queryPermission({ mode: 'read' })) !== 'granted') {
      toast('O navegador não deu acesso a esse arquivo. Use "Abrir planilha".', 'erro');
      return false;
    }
  }
  let file: File;
  try {
    file = await handle.getFile();
  } catch {
    toast('Não encontrei esse arquivo. Ele pode ter sido movido ou apagado.', 'erro');
    await esquecerRecente(r.nome, r.quando);
    return false;
  }
  return carregar(new Uint8Array(await file.arrayBuffer()), file.name, handle, file);
}

/** Abre os bytes de um arquivo (pede a senha se ele estiver protegido). */
export async function carregar(bytes: Uint8Array, nome: string, handle: FileSystemFileHandle | null, noDisco?: File): Promise<boolean> {
  let dados = bytes;
  let cripto: { key: CryptoKey; salt: Uint8Array } | null = null;
  if (isEncrypted(bytes)) {
    let erro: string | undefined;
    for (;;) {
      const senha = await pedirSenha({ titulo: `Senha de ${nome}`, mensagem: 'Esta planilha está protegida. Digite a senha para abrir.', erro });
      if (senha === null) return false;
      try {
        const r = await descriptografar(bytes, senha);
        dados = r.bytes;
        cripto = { key: r.chave, salt: r.salt };
        break;
      } catch {
        erro = 'Senha incorreta. Tente de novo.';
      }
    }
  } else if (!isSqlite(bytes)) {
    throw new Error('Este arquivo não é uma planilha do Trifena.');
  }
  await store.openBytes(dados, { fileName: MODO_APARELHO ? semData(nome) : nome, handle, isExample: false });
  store.crypto = cripto;
  disco = handle && noDisco ? { modificado: noDisco.lastModified, tamanho: noDisco.size, resumo: await resumir(bytes) } : null;
  adiado = false;
  materializarAoAbrir();
  sincronizarAoAbrir();
  if (handle) void lembrarRecente(handle);
  store.emit();
  ganchosAbrir.forEach((f) => f(bytes));
  return true;
}

// ---------- novo ----------
/** Cria uma planilha nova. Devolve false se a pessoa desistiu (no celular, ao substituir a guardada). */
export async function criarNovo(o: NovoArquivoOpcoes): Promise<boolean> {
  if (MODO_APARELHO && !(await podeSubstituir('A planilha nova'))) return false;
  disco = null;
  await store.openBytes(null, { fileName: `${safeFileName(o.nome)}${EXTENSAO}`, handle: null, isExample: false }, (db) => popularNovo(db, o));
  store.crypto = null;
  store.dirty = true;
  store.emit();
  if (MODO_APARELHO) await guardarNoAparelho();
  return true;
}

export async function abrirExemplo() {
  disco = null;
  await store.openBytes(null, { fileName: `Exemplo${EXTENSAO}`, handle: null, isExample: true }, (db) => popularExemplo(db));
  store.crypto = null;
  materializarAoAbrir();
  sincronizarAoAbrir();
  finalizarExemplo();
  store.dirty = false;
  store.emit();
}

// ---------- senha ----------
export async function definirSenha(senha: string | null) {
  if (senha) {
    const salt = novoSalt();
    store.crypto = { key: await derivarChave(senha, salt), salt };
  } else {
    store.crypto = null;
  }
  store.markDirty();
}

/** Fecha a planilha. Só é chamado depois de salvar ou de a pessoa escolher descartar. */
export function fechar() {
  if (timerAutosave) clearTimeout(timerAutosave);
  if (timerRecuperacao) clearTimeout(timerRecuperacao);
  void idbDel('recuperacao');
  disco = null;
  adiado = false;
  store.close();
}

// ---------- mudanças feitas em outro lugar ----------
// Com a planilha numa pasta do Google Drive (ou OneDrive, Dropbox), o mesmo arquivo pode ser alterado
// no outro computador enquanto está aberto aqui. Antes de gravar, quando a janela volta a ficar em uso
// e de tempos em tempos, o Trifena confere se o arquivo no disco ainda é o que ele leu ou gravou por último.
// Se mudou e aqui não há nada por gravar, recarrega sozinho; se os dois lados mudaram, pergunta.
const MSG_MUDOU = 'Não salvo: a planilha mudou em outro lugar.';
interface Disco {
  modificado: number;
  tamanho: number;
  resumo: string;
}
interface Mudanca {
  bytes: Uint8Array;
  quando: number;
}
let disco: Disco | null = null;
/** Há uma pergunta aberta sobre a mudança. */
let decidindo = false;
/** A pessoa deixou para decidir depois: não grava sozinho até ela clicar em Salvar. */
let adiado = false;
let filaDisco: Promise<unknown> = Promise.resolve();

function emFila<T>(fn: () => Promise<T>): Promise<T> {
  const p = filaDisco.then(fn, fn);
  filaDisco = p.catch(() => undefined);
  return p;
}

async function resumir(bytes: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  return Array.from(h.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function registrarDisco(handle: FileSystemFileHandle, bytes: Uint8Array) {
  try {
    const f = await handle.getFile();
    disco = { modificado: f.lastModified, tamanho: f.size, resumo: await resumir(bytes) };
  } catch {
    disco = null;
  }
}

/** O arquivo no disco mudou desde a última leitura ou gravação daqui? */
async function mudancaNoDisco(handle: FileSystemFileHandle): Promise<Mudanca | 'em-transito' | null> {
  if (!disco) return null;
  let f: File;
  try {
    f = await handle.getFile();
  } catch {
    return null; // sumiu ou sem acesso: a gravação mostra o erro, se houver
  }
  if (f.lastModified === disco.modificado && f.size === disco.tamanho) return null;
  const bytes = new Uint8Array(await f.arrayBuffer());
  // O Drive pode estar no meio da cópia: espera o arquivo ficar inteiro.
  if (!isEncrypted(bytes) && !isSqlite(bytes)) return 'em-transito';
  if ((await resumir(bytes)) === disco.resumo) {
    disco = { ...disco, modificado: f.lastModified, tamanho: f.size };
    return null;
  }
  return { bytes, quando: f.lastModified };
}

function quandoFoi(ms: number): string {
  const d = new Date(ms);
  const hora = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const hoje = new Date();
  const ontem = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return `hoje às ${hora}`;
  if (d.toDateString() === ontem.toDateString()) return `ontem às ${hora}`;
  return `em ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} às ${hora}`;
}

/** Troca a planilha aberta pela versão do disco, sem sair da tela em que a pessoa está. */
async function recarregarDoDisco(handle: FileSystemFileHandle, m: Mudanca): Promise<boolean> {
  try {
    let dados = m.bytes;
    let cripto = store.crypto;
    if (isEncrypted(m.bytes)) {
      const aberto = cripto ? await descriptografarComChave(m.bytes, cripto.key, cripto.salt) : null;
      if (!aberto) {
        // A senha foi trocada no outro lugar: pede a nova.
        prepararRetomada();
        const ok = await carregar(m.bytes, handle.name, handle, { lastModified: m.quando, size: m.bytes.length } as File);
        if (!ok) adiado = true;
        return ok;
      }
      dados = aberto;
    } else {
      cripto = null;
    }
    prepararRetomada();
    await store.openBytes(dados, { fileName: handle.name, handle, isExample: false });
    store.crypto = cripto;
    disco = { modificado: m.quando, tamanho: m.bytes.length, resumo: await resumir(m.bytes) };
    adiado = false;
    materializarAoAbrir();
    sincronizarAoAbrir();
    store.emit();
    ganchosAbrir.forEach((f) => f(m.bytes));
    return true;
  } catch {
    toast('Não consegui abrir a versão nova agora. O Trifena tenta de novo em instantes.', 'erro');
    return false;
  }
}

/** Guarda a planilha daqui numa cópia (escolhendo onde), sem trocar o arquivo aberto. */
async function guardarCopiaDaqui(): Promise<boolean> {
  const agora = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const base = store.file.fileName.replace(/\.(tena|compasso)$/i, '') || 'Minhas finanças';
  const nome = `${safeFileName(`${base} - cópia daqui ${p(agora.getDate())}-${p(agora.getMonth() + 1)} ${p(agora.getHours())}h${p(agora.getMinutes())}`)}${EXTENSAO}`;
  if (window.showSaveFilePicker) {
    let h: FileSystemFileHandle;
    try {
      h = await window.showSaveFilePicker({ suggestedName: nome, types: TIPOS, id: 'tena' });
    } catch {
      return false;
    }
    const w = await h.createWritable();
    await w.write((await serializar()) as BufferSource);
    await w.close();
    toast(`Cópia guardada: ${h.name}.`);
    return true;
  }
  baixar(new Blob([(await serializar()) as BlobPart], { type: 'application/octet-stream' }), nome);
  return true;
}

async function resolverMudanca(handle: FileSystemFileHandle, m: Mudanca) {
  if (decidindo || store.file.handle !== handle) return;
  decidindo = true;
  try {
    if (!store.dirty) {
      if (await recarregarDoDisco(handle, m)) toast(`A planilha foi alterada em outro lugar (${quandoFoi(m.quando)}) e já está atualizada aqui.`, 'info');
      return;
    }
    const escolha = await escolher<'duas' | 'nova' | 'daqui'>({
      titulo: 'A planilha mudou em outro lugar',
      mensagem: `O arquivo foi alterado ${quandoFoi(m.quando)}, provavelmente no outro computador (pelo Google Drive) ou em outra janela do Trifena. Aqui também há mudanças que ainda não foram gravadas.`,
      opcoes: [
        { valor: 'duas', rotulo: 'Guardar as duas', descricao: 'Grava as mudanças daqui numa cópia e abre a versão nova.' },
        { valor: 'nova', rotulo: 'Ficar com a versão nova', descricao: 'Abre a planilha como ela ficou no outro lugar. As mudanças daqui são descartadas.' },
        { valor: 'daqui', rotulo: 'Ficar com a versão daqui', descricao: 'Grava a planilha daqui por cima. O que foi feito no outro lugar se perde.', perigo: true },
      ],
    });
    if (escolha === 'duas') {
      if (await guardarCopiaDaqui()) await recarregarDoDisco(handle, m);
      else adiado = true;
    } else if (escolha === 'nova') {
      await recarregarDoDisco(handle, m);
    } else if (escolha === 'daqui') {
      adiado = false;
      decidindo = false;
      if (await gravar(handle, true, true)) toast('Planilha salva.');
    } else {
      // Cancelou: nada é gravado sozinho até clicar em Salvar (que pergunta de novo).
      adiado = true;
      store.saveError = MSG_MUDOU;
      store.emit();
    }
  } finally {
    decidindo = false;
  }
}

async function conferirDisco() {
  const handle = store.file.handle;
  if (!store.isOpen || !handle || store.file.isExample || !disco || store.saving || decidindo) return;
  if (adiado && store.dirty) return;
  const m = await emFila(() => mudancaNoDisco(handle));
  if (m && m !== 'em-transito') await resolverMudanca(handle, m);
}

if (typeof window !== 'undefined') {
  window.addEventListener('focus', () => void conferirDisco());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void conferirDisco();
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') void conferirDisco();
  }, 15000);
}

/** Para testes: confere agora se o arquivo mudou em outro lugar. */
export const conferirMudancas = conferirDisco;
