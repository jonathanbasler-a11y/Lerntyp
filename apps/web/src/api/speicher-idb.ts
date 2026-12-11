import type { QueueEintrag, QueueSpeicher } from './queue';

const DB_NAME = 'lerntyp-warteschlange';
const STORE = 'ereignisse';

function oeffne(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB nicht verfügbar'));
  });
}

function transaktion<T>(db: IDBDatabase, modus: IDBTransactionMode, arbeit: (store: IDBObjectStore) => IDBRequest<T> | null): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, modus);
    const req = arbeit(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB-Fehler'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB abgebrochen'));
  });
}

/** Dauerhafte Warteschlange im Browser (IndexedDB, ohne Bibliothek). Fehler werden von der Queue abgefangen. */
export class IdbSpeicher implements QueueSpeicher {
  private db: Promise<IDBDatabase> | null = null;
  private verbinde(): Promise<IDBDatabase> {
    this.db ??= oeffne();
    return this.db;
  }
  async ladeAlle(): Promise<QueueEintrag[]> {
    const db = await this.verbinde();
    return ((await transaktion(db, 'readonly', (s) => s.getAll())) ?? []) as QueueEintrag[];
  }
  async schreibe(eintrag: QueueEintrag): Promise<void> {
    const db = await this.verbinde();
    await transaktion(db, 'readwrite', (s) => s.put(eintrag));
  }
  async loesche(ids: readonly string[]): Promise<void> {
    const db = await this.verbinde();
    await transaktion(db, 'readwrite', (s) => {
      for (const id of ids) s.delete(id);
      return null;
    });
  }
}
