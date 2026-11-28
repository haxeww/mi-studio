// End-to-end API check against a fresh database and fake Supabase services.
// Run: npm test
import assert from 'node:assert/strict';
import { app } from '../server/app.ts';
import { createClient, withScope } from '../server/db.ts';
import { configure } from '../server/env.ts';
import { startFakeSupabase } from './fake-supabase.ts';

const fake = await startFakeSupabase();
configure({
  DATABASE_URL: fake.databaseUrl,
  SUPABASE_URL: fake.url,
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  SUPABASE_SECRET_KEY: 'sb_secret_test',
  BACKUP_RETENTION: '3',
});
const sql = createClient(fake.databaseUrl);
const { ensureSchema } = await import('../server/db.ts');

interface Opts {
  token?: string | null;
  body?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
  csrf?: boolean;
}
interface Res {
  status: number;
  json: any;
  headers: Headers;
  bytes: Uint8Array;
}

async function call(method: string, path: string, o: Opts = {}): Promise<Res> {
  const headers = new Headers(o.headers);
  if (o.token) headers.set('authorization', `Bearer ${o.token}`);
  if (method !== 'GET' && o.csrf !== false) headers.set('x-mi-request', '1');
  headers.set('x-mi-client', 'smoke');
  let body: BodyInit | undefined;
  if (o.form) body = o.form;
  else if (o.body !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(o.body);
  }
  const pending: Promise<unknown>[] = [];
  const res = await withScope(sql, (t) => pending.push(t), async () => {
    await ensureSchema();
    const r = await app.fetch(new Request(`http://localhost/api${path}`, { method, headers, body }));
    return r;
  });
  const bytes = new Uint8Array(await res.arrayBuffer());
  await Promise.allSettled(pending);
  let json: unknown = null;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    /* not json */
  }
  return { status: res.status, json, headers: res.headers, bytes };
}

