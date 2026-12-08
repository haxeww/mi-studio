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
await check('clients keep several e-mails and phone numbers', async () => {
  const r = await call('PATCH', `/clients/${ids.client}`, {
    token: owner,
    body: { extra_emails: [{ value: 'Compta@Acme.test', label: 'Comptabilité' }], extra_phones: [{ value: '04 91 00 00 00' }] },
  });
  expect(r, 200);
  assert.deepEqual(r.json.extra_emails, [{ value: 'compta@acme.test', label: 'Comptabilité' }]);
  assert.equal(r.json.extra_phones[0].value, '04 91 00 00 00');
  assert.equal((await call('GET', '/search?q=compta@acme', { token: owner })).json.clients.length, 1);
  expect(await call('PATCH', `/clients/${ids.client}`, { token: owner, body: { extra_emails: [{ value: 'pas-un-mail' }] } }), 422);
  const fresh = await call('POST', '/clients', { token: owner, body: { first_name: 'Sans', last_name: 'Contacts' } });
  assert.deepEqual(fresh.json.extra_emails, []);
  expect(await call('DELETE', `/clients/${fresh.json.id}`, { token: owner }), 200);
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

await check('drawings: elements merge by version, tombstones stick', async () => {
  const d = await call('POST', '/drawings', { token: owner, body: { name: 'Logo Acme' } });
  expect(d, 201);
  ids.drawing = d.json.id;
  const el = (id: string, version: number, extra: Record<string, unknown> = {}) => ({ id, version, versionNonce: 100 + version, type: 'rectangle', index: id === 'a' ? 'a0' : 'a1', x: version, y: 0, ...extra });
  const png = { id: 'f1', mimeType: 'image/png', dataURL: 'data:image/png;base64,iVBORw0KGgo=', created: Date.now() };
  let r = await call('POST', `/drawings/${ids.drawing}/elements`, { token: owner, body: { elements: [el('a', 2), el('b', 1)], files: [png] } });
  assert.equal(r.json.applied, 2);
  // A stale copy is ignored, a newer one wins, a duplicate in one batch keeps the newest.
  r = await call('POST', `/drawings/${ids.drawing}/elements`, { token: owner, body: { elements: [el('a', 1), el('b', 3), el('b', 2)] } });
  assert.equal(r.json.applied, 1);
  r = await call('POST', `/drawings/${ids.drawing}/elements`, { token: owner, body: { elements: [el('a', 5, { isDeleted: true })] } });
  r = await call('POST', `/drawings/${ids.drawing}/elements`, { token: owner, body: { elements: [el('a', 4)] } });
  assert.equal(r.json.applied, 0);
  const full = (await call('GET', `/drawings/${ids.drawing}`, { token: owner })).json;
  assert.equal(full.elements.length, 1);
  assert.equal(full.elements[0].id, 'b');
  assert.equal(full.elements[0].x, 3);
  assert.equal(full.files.f1.mimeType, 'image/png');
  assert.equal(full.element_count, 1);
  const last = fake.broadcasts.filter((b) => b.event === 'change').at(-1)!.payload as { data: { drawingId: string } };
  assert.equal(last.data.drawingId, ids.drawing);
  expect(await call('POST', `/drawings/${ids.drawing}/elements`, { token: owner, body: { files: [{ ...png, mimeType: 'text/html', dataURL: 'data:text/html,x' }] } }), 422);
});
await check('drawings: rename, duplicate, delete', async () => {
  const r = await call('PATCH', `/drawings/${ids.drawing}`, { token: owner, body: { name: 'Logo Acme v2', background: '#f8f9fa' } });
  assert.equal(r.json.name, 'Logo Acme v2');
  const dup = await call('POST', `/drawings/${ids.drawing}/duplicate`, { token: owner });
  expect(dup, 201);
  assert.equal(dup.json.elements.length, 1);
  assert.ok(dup.json.files.f1);
  assert.equal((await call('GET', '/drawings', { token: owner })).json.length, 2);
  expect(await call('DELETE', `/drawings/${dup.json.id}`, { token: owner }), 200);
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

console.log('Push, chat, reminders, dunning');
const te = new TextEncoder();
const b64u = (u8: Uint8Array) => Buffer.from(u8).toString('base64url');
const fromB64u = (s: string) => Uint8Array.from(Buffer.from(s, 'base64url'));
async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}
/** A simulated browser push subscription: the keys a real device would hold. */
async function device(name: string) {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { name, pair, publicRaw, auth, p256dh: b64u(publicRaw), authB64: b64u(auth) };
}
type Device = Awaited<ReturnType<typeof device>>;
/** RFC 8291 in reverse: what the browser does with the push body. */
async function decrypt(d: Device, body: Buffer) {
  const u8 = new Uint8Array(body);
  const salt = u8.slice(0, 16);
  const idlen = u8[20];
  const asPublic = u8.slice(21, 21 + idlen);
  const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, d.pair.privateKey, 256));
  const info = new Uint8Array([...te.encode('WebPush: info\0'), ...d.publicRaw, ...asPublic]);
  const ikm = await hkdf(d.auth, ecdh, info, 32);
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, u8.slice(21 + idlen)));
  assert.equal(plain[plain.length - 1], 2, 'last-record delimiter');
  return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
}
async function verifyVapid(header: string | undefined, endpoint: string) {
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header ?? '');
  assert.ok(m, `vapid header: ${header}`);
  const key = await crypto.subtle.importKey('raw', fromB64u(m[4]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64u(m[3]), te.encode(`${m[1]}.${m[2]}`));
  assert.ok(ok, 'VAPID signature');
  const claims = JSON.parse(Buffer.from(m[2], 'base64url').toString());
  assert.equal(claims.aud, new URL(endpoint).origin);
  assert.ok(claims.exp > Date.now() / 1000);
}
/** Subscribes through the API (which only takes https endpoints), then points the row at the fake push service. */
async function subscribeDevice(token: string, d: Device) {
  const https = `https://push.example.test/${d.name}`;
  const r = await call('POST', '/push/subscription', { token, body: { endpoint: https, keys: { p256dh: d.p256dh, auth: d.authB64 } } });
  expect(r, 200);
  await fake.db.query('UPDATE push_subscriptions SET endpoint = $1 WHERE endpoint = $2', [`${fake.url}/push/${d.name}`, https]);
}
const pushesTo = (name: string, from: number) => fake.pushes.slice(from).filter((p) => p.device === name);
const devices: Record<string, Device> = {};

