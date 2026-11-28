// Postgres access. Every request runs inside a scope that carries its connection (Workers sockets
// belong to the request that opened them) and, inside `tx()`, the open transaction.
// SQL is written with `?` placeholders, rewritten to `$n` before it is sent.
import { AsyncLocalStorage } from 'node:async_hooks';
import postgres from 'postgres';
import { migrations } from './migrations.ts';
import { newId, nowISO } from './lib/util.ts';

export type Sql = postgres.Sql<{}>;
export type Param = string | number | boolean | null | undefined;
export type Row = Record<string, unknown>;

interface Scope {
  sql: Sql;
  tx: Sql | null;
  defer: (task: Promise<unknown>) => void;
  /** Tail of the queries sent on this connection (see serial()). */
  queue: { tail: Promise<unknown> };
}

const als = new AsyncLocalStorage<Scope>();

/**
 * One client per Worker request (max 1), or a small pool under Node.
 * The transaction pooler does not keep prepared statements, hence `prepare: false`.
 * COUNT/SUM come back as int8/numeric: money and counts here stay far below 2^53.
 */
export function createClient(url: string, pool = 1): Sql {
  return postgres(url, {
    prepare: false,
    max: pool,
    fetch_types: false,
    connect_timeout: 10,
    query_timeout: 20,
    idle_timeout: pool > 1 ? 30 : 0,
    onnotice: false,
    connection: { application_name: 'mi-studio' },
    types: {
      number: { from: [20, 1700], parse: (raw: string) => Number(raw) },
    },
  }) as unknown as Sql;
}

export function withScope<T>(sql: Sql, defer: Scope['defer'], fn: () => Promise<T>): Promise<T> {
  return als.run({ sql, tx: null, defer, queue: { tail: Promise.resolve() } }, fn);
}

function scope(): Scope {
  const s = als.getStore();
  if (!s) throw new Error('Database used outside of a request scope');
  return s;
}

/** Runs a task after the response is sent (Workers waitUntil). Errors are logged. */
export function background(task: Promise<unknown>) {
  scope().defer(task.catch((err) => console.error('[background]', err)));
}

const converted = new Map<string, string>();
function toPositional(text: string): string {
  let out = converted.get(text);
  if (out !== undefined) return out;
  out = '';
  let n = 0;
  let quote: string | null = null;
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = null;
      out += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
    } else if (ch === '?') {
      out += `$${++n}`;
    } else {
      out += ch;
    }
  }
  if (converted.size < 2000) converted.set(text, out);
  return out;
}

const norm = (params: Param[]) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));

/**
 * One query at a time per connection. Pipelined queries (several in flight on one socket, as
 * Promise.all would send them) stall behind the Supabase transaction pooler.
 */
function serial<T>(s: Scope, fn: () => Promise<T>): Promise<T> {
  const next = s.queue.tail.then(fn, fn);
  s.queue.tail = next.catch(() => {});
  return next;
}

function query(text: string, params: Param[]) {
  const s = scope();
  return serial(s, () => (s.tx ?? s.sql).unsafe(toPositional(text), norm(params) as postgres.ParameterOrJSON<never>[]));
}

export async function all<T = Row>(text: string, ...params: Param[]): Promise<T[]> {
  return (await query(text, params)) as unknown as T[];
}
export async function get<T = Row>(text: string, ...params: Param[]): Promise<T | undefined> {
  return ((await query(text, params)) as unknown as T[])[0];
}
export async function run(text: string, ...params: Param[]): Promise<{ count: number }> {
  const res = await query(text, params);
  return { count: res.count ?? 0 };
}
/** Several statements, no parameters (migrations). */
export async function exec(text: string) {
  const s = scope();
  await serial(s, () => (s.tx ?? s.sql).unsafe(text));
}

/** Runs fn inside a transaction (re-entrant: nested calls join the open one). */
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  const s = scope();
  if (s.tx) return fn();
  // The transaction holds the connection: it waits its turn, and its own queries queue apart.
  return serial(s, async () => (await s.sql.begin((t) => als.run({ ...s, tx: t as unknown as Sql, queue: { tail: Promise.resolve() } }, fn))) as T);
}

// Table and column names below always come from code (validated schema keys), never from users.
export function insert(table: string, data: Record<string, Param>) {
  const keys = Object.keys(data);
  return run(
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    ...keys.map((k) => data[k]),
  );
}
export async function update(table: string, id: string, data: Record<string, Param>, idCol = 'id') {
  const keys = Object.keys(data).filter((k) => data[k] !== undefined);
  if (!keys.length) return;
  await run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE ${idCol} = ?`, ...keys.map((k) => data[k]), id);
}

// Schema
const MIGRATION_LOCK = 727101;
let ready = false;
/** True when connected to Supabase (auth schema readable): sessions are checked on every request. */
export let hasAuthSchema = false;

/** Applies pending migrations once per isolate; concurrent isolates serialize on an advisory lock. */
export async function ensureSchema() {
  if (ready) return;
  let current = -1;
  try {
    const row = await get<{ v: number; auth: boolean }>(
      `SELECT (SELECT COALESCE(MAX(version), 0) FROM schema_migrations) AS v,
              to_regclass('auth.sessions') IS NOT NULL AS auth`,
    );
    current = row!.v;
    hasAuthSchema = row!.auth;
  } catch {
    // First run: schema_migrations does not exist yet.
  }
  if (current < migrations.length) {
    await tx(async () => {
      await exec(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK});
        CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, applied_at text NOT NULL);`);
      const { v } = (await get<{ v: number }>('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations'))!;
      for (let i = v; i < migrations.length; i++) {
        await exec(migrations[i]);
        await run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', i + 1, nowISO());
        console.log(`[db] applied migration ${i + 1}`);
      }
      await seedDefaults();
    });
    hasAuthSchema = !!(await get<{ ok: boolean }>("SELECT to_regclass('auth.sessions') IS NOT NULL AS ok"))?.ok;
  }
  ready = true;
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

async function seedDefaults() {
  const { n } = (await get<{ n: number }>('SELECT COUNT(*) AS n FROM categories'))!;
  if (n === 0) {
    const now = nowISO();
    const rows: Record<string, Param>[] = [
      ...DEFAULT_PROJECT_CATEGORIES.map(([name, color, price, isWeb], i) => ({ scope: 'project', name, color, default_price: price, is_web: isWeb, position: i })),
      ...DEFAULT_NOTE_CATEGORIES.map(([name, color], i) => ({ scope: 'note', name, color, position: i })),
      ...DEFAULT_VAULT_CATEGORIES.map(([name, color], i) => ({ scope: 'vault', name, color, position: i })),
    ];
    for (const r of rows) await insert('categories', { id: newId(), ...r, created_at: now });
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING', key, JSON.stringify(value), nowISO());
  }
}

export async function getSetting<T>(key: string): Promise<T | null> {
  const row = await get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row ? (JSON.parse(row.value) as T) : null;
}
export async function setSetting(key: string, value: unknown, userId: string | null) {
  await run(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    key,
    JSON.stringify(value),
    nowISO(),
    userId,
  );
}
