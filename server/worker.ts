// Cloudflare Workers entry. Static assets (dist/) are served by the platform; only /api/* runs here.
import { app } from './app.ts';
import { createClient, ensureSchema, withScope, type Sql } from './db.ts';
import { configure, type Bindings } from './env.ts';
import { createBackup } from './lib/backup.ts';
import { processDueReminders } from './lib/reminders.ts';

const BACKUP_CRON = '30 2 * * *';

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

/** A connection belongs to the request that opened it: one client per invocation. */
async function scoped<T>(bindings: Bindings, ctx: ExecutionContext, fn: () => Promise<T>): Promise<T> {
  configure(bindings);
  const sql: Sql = createClient(bindings.DATABASE_URL);
  const pending: Promise<unknown>[] = [];
  try {
    return await withScope(sql, (task) => pending.push(task), async () => {
      await ensureSchema();
      return fn();
    });
  } finally {
    // Background tasks (realtime broadcasts, last-seen updates) finish before the socket closes.
    ctx.waitUntil(Promise.allSettled(pending).then(() => sql.end({ timeout: 5 })));
  }
}

export default {
  fetch(request: Request, bindings: Bindings, ctx: ExecutionContext) {
    return scoped(bindings, ctx, async () => app.fetch(request, bindings, ctx as unknown as Parameters<typeof app.fetch>[2]));
  },

  /** Cron Triggers (wrangler.jsonc): the nightly backup, and due reminders every minute. */
  scheduled(controller: { cron: string }, bindings: Bindings, ctx: ExecutionContext) {
    ctx.waitUntil(
      scoped(bindings, ctx, async () => {
        if (controller.cron === BACKUP_CRON) {
          const b = await createBackup(false);
          console.log(`[backup] ${b.name} (${Math.round(b.size / 1024)} KB)`);
        } else {
          const pushed = await processDueReminders();
          if (pushed) console.log(`[reminders] ${pushed} notification(s)`);
        }
      }),
    );
  },
};