await check('push: key, subscribe, test notification decrypts', async () => {
  member = (await fake.signIn(MEMBER.email, 'another-password-2'))!;
  expect(await call('POST', '/auth/signed-in', { token: member }), 200);
  const k = await call('GET', '/push/key', { token: owner });
  expect(k, 200);
  assert.equal(fromB64u(k.json.publicKey).length, 65);
  assert.equal((await call('GET', '/push/key', { token: member })).json.publicKey, k.json.publicKey);
  expect(await call('POST', '/push/subscription', { token: owner, body: { endpoint: 'http://insecure.test/x', keys: { p256dh: 'x'.repeat(40), auth: 'y'.repeat(16) } } }), 422);
  devices.owner = await device('owner-phone');
  devices.member = await device('member-phone');
  await subscribeDevice(owner, devices.owner);
  await subscribeDevice(member, devices.member);
  const from = fake.pushes.length;
  const t = await call('POST', '/push/test', { token: owner });
  expect(t, 200);
  assert.equal(t.json.sent, 1);
  const got = pushesTo('owner-phone', from);
  assert.equal(got.length, 1);
  assert.equal(pushesTo('member-phone', from).length, 0);
  assert.equal(got[0].headers['content-encoding'], 'aes128gcm');
  await verifyVapid(got[0].headers.authorization as string, `${fake.url}/push/owner-phone`);
  const msg = await decrypt(devices.owner, got[0].body);
  assert.equal(msg.title, 'MI Studio');
  assert.ok(msg.url.startsWith('/settings'));
});
await check('chat: send, unread, read, edit and delete own only, push to the other', async () => {
  const from = fake.pushes.length;
  const m1 = await call('POST', '/chat', { token: owner, body: { body: 'Salut, tu as vu le devis Acme ?' } });
  expect(m1, 201);
  expect(await call('POST', '/chat', { token: owner, body: { body: '   ' } }), 422);
  const got = pushesTo('member-phone', from);
  assert.equal(got.length, 1);
  assert.equal(pushesTo('owner-phone', from).length, 0);
  const msg = await decrypt(devices.member, got[0].body);
  assert.equal(msg.title, OWNER.name);
  assert.equal(msg.url, '/chat');
  assert.equal((await call('GET', '/chat/unread', { token: member })).json.count, 1);
  assert.equal((await call('GET', '/chat/unread', { token: owner })).json.count, 0);
  const list = await call('GET', '/chat', { token: member });
  assert.equal(list.json.messages.at(-1).id, m1.json.id);
  assert.equal(list.json.has_more, false);
  expect(await call('POST', '/chat/read', { token: member, body: {} }), 200);
  assert.equal((await call('GET', '/chat/unread', { token: member })).json.count, 0);
  assert.ok((await call('GET', '/chat', { token: owner })).json.reads[ids.member]);
  expect(await call('PATCH', `/chat/${m1.json.id}`, { token: member, body: { body: 'piraté' } }), 403);
  expect(await call('DELETE', `/chat/${m1.json.id}`, { token: member }), 403);
  const e = await call('PATCH', `/chat/${m1.json.id}`, { token: owner, body: { body: 'Tu as vu le devis Acme ?' } });
  expect(e, 200);
  assert.ok(e.json.edited_at);
  const reply = await call('POST', '/chat', { token: member, body: { body: 'Oui, je le relis ce soir' } });
  expect(await call('DELETE', `/chat/${reply.json.id}`, { token: member }), 200);
  assert.equal((await call('GET', '/chat', { token: owner })).json.messages.length, 1);
  assert.ok(fake.broadcasts.some((b) => (b.payload as { entity: string }).entity === 'message'));
});
await check('reminders: due once, stale skipped, rescheduling re-arms', async () => {
  const { processDueReminders } = await import('../server/lib/reminders.ts');
  const run = (at: Date) => withScope(sql, () => {}, () => processDueReminders(at));
  const from = fake.pushes.length;
  const r = await call('POST', '/events', { token: owner, body: { title: 'Appeler Acme', type: 'reminder', date: '2030-01-10', start_time: '10:00', assignee_id: ids.member, client_id: ids.client } });
  expect(r, 201);
  // Assigning someone else's reminder tells them right away.
  const assigned = pushesTo('member-phone', from);
  assert.equal(assigned.length, 1);
  assert.ok((await decrypt(devices.member, assigned[0].body)).title.includes('rappel'));
  const old = await call('POST', '/events', { token: owner, body: { title: 'Vieux rappel', type: 'reminder', date: '2030-01-08', start_time: '10:00' } });
  const list = await call('GET', '/events/reminders', { token: owner });
  assert.ok(list.json.some((e: { id: string }) => e.id === r.json.id));
  const at = new Date('2030-01-10T10:30:00+01:00');
  const before = fake.pushes.length;
  assert.equal(await run(new Date('2030-01-10T09:30:00+01:00')), 0, 'not yet due');
  assert.equal(await run(at), 1);
  assert.equal(await run(at), 0, 'only once');
  const due = pushesTo('member-phone', before);
  assert.equal(due.length, 1);
  const msg = await decrypt(devices.member, due[0].body);
  assert.equal(msg.title, 'Rappel · Appeler Acme');
  assert.equal(msg.url, `/reminders?open=${r.json.id}`);
  assert.equal(pushesTo('owner-phone', before).length, 0, 'stale reminder not pushed');
  const [stale] = (await fake.db.query<{ notified_at: string | null }>('SELECT notified_at FROM events WHERE id = $1', [old.json.id])).rows;
  assert.ok(stale.notified_at, 'stale reminder marked');
  expect(await call('PATCH', `/events/${r.json.id}`, { token: owner, body: { start_time: '11:00' } }), 200);
  const [rearmed] = (await fake.db.query<{ notified_at: string | null }>('SELECT notified_at FROM events WHERE id = $1', [r.json.id])).rows;
  assert.equal(rearmed.notified_at, null);
  assert.equal(await run(new Date('2030-01-10T11:05:00+01:00')), 1);
  assert.ok(fake.broadcasts.some((b) => (b.payload as { entity: string; action: string }).entity === 'reminder'));
});
await check('push: expired subscriptions are dropped', async () => {
  fake.expiredDevices.add('owner-phone');
  const t = await call('POST', '/push/test', { token: owner });
  assert.equal(t.json.sent, 0);
  const rows = (await fake.db.query('SELECT 1 FROM push_subscriptions WHERE endpoint = $1', [`${fake.url}/push/owner-phone`])).rows;
  assert.equal(rows.length, 0);
});
await check('dunning: overdue list and recorded reminders', async () => {
  await fake.db.query("UPDATE invoices SET due_date = '2020-01-01' WHERE id = $1", [ids.invoice]);
  const o = await call('GET', '/invoices/overdue', { token: member });
  expect(o, 200);
  const row = o.json.find((x: { invoice: { id: string } }) => x.invoice.id === ids.invoice);
  assert.ok(row, 'overdue invoice listed');
  assert.ok(row.days_late > 365);
  assert.equal(row.reminders.length, 0);
  expect(await call('POST', `/invoices/${ids.invoice}/reminders`, { token: owner, body: { level: 4 } }), 422);
  const r = await call('POST', `/invoices/${ids.invoice}/reminders`, { token: owner, body: { level: 1, note: 'Envoyé par e-mail' } });
  expect(r, 201);
  assert.equal(r.json.length, 1);
  assert.equal((await call('GET', '/invoices/overdue', { token: owner })).json.find((x: { invoice: { id: string } }) => x.invoice.id === ids.invoice).reminders[0].level, 1);
  const d = await call('GET', `/invoices/${ids.invoice}`, { token: owner });
  assert.equal(d.json.reminders.length, 1);
  assert.ok(d.json.activity.some((a: { action: string }) => a.action === 'reminded'));
  await fake.db.query('UPDATE invoices SET due_date = $1 WHERE id = $2', [today, ids.invoice]);
});

