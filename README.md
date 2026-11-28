# MI Studio

Internal workspace for the MI Design studio: clients, projects, invoicing, shared notes and spreadsheets, an encrypted password vault, a calendar and document storage. Runs on desktop and installs on phones as a PWA.

The interface is in French.

## Features

- **CRM**: client records with projects, invoices, payments, documents, notes and credentials on one page.
- **Projects**: kanban and list views, per-project domain and hosting details for web work.
- **Invoicing**: sequential numbering (`MI-YYYY-NNN`) assigned on issue, VAT per rate, partial payments, server-side PDF generation, finance overview.
- **Notes**: block editor with checklists, live sync and three-way merge on concurrent edits.
- **Spreadsheet**: formulas (French and English function names), sort and filter views, TSV clipboard, live cursors.
- **Drawings**: shared whiteboards built on [Excalidraw](https://github.com/excalidraw/excalidraw), merged element by element so several people can draw at once, with live pointers.
- **Vault**: client-side encryption (PBKDF2 + AES-256-GCM). The server only stores ciphertext.
- **Calendar, documents, activity log**, light and dark themes.

## Stack

- **API**: Hono on Cloudflare Workers (static assets for the SPA, the Worker only runs for `/api/*`).
- **Data**: Supabase Postgres through the transaction pooler, with [postgres.js](https://github.com/porsager/postgres).
- **Auth**: Supabase Auth. The browser signs in with supabase-js; the Worker verifies access tokens against the project's JWKS.
- **Realtime**: Supabase Realtime, one private channel. The API broadcasts every change; presence and spreadsheet cursors go peer to peer.
- **Files and backups**: private Supabase Storage buckets, always proxied by the API.
- **Client**: React 19, Vite, TanStack Query, zod schemas shared with the server.

```
server/   API (app.ts), Worker and Node entries, auth, Supabase clients, PDF generation, backups
shared/   zod schemas, types and invoice math used by both sides
web/      React app, service worker template, static assets
test/     end-to-end checks against a local Postgres and fake Supabase services
scripts/  maintenance scripts (icon generation)
```

## Development

Copy `.env.example` to `.env` and fill in the Supabase values (a separate development project is a good idea), then:

```bash
npm install
npm run dev          # API on :3000 (Node), Vite on :5173
npm run dev:worker   # or: build, then run the real Worker locally with wrangler (reads .dev.vars)
```

Open http://localhost:5173. The first visit shows a setup screen that creates the owner account.

Migrations run automatically on the first request (`server/migrations.ts`, applied versions in `schema_migrations`).

## Tests

```bash
npm test               # ~50 API checks on PGlite + fake Auth/Storage/Realtime, no network
npm run test:worker    # the built Worker in workerd (wrangler dev), same fakes
```

## Configuration

| Name | Where | |
|---|---|---|
| `SUPABASE_URL` | `wrangler.jsonc` vars | Project URL. Also baked into the client build and its CSP. |
| `SUPABASE_PUBLISHABLE_KEY` | `wrangler.jsonc` vars | Public key used by the browser for Auth and Realtime. |
| `DATABASE_URL` | secret | Pooler connection string, transaction mode (port 6543). |
| `SUPABASE_SECRET_KEY` | secret | Server key: Auth admin API, Storage, Realtime broadcasts. |
| `BACKUP_RETENTION` | vars (optional) | Daily backups kept, default `21`. |

For local runs the same names go in `.env` (Node) or `.dev.vars` (wrangler).

## Deployment

One-time Supabase setup:

1. Authentication → Sign In / Providers: turn off **Allow new users to sign up**. Accounts are created from the app only.
2. Realtime → Settings: turn off **Allow public access**, so only the private channel works.
3. Settings → Data API: the app never uses it, so it can be disabled. Tables have RLS enabled with no policy either way.

Then:

```bash
npx wrangler login
npx wrangler secret put DATABASE_URL
npx wrangler secret put SUPABASE_SECRET_KEY
npm run deploy
```

The app is served at `https://mi-studio.<account>.workers.dev`. Open it right away and create the owner account: until then the setup screen is open to anyone who finds the address.

A Cron Trigger exports every table to JSON in the `backups` bucket each night (Settings → Sauvegardes lists and downloads them). Uploaded documents live in the `documents` bucket.

## Security

- Passwords are handled by Supabase Auth. Deactivating a member bans the account and deletes its sessions; revoked sessions stop working on the next request, not when their token expires.
- Tokens travel as a Bearer header. A copy in a `SameSite=Strict` cookie scoped to `/api` authenticates plain GET navigations (images, previews, downloads) only.
- CSRF protection via a custom header plus an Origin check. Strict CSP and security headers (`dist/_headers` for pages).
- The browser never reads the database: RLS without policies and no grants for `anon`/`authenticated`. The Realtime channel is limited by RLS to active members.
- Vault entries are encrypted in the browser. The passphrase never leaves the client and cannot be recovered if lost. The vault locks after 10 minutes of inactivity, or after one minute in the background on mobile.
- Uploaded files are served to signed-in users only, under a sandboxing CSP.
- The service worker caches the app shell only. API responses are never cached.

## Scripts

| Command | |
|---|---|
| `npm run deploy` | Build and deploy to Cloudflare |
| `npm run typecheck` | TypeScript check |
| `npm test` / `npm run test:worker` | End-to-end checks |
| `npm run icons` | Regenerate PWA icons in `web/public/icons` |

## License

Proprietary. All rights reserved.
