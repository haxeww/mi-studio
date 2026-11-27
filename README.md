# MI Studio

Internal workspace for the MI Design studio: clients, projects, invoicing, shared notes and spreadsheets, an encrypted password vault, a calendar and document storage. Runs on desktop and installs on phones as a PWA.

The interface is in French.

## Features

- **CRM**: client records with projects, invoices, payments, documents, notes and credentials on one page.
- **Projects**: kanban and list views, per-project domain and hosting details for web work.
- **Invoicing**: sequential numbering (`MI-YYYY-NNN`) assigned on issue, VAT per rate, partial payments, server-side PDF generation, finance overview.
- **Notes**: block editor with checklists, live sync and three-way merge on concurrent edits.
- **Spreadsheet**: formulas (French and English function names), sort and filter views, TSV clipboard, live cursors.
- **Vault**: client-side encryption (PBKDF2 + AES-256-GCM). The server only stores ciphertext.
- **Calendar, documents, activity log**, light and dark themes.

## Stack

Node.js 24 (native TypeScript), Hono, SQLite via `node:sqlite`, React 19, Vite, TanStack Query, Server-Sent Events. No native dependencies and no external services.

```
server/   API, auth, realtime hub, PDF generation, backups
shared/   zod schemas, types and invoice math used by both sides
web/      React app, service worker template, static assets
deploy/   Docker Compose + Caddy setup and install script
scripts/  maintenance scripts (icon generation)
```

## Development

```bash
npm install
npm run dev        # API on :3000, Vite on :5173
```

Open http://localhost:5173. The first visit shows a setup screen that creates the owner account.

Production build:

```bash
npm run build
npm start          # serves the API and dist/ on :3000
```

## Configuration

Environment variables (see `.env.example`):

| Variable | Description | Default |
|---|---|---|
| `PORT` | HTTP port | `3000` |
| `DATA_DIR` | SQLite database, uploads and backups | `./data` |
| `BACKUP_RETENTION` | Number of daily backups kept | `21` |
| `TRUST_PROXY` | Set to `1` behind a reverse proxy | unset |

## Deployment

Any Ubuntu 22.04/24.04 host works, including the Oracle Cloud free tier. On the server:

```bash
curl -fsSL https://raw.githubusercontent.com/haxeww/mi-studio/main/deploy/install.sh | bash
```

The script installs Docker, opens ports 80 and 443, clones the repository and starts the app behind Caddy, which provisions TLS automatically. Without a domain, it uses `<ip>.sslip.io`. To use your own, point an A record at the server and run the command with `DOMAIN=studio.example.com`.

- Update: `bash ~/mi-studio/deploy/update.sh`
- Data lives in the `mi-data` Docker volume. Backups can also be downloaded from Settings.
- On Oracle Cloud, also allow TCP 80 and 443 in the subnet's security list.

HTTPS is required: the vault relies on Web Crypto, and installing the PWA needs a secure origin.

### Self-hosting on Windows with Tailscale

For a private setup on an always-on PC, reachable only from devices on your tailnet:

1. Clone the repository, then `npm ci && npm run build`.
2. Create `.env` with `PORT=3000`, `HOST=127.0.0.1` and `TRUST_PROXY=1`.
3. Register `deploy/windows/start.ps1` as a scheduled task that runs at logon:
   ```powershell
   $action = New-ScheduledTaskAction -Execute powershell.exe -Argument '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "C:\path\to\mi-studio\deploy\windows\start.ps1"'
   Register-ScheduledTask -TaskName 'MI Studio' -Action $action -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME) -Settings (New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0)
   ```
4. Enable MagicDNS and HTTPS certificates in the Tailscale admin console, then run `tailscale serve --bg 3000`. The app is served at `https://<machine>.<tailnet>.ts.net`.

Server output goes to `data/server.log`.

## Security

- Passwords hashed with scrypt. Sessions are opaque tokens stored hashed, in `httpOnly` / `SameSite=Lax` cookies, with a 30-day sliding expiry.
- CSRF protection via a custom header plus an Origin check. Login rate limiting, strict CSP and security headers.
- Vault entries are encrypted in the browser. The passphrase never leaves the client and cannot be recovered if lost. The vault locks after 10 minutes of inactivity, or after one minute in the background on mobile.
- Uploaded files are served to signed-in users only, under a sandboxing CSP.
- The service worker caches the app shell only. API responses are never cached.

## Scripts

| Command | |
|---|---|
| `npm run typecheck` | TypeScript check |
| `npm run backup` | Create a database snapshot |
| `npm run user:create -- "Name" email password [owner\|member]` | Create a user or reset a password |
| `npm run icons` | Regenerate PWA icons in `web/public/icons` |

## License

Proprietary. All rights reserved.
