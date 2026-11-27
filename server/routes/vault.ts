// Zero-knowledge vault: secrets are encrypted in the browser (AES-256-GCM, PBKDF2-derived key).
// The server only ever stores ciphertext, KDF parameters and an encrypted verifier.
import { z } from 'zod';
import {
  vaultAccessSchema,
  vaultConfigSchema,
  vaultEntryPatchSchema,
  vaultEntrySchema,
  vaultRekeySchema,
} from '../../shared/schemas.ts';
import type { VaultConfig } from '../../shared/types.ts';
import { all, get, getSetting, insert, run, setSetting, tx, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { requireOwner } from '../lib/auth.ts';
import { body, HttpError, notFound, router } from '../lib/http.ts';
import { mapVault, VAULT_SELECT } from '../lib/queries.ts';
import { newId, nowISO } from '../lib/util.ts';

export const vaultRoutes = router();

type StoredConfig = { salt: string; iterations: number; verifier: string };

const load = (id: string) => {
  const row = get(`${VAULT_SELECT} WHERE v.id = ?`, id);
  return row ? mapVault(row) : null;
};
const ctx = (e: { client_id: string | null; project_id: string | null }) => {
  let clientId = e.client_id;
  if (!clientId && e.project_id) clientId = get<{ client_id: string }>('SELECT client_id FROM projects WHERE id = ?', e.project_id)?.client_id ?? null;
  return { clientId, projectId: e.project_id };
};

vaultRoutes.get('/config', (c) => {
  const cfg = getSetting<StoredConfig>('vault');
  return c.json<VaultConfig>({
    configured: !!cfg,
    salt: cfg?.salt ?? null,
    iterations: cfg?.iterations ?? null,
    verifier: cfg?.verifier ?? null,
  });
});

vaultRoutes.post('/config', async (c) => {
  const data = await body(c, vaultConfigSchema);
  if (getSetting('vault')) throw new HttpError(409, 'Le coffre-fort est déjà initialisé');
  setSetting('vault', data, c.get('user').id);
  record(c, { action: 'vault_setup', entity: 'vault', id: null, label: 'Coffre-fort' });
  return c.json({ ok: true });
});

vaultRoutes.post('/rekey', async (c) => {
  const data = await body(c, vaultRekeySchema);
  if (!getSetting('vault')) throw new HttpError(409, "Le coffre-fort n'est pas initialisé");
  const ids = all<{ id: string }>('SELECT id FROM vault_entries').map((r) => r.id);
  const provided = new Set(data.entries.map((e) => e.id));
  if (ids.length !== provided.size || ids.some((id) => !provided.has(id))) {
    throw new HttpError(409, 'Le coffre a changé pendant l’opération, rechargez et recommencez');
  }
  tx(() => {
    for (const e of data.entries) run('UPDATE vault_entries SET secret = ? WHERE id = ?', e.secret, e.id);
    setSetting('vault', { salt: data.salt, iterations: data.iterations, verifier: data.verifier }, c.get('user').id);
  });
  record(c, { action: 'vault_rekey', entity: 'vault', id: null, label: 'Coffre-fort', meta: { entries: ids.length } });
  return c.json({ ok: true });
});

vaultRoutes.post('/reset', async (c) => {
  requireOwner(c);
  await body(c, z.object({ confirm: z.literal('SUPPRIMER', { error: 'Tapez SUPPRIMER pour confirmer' }) }));
  const { n } = get<{ n: number }>('SELECT COUNT(*) AS n FROM vault_entries')!;
  tx(() => {
    run('DELETE FROM vault_entries');
    run("DELETE FROM settings WHERE key = 'vault'");
  });
  record(c, { action: 'vault_reset', entity: 'vault', id: null, label: 'Coffre-fort', meta: { entries: n } });
  return c.json({ ok: true });
});

vaultRoutes.get('/entries', (c) => {
  const rows = all(`${VAULT_SELECT} ORDER BY v.name COLLATE NOCASE`);
  return c.json(rows.map(mapVault));
});

vaultRoutes.post('/entries', async (c) => {
  const data = await body(c, vaultEntrySchema);
  if (!getSetting('vault')) throw new HttpError(409, "Le coffre-fort n'est pas initialisé");
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  insert('vault_entries', { id, ...data, created_by: user.id, updated_by: user.id, created_at: now, updated_at: now });
  const entry = load(id)!;
  record(c, { action: 'created', entity: 'vault', id, label: entry.name, ...ctx(entry) });
  return c.json(entry, 201);
});

vaultRoutes.patch('/entries/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, vaultEntryPatchSchema);
  if (!load(id)) throw notFound('Accès');
  update('vault_entries', id, { ...data, updated_by: c.get('user').id, updated_at: nowISO() });
  const entry = load(id)!;
  record(c, { action: 'updated', entity: 'vault', id, label: entry.name, coalesce: true, ...ctx(entry) });
  return c.json(entry);
});

vaultRoutes.delete('/entries/:id', (c) => {
  const id = c.req.param('id');
  const entry = load(id);
  if (!entry) throw notFound('Accès');
  run('DELETE FROM vault_entries WHERE id = ?', id);
  record(c, { action: 'deleted', entity: 'vault', id, label: entry.name, ...ctx(entry) });
  return c.json({ ok: true });
});

/** Audit trail for sensitive reads performed in the browser (reveal / copy). */
vaultRoutes.post('/entries/:id/access', async (c) => {
  const id = c.req.param('id');
  const { action } = await body(c, vaultAccessSchema);
  const entry = load(id);
  if (!entry) throw notFound('Accès');
  record(c, { action: `vault_${action}`, entity: 'vault', id, label: entry.name, coalesce: true, ...ctx(entry) });
  return c.json({ ok: true });
});
