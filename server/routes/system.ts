// Settings, backups and the realtime channel.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { invoicingSettingsSchema, studioSettingsSchema, type InvoicingSettings, type StudioSettings } from '../../shared/schemas.ts';
import type { Settings } from '../../shared/types.ts';
import { all, getSetting, run, setSetting, tx } from '../db.ts';
import { env } from '../env.ts';
import { record } from '../lib/audit.ts';
import { requireOwner } from '../lib/auth.ts';
import { createBackup, isBackupName, listBackups } from '../lib/backup.ts';
import { body, HttpError, notFound, router } from '../lib/http.ts';
import { broadcast, hub } from '../lib/realtime.ts';
import { newId } from '../lib/util.ts';
import { formatInvoiceNumber, peekNextNumber } from './invoices.ts';

export const systemRoutes = router();

// Settings
function readSettings(): Settings {
  const year = new Date().getFullYear();
  return {
    studio: getSetting<StudioSettings>('studio')!,
    invoicing: { ...getSetting<InvoicingSettings>('invoicing')!, next_number: peekNextNumber(year).seq, year },
  };
}

systemRoutes.get('/settings', (c) => c.json(readSettings()));

systemRoutes.put('/settings/studio', async (c) => {
  requireOwner(c);
  const data = await body(c, studioSettingsSchema);
  setSetting('studio', data, c.get('user').id);
  record(c, { action: 'updated', entity: 'settings', id: 'studio', label: 'Informations du studio', coalesce: true });
  return c.json(readSettings());
});

systemRoutes.put('/settings/invoicing', async (c) => {
  requireOwner(c);
  const { next_number, ...data } = await body(c, invoicingSettingsSchema);
  const year = new Date().getFullYear();
  tx(() => {
    if (next_number !== undefined) {
      // Never allow re-using a number already issued this year.
      const used = all<{ number: string }>(
        "SELECT number FROM invoices WHERE number IS NOT NULL AND substr(issue_date, 1, 4) = ?",
        String(year),
      ).map((r) => Number(r.number.match(/(\d+)$/)?.[1] ?? 0));
      const maxUsed = used.length ? Math.max(...used) : 0;
      if (next_number <= maxUsed) {
        throw new HttpError(422, `Le numéro ${formatInvoiceNumber(data.prefix, year, maxUsed)} est déjà attribué`, {
          next_number: `Doit être supérieur à ${maxUsed}`,
        });
      }
      run(
        'INSERT INTO counters (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        `invoice:${year}`,
        next_number - 1,
      );
    }
    setSetting('invoicing', data, c.get('user').id);
  });
  record(c, { action: 'updated', entity: 'settings', id: 'invoicing', label: 'Paramètres de facturation', coalesce: true });
  return c.json(readSettings());
});

// Backups (owner only)
systemRoutes.get('/backups', (c) => {
  requireOwner(c);
  return c.json(listBackups());
});

systemRoutes.post('/backups', (c) => {
  requireOwner(c);
  const b = createBackup(true);
  record(c, { action: 'backup', entity: 'settings', id: 'backup', label: b.name });
  return c.json(b, 201);
});

systemRoutes.get('/backups/:name', (c) => {
  requireOwner(c);
  const name = c.req.param('name');
  if (!isBackupName(name)) throw notFound('Sauvegarde');
  const p = path.join(env.backupsDir, name);
  if (!fs.existsSync(p)) throw notFound('Sauvegarde');
  record(c, { action: 'backup_download', entity: 'settings', id: 'backup', label: name });
  c.header('Content-Type', 'application/octet-stream');
  c.header('Content-Disposition', `attachment; filename="${name}"`);
  c.header('Content-Length', String(fs.statSync(p).size));
  return c.body(Readable.toWeb(fs.createReadStream(p)) as ReadableStream);
});

// Realtime (Server-Sent Events)
systemRoutes.get('/realtime', (c) => {
  const user = c.get('user');
  const clientId = c.get('clientId') ?? newId();
  c.header('X-Accel-Buffering', 'no');
  c.header('Cache-Control', 'no-cache, no-transform');
  return streamSSE(c, async (stream) => {
    const id = newId();
    hub.add({
      id,
      userId: user.id,
      clientId,
      send: (event, data) => {
        stream.writeSSE({ event, data: JSON.stringify(data) }).catch(() => hub.remove(id));
      },
    });
    stream.onAbort(() => hub.remove(id));
    await stream.writeSSE({ event: 'hello', data: JSON.stringify({ presence: hub.presence() }), retry: 3000 });
    while (!stream.aborted && !stream.closed) {
      await stream.sleep(25_000);
      if (stream.aborted) break;
      // A named event (not a comment) so clients can tell a live stream from one a phone
      // silently dropped while the app was in the background.
      await stream.writeSSE({ event: 'ping', data: '1' }).catch(() => stream.abort());
    }
    hub.remove(id);
  });
});

const presenceSchema = z.object({
  path: z.string().max(300).nullable(),
  label: z.string().max(200).nullable(),
});
systemRoutes.post('/realtime/presence', async (c) => {
  const data = await body(c, presenceSchema);
  const clientId = c.get('clientId');
  if (clientId) hub.setLocation(clientId, c.get('user').id, data.path, data.label);
  return c.json({ ok: true });
});

const cursorSchema = z.object({
  sheetId: z.string().max(64),
  r: z.number().int().min(0).max(4999),
  c: z.number().int().min(0).max(199),
});
systemRoutes.post('/realtime/cursor', async (c) => {
  const data = await body(c, cursorSchema);
  broadcast('cursor', { ...data, user_id: c.get('user').id, origin: c.get('clientId') });
  return c.json({ ok: true });
});
