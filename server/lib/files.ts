// Uploaded files live on disk under DATA_DIR/uploads, named by an opaque key.
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../env.ts';
import { newId } from './util.ts';

const KEY_RE = /^[A-Za-z0-9_-]{16}$/;

export async function storeFile(file: File): Promise<string> {
  const key = newId();
  const buf = Buffer.from(await file.arrayBuffer());
  await fs.promises.writeFile(path.join(env.uploadsDir, key), buf, { flag: 'wx' });
  return key;
}

export function filePath(key: string): string {
  if (!KEY_RE.test(key)) throw new Error('Invalid file key');
  return path.join(env.uploadsDir, key);
}

export async function removeFile(key: string) {
  try {
    await fs.promises.rm(filePath(key), { force: true });
  } catch {
    /* already gone */
  }
}

export function sanitizeName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'fichier').slice(0, 200);
}

/** MIME types safe to render inline in the browser. Everything else downloads. */
const INLINE = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'text/plain']);
export function isInlineSafe(mime: string) {
  return INLINE.has(mime);
}

const EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  txt: 'text/plain',
  ai: 'application/postscript',
  psd: 'image/vnd.adobe.photoshop',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export function guessMime(name: string, declared: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const fromExt = EXT_MIME[ext];
  if (declared && declared !== 'application/octet-stream') return declared.slice(0, 120);
  return fromExt ?? 'application/octet-stream';
}
