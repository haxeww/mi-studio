// Settings and backups. Realtime goes through Supabase Realtime (see web/src/lib/realtime.ts).
import { invoicingSettingsSchema, studioSettingsSchema, type InvoicingSettings, type StudioSettings } from '../../shared/schemas.ts';
import type { Settings } from '../../shared/types.ts';
import { all, getSetting, run, setSetting, tx } from '../db.ts';
import { record } from '../lib/audit.ts';
import { requireOwner } from '../lib/auth.ts';
import { createBackup, listBackups, readBackup } from '../lib/backup.ts';
import { body, HttpError, notFound, router } from '../lib/http.ts';
import { formatInvoiceNumber, peekNextNumber } from './invoices.ts';

export const systemRoutes = router();

// Settings
async function readSettings(): Promise<Settings> {
  const year = new Date().getFullYear();
  return {
    studio: (await getSetting<StudioSettings>('studio'))!,
    invoicing: { ...(await getSetting<InvoicingSettings>('invoicing'))!, next_number: (await peekNextNumber(year)).seq, year },
  };
}

systemRoutes.get('/settings', async (c) => c.json(await readSettings()));

systemRoutes.put('/settings/studio', async (c) => {
  requireOwner(c);
  const data = await body(c, studioSettingsSchema);
  await setSetting('studio', data, c.get('user').id);
  await record(c, { action: 'updated', entity: 'settings', id: 'studio', label: 'Informations du studio', coalesce: true });
  return c.json(await readSettings());
});

systemRoutes.put('/settings/invoicing', async (c) => {
  requireOwner(c);
  const { next_number, ...data } = await body(c, invoicingSettingsSchema);
  const year = new Date().getFullYear();
  await tx(async () => {
    if (next_number !== undefined) {
      // Never allow re-using a number already issued this year.
      const used = (await all<{ number: string }>(
        "SELECT number FROM invoices WHERE number IS NOT NULL AND substr(issue_date, 1, 4) = ?",
        String(year),
      )).map((r) => Number(r.number.match(/(\d+)$/)?.[1] ?? 0));
      const maxUsed = used.length ? Math.max(...used) : 0;
      if (next_number <= maxUsed) {
        throw new HttpError(422, `Le numéro ${formatInvoiceNumber(data.prefix, year, maxUsed)} est déjà attribué`, {
          next_number: `Doit être supérieur à ${maxUsed}`,
        });
      }
      await run(
        'INSERT INTO counters (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        `invoice:${year}`,
        next_number - 1,
      );
    }
    await setSetting('invoicing', data, c.get('user').id);
  });
  await record(c, { action: 'updated', entity: 'settings', id: 'invoicing', label: 'Paramètres de facturation', coalesce: true });
  return c.json(await readSettings());
});

// Backups (owner only)
systemRoutes.get('/backups', async (c) => {
  requireOwner(c);
  return c.json(await listBackups());
});

systemRoutes.post('/backups', async (c) => {
  requireOwner(c);
  const b = await createBackup(true);
  await record(c, { action: 'backup', entity: 'settings', id: 'backup', label: b.name });
  return c.json(b, 201);
});

systemRoutes.get('/backups/:name', async (c) => {
  requireOwner(c);
  const name = c.req.param('name');
  const file = await readBackup(name);
  if (!file?.body) throw notFound('Sauvegarde');
  await record(c, { action: 'backup_download', entity: 'settings', id: 'backup', label: name });
  c.header('Content-Type', 'application/json');
  c.header('Content-Disposition', `attachment; filename="${name}"`);
  const length = file.headers.get('content-length');
  if (length) c.header('Content-Length', length);
  return c.body(file.body);
});
