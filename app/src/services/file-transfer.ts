import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';

export interface FileExportResult {
  method: 'web-download' | 'android-filesystem';
  locationLabel: string;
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

export function sanitizeExportFilename(
  rawName: string,
  extension: string,
): string {
  const cleaned = rawName
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  const base = cleaned || 'familienkochbuch';
  const ext = extension.startsWith('.') ? extension : `.${extension}`;
  return base.endsWith(ext) ? base : `${base}${ext}`;
}

export async function exportBinaryFileOffline(
  bytes: Uint8Array,
  filename: string,
  mimeType: string,
): Promise<FileExportResult> {
  if (Capacitor.getPlatform() === 'android') {
    const targetPath = `Familienkochbuch/${filename}`;
    const data = uint8ArrayToBase64(bytes);

    try {
      await Filesystem.writeFile({
        path: targetPath,
        data,
        directory: Directory.Documents,
        recursive: true,
      });

      return {
        method: 'android-filesystem',
        locationLabel: `Dokumente/${targetPath}`,
      };
    } catch {
      await Filesystem.writeFile({
        path: targetPath,
        data,
        directory: Directory.Data,
        recursive: true,
      });

      return {
        method: 'android-filesystem',
        locationLabel: `App-Speicher/${targetPath}`,
      };
    }
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);

  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1500);
  }

  return {
    method: 'web-download',
    locationLabel: filename,
  };
}
