import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, {
  type BindParams,
  type Database as SqlJsDatabase,
  type SqlValue,
} from 'sql.js';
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
import type { StoredMediaAsset } from './media-vault';
import type { MediaTransferAdapter } from './media-sync-service';

let sqlJsPromise: ReturnType<typeof initSqlJs> | null = null;

async function getSqlJs() {
  if (!sqlJsPromise) {
    const wasmPath = path.resolve(
      process.cwd(),
      'node_modules/sql.js/dist/sql-wasm.wasm',
    );
    const wasmBinary = fs.readFileSync(wasmPath);
    sqlJsPromise = initSqlJs({
      wasmBinary: wasmBinary.buffer.slice(
        wasmBinary.byteOffset,
        wasmBinary.byteOffset + wasmBinary.byteLength,
      ),
    });
  }
  return sqlJsPromise;
}

function toSqlValue(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (
    typeof value === 'number' ||
    typeof value === 'string' ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  return String(value);
}

function toBindParams(values?: unknown[]): BindParams | undefined {
  if (!values || values.length === 0) return undefined;
  return values.map(toSqlValue);
}

export class TestSqlJsConnection implements ISQLiteDBConnection {
  private readonly sqlDb: SqlJsDatabase;
  private txActive = false;

  constructor(sqlDb: SqlJsDatabase) {
    this.sqlDb = sqlDb;
  }

  public getConnectionDBName(): string {
    return 'test-memory-db';
  }

  public getConnectionReadOnly(): boolean {
    return false;
  }

  async open(): Promise<void> {}

  public exportBytes(): Uint8Array {
    return this.sqlDb.export();
  }

  async close(): Promise<void> {
    this.sqlDb.close();
  }

  async execute(statements: string): Promise<capSQLiteChanges> {
    this.sqlDb.exec(statements);
    return { changes: { changes: this.sqlDb.getRowsModified() } };
  }

  async executeSet(set: capSQLiteSet[]): Promise<capSQLiteChanges> {
    let total = 0;
    for (const item of set) {
      if (!item.statement) continue;
      const res = await this.run(item.statement, item.values);
      total += res.changes?.changes ?? 0;
    }
    return { changes: { changes: total } };
  }

  async executeTransaction(txn: capTask[]): Promise<capSQLiteChanges> {
    let total = 0;
    await this.beginTransaction();
    try {
      for (const task of txn) {
        if (!task.statement) continue;
        const res = await this.run(task.statement, task.values);
        total += res.changes?.changes ?? 0;
      }
      await this.commitTransaction();
      return { changes: { changes: total } };
    } catch (error) {
      await this.rollbackTransaction();
      throw error;
    }
  }

  async run(
    statement: string,
    values?: unknown[],
  ): Promise<capSQLiteChanges> {
    const stmt = this.sqlDb.prepare(statement);
    try {
      const bind = toBindParams(values);
      if (bind) stmt.bind(bind);
      while (stmt.step()) {
        // Aufbereitung für INSERT/UPDATE/DELETE
      }
      return {
        changes: {
          changes: this.sqlDb.getRowsModified(),
        },
      };
    } finally {
      stmt.free();
    }
  }

  async query(statement: string, values?: unknown[]): Promise<DBSQLiteValues> {
    const stmt = this.sqlDb.prepare(statement);
    try {
      const bind = toBindParams(values);
      if (bind) stmt.bind(bind);
      const rows: Record<string, SqlValue>[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      return { values: rows };
    } finally {
      stmt.free();
    }
  }

  async beginTransaction(): Promise<capSQLiteChanges> {
    if (!this.txActive) {
      this.sqlDb.exec('BEGIN IMMEDIATE;');
      this.txActive = true;
    }
    return { changes: { changes: 0 } };
  }

  async commitTransaction(): Promise<capSQLiteChanges> {
    if (this.txActive) {
      this.sqlDb.exec('COMMIT;');
      this.txActive = false;
    }
    return { changes: { changes: 0 } };
  }

  async rollbackTransaction(): Promise<capSQLiteChanges> {
    if (this.txActive) {
      this.sqlDb.exec('ROLLBACK;');
      this.txActive = false;
    }
    return { changes: { changes: 0 } };
  }

  async isTransactionActive(): Promise<capSQLiteResult> {
    return { result: this.txActive };
  }

  async isDBOpen(): Promise<capSQLiteResult> {
    return { result: true };
  }

  async isExists(): Promise<capSQLiteResult> {
    return { result: true };
  }

  async isTable(table: string): Promise<capSQLiteResult> {
    const res = await this.query(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?;",
      [table],
    );
    return { result: (res.values ?? []).length > 0 };
  }

  async loadExtension(): Promise<void> {
    throw new Error('Nicht implementiert');
  }

  async enableLoadExtension(): Promise<void> {
    throw new Error('Nicht implementiert');
  }

  async createSyncTable(): Promise<capSQLiteChanges> {
    return { changes: { changes: 0 } };
  }

  async getSyncDate(): Promise<string> {
    return '';
  }

  async setSyncDate(): Promise<void> {}

  async getTableList(): Promise<DBSQLiteValues> {
    const res = await this.query(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;",
    );
    const names = ((res.values ?? []) as Array<{ name?: string }>)
      .map(r => r.name)
      .filter((n): n is string => typeof n === 'string');
    return { values: names };
  }

  async getVersion(): Promise<capVersionResult> {
    const res = await this.query('PRAGMA user_version;');
    const row = (res.values ?? [])[0] as { user_version?: number } | undefined;
    return { version: Number(row?.user_version ?? 0) };
  }

  async getUrl(): Promise<capSQLiteUrl> {
    return { url: 'sqlite://test-memory-db' };
  }

  async exportToJson(): Promise<capSQLiteJson> {
    throw new Error('Nicht implementiert');
  }

  async deleteExportedRows(): Promise<void> {}

  async delete(): Promise<void> {
    await this.close();
  }
}

export async function createRawSqlJsConnection(): Promise<TestSqlJsConnection> {
  const SQL = await getSqlJs();
  const db = new SQL.Database();
  db.exec('PRAGMA foreign_keys = ON;');
  return new TestSqlJsConnection(db);
}

export async function createSqlJsConnectionFromSnapshot(
  snapshotBytes: Uint8Array,
): Promise<TestSqlJsConnection> {
  const SQL = await getSqlJs();
  const db = new SQL.Database(snapshotBytes);
  db.exec('PRAGMA foreign_keys = ON;');
  return new TestSqlJsConnection(db);
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
}

function isValidTestImageHeader(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mimeType === 'image/webp') {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export class InMemoryDeviceMediaVault implements MediaTransferAdapter {
  private readonly stored = new Map<
    string,
    {
      mimeType: string;
      bytes: Uint8Array<ArrayBuffer>;
      plainSha256: string;
      cipherSha256: string;
      relativePath: string;
    }
  >();

  private readonly staging = new Map<
    string,
    {
      mimeType: string;
      totalBytes: number;
      expectedPlainSha256: string;
      buf: Uint8Array<ArrayBuffer>;
      written: number;
    }
  >();

  private readonly deviceTag: string;

  constructor(deviceTag: string) {
    this.deviceTag = deviceTag;
  }

  public async seedPlainMedia(
    mediaId: string,
    mimeType: string,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<StoredMediaAsset> {
    const plainSha256 = await sha256Hex(bytes);
    const cipherTagBytes = new TextEncoder().encode(`${this.deviceTag}:${plainSha256}`);
    const cipherBuf = new Uint8Array(new ArrayBuffer(cipherTagBytes.byteLength));
    cipherBuf.set(cipherTagBytes);
    const cipherSha256 = await sha256Hex(cipherBuf);
    const relativePath = `recipe_media/${mediaId}.fkm`;
    this.stored.set(mediaId, {
      mimeType,
      bytes,
      plainSha256,
      cipherSha256,
      relativePath,
    });
    return {
      mediaId,
      relativePath,
      mimeType,
      byteSize: bytes.byteLength,
      sha256: cipherSha256,
      plainSha256,
      encryptionVersion: 1,
    };
  }

  public hasLocalFile(mediaId: string): boolean {
    return this.stored.has(mediaId);
  }

  public getStoredBytes(mediaId: string): Uint8Array<ArrayBuffer> | null {
    return this.stored.get(mediaId)?.bytes ?? null;
  }

  async getEncryptedMediaInfo(mediaId: string) {
    const item = this.stored.get(mediaId);
    if (!item) return { exists: false, mediaId };
    return {
      exists: true,
      mediaId,
      mimeType: item.mimeType,
      byteSize: item.bytes.byteLength,
      plainSize: item.bytes.byteLength,
      sha256: item.cipherSha256,
      plainSha256: item.plainSha256,
    };
  }

  async readDecryptedChunk(mediaId: string, offset: number, length: number) {
    const item = this.stored.get(mediaId);
    if (!item) throw new Error('Mediendatei fehlt lokal.');
    const end = Math.min(item.bytes.byteLength, offset + length);
    const slice = item.bytes.slice(offset, end);
    return {
      mediaId,
      offset,
      totalBytes: item.bytes.byteLength,
      mimeType: item.mimeType,
      plainSha256: item.plainSha256,
      chunkB64: bytesToBase64(slice),
      eof: end >= item.bytes.byteLength,
    };
  }

  async beginMediaReceive(options: {
    mediaId: string;
    mimeType: string;
    totalBytes: number;
    expectedPlainSha256: string;
    reset?: boolean;
  }) {
    const existing = this.stored.get(options.mediaId);
    if (
      existing &&
      existing.plainSha256.toLowerCase() === options.expectedPlainSha256.toLowerCase()
    ) {
      return {
        alreadyPresent: true,
        existingBytes: existing.bytes.byteLength,
        mediaId: options.mediaId,
        relativePath: existing.relativePath,
        mimeType: existing.mimeType,
        byteSize: existing.bytes.byteLength,
        sha256: existing.cipherSha256,
        plainSha256: existing.plainSha256,
        encryptionVersion: 1,
      };
    }

    const prev = this.staging.get(options.mediaId);
    if (
      !options.reset &&
      prev &&
      prev.totalBytes === options.totalBytes &&
      prev.expectedPlainSha256 === options.expectedPlainSha256.toLowerCase()
    ) {
      return { alreadyPresent: false, existingBytes: prev.written };
    }

    this.staging.set(options.mediaId, {
      mimeType: options.mimeType,
      totalBytes: options.totalBytes,
      expectedPlainSha256: options.expectedPlainSha256.toLowerCase(),
      buf: new Uint8Array(new ArrayBuffer(options.totalBytes)),
      written: 0,
    });
    return { alreadyPresent: false, existingBytes: 0 };
  }

  async appendMediaChunk(options: {
    mediaId: string;
    offset: number;
    dataB64: string;
  }) {
    const sess = this.staging.get(options.mediaId);
    if (!sess) throw new Error('Keine Empfangssitzung');
    const chunk = base64ToBytes(options.dataB64);
    if (options.offset < 0 || options.offset + chunk.length > sess.totalBytes) {
      throw new Error('Chunk-Offset ungültig');
    }
    sess.buf.set(chunk, options.offset);
    sess.written = Math.max(sess.written, options.offset + chunk.length);
  }

  async finalizeMediaReceive(mediaId: string): Promise<StoredMediaAsset> {
    const sess = this.staging.get(mediaId);
    if (!sess) throw new Error('Keine Empfangssitzung');
    try {
      if (!isValidTestImageHeader(sess.buf, sess.mimeType)) {
        throw new Error('Ungültiges Bildformat erkannt.');
      }
      const actualSha = await sha256Hex(sess.buf);
      if (actualSha.toLowerCase() !== sess.expectedPlainSha256) {
        throw new Error('SHA-256-Prüfsumme der Mediendatei stimmt nicht überein.');
      }
      return await this.seedPlainMedia(mediaId, sess.mimeType, sess.buf);
    } finally {
      this.staging.delete(mediaId);
    }
  }

  abortMediaReceive(mediaId: string) {
    this.staging.delete(mediaId);
  }
}
