import { Capacitor } from '@capacitor/core';
import { SQLiteConnection, CapacitorSQLite } from '@capacitor-community/sqlite';

const dbName = 'familienkochbuch_sqlcipher_test';
const sqlite = new SQLiteConnection(CapacitorSQLite);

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

  try {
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

    if (!(await sqlite.isSecretStored()).result) {
      const key = new Uint8Array(32);
      crypto.getRandomValues(key);
      const keyString = Array.from(key).map(b => b.toString(16).padStart(2, '0')).join('');
      await sqlite.setEncryptionSecret(keyString);
    }

    const db = await sqlite.createConnection(dbName, true, 'secret', 1, true);
    await db.open();
    await db.execute('CREATE TABLE IF NOT EXISTS test_table (id INTEGER PRIMARY KEY, value TEXT)');
    await db.run('INSERT OR IGNORE INTO test_table (id, value) VALUES (1, ?)', ['Familienkochbuch SQLCipher funktioniert']);
    await db.close(); // Close the individual connection

    const db2 = await sqlite.createConnection(dbName, true, 'secret', 1, true);
    await db2.open();
    const result = await db2.query('SELECT * FROM test_table WHERE id = 1');
    const rows = result.values ?? [];
    const testEntry = rows[0]?.value ?? null;
    await db2.close(); // Close the individual connection

    return {
      androidPlatform: true,
      encryptionOption: true,
      secretStored: true,
      testEntryWritten: !!testEntry,
      databaseEncrypted: (await sqlite.isDatabaseEncrypted(dbName)).result === true,
      testEntryReadable: testEntry === 'Familienkochbuch SQLCipher funktioniert',
    };
  } catch (error) {
    if (error instanceof Error) {
      console.error('SQLCipher test failed:', error.message);
      return {
        androidPlatform: true,
        encryptionOption: true,
        secretStored: false,
        testEntryWritten: false,
        databaseEncrypted: false,
        testEntryReadable: false,
        error: error.message,
      };
    } else {
      throw error;
    }
  }
}
