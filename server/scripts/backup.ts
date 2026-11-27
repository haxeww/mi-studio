// Takes an immediate snapshot into DATA_DIR/backups.
import { createBackup } from '../lib/backup.ts';

const b = createBackup(true);
console.log(`Backup created: ${b.name} (${Math.round(b.size / 1024)} KB)`);
process.exit(0);
