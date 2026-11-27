// Consistent SQLite snapshots (VACUUM INTO) with rotation.
import fs from 'node:fs';
import path from 'node:path';
import type { BackupInfo } from '../../shared/types.ts';
import { db } from '../db.ts';
import { env } from '../env.ts';

const NAME_RE = /^mi-design-\d{8}-\d{6}(-manual)?\.db$/;

export function isBackupName(name: string) {
  return NAME_RE.test(name);
}

export function listBackups(): BackupInfo[] {
  if (!fs.existsSync(env.backupsDir)) return [];
  return fs
    .readdirSync(env.backupsDir)
    .filter(isBackupName)
    .map((name) => {
      const st = fs.statSync(path.join(env.backupsDir, name));
      return { name, size: st.size, created_at: st.mtime.toISOString() };
    })
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

export function createBackup(manual = false): BackupInfo {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const name = `mi-design-${stamp}${manual ? '-manual' : ''}.db`;
  const target = path.join(env.backupsDir, name);
  db.prepare('VACUUM INTO ?').run(target);
  rotate();
  const st = fs.statSync(target);
  return { name, size: st.size, created_at: st.mtime.toISOString() };
}

function rotate() {
  const auto = listBackups().filter((b) => !b.name.includes('-manual'));
  for (const b of auto.slice(env.backupRetention)) fs.rmSync(path.join(env.backupsDir, b.name), { force: true });
  const manual = listBackups().filter((b) => b.name.includes('-manual'));
  for (const b of manual.slice(10)) fs.rmSync(path.join(env.backupsDir, b.name), { force: true });
}

/** Takes a snapshot at boot if the latest is older than 20 h, then checks hourly. */
export function scheduleBackups() {
  const tick = () => {
    try {
      const latest = listBackups().find((b) => !b.name.includes('-manual'));
      if (!latest || Date.now() - Date.parse(latest.created_at) > 20 * 3600_000) {
        const b = createBackup(false);
        console.log(`[backup] ${b.name} (${Math.round(b.size / 1024)} KB)`);
      }
    } catch (err) {
      console.error('[backup] failed', err);
    }
  };
  tick();
  setInterval(tick, 3600_000).unref();
}
