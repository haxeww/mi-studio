// Runs the real Worker bundle in workerd (wrangler dev) against the fake Supabase services.
// Run after `npm run build`: node test/worker-check.ts
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { startFakeSupabase } from './fake-supabase.ts';

const fake = await startFakeSupabase();
const port = 8790 + Math.floor(Math.random() * 100);
const vars = {
  DATABASE_URL: fake.databaseUrl,
  SUPABASE_URL: fake.url,
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  SUPABASE_SECRET_KEY: 'sb_secret_test',
};
const args = ['wrangler', 'dev', '--port', String(port), '--ip', '127.0.0.1', '--log-level', 'warn', '--show-interactive-dev-session=false'];
for (const [k, v] of Object.entries(vars)) args.push('--var', `${k}:${v}`);
const child = spawn(['npx', ...args].join(' '), { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
child.stdout.on('data', (d) => (output += d));
child.stderr.on('data', (d) => (output += d));

const base = `http://127.0.0.1:${port}`;
async function waitReady() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`wrangler dev did not start:\n${output}`);
}

const api = (path: string, init: RequestInit & { token?: string } = {}) => {
  const headers = new Headers(init.headers);
  if (init.token) headers.set('authorization', `Bearer ${init.token}`);
  if (init.method && init.method !== 'GET') headers.set('x-mi-request', '1');
  if (init.body) headers.set('content-type', 'application/json');
  return fetch(`${base}/api${path}`, { ...init, headers });
};

let code = 0;
try {
  await waitReady();
  assert.equal((await (await api('/auth/state')).json()).needsSetup, true);
  const setup = await api('/auth/setup', { method: 'POST', body: JSON.stringify({ name: 'Owner', email: 'o@studio.test', password: 'owner-password-1' }) });
  assert.equal(setup.status, 200, await setup.text());
  const token = (await fake.signIn('o@studio.test', 'owner-password-1'))!;
  const client = await api('/clients', { method: 'POST', token, body: JSON.stringify({ company: 'Acme' }) });
  const clientBody = await client.json();
  assert.equal(client.status, 201, JSON.stringify(clientBody));
  const dash = await api('/dashboard', { token });
  assert.equal((await dash.json()).counts.clients, 1);
  const inv = await api('/invoices', {
    method: 'POST',
    token,
    body: JSON.stringify({ client_id: clientBody.id, issue_date: '2026-11-28', issue: true, items: [{ description: 'Logo', quantity: 1, unit_price: 9000, vat_rate: 0 }] }),
  });
  const invBody = await inv.json();
  assert.equal(inv.status, 201, JSON.stringify(invBody));
  const pdf = await api(`/invoices/${invBody.id}/pdf`, { token });
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  const backup = await api('/backups', { method: 'POST', token });
  assert.equal(backup.status, 201, await backup.text());
  // Web Push from inside workerd: key generation, payload encryption and VAPID signing.
  const key = await api('/push/key', { token });
  assert.equal(key.status, 200, await key.clone().text());
  const device = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const p256dh = Buffer.from(await crypto.subtle.exportKey('raw', device.publicKey)).toString('base64url');
  const auth = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url');
  const sub = await api('/push/subscription', { method: 'POST', token, body: JSON.stringify({ endpoint: 'https://push.example.test/w', keys: { p256dh, auth } }) });
  assert.equal(sub.status, 200, await sub.text());
  await fake.db.query('UPDATE push_subscriptions SET endpoint = $1', [`${fake.url}/push/worker-device`]);
  const sent = await (await api('/push/test', { method: 'POST', token })).json();
  assert.equal(sent.sent, 1, `push not delivered: ${JSON.stringify(sent)}`);
  const got = fake.pushes.find((p) => p.device === 'worker-device');
  assert.ok(got && got.headers['content-encoding'] === 'aes128gcm' && String(got.headers.authorization).startsWith('vapid t='));
  // Static assets and SPA fallback come from the platform, with _headers applied.
  const home = await fetch(`${base}/clients/abc`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') ?? '', /text\/html/);
  assert.match(home.headers.get('content-security-policy') ?? '', /connect-src 'self' https:\/\/lgakhlppeeexujsfghjq\.supabase\.co/);
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(fake.broadcasts.some((b) => b.event === 'change'), 'no broadcast received');
  console.log('worker check passed');
} catch (err) {
  console.error(err);
  console.error(output);
  code = 1;
} finally {
  // wrangler runs workerd in child processes: stop the whole tree.
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  else child.kill('SIGTERM');
  await fake.stop();
  process.exit(code);
}
