// Client-side vault cryptography (Web Crypto API).
// Key: PBKDF2-SHA256 (600 000 iterations) over the shared vault passphrase + random salt.
// Cipher: AES-256-GCM with a fresh 96-bit IV per secret. The server never sees plaintext or the key.
import { VAULT_KDF_ITERATIONS } from '../../../shared/constants.ts';
import type { VaultConfig } from '../../../shared/types.ts';

const enc = new TextEncoder();
const dec = new TextDecoder();
const VERSION = 1;
const CHECK = 'mi-design:vault:check:v1';

export function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
export function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function cryptoAvailable(): boolean {
  return !!globalThis.crypto?.subtle;
}

export async function deriveKey(passphrase: string, saltB64: string, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(saltB64), iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptJSON(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value))));
  const out = new Uint8Array(1 + iv.length + ct.length);
  out[0] = VERSION;
  out.set(iv, 1);
  out.set(ct, 1 + iv.length);
  return toB64(out);
}

export async function decryptJSON<T>(key: CryptoKey, payload: string): Promise<T> {
  const bytes = fromB64(payload);
  if (bytes[0] !== VERSION) throw new Error('Format de chiffrement inconnu');
  const iv = bytes.slice(1, 13);
  const ct = bytes.slice(13);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return JSON.parse(dec.decode(pt)) as T;
}

export async function createVaultConfig(passphrase: string) {
  const salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
  const iterations = VAULT_KDF_ITERATIONS;
  const key = await deriveKey(passphrase, salt, iterations);
  const verifier = await encryptJSON(key, { check: CHECK });
  return { config: { salt, iterations, verifier }, key };
}

export async function openVault(cfg: VaultConfig, passphrase: string): Promise<CryptoKey> {
  if (!cfg.salt || !cfg.iterations || !cfg.verifier) throw new Error("Le coffre-fort n'est pas initialisé");
  const key = await deriveKey(passphrase, cfg.salt, cfg.iterations);
  try {
    const v = await decryptJSON<{ check: string }>(key, cfg.verifier);
    if (v.check !== CHECK) throw new Error();
  } catch {
    throw new Error('Phrase secrète incorrecte');
  }
  return key;
}

// Password generator & strength
const SETS = {
  lower: 'abcdefghijkmnopqrstuvwxyz',
  upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  digits: '23456789',
  symbols: '!#$%&*+-=?@^_',
};

export function generatePassword(length = 20, opts = { upper: true, digits: true, symbols: true }): string {
  const pools = [SETS.lower, opts.upper && SETS.upper, opts.digits && SETS.digits, opts.symbols && SETS.symbols].filter(Boolean) as string[];
  const all = pools.join('');
  const pick = (set: string) => {
    // Rejection sampling to avoid modulo bias.
    const limit = 256 - (256 % set.length);
    const buf = new Uint8Array(1);
    for (;;) {
      crypto.getRandomValues(buf);
      if (buf[0] < limit) return set[buf[0] % set.length];
    }
  };
  const chars = pools.map(pick);
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function passwordStrength(p: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!p) return { score: 0, label: '' };
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/\d/.test(p)) pool += 10;
  if (/[^A-Za-z0-9]/.test(p)) pool += 20;
  const uniq = new Set(p).size;
  const bits = Math.log2(Math.max(pool, 1)) * Math.min(p.length, uniq * 2);
  const score = bits < 35 ? 1 : bits < 55 ? 2 : bits < 75 ? 3 : 4;
  return { score: score as 1 | 2 | 3 | 4, label: ['', 'Faible', 'Moyen', 'Bon', 'Excellent'][score] };
}
