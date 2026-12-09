import initSqlJs, {
  type BindParams,
  type Database as SqlJsDatabase,
  type SqlValue,
} from 'sql.js';
import sqlWasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import type {
  capSQLiteChanges,
  capSQLiteJson,
  capSQLiteResult,
  capSQLiteSet,
  capSQLiteUrl,
  capTask,
  capVersionResult,
  DBSQLiteValues,
  ISQLiteDBConnection,
} from '@capacitor-community/sqlite';

const IDB_NAME = 'familienkochbuch_web_storage';
const IDB_VERSION = 1;
const IDB_SQLITE_STORE = 'sqlite_databases';
const IDB_MEDIA_STORE = 'media_assets';
const LOCAL_STORAGE_PREFIX = 'familienkochbuch.web-sqlite.';

function toSqlValue(value: unknown): SqlValue {
  if (value === undefined || value === null) {
    return null;
  }

  if (
    typeof value === 'number' ||
    typeof value === 'string' ||
    value instanceof Uint8Array
  ) {
    return value;
  }

  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }

  return String(value);
}

function toBindParams(values?: unknown[]): BindParams | undefined {
  if (!values || values.length === 0) {
    return undefined;
  }

  return values.map(toSqlValue);
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

export function openWebStorageIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB ist im Browser nicht verfügbar.'));
      return;
    }

    const request = indexedDB.open(IDB_NAME, IDB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_SQLITE_STORE)) {
        db.createObjectStore(IDB_SQLITE_STORE);
      }
      if (!db.objectStoreNames.contains(IDB_MEDIA_STORE)) {
        db.createObjectStore(IDB_MEDIA_STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB konnte nicht geöffnet werden.'));
  });
}

async function loadPersistedBytes(dbName: string): Promise<Uint8Array | null> {
  try {
    const idb = await openWebStorageIdb();
    try {
      const result = await new Promise<Uint8Array | null>((resolve, reject) => {
        const tx = idb.transaction(IDB_SQLITE_STORE, 'readonly');
        const store = tx.objectStore(IDB_SQLITE_STORE);
        const req = store.get(dbName);
        req.onsuccess = () => {
          const val = req.result;
          if (val instanceof Uint8Array) {
            resolve(val);
          } else if (val instanceof ArrayBuffer) {
            resolve(new Uint8Array(val));
          } else {
            resolve(null);
          }
        };
        req.onerror = () => reject(req.error);
      });
      if (result) {
        return result;
      }
    } finally {
      idb.close();
    }
  } catch {
    // Rückfall auf localStorage.
  }

  try {
    const encoded = window.localStorage.getItem(
      `${LOCAL_STORAGE_PREFIX}${dbName}`,
    );
    return encoded ? base64ToUint8Array(encoded) : null;
  } catch {
    return null;
  }
}

async function savePersistedBytes(
  dbName: string,
  bytes: Uint8Array,
): Promise<void> {
  try {
    const idb = await openWebStorageIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = idb.transaction(IDB_SQLITE_STORE, 'readwrite');
        const store = tx.objectStore(IDB_SQLITE_STORE);
        store.put(bytes, dbName);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } finally {
      idb.close();
    }
  } catch {
    // Rückfall auf localStorage.
  }

  try {
    window.localStorage.setItem(
      `${LOCAL_STORAGE_PREFIX}${dbName}`,
      uint8ArrayToBase64(bytes),
    );
  } catch {
    // Bei vollem Speicher bleibt die In-Memory-Datenbank aktiv.
  }
}

export class WebSQLiteConnection implements ISQLiteDBConnection {
  private readonly dbName: string;
  private readonly readOnly: boolean;
  private db: SqlJsDatabase | null = null;
  private openFlag = false;
  private transactionActive = false;
  private persistChain: Promise<void> = Promise.resolve();

  constructor(dbName: string, readOnly = false) {
    this.dbName = dbName;
    this.readOnly = readOnly;
  }

  private requireDb(): SqlJsDatabase {
    if (!this.db || !this.openFlag) {
      throw new Error('Die Web-SQLite-Datenbank ist nicht geöffnet.');
    }
    return this.db;
  }

  private persistNow(): Promise<void> {
    if (!this.db || this.readOnly) {
      return Promise.resolve();
    }

    const exported = this.db.export();
    this.persistChain = this.persistChain.then(() =>
      savePersistedBytes(this.dbName, exported),
    );
    return this.persistChain;
  }

  public getConnectionDBName(): string {
    return this.dbName;
  }

  public getConnectionReadOnly(): boolean {
    return this.readOnly;
  }

  public async open(): Promise<void> {
    if (this.openFlag && this.db) {
      return;
    }

    const SQL = await initSqlJs({
      locateFile: () => sqlWasmUrl,
    });

    const persistedBytes = await loadPersistedBytes(this.dbName);
    this.db = persistedBytes
      ? new SQL.Database(persistedBytes)
      : new SQL.Database();
    this.openFlag = true;
    this.transactionActive = false;
  }

