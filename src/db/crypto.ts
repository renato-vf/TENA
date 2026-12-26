// Proteção por senha: o arquivo inteiro é criptografado (AES-GCM de 256 bits,
// chave derivada da senha com PBKDF2). Sem a senha, ninguém lê os dados.

const MAGIC = new TextEncoder().encode('CMPSENC1');
const SQLITE = new TextEncoder().encode('SQLite format 3');
const ITERACOES = 310_000;

function startsWith(bytes: Uint8Array, prefix: Uint8Array): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) if (bytes[i] !== prefix[i]) return false;
  return true;
}

export function isEncrypted(bytes: Uint8Array): boolean {
  return startsWith(bytes, MAGIC);
}

export function isSqlite(bytes: Uint8Array): boolean {
  return startsWith(bytes, SQLITE);
}

export function cryptoDisponivel(): boolean {
  return typeof crypto !== 'undefined' && !!crypto.subtle;
}

export async function derivarChave(senha: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: ITERACOES, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function novoSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

export async function criptografar(bytes: Uint8Array, chave: CryptoKey, salt: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, bytes as BufferSource));
  const out = new Uint8Array(MAGIC.length + salt.length + iv.length + cifrado.length);
  out.set(MAGIC, 0);
  out.set(salt, MAGIC.length);
  out.set(iv, MAGIC.length + salt.length);
  out.set(cifrado, MAGIC.length + salt.length + iv.length);
  return out;
}

export async function descriptografar(arquivo: Uint8Array, senha: string): Promise<{ bytes: Uint8Array; chave: CryptoKey; salt: Uint8Array }> {
  const salt = arquivo.slice(MAGIC.length, MAGIC.length + 16);
  const iv = arquivo.slice(MAGIC.length + 16, MAGIC.length + 28);
  const cifrado = arquivo.slice(MAGIC.length + 28);
  const chave = await derivarChave(senha, salt);
  try {
    const bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, chave, cifrado));
    return { bytes, chave, salt };
  } catch {
    throw new Error('Senha incorreta.');
  }
}

/**
 * Abre com uma chave já conhecida (a mesma senha, usada no outro computador).
 * Devolve null se o arquivo foi protegido com outra senha.
 */
export async function descriptografarComChave(arquivo: Uint8Array, chave: CryptoKey, salt: Uint8Array): Promise<Uint8Array | null> {
  const saltArquivo = arquivo.slice(MAGIC.length, MAGIC.length + 16);
  if (saltArquivo.length !== salt.length || saltArquivo.some((b, i) => b !== salt[i])) return null;
  const iv = arquivo.slice(MAGIC.length + 16, MAGIC.length + 28);
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, chave, arquivo.slice(MAGIC.length + 28) as BufferSource));
  } catch {
    return null;
  }
}
