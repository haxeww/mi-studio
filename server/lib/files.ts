// Uploaded files live in the private Supabase Storage bucket "documents", named by an opaque key.
// They are only ever served through the API, which checks the session and sets safe headers.
import { storage } from './supabase.ts';
import { newId } from './util.ts';

const BUCKET = 'documents';
const KEY_RE = /^[A-Za-z0-9_-]{16}$/;

export async function storeFile(file: File, mime: string): Promise<string> {
  const key = newId();
  await storage.put(BUCKET, key, file, mime);
  return key;
}

/** The stored object as a response body, or null when it is missing. */
export async function readFile(key: string): Promise<ReadableStream | null> {
  if (!KEY_RE.test(key)) throw new Error('Invalid file key');
  const res = await storage.get(BUCKET, key);
  return res?.body ?? null;
}

export async function removeFile(key: string) {
  if (!KEY_RE.test(key)) return;
  try {
    await storage.remove(BUCKET, [key]);
  } catch (err) {
    console.error('[files] remove failed', err);
  }
}

export function sanitizeName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\|?*]+/g, ' ')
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