  public async close(): Promise<void> {
    if (this.db) {
      await this.persistNow();
      this.db.close();
      this.db = null;
    }
    this.openFlag = false;
    this.transactionActive = false;
  }

  public async beginTransaction(): Promise<capSQLiteChanges> {
    const db = this.requireDb();
    if (this.transactionActive) {
      throw new Error('Es ist bereits eine Transaktion aktiv.');
    }
    db.run('BEGIN TRANSACTION;');
    this.transactionActive = true;
    return { changes: { changes: 0 } };
  }

  public async commitTransaction(): Promise<capSQLiteChanges> {
    const db = this.requireDb();
    if (!this.transactionActive) {
      return { changes: { changes: 0 } };
    }
    db.run('COMMIT;');
    this.transactionActive = false;
    await this.persistNow();
    return { changes: { changes: 0 } };
  }

  public async rollbackTransaction(): Promise<capSQLiteChanges> {
    const db = this.requireDb();
    if (this.transactionActive) {
      db.run('ROLLBACK;');
      this.transactionActive = false;
    }
    return { changes: { changes: 0 } };
  }

  public async isTransactionActive(): Promise<capSQLiteResult> {
    return { result: this.transactionActive };
  }

  public async getUrl(): Promise<capSQLiteUrl> {
    return { url: `indexeddb://${IDB_NAME}/${this.dbName}` };
  }

  public async getVersion(): Promise<capVersionResult> {
    const result = await this.query('PRAGMA user_version;');
    const row = (result.values ?? [])[0] as
      { user_version?: number } | undefined;
    return { version: Number(row?.user_version ?? 0) };
  }

  public async loadExtension(): Promise<void> {
    throw new Error('SQLite-Erweiterungen werden im Web nicht unterstützt.');
  }

  public async enableLoadExtension(): Promise<void> {
    throw new Error('SQLite-Erweiterungen werden im Web nicht unterstützt.');
  }

  public async execute(statements: string): Promise<capSQLiteChanges> {
    const db = this.requireDb();
    db.exec(statements);
    const changes = db.getRowsModified();
    if (!this.transactionActive) {
      await this.persistNow();
    }
    return { changes: { changes } };
  }

  public async query(
    statement: string,
    values?: unknown[],
  ): Promise<DBSQLiteValues> {
    const db = this.requireDb();
    const stmt = db.prepare(statement);
    const rows: Record<string, unknown>[] = [];

    try {
      const params = toBindParams(values);
      if (params) {
        stmt.bind(params);
      }

      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
    } finally {
      stmt.free();
    }

    return { values: rows };
  }

  public async run(
    statement: string,
    values?: unknown[],
  ): Promise<capSQLiteChanges> {
    const db = this.requireDb();
    const params = toBindParams(values);
    db.run(statement, params);
    const changes = db.getRowsModified();
    if (!this.transactionActive) {
      await this.persistNow();
    }
    return { changes: { changes } };
  }

  public async executeSet(set: capSQLiteSet[]): Promise<capSQLiteChanges> {
    let totalChanges = 0;
    for (const item of set) {
      if (!item.statement) continue;
      const res = await this.run(item.statement, item.values);
      totalChanges += res.changes?.changes ?? 0;
    }
    return { changes: { changes: totalChanges } };
  }

  public async isExists(): Promise<capSQLiteResult> {
    const bytes = await loadPersistedBytes(this.dbName);
    return { result: bytes !== null };
  }

  public async isDBOpen(): Promise<capSQLiteResult> {
    return { result: this.openFlag && this.db !== null };
  }

  public async isTable(table: string): Promise<capSQLiteResult> {
    const res = await this.query(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?;",
      [table],
    );
    return { result: (res.values ?? []).length > 0 };
  }

  public async getTableList(): Promise<DBSQLiteValues> {
    const res = await this.query(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;",
    );
    const names = ((res.values ?? []) as { name?: string }[])
      .map(row => row.name)
      .filter((name): name is string => typeof name === 'string');
    return { values: names };
  }

  public async delete(): Promise<void> {
    await this.close();
  }

  public async createSyncTable(): Promise<capSQLiteChanges> {
    return { changes: { changes: 0 } };
  }

  public async setSyncDate(): Promise<void> {
    // Keine Synchronisation im Offline-Web-Modus.
  }

  public async getSyncDate(): Promise<string> {
    return '';
  }

  public async exportToJson(): Promise<capSQLiteJson> {
    throw new Error('exportToJson wird nicht verwendet.');
  }

  public async deleteExportedRows(): Promise<void> {
    // Nicht verwendet.
  }

  public async executeTransaction(txn: capTask[]): Promise<capSQLiteChanges> {
    let totalChanges = 0;
    await this.beginTransaction();
    try {
      for (const task of txn) {
        if (!task.statement) continue;
        const res = await this.run(task.statement, task.values);
        totalChanges += res.changes?.changes ?? 0;
      }
      await this.commitTransaction();
      return { changes: { changes: totalChanges } };
    } catch (error) {
      await this.rollbackTransaction();
      throw error;
    }
  }
}
