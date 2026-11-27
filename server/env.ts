import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.resolve(root, process.env.DATA_DIR ?? 'data');

export const env = {
  root,
  port: Number(process.env.PORT ?? 3000),
  // Bind address. Use 127.0.0.1 when a local proxy (Caddy, tailscale serve) fronts the app.
  host: process.env.HOST || undefined,
  dataDir,
  dbFile: path.join(dataDir, 'mi-design.db'),
  uploadsDir: path.join(dataDir, 'uploads'),
  backupsDir: path.join(dataDir, 'backups'),
  distDir: path.join(root, 'dist'),
  backupRetention: Math.max(3, Number(process.env.BACKUP_RETENTION ?? 21)),
  trustProxy: process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true',
  sessionDays: 30,
};