console.log('Quotes and time tracking');
await check('quotes: draft, send numbers it, PDF, decline cannot be billed', async () => {
  const d = await call('POST', '/quotes', { token: owner, body: { client_id: ids.client, project_id: ids.project, subject: 'Refonte', issue_date: today, items } });
  expect(d, 201);
  assert.equal(d.json.number, null);
  assert.equal(d.json.total, 72000);
  assert.ok(d.json.valid_until > today, 'default validity');
  expect(await call('POST', '/quotes', { token: owner, body: { client_id: ids.client, issue_date: today, items: [] } }), 422);
  const s = await call('POST', `/quotes/${d.json.id}/send`, { token: owner });
  expect(s, 200);
  assert.equal(s.json.number, `D-${year}-001`);
  assert.equal(s.json.status, 'sent');
  expect(await call('POST', `/quotes/${d.json.id}/send`, { token: owner }), 409);
  expect(await call('DELETE', `/quotes/${d.json.id}`, { token: owner }), 409);
  const pdf = await call('GET', `/quotes/${d.json.id}/pdf`, { token: owner });
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition') ?? '', /Devis-D-/);
  expect(await call('POST', `/quotes/${d.json.id}/status`, { token: owner, body: { status: 'declined' } }), 200);
  expect(await call('POST', `/quotes/${d.json.id}/convert`, { token: owner }), 409);
  expect(await call('PATCH', `/quotes/${d.json.id}`, { token: owner, body: { client_id: ids.client, issue_date: today, items } }), 409);
  ids.declinedQuote = d.json.id;
});
await check('quotes: accept and convert into a draft invoice once', async () => {
  const d = await call('POST', '/quotes', { token: member, body: { client_id: ids.client, issue_date: today, items } });
  await call('POST', `/quotes/${d.json.id}/send`, { token: member });
  const conv = await call('POST', `/quotes/${d.json.id}/convert`, { token: member });
  expect(conv, 201);
  assert.equal(conv.json.quote.status, 'accepted');
  assert.equal(conv.json.quote.invoice_id, conv.json.invoice_id);
  const inv = await call('GET', `/invoices/${conv.json.invoice_id}`, { token: owner });
  assert.equal(inv.json.invoice.status, 'draft');
  assert.equal(inv.json.invoice.items.length, 2);
  assert.equal(inv.json.invoice.total, 72000);
  assert.match(inv.json.invoice.notes, /Suivant devis D-/);
  expect(await call('POST', `/quotes/${d.json.id}/convert`, { token: member }), 409);
  const dup = await call('POST', `/quotes/${d.json.id}/duplicate`, { token: member });
  expect(dup, 201);
  assert.equal(dup.json.status, 'draft');
  expect(await call('DELETE', `/quotes/${dup.json.id}`, { token: member }), 200);
  expect(await call('DELETE', `/invoices/${conv.json.invoice_id}`, { token: owner }), 200);
  const client = await call('GET', `/clients/${ids.client}`, { token: owner });
  assert.equal(client.json.quotes.length, 2);
  assert.ok((await call('GET', '/quotes', { token: owner })).json.length >= 2);
});
await check('time: manual entries, one timer per person', async () => {
  const m = await call('POST', '/time', { token: owner, body: { project_id: ids.project, date: today, minutes: 90, description: 'Maquettes' } });
  expect(m, 201);
  assert.equal(m.json.billable, true);
  expect(await call('POST', '/time', { token: owner, body: { project_id: ids.project, date: today, minutes: 0 } }), 422);
  expect(await call('POST', '/time', { token: owner, body: { project_id: 'missing', date: today, minutes: 10 } }), 422);
  const t1 = await call('POST', '/time/start', { token: owner, body: { project_id: ids.project, description: 'Intégration' } });
  expect(t1, 201);
  assert.ok(t1.json.started_at);
  assert.equal((await call('GET', '/time/running', { token: owner })).json.id, t1.json.id);
  assert.equal((await call('GET', '/time/running', { token: member })).json, null);
  // Pretend it ran for 30 minutes, then starting another timer stops it.
  await fake.db.query("UPDATE time_entries SET started_at = to_char((now() - interval '30 minutes') AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') WHERE id = $1", [t1.json.id]);
  const t2 = await call('POST', '/time/start', { token: owner, body: { project_id: ids.project } });
  expect(t2, 201);
  const first = (await call('GET', `/time?project=${ids.project}`, { token: owner })).json.find((e: { id: string }) => e.id === t1.json.id);
  assert.equal(first.started_at, null);
  assert.ok(first.minutes >= 29 && first.minutes <= 31, `minutes ${first.minutes}`);
  const stop = await call('POST', '/time/stop', { token: owner });
  expect(stop, 200);
  assert.equal(stop.json.minutes, 1, 'at least one minute');
  expect(await call('POST', '/time/stop', { token: owner }), 409);
  const nb = await call('PATCH', `/time/${stop.json.id}`, { token: owner, body: { billable: false } });
  assert.equal(nb.json.billable, false);
  ids.timeManual = m.json.id;
});
await check('time: billing puts unbilled hours on a draft invoice', async () => {
  const p = (await call('GET', `/projects/${ids.project}`, { token: owner })).json.time;
  assert.equal(p.unbilled_minutes, 120);
  const r = await call('POST', '/time/invoice', { token: owner, body: { project_id: ids.project, hourly_rate: 5000, detail: 'entries' } });
  expect(r, 201);
  assert.equal(r.json.minutes, 120);
  const inv = (await call('GET', `/invoices/${r.json.invoice_id}`, { token: owner })).json.invoice;
  assert.equal(inv.items.length, 2);
  assert.equal(inv.total, 10000);
  const after = (await call('GET', `/projects/${ids.project}`, { token: owner })).json.time;
  assert.equal(after.unbilled_minutes, 0);
  assert.equal(after.total_minutes, 121);
  expect(await call('POST', '/time/invoice', { token: owner, body: { project_id: ids.project, hourly_rate: 5000, detail: 'total' } }), 409);
  expect(await call('PATCH', `/time/${ids.timeManual}`, { token: owner, body: { minutes: 30 } }), 409);
  expect(await call('PATCH', `/time/${ids.timeManual}`, { token: owner, body: { description: 'Maquettes v2' } }), 200);
  expect(await call('DELETE', `/time/${ids.timeManual}`, { token: owner }), 409);
  expect(await call('DELETE', `/invoices/${r.json.invoice_id}`, { token: owner }), 200);
  // Deleting the draft frees the hours again.
  assert.equal((await call('GET', `/projects/${ids.project}`, { token: owner })).json.time.unbilled_minutes, 120);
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
await check('stickies: checklists shared by the studio, kept out of the journal', async () => {
  const a = await call('POST', '/stickies', { token: owner, body: { title: 'Cette semaine', items: [{ id: 'a', text: 'Appeler Acme', done: false }] } });
  expect(a, 201);
  assert.equal(a.json.color, 'yellow');
  const b = await call('POST', '/stickies', { token: member, body: { color: 'blue' } });
  expect(b, 201);
  const list = (await call('GET', '/stickies', { token: owner })).json;
  assert.deepEqual(list.map((s: { id: string }) => s.id).slice(0, 2), [b.json.id, a.json.id], 'newest first');
  const done = await call('PATCH', `/stickies/${a.json.id}`, { token: member, body: { items: [{ id: 'a', text: 'Appeler Acme', done: true }] } });
  expect(done, 200);
  assert.equal(done.json.items[0].done, true);
  assert.equal(done.json.title, 'Cette semaine');
  expect(await call('PATCH', `/stickies/${a.json.id}`, { token: owner, body: { color: 'orange' } }), 422);
  expect(await call('PATCH', `/stickies/${a.json.id}`, { token: owner, body: { items: [{ id: 'x', text: 'x'.repeat(201), done: false }] } }), 422);
  expect(await call('DELETE', `/stickies/${b.json.id}`, { token: owner }), 200);
  expect(await call('PATCH', `/stickies/${b.json.id}`, { token: owner, body: { title: 'x' } }), 404);
  const journal = await fake.db.query<{ n: number }>("SELECT count(*)::int AS n FROM activity WHERE entity_type = 'sticky'");
  assert.equal(journal.rows[0].n, 0);
});
await check('every mutation was broadcast', async () => {
  const changes = fake.broadcasts.filter((b) => b.event === 'change');
  assert.ok(changes.length > 40, `only ${changes.length}`);
  // Setup happens before any client id exists; due reminders come from the cron, not a browser.
  const fromBrowser = changes.filter((b) => {
    const p = b.payload as { action: string; entity: string };
    return p.action !== 'setup' && !(p.entity === 'reminder' && p.action === 'due');
  });
  assert.ok(fromBrowser.every((b) => (b.payload as { origin: string }).origin === 'smoke'));
});

await sql.end({ timeout: 5 });
await fake.stop();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
