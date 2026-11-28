// Runtime configuration. Workers hand bindings to every request; Node reads process.env once.
// Either way `configure()` runs before the first request is served.

export interface Bindings {
  DATABASE_URL: string;
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SECRET_KEY: string;
  BACKUP_RETENTION?: string;
}

export const env = {
  databaseUrl: '',
  supabaseUrl: '',
  publishableKey: '',
  secretKey: '',
  backupRetention: 21,
};

let configured = false;

export function configure(b: Partial<Bindings>) {
  if (configured) return;
  const missing = (['DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY'] as const).filter((k) => !b[k]);
  if (missing.length) throw new Error(`Missing configuration: ${missing.join(', ')}`);
  env.databaseUrl = b.DATABASE_URL!;
  env.supabaseUrl = b.SUPABASE_URL!.replace(/\/+$/, '');
  env.publishableKey = b.SUPABASE_PUBLISHABLE_KEY!;
  env.secretKey = b.SUPABASE_SECRET_KEY!;
  env.backupRetention = Math.max(3, Number(b.BACKUP_RETENTION ?? 21) || 21);
  configured = true;
}
