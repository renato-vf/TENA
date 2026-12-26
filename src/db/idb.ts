// Pequeno armazenamento no próprio navegador (IndexedDB), usado só para
// "arquivos recentes" e para recuperar alterações não salvas. Se o navegador
// não permitir, o app segue funcionando sem esses extras.

let dbp: Promise<IDBDatabase> | null = null;

function abrir(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open('tena', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (e) {
        reject(e);
      }
    });
    dbp.catch(() => {
      dbp = null;
    });
  }
  return dbp;
}

export async function idbGet<T>(chave: string): Promise<T | undefined> {
  try {
    const db = await abrir();
    return await new Promise<T | undefined>((resolve, reject) => {
      const req = db.transaction('kv', 'readonly').objectStore('kv').get(chave);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

export async function idbSet(chave: string, valor: unknown): Promise<boolean> {
  try {
    const db = await abrir();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(valor, chave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export async function idbDel(chave: string): Promise<void> {
  try {
    const db = await abrir();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').delete(chave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* sem armazenamento local */
  }
}