let passed = 0;
const failures: string[] = [];
async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL ${name}\n       ${(err as Error).message.split('\n').join('\n       ')}`);
  }
}
const expect = (r: Res, status: number) => assert.equal(r.status, status, `expected ${status}, got ${r.status}: ${JSON.stringify(r.json)}`);

const OWNER = { name: 'Mohamed', email: 'owner@studio.test', password: 'owner-password-1' };
const MEMBER = { name: 'Associé', email: 'partner@studio.test', password: 'member-password-1', role: 'member' };
let owner = '';
let ownerOther = '';
let member = '';
const ids: Record<string, string> = {};
const year = new Date().getFullYear();
const today = new Date().toISOString().slice(0, 10);

console.log('Setup and auth');
await check('health', async () => expect(await call('GET', '/health'), 200));
await check('fresh install needs setup', async () => {
  const r = await call('GET', '/auth/state');
  expect(r, 200);
  assert.equal(r.json.needsSetup, true);
});
await check('migration applied RLS, policies and buckets', async () => {
  const rls = await fake.db.query<{ n: number }>("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity");
  assert.equal(rls.rows[0].n, 0);
  const pol = await fake.db.query<{ n: number }>("SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'realtime'");
  assert.equal(pol.rows[0].n, 2);
  const buckets = await fake.db.query<{ id: string }>('SELECT id FROM storage.buckets ORDER BY id');
  assert.deepEqual(buckets.rows.map((b) => b.id), ['backups', 'documents']);
});
await check('setup creates the owner', async () => {
  expect(await call('POST', '/auth/setup', { body: OWNER }), 200);
  owner = (await fake.signIn(OWNER.email, OWNER.password))!;
  ownerOther = (await fake.signIn(OWNER.email, OWNER.password))!;
  const r = await call('POST', '/auth/signed-in', { token: owner });
  expect(r, 200);
  assert.equal(r.json.user.role, 'owner');
});
await check('setup only once', async () => expect(await call('POST', '/auth/setup', { body: { ...OWNER, email: 'x@studio.test' } }), 409));
await check('state resolves the signed-in user', async () => {
  const r = await call('GET', '/auth/state', { token: owner });
  assert.equal(r.json.user?.email, OWNER.email);
});
await check('API requires a token', async () => expect(await call('GET', '/clients'), 401));
await check('forged token rejected', async () => expect(await call('GET', '/clients', { token: await fake.forgedToken(OWNER.email) }), 401));
await check('token cookie works for GET only', async () => {
  expect(await call('GET', '/auth/me', { headers: { cookie: `mi_at=${owner}` } }), 200);
  expect(await call('POST', '/clients', { headers: { cookie: `mi_at=${owner}` }, body: { company: 'X' } }), 401);
});
await check('CSRF header and origin enforced', async () => {
  expect(await call('POST', '/clients', { token: owner, csrf: false, body: { company: 'X' } }), 403);
  expect(await call('POST', '/clients', { token: owner, headers: { origin: 'https://evil.test' }, body: { company: 'X' } }), 403);
});
await check('default categories seeded', async () => {
  const r = await call('GET', '/categories', { token: owner });
  assert.equal(r.json.length, 21);
  ids.cat = r.json.find((c: { name: string }) => c.name === 'Site vitrine').id;
});

console.log('CRM and projects');
await check('create and list clients', async () => {
  const r = await call('POST', '/clients', { token: owner, body: { company: 'Acme Boulangerie', email: 'contact@acme.test', status: 'active' } });
  expect(r, 201);
  ids.client = r.json.id;
  const list = await call('GET', '/clients', { token: owner });
  assert.equal(list.json.length, 1);
  assert.equal(list.json[0].project_count, 0);
});
await check('client validation', async () => {
  const r = await call('PATCH', `/clients/${ids.client}`, { token: owner, body: { company: null } });
  expect(r, 422);
});
await check('project with web details', async () => {
  const r = await call('POST', '/projects', {
    token: owner,
    body: { name: 'Site Acme', client_id: ids.client, category_id: ids.cat, status: 'in_progress', is_web: true, price: 60000, web: { domain: 'acme.test', domain_expiry_date: today } },
  });
  expect(r, 201);
  ids.project = r.json.id;
  assert.equal(r.json.web.domain, 'acme.test');
});
await check('unknown category is a 409', async () => {
  expect(await call('POST', '/projects', { token: owner, body: { name: 'X', client_id: ids.client, category_id: 'missing', status: 'todo' } }), 409);
});
await check('moving a card is not journaled, finishing is', async () => {
  const before = (await call('GET', `/projects/${ids.project}`, { token: owner })).json.activity.length;
  expect(await call('PATCH', `/projects/${ids.project}`, { token: owner, body: { position: 5 } }), 200);
  assert.equal((await call('GET', `/projects/${ids.project}`, { token: owner })).json.activity.length, before);
  const r = await call('PATCH', `/projects/${ids.project}`, { token: owner, body: { status: 'done' } });
  assert.equal(r.json.delivered_date, today);
});
await check('client detail aggregates', async () => {
  const r = await call('GET', `/clients/${ids.client}`, { token: owner });
  expect(r, 200);
  assert.equal(r.json.projects.length, 1);
  assert.ok(r.json.activity.length >= 2);
});

console.log('Invoices');
const items = [
  { description: 'Création du site', quantity: 1, unit_price: 50000, vat_rate: 20 },
  { description: 'Hébergement', quantity: 12, unit_price: 1000, vat_rate: 0 },
];
await check('draft with computed totals', async () => {
  const r = await call('POST', '/invoices', { token: owner, body: { client_id: ids.client, project_id: ids.project, issue_date: today, items } });
  expect(r, 201);
  ids.invoice = r.json.id;
  assert.equal(r.json.subtotal, 62000);
  assert.equal(r.json.vat_total, 10000);
  assert.equal(r.json.total, 72000);
  assert.equal(r.json.number, null);
  assert.equal(r.json.items.length, 2);
});
await check('next number preview', async () => {
  const r = await call('GET', `/invoices/next-number?year=${year}`, { token: owner });
  assert.equal(r.json.number, `MI-${year}-001`);
});
await check('issue assigns the number once', async () => {
  const r = await call('POST', `/invoices/${ids.invoice}/issue`, { token: owner });
  expect(r, 200);
  assert.equal(r.json.number, `MI-${year}-001`);
  assert.equal(r.json.status, 'sent');
  expect(await call('POST', `/invoices/${ids.invoice}/issue`, { token: owner }), 409);
});
await check('payments move the status', async () => {
  expect(await call('POST', `/invoices/${ids.invoice}/payments`, { token: owner, body: { amount: 99999999, date: today, method: 'transfer' } }), 422);
  let r = await call('POST', `/invoices/${ids.invoice}/payments`, { token: owner, body: { amount: 20000, date: today, method: 'transfer' } });
  expect(r, 201);
  assert.equal(r.json.paid_total, 20000);
  r = await call('POST', `/invoices/${ids.invoice}/mark-paid`, { token: owner, body: { method: 'cash', date: today } });
  assert.equal(r.json.status, 'paid');
  assert.equal(r.json.paid_total, 72000);
  const pid = r.json.payments[1].id;
  r = await call('DELETE', `/invoices/${ids.invoice}/payments/${pid}`, { token: owner });
  assert.equal(r.json.status, 'sent');
});
await check('invoice PDF', async () => {
  const r = await call('GET', `/invoices/${ids.invoice}/pdf`, { token: owner });
  expect(r, 200);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.equal(new TextDecoder().decode(r.bytes.slice(0, 5)), '%PDF-');
});
await check('duplicate, delete draft, issued cannot be deleted', async () => {
  const d = await call('POST', `/invoices/${ids.invoice}/duplicate`, { token: owner });
  expect(d, 201);
  assert.equal(d.json.items.length, 2);
  expect(await call('DELETE', `/invoices/${d.json.id}`, { token: owner }), 200);
  expect(await call('DELETE', `/invoices/${ids.invoice}`, { token: owner }), 409);
});
await check('cancel and reactivate', async () => {
  let r = await call('POST', `/invoices/${ids.invoice}/status`, { token: owner, body: { status: 'cancelled' } });
  assert.equal(r.json.status, 'cancelled');
  r = await call('POST', `/invoices/${ids.invoice}/status`, { token: owner, body: { status: 'sent' } });
  assert.equal(r.json.status, 'sent');
});
await check('numbering cannot go backwards', async () => {
  const s = (await call('GET', '/settings', { token: owner })).json;
  const { next_number: _n, year: _y, ...invoicing } = s.invoicing;
  expect(await call('PUT', '/settings/invoicing', { token: owner, body: { ...invoicing, next_number: 1 } }), 422);
  const r = await call('PUT', '/settings/invoicing', { token: owner, body: { ...invoicing, next_number: 10 } });
  assert.equal(r.json.invoicing.next_number, 10);
});
await check('studio settings', async () => {
  const s = (await call('GET', '/settings', { token: owner })).json;
  const r = await call('PUT', '/settings/studio', { token: owner, body: { ...s.studio, city: 'Marseille' } });
  assert.equal(r.json.studio.city, 'Marseille');
});

console.log('Notes, sheets, calendar');
await check('notes with optimistic concurrency', async () => {
  const r = await call('POST', '/notes', { token: owner, body: { title: 'Idées', content: [{ id: 'b1', type: 'p', text: 'Bonjour' }] } });
  expect(r, 201);
  ids.note = r.json.id;
  expect(await call('PATCH', `/notes/${ids.note}`, { token: owner, body: { base_version: 1, title: 'Idées v2' } }), 200);
  const conflict = await call('PATCH', `/notes/${ids.note}`, { token: owner, body: { base_version: 1, title: 'Old' } });
  expect(conflict, 409);
  assert.equal(conflict.json.note.version, 2);
});
await check('sheet cells: batch upsert, last write wins, clear', async () => {
  const s = await call('POST', '/sheets', { token: owner, body: { name: 'Budget' } });
  expect(s, 201);
  ids.sheet = s.json.id;
  let r = await call('POST', `/sheets/${ids.sheet}/cells`, {
    token: owner,
    body: { cells: [{ r: 0, c: 0, v: '10' }, { r: 1, c: 0, v: '20' }, { r: 2, c: 0, v: '=SOMME(A1:A2)' }, { r: 0, c: 1, v: 'x' }, { r: 0, c: 1, v: 'y' }, { r: 120, c: 0, v: 'far' }] },
  });
  expect(r, 200);
  r = await call('POST', `/sheets/${ids.sheet}/cells`, { token: owner, body: { cells: [{ r: 120, c: 0, v: '' }, { r: 0, c: 0, f: { b: true } }] } });
  expect(r, 200);
  const sheet = (await call('GET', `/sheets/${ids.sheet}`, { token: owner })).json;
  const at = (rr: number, cc: number) => sheet.cells.find((x: { r: number; c: number }) => x.r === rr && x.c === cc);
  assert.equal(sheet.cells.length, 4);
  assert.equal(at(0, 1).v, 'y');
  assert.equal(at(0, 0).v, '10');
  assert.deepEqual(at(0, 0).f, { b: true });
  assert.equal(sheet.row_count, 121);
});
await check('inserting a row shifts cells and formulas', async () => {
  const r = await call('POST', `/sheets/${ids.sheet}/structure`, { token: owner, body: { op: 'insert_row', index: 0, count: 1 } });
  expect(r, 200);
  const f = r.json.cells.find((x: { v: string }) => x.v.startsWith('='));
  assert.equal(f.r, 3);
  assert.equal(f.v, '=SOMME(A2:A3)');
});
await check('duplicate sheet copies cells', async () => {
  const r = await call('POST', `/sheets/${ids.sheet}/duplicate`, { token: owner });
  expect(r, 201);
  assert.equal(r.json.cells.length, 4);
  expect(await call('DELETE', `/sheets/${r.json.id}`, { token: owner }), 200);
});
await check('events and calendar feed', async () => {
  const e = await call('POST', '/events', { token: owner, body: { title: 'Rendez-vous Acme', type: 'meeting', date: today, client_id: ids.client } });
  expect(e, 201);
  const t = await call('PATCH', `/events/${e.json.id}`, { token: owner, body: { done: true } });
  assert.equal(t.json.done, true);
  const cal = await call('GET', `/calendar?from=${today}&to=${year + 1}-12-31`, { token: owner });
  const kinds = new Set(cal.json.map((i: { kind: string }) => i.kind));
  for (const k of ['event', 'project_due', 'invoice_due', 'domain_expiry']) assert.ok(kinds.has(k), `missing ${k}`);
});

console.log('Insights');
await check('dashboard figures', async () => {
  const r = await call('GET', '/dashboard', { token: owner });
  expect(r, 200);
  assert.equal(r.json.counts.clients, 1);
  assert.equal(r.json.counts.projects_done, 1);
  assert.equal(r.json.revenue.invoiced_ht, 62000);
  assert.equal(r.json.revenue.collected, 20000);
  assert.equal(r.json.revenue.pending, 52000);
  assert.equal(r.json.series.length, 12);
});
await check('finance', async () => {
  const r = await call('GET', `/finance?from=${year}-01-01&to=${today}`, { token: owner });
  expect(r, 200);
  assert.equal(r.json.invoice_count, 1);
  assert.equal(r.json.by_category[0].name, 'Site vitrine');
  assert.equal(r.json.outstanding, 52000);
});
await check('search is case-insensitive', async () => {
  const r = await call('GET', '/search?q=ACME', { token: owner });
  assert.equal(r.json.clients.length, 1);
  assert.equal(r.json.projects.length, 1);
  assert.equal((await call('GET', '/search?q=50%25', { token: owner })).json.clients.length, 0);
});
await check('activity journal', async () => {
  const r = await call('GET', '/activity?limit=200', { token: owner });
  assert.ok(r.json.length > 10);
  assert.ok(r.json.some((a: { action: string }) => a.action === 'login'));
});

console.log('Documents and vault');
await check('upload, read through the API, delete', async () => {
  const form = new FormData();
  form.append('file', new File(['hello world'], 'devis.txt', { type: 'text/plain' }));
  form.append('kind', 'quote');
  form.append('project_id', ids.project);
  const up = await call('POST', '/documents', { token: owner, form });
  expect(up, 201);
  const doc = up.json[0];
  assert.equal(doc.client_id, ids.client);
  assert.equal(fake.objects.size, 1);
  const file = await call('GET', `/documents/${doc.id}/file`, { headers: { cookie: `mi_at=${owner}` } });
  expect(file, 200);
  assert.equal(new TextDecoder().decode(file.bytes), 'hello world');
  assert.match(file.headers.get('content-security-policy') ?? '', /sandbox/);
  expect(await call('PATCH', `/documents/${doc.id}`, { token: owner, body: { name: 'Devis signé.txt' } }), 200);
  expect(await call('DELETE', `/documents/${doc.id}`, { token: owner }), 200);
  assert.equal(fake.objects.size, 0);
});
await check('vault: setup, entries, rekey, reset', async () => {
  const cfg = { salt: 'c2FsdA==', iterations: 600000, verifier: 'dmVyaWZpZXI=' };
  expect(await call('POST', '/vault/config', { token: owner, body: cfg }), 200);
  expect(await call('POST', '/vault/config', { token: owner, body: cfg }), 409);
  const e = await call('POST', '/vault/entries', { token: owner, body: { name: 'OVH', secret: 'Y2lwaGVy', project_id: ids.project } });
  expect(e, 201);
  expect(await call('POST', `/vault/entries/${e.json.id}/access`, { token: owner, body: { action: 'reveal' } }), 200);
  const rk = await call('POST', '/vault/rekey', { token: owner, body: { ...cfg, salt: 'bmV3', entries: [{ id: e.json.id, secret: 'bmV3Y2lwaGVy' }] } });
  expect(rk, 200);
  assert.equal((await call('GET', '/vault/entries', { token: owner })).json[0].secret, 'bmV3Y2lwaGVy');
  expect(await call('POST', '/vault/reset', { token: owner, body: { confirm: 'SUPPRIMER' } }), 200);
  assert.equal((await call('GET', '/vault/config', { token: owner })).json.configured, false);
});

console.log('Team and sessions');
await check('owner adds a member', async () => {
  const r = await call('POST', '/users', { token: owner, body: MEMBER });
  expect(r, 201);
  ids.member = r.json.id;
  expect(await call('POST', '/users', { token: owner, body: MEMBER }), 409);
  member = (await fake.signIn(MEMBER.email, MEMBER.password))!;
  expect(await call('POST', '/auth/signed-in', { token: member }), 200);
});
await check('members cannot manage the team or backups', async () => {
  expect(await call('POST', '/users', { token: member, body: { ...MEMBER, email: 'y@studio.test' } }), 403);
  expect(await call('PATCH', `/users/${ids.member}`, { token: member, body: { role: 'owner' } }), 403);
  expect(await call('GET', '/backups', { token: member }), 403);
});
await check('deactivation cuts access at once', async () => {
  const before = fake.broadcasts.length;
  expect(await call('PATCH', `/users/${ids.member}`, { token: owner, body: { active: false } }), 200);
  expect(await call('GET', '/clients', { token: member }), 401);
  assert.equal(fake.accounts.get(ids.member)!.banned, true);
  assert.ok(fake.broadcasts.slice(before).some((b) => b.event === 'logout'));
  expect(await call('PATCH', `/users/${ids.member}`, { token: owner, body: { active: true } }), 200);
  assert.equal(fake.accounts.get(ids.member)!.banned, false);
});
await check('owner resets a password', async () => {
  expect(await call('POST', `/users/${ids.member}/password`, { token: owner, body: { password: 'another-password-2' } }), 200);
  assert.ok(await fake.signIn(MEMBER.email, 'another-password-2'));
});
await check('session list and revocation', async () => {
  const r = await call('GET', '/auth/sessions', { token: owner });
  assert.equal(r.json.length, 2);
  assert.equal(r.json.filter((s: { current: boolean }) => s.current).length, 1);
  const other = r.json.find((s: { current: boolean }) => !s.current);
  expect(await call('DELETE', `/auth/sessions/${other.id}`, { token: owner }), 200);
  expect(await call('GET', '/clients', { token: ownerOther }), 401);
});
await check('password change signs out other devices', async () => {
  const third = (await fake.signIn(OWNER.email, OWNER.password))!;
  expect(await call('POST', '/auth/password', { token: owner, body: { current: 'wrong-password-0', next: 'owner-password-2' } }), 422);
  expect(await call('POST', '/auth/password', { token: owner, body: { current: OWNER.password, next: 'owner-password-2' } }), 200);
  expect(await call('GET', '/clients', { token: third }), 401);
  expect(await call('GET', '/clients', { token: owner }), 200);
});

console.log('Backups and cleanup');
await check('backups: export, list, download, rotation', async () => {
  const b = await call('POST', '/backups', { token: owner });
  expect(b, 201);
  const list = await call('GET', '/backups', { token: owner });
  assert.equal(list.json[0].name, b.json.name);
  const dl = await call('GET', `/backups/${b.json.name}`, { headers: { cookie: `mi_at=${owner}` } });
  expect(dl, 200);
  const dump = JSON.parse(new TextDecoder().decode(dl.bytes));
  assert.equal(dump.format, 'mi-studio-backup');
  assert.equal(dump.tables.clients.length, 1);
  assert.equal(dump.tables.invoice_items.length, 2);
  expect(await call('GET', '/backups/../etc', { token: owner }), 404);
});
await check('clients with issued invoices are kept', async () => {
  expect(await call('DELETE', `/clients/${ids.client}`, { token: owner }), 409);
  const c = await call('POST', '/clients', { token: owner, body: { first_name: 'Temp' } });
  await call('POST', '/invoices', { token: owner, body: { client_id: c.json.id, issue_date: today, items } });
  expect(await call('DELETE', `/clients/${c.json.id}`, { token: owner }), 200);
});
await check('every mutation was broadcast', async () => {
  const changes = fake.broadcasts.filter((b) => b.event === 'change');
  assert.ok(changes.length > 40, `only ${changes.length}`);
  assert.ok(changes.filter((b) => (b.payload as { action: string }).action !== 'setup').every((b) => (b.payload as { origin: string }).origin === 'smoke'));
});

await sql.end({ timeout: 5 });
await fake.stop();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
