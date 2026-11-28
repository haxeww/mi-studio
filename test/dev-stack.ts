// The whole app on this machine without Supabase: fake services, a build pointed at them, and
// the Worker in wrangler dev. Prints a ready-made login. Stop with Ctrl+C.
// Run: npm run dev:fake
import { spawn, spawnSync } from 'node:child_process';
import { startFakeSupabase } from './fake-supabase.ts';

const PORT = Number(process.env.PORT ?? 8788);
const OWNER = { name: 'Test', email: 'test@studio.test', password: 'test-password-1' };

const fake = await startFakeSupabase();
const env = { ...process.env, SUPABASE_URL: fake.url, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' };
const build = spawnSync('npx vite build', { shell: true, stdio: 'inherit', env });
if (build.status !== 0) process.exit(1);

const vars = { DATABASE_URL: fake.databaseUrl, SUPABASE_URL: fake.url, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test' };
const args = ['npx', 'wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--show-interactive-dev-session=false'];
for (const [k, v] of Object.entries(vars)) args.push('--var', `${k}:${v}`);
const child = spawn(args.join(' '), { shell: true, stdio: 'inherit' });

const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 120; i++) {
  try {
    if ((await fetch(`${base}/api/health`)).ok) break;
  } catch {
    /* starting */
  }
  await new Promise((r) => setTimeout(r, 500));
}
await fetch(`${base}/api/auth/setup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-mi-request': '1' },
  body: JSON.stringify(OWNER),
});
console.log(`\nReady: ${base}  (${OWNER.email} / ${OWNER.password})\nRebuild with \`npm run build\` before deploying: this build points at the fake services.\n`);

const stop = async () => {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  else child.kill('SIGTERM');
  await fake.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
