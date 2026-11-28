// Logical backups: every table exported as JSON in one statement (one consistent snapshot),
// stored in the private Storage bucket "backups", with rotation.
import type { BackupInfo } from '../../shared/types.ts';
import { get } from '../db.ts';
import { env } from '../env.ts';
import { migrations } from '../migrations.ts';
import { storage } from './supabase.ts';

const BUCKET = 'backups';
const NAME_RE = /^mi-design-\d{8}-\d{6}(-manual)?\.json$/;
const MANUAL_KEPT = 10;

/** Parents before children, so a restore can insert in this order. */
export const BACKUP_TABLES = [
  'users',
  'messages',
  'message_reads',
  'settings',
  'counters',
  'categories',
  'clients',
  'projects',
  'project_web',
  'invoices',
  'invoice_items',
  'payments',
  'invoice_reminders',
  'quotes',
  'quote_items',
  'time_entries',
  'documents',
  'notes',
  'sheets',
  'sheet_cells',
  'drawings',
  'drawing_elements',
  'drawing_files',
  'events',
  'vault_entries',
  'activity',
];

export function isBackupName(name: string) {
  return NAME_RE.test(name);
}

export async function listBackups(): Promise<BackupInfo[]> {
  const files = await storage.list(BUCKET);
  return files.filter((f) => isBackupName(f.name)).sort((a, b) => (a.name < b.name ? 1 : -1));
}

function stamp(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

export async function createBackup(manual = false): Promise<BackupInfo> {
  const now = new Date();
  // Postgres builds the JSON: the Worker only concatenates text (no parse, little CPU).
  const tables = BACKUP_TABLES.map((t) => `'${t}', (SELECT COALESCE(json_agg(x), '[]'::json) FROM ${t} x)`).join(', ');
  const { j } = (await get<{ j: string }>(`SELECT json_build_object(${tables})::text AS j`))!;
  const body = `{"format":"mi-studio-backup","schema_version":${migrations.length},"created_at":"${now.toISOString()}","tables":${j}}`;
  const name = `mi-design-${stamp(now)}${manual ? '-manual' : ''}.json`;
  await storage.put(BUCKET, name, body, 'application/json');
  await rotate();
  return { name, size: new TextEncoder().encode(body).length, created_at: now.toISOString() };
}

async function rotate() {
  const all = await listBackups();
  const auto = all.filter((b) => !b.name.includes('-manual')).slice(env.backupRetention);
  const manual = all.filter((b) => b.name.includes('-manual')).slice(MANUAL_KEPT);
  await storage.remove(BUCKET, [...auto, ...manual].map((b) => b.name));
}

export async function readBackup(name: string) {
  if (!isBackupName(name)) return null;
  return storage.get(BUCKET, name);
}
