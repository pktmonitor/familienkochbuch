import { gunzipSync, gzipSync, unzipSync, zipSync } from 'fflate';
import type { ConverterInputFile, QualityIssue } from './types';
import {
  MAX_ARCHIVE_BYTES,
  MAX_ARCHIVE_ENTRY_COUNT,
  MAX_SINGLE_ENTRY_BYTES,
  MAX_UNCOMPRESSED_TOTAL_BYTES,
  MAX_ZIP_DEPTH,
  normalizeArchivePath,
} from './utils';

export interface SafeUnzipResult {
  files: ConverterInputFile[];
  issues: QualityIssue[];
}

export function safeUnzip(
  zipBytes: Uint8Array,
  options: { depth?: number; archiveLabel?: string } = {},
): SafeUnzipResult {
  const depth = options.depth ?? 0;
  const label = options.archiveLabel ?? 'archive.zip';
  const issues: QualityIssue[] = [];

  if (depth > MAX_ZIP_DEPTH) {
    throw new Error(
      `Maximale ZIP-Verschachtelungstiefe (${MAX_ZIP_DEPTH}) überschritten in "${label}".`,
    );
  }
  if (zipBytes.byteLength > MAX_ARCHIVE_BYTES) {
    throw new Error(
      `Das ZIP-Archiv "${label}" überschreitet das Größenlimit von ${Math.round(MAX_ARCHIVE_BYTES / (1024 * 1024))} MB.`,
    );
  }

  let entryCount = 0;
  let totalUncompressed = 0;

  const unzipped = unzipSync(zipBytes, {
    filter(file) {
      // Verzeichnis-Einträge überspringen
      if (file.name.endsWith('/')) return false;
      entryCount += 1;
      if (entryCount > MAX_ARCHIVE_ENTRY_COUNT) {
        throw new Error(
          `Das ZIP-Archiv "${label}" enthält mehr als ${MAX_ARCHIVE_ENTRY_COUNT} Dateien.`,
        );
      }
      if (file.originalSize > MAX_SINGLE_ENTRY_BYTES) {
        throw new Error(
          `Datei "${file.name}" im Archiv überschreitet das Einzeldateilimit.`,
        );
      }
      totalUncompressed += file.originalSize;
      if (totalUncompressed > MAX_UNCOMPRESSED_TOTAL_BYTES) {
        throw new Error(
          `Das entpackte ZIP-Archiv "${label}" überschreitet das Sicherheitslimit.`,
        );
      }
      return true;
    },
  });

  const files: ConverterInputFile[] = [];
  let verifiedTotal = 0;

  for (const [rawName, entryBytes] of Object.entries(unzipped)) {
    const safePath = normalizeArchivePath(rawName);
    if (!safePath) {
      issues.push({
        code: 'archive-limit',
        severity: 'warning',
        status: 'unsupported',
        fieldPath: `archive:${rawName}`,
        message: `Unsicherer Archivpfad übersprungen: "${rawName}".`,
      });
      continue;
    }

    if (entryBytes.byteLength > MAX_SINGLE_ENTRY_BYTES) {
      issues.push({
        code: 'archive-limit',
        severity: 'warning',
        status: 'unsupported',
        fieldPath: `archive:${safePath}`,
        message: `Datei überschreitet Einzeldateilimit und wurde übersprungen: "${safePath}".`,
      });
      continue;
    }

    verifiedTotal += entryBytes.byteLength;
    if (verifiedTotal > MAX_UNCOMPRESSED_TOTAL_BYTES) {
      throw new Error(
        `Das entpackte ZIP-Archiv "${label}" überschreitet das Sicherheitslimit.`,
      );
    }

    const baseName = safePath.split('/').pop() ?? safePath;
    files.push({
      path: safePath,
      name: baseName,
      bytes: entryBytes,
    });
  }

  return { files, issues };
}

export function safeZip(entries: Record<string, Uint8Array>): Uint8Array {
  const safeEntries: Record<string, Uint8Array> = {};
  for (const [rawPath, data] of Object.entries(entries)) {
    const safePath = normalizeArchivePath(rawPath);
    if (!safePath) {
      throw new Error(`Ungültiger Zielpfad beim Erstellen des ZIP-Archivs: "${rawPath}".`);
    }
    safeEntries[safePath] = data;
  }
  return zipSync(safeEntries, { level: 6 });
}

export function safeGunzip(bytes: Uint8Array, label = 'entry.gz'): Uint8Array {
  if (bytes.byteLength > MAX_SINGLE_ENTRY_BYTES) {
    throw new Error(`Gzip-Eintrag "${label}" überschreitet das Größenlimit.`);
  }
  const out = gunzipSync(bytes);
  if (out.byteLength > MAX_SINGLE_ENTRY_BYTES) {
    throw new Error(`Entpackter Gzip-Eintrag "${label}" überschreitet das Sicherheitslimit.`);
  }
  return out;
}

export function safeGzip(bytes: Uint8Array): Uint8Array {
  return gzipSync(bytes, { level: 6 });
}
