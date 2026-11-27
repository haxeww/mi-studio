import fs from 'node:fs';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { env } from './env.ts';
import { migrations } from './migrations.ts';
import { newId, nowISO } from './lib/util.ts';

fs.mkdirSync(env.dataDir, { recursive: true });
fs.mkdirSync(env.uploadsDir, { recursive: true });
fs.mkdirSync(env.backupsDir, { recursive: true });

export const db = new DatabaseSync(env.dbFile);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

export type Param = SQLInputValue | boolean | undefined;
export type Row = Record<string, unknown>;

const cache = new Map<string, StatementSync>();
function stmt(sql: string): StatementSync {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}
function norm(params: Param[]): SQLInputValue[] {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}

export function all<T = Row>(sql: string, ...params: Param[]): T[] {
  return stmt(sql).all(...norm(params)) as T[];
}
export function get<T = Row>(sql: string, ...params: Param[]): T | undefined {
  return stmt(sql).get(...norm(params)) as T | undefined;
}
export function run(sql: string, ...params: Param[]) {
  return stmt(sql).run(...norm(params));
}

let depth = 0;
/** Runs fn inside a write transaction (re-entrant). */
export function tx<T>(fn: () => T): T {
  if (depth > 0) return fn();
  depth++;
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    depth--;
  }
}

// Table and column names below always come from code (validated schema keys), never from users.
export function insert(table: string, data: Record<string, Param>) {
  const keys = Object.keys(data);
  return run(
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    ...keys.map((k) => data[k]),
  );
}
export function update(table: string, id: string, data: Record<string, Param>, idCol = 'id') {
  const keys = Object.keys(data).filter((k) => data[k] !== undefined);
  if (!keys.length) return;
  run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE ${idCol} = ?`, ...keys.map((k) => data[k]), id);
}

// Migrations
function migrate() {
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = user_version; i < migrations.length; i++) {
    tx(() => {
      db.exec(migrations[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
    console.log(`[db] applied migration ${i + 1}`);
  }
}

// Defaults (first boot)
const DEFAULT_PROJECT_CATEGORIES: [string, string, number | null, boolean][] = [
  ['Logo', '#6a4cff', 9000, false],
  ['Carte de visite', '#2a78d6', 8000, false],
  ['Carte de fidélité', '#0e8fa3', 8000, false],
  ['Flyer & affiche', '#e0602c', 10000, false],
  ['Filtre Snapchat', '#b7791f', 5000, false],
  ['Carte & menu', '#c2410c', 12000, false],
  ['Menu QR code', '#0f9468', 15000, true],
  ['Site vitrine', '#5b3df0', 60000, true],
  ['Site sur mesure', '#1c5cab', 129900, true],
  ['Invitation de mariage en ligne', '#d55181', 19900, true],
  ['Suivi mensuel', '#7a6f9b', 2900, true],
];
const DEFAULT_NOTE_CATEGORIES: [string, string][] = [
  ['Idées', '#6a4cff'],
  ['Clients', '#0f9468'],
  ['Administratif', '#7a6f9b'],
  ['Prospection', '#e0602c'],
];
const DEFAULT_VAULT_CATEGORIES: [string, string][] = [
  ['Hébergement', '#2a78d6'],
  ['Domaines & registrars', '#0f9468'],
  ['CMS & back-offices', '#6a4cff'],
  ['Sites clients', '#e0602c'],
  ['Outils & services', '#b7791f'],
  ['Messagerie', '#d55181'],
];

export const DEFAULT_SETTINGS = {
  studio: {
    name: 'MI Design',
    legal_name: null,
    address: null,
    postal_code: null,
    city: null,
    country: 'France',
    email: 'designbymi13@gmail.com',
    phone: null,
    website: 'https://midesign.mohamedb-13100.workers.dev',
    siret: null,
    vat_number: null,
    iban: null,
    bic: null,
  },
  invoicing: {
    prefix: 'MI',
    default_vat_rate: 0,
    vat_exempt_mention: 'TVA non applicable, art. 293 B du CGI',
    payment_terms_days: 30,
    late_penalty:
      "En cas de retard de paiement, des pénalités égales à trois fois le taux d'intérêt légal seront exigibles, ainsi qu'une indemnité forfaitaire de 40 € pour frais de recouvrement. Pas d'escompte pour paiement anticipé.",
    footer: 'Merci pour votre confiance.',
  },
};

function seedDefaults() {
  const { n } = get<{ n: number }>('SELECT COUNT(*) AS n FROM categories')!;
  if (n === 0) {
    tx(() => {
      const now = nowISO();
      DEFAULT_PROJECT_CATEGORIES.forEach(([name, color, price, isWeb], i) =>
        insert('categories', { id: newId(), scope: 'project', name, color, default_price: price, is_web: isWeb, position: i, created_at: now }),
      );
      DEFAULT_NOTE_CATEGORIES.forEach(([name, color], i) =>
        insert('categories', { id: newId(), scope: 'note', name, color, position: i, created_at: now }),
      );
      DEFAULT_VAULT_CATEGORIES.forEach(([name, color], i) =>
        insert('categories', { id: newId(), scope: 'vault', name, color, position: i, created_at: now }),
      );
    });
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    run('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)', key, JSON.stringify(value), nowISO());
  }
}

migrate();
seedDefaults();

export function getSetting<T>(key: string): T | null {
  const row = get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row ? (JSON.parse(row.value) as T) : null;
}
export function setSetting(key: string, value: unknown, userId: string | null) {
  run(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    key,
    JSON.stringify(value),
    nowISO(),
    userId,
  );
}
