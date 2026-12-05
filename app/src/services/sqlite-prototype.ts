import { Capacitor } from '@capacitor/core';
import { SQLiteConnection, CapacitorSQLite } from '@capacitor-community/sqlite';

const dbName = 'familienkochbuch_sqlcipher_test';
const sqlite = new SQLiteConnection(CapacitorSQLite);

async function closeExistingConnection(
  database: string,
  readonly: boolean
): Promise<void> {
  const connectionExists = await sqlite.isConnection(database, readonly);
  if (connectionExists.result) {
    await sqlite.closeConnection(database, readonly);
  }
}

export async function runSqlCipherTest(): Promise<{
  androidPlatform: boolean;
  encryptionOption: boolean;
  secretStored: boolean;
  testEntryWritten: boolean;
  databaseEncrypted: boolean;
  testEntryReadable: boolean;
  error?: string;
}> {
  if (Capacitor.getPlatform() !== 'android') {
    return {
      androidPlatform: false,
      encryptionOption: false,
      secretStored: false,
      testEntryWritten: false,
      databaseEncrypted: false,
      testEntryReadable: false,
      error: 'Dieser Test ist nur auf Android verfügbar.',
    };
  }

  let secretStored = false;
  let testEntryWritten = false;
  let databaseEncrypted = false;
  let testEntryReadable = false;

  try {
    await closeExistingConnection(dbName, false);

    const encryptionConfigured =
      (await sqlite.isInConfigEncryption()).result === true;

    if (!encryptionConfigured) {
      return {
        androidPlatform: true,
        encryptionOption: false,
        secretStored: false,
        testEntryWritten: false,
        databaseEncrypted: false,
        testEntryReadable: false,
        error: 'Verschlüsselungsoption ist nicht aktiviert.',
      };
    }

    let keyIsStored = (await sqlite.isSecretStored()).result === true;

    if (!keyIsStored) {
      const key = new Uint8Array(32);
      crypto.getRandomValues(key);
      const keyString = Array.from(key)
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');

      await sqlite.setEncryptionSecret(keyString);
      keyIsStored = (await sqlite.isSecretStored()).result === true;
    }

    secretStored = keyIsStored;

    if (!secretStored) {
      throw new Error('Der Verschlüsselungsschlüssel konnte nicht gespeichert werden.');
    }

    const db = await sqlite.createConnection(dbName, true, 'secret', 1, false);
    await db.open();
    await db.execute('CREATE TABLE IF NOT EXISTS test_table (id INTEGER PRIMARY KEY, value TEXT)');
    await db.run('INSERT OR IGNORE INTO test_table (id, value) VALUES (1, ?)', ['Familienkochbuch SQLCipher funktioniert']);
    testEntryWritten = true;

    await db.close();
    await closeExistingConnection(dbName, false);

    const db2 = await sqlite.createConnection(dbName, true, 'secret', 1, false);
    await db2.open();
    const result = await db2.query('SELECT * FROM test_table WHERE id = 1');
    const rows = result.values ?? [];
    testEntryReadable = rows[0]?.value === 'Familienkochbuch SQLCipher funktioniert';
    await db2.close();
    await closeExistingConnection(dbName, false);

    databaseEncrypted = (await sqlite.isDatabaseEncrypted(dbName)).result === true;

    return {
      androidPlatform: true,
      encryptionOption: true,
      secretStored,
      testEntryWritten,
      databaseEncrypted,
      testEntryReadable,
    };
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : String(error);

    console.error('SQLCipher test failed:', errorMessage);

    return {
      androidPlatform: true,
      encryptionOption: true,
      secretStored,
      testEntryWritten,
      databaseEncrypted,
      testEntryReadable,
      error: errorMessage,
    };
  }
}

export async function readSqlCipherTestAfterRestart(): Promise<{
  androidPlatform: boolean;
  encryptionOption: boolean;
  secretStored: boolean;
  databaseExists: boolean;
  databaseEncrypted: boolean;
  testEntryReadable: boolean;
  error?: string;
}> {
  if (Capacitor.getPlatform() !== 'android') {
    return {
      androidPlatform: false,
      encryptionOption: false,
      secretStored: false,
      databaseExists: false,
      databaseEncrypted: false,
      testEntryReadable: false,
      error: 'Dieser Test ist nur auf Android verfügbar.',
    };
  }

  let secretStored = false;
  let databaseExists = false;
  let databaseEncrypted = false;
  let testEntryReadable = false;

  try {
    secretStored = (await sqlite.isSecretStored()).result === true;

    if (!secretStored) {
      return {
        androidPlatform: true,
        encryptionOption: true,
        secretStored: false,
        databaseExists: false,
        databaseEncrypted: false,
        testEntryReadable: false,
        error: 'Der Schlüssel wurde nicht gespeichert.',
      };
    }

    const db = await sqlite.createConnection(dbName, true, 'secret', 1, true);
    await db.open();
    databaseExists = true;
    databaseEncrypted = (await sqlite.isDatabaseEncrypted(dbName)).result === true;

    const result = await db.query('SELECT * FROM test_table WHERE id = 1');
    const rows = result.values ?? [];
    testEntryReadable = rows[0]?.value === 'Familienkochbuch SQLCipher funktioniert';

    await db.close();
    await closeExistingConnection(dbName, true);

    return {
      androidPlatform: true,
      encryptionOption: true,
      secretStored,
      databaseExists,
      databaseEncrypted,
      testEntryReadable,
    };
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : String(error);

    console.error('SQLCipher read-only test failed:', errorMessage);

    return {
      androidPlatform: true,
      encryptionOption: true,
      secretStored,
      databaseExists: false,
      databaseEncrypted: false,
      testEntryReadable: false,
      error: errorMessage,
    };
  }
}
