// Ordered schema migrations. Never edit a shipped migration: append a new one.
// Applied versions are recorded in schema_migrations.
//
// Conventions kept from the first (SQLite) version so row mappers stay simple:
// ids are short random TEXT keys (users.id is the Supabase Auth uuid as text), dates and
// timestamps are ISO-8601 TEXT, flags are INTEGER 0/1, money is INTEGER cents.

export const migrations: string[] = [
  /* 1: initial schema */ `
  CREATE TABLE users (
    id           TEXT PRIMARY KEY,
    email        TEXT NOT NULL,
    name         TEXT NOT NULL,
    role         TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
    color        TEXT NOT NULL DEFAULT '#6a4cff',
    active       INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT NOT NULL,
    last_seen_at TEXT
  );
  CREATE UNIQUE INDEX idx_users_email ON users (lower(email));

  CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT
  );

  CREATE TABLE counters (
    key   TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );

  CREATE TABLE categories (
    id            TEXT PRIMARY KEY,
    scope         TEXT NOT NULL CHECK (scope IN ('project','note','vault')),
    name          TEXT NOT NULL,
    color         TEXT NOT NULL,
    is_web        INTEGER NOT NULL DEFAULT 0,
    default_price INTEGER,
    position      DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL
  );
  CREATE INDEX idx_categories_scope ON categories (scope, position);

  CREATE TABLE clients (
    id                 TEXT PRIMARY KEY,
    first_name         TEXT,
    last_name          TEXT,
    company            TEXT,
    email              TEXT,
    phone              TEXT,
    address            TEXT,
    postal_code        TEXT,
    city               TEXT,
    country            TEXT,
    siret              TEXT,
    website            TEXT,
    first_contact_date TEXT,
    status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('lead','active','inactive')),
    source             TEXT,
    notes              TEXT,
    created_by         TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_by         TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
  );

  CREATE TABLE projects (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    client_id      TEXT NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
    category_id    TEXT REFERENCES categories (id) ON DELETE SET NULL,
    description    TEXT,
    price          INTEGER,
    start_date     TEXT,
    due_date       TEXT,
    delivered_date TEXT,
    status         TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','waiting','done','cancelled')),
    internal_notes TEXT,
    is_web         INTEGER NOT NULL DEFAULT 0,
    position       DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_by     TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_by     TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX idx_projects_client ON projects (client_id);
  CREATE INDEX idx_projects_status ON projects (status);
  CREATE INDEX idx_projects_category ON projects (category_id);

  CREATE TABLE project_web (
    project_id           TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
    domain               TEXT,
    registrar            TEXT,
    domain_purchase_date TEXT,
    domain_expiry_date   TEXT,
    host                 TEXT,
    site_url             TEXT,
    cms                  TEXT,
    tech_notes           TEXT,
    updated_at           TEXT NOT NULL
  );

  CREATE TABLE invoices (
    id              TEXT PRIMARY KEY,
    number          TEXT UNIQUE,
    client_id       TEXT NOT NULL REFERENCES clients (id) ON DELETE RESTRICT,
    project_id      TEXT REFERENCES projects (id) ON DELETE SET NULL,
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','paid','cancelled')),
    subject         TEXT,
    issue_date      TEXT NOT NULL,
    due_date        TEXT,
    payment_method  TEXT,
    notes           TEXT,
    subtotal        INTEGER NOT NULL DEFAULT 0,
    vat_total       INTEGER NOT NULL DEFAULT 0,
    total           INTEGER NOT NULL DEFAULT 0,
    paid_total      INTEGER NOT NULL DEFAULT 0,
    issued_at       TEXT,
    paid_at         TEXT,
    cancelled_at    TEXT,
    client_snapshot TEXT,
    created_by      TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_by      TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  );
  CREATE INDEX idx_invoices_client ON invoices (client_id);
  CREATE INDEX idx_invoices_project ON invoices (project_id);
  CREATE INDEX idx_invoices_issue ON invoices (issue_date);

  CREATE TABLE invoice_items (
    id          TEXT PRIMARY KEY,
    invoice_id  TEXT NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
    position    INTEGER NOT NULL,
    description TEXT NOT NULL,
    quantity    DOUBLE PRECISION NOT NULL,
    unit_price  INTEGER NOT NULL,
    vat_rate    DOUBLE PRECISION NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_items_invoice ON invoice_items (invoice_id);

  CREATE TABLE payments (
    id         TEXT PRIMARY KEY,
    invoice_id TEXT NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
    amount     INTEGER NOT NULL,
    date       TEXT NOT NULL,
    method     TEXT NOT NULL,
    reference  TEXT,
    note       TEXT,
    created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_payments_invoice ON payments (invoice_id);
  CREATE INDEX idx_payments_date ON payments (date);

  CREATE TABLE documents (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    file_key      TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime          TEXT NOT NULL,
    size          INTEGER NOT NULL,
    kind          TEXT NOT NULL DEFAULT 'other'
                  CHECK (kind IN ('quote','invoice','contract','client_file','creative','admin','other')),
    client_id     TEXT REFERENCES clients (id) ON DELETE SET NULL,
    project_id    TEXT REFERENCES projects (id) ON DELETE SET NULL,
    invoice_id    TEXT REFERENCES invoices (id) ON DELETE SET NULL,
    description   TEXT,
    uploaded_by   TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );
  CREATE INDEX idx_documents_client ON documents (client_id);
  CREATE INDEX idx_documents_project ON documents (project_id);
  CREATE INDEX idx_documents_invoice ON documents (invoice_id);

  CREATE TABLE notes (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL DEFAULT '',
    content     TEXT NOT NULL DEFAULT '[]',
    category_id TEXT REFERENCES categories (id) ON DELETE SET NULL,
    pinned      INTEGER NOT NULL DEFAULT 0,
    client_id   TEXT REFERENCES clients (id) ON DELETE SET NULL,
    project_id  TEXT REFERENCES projects (id) ON DELETE SET NULL,
    version     INTEGER NOT NULL DEFAULT 1,
    created_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX idx_notes_client ON notes (client_id);
  CREATE INDEX idx_notes_project ON notes (project_id);

  CREATE TABLE sheets (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    position   DOUBLE PRECISION NOT NULL DEFAULT 0,
    row_count  INTEGER NOT NULL DEFAULT 100,
    col_count  INTEGER NOT NULL DEFAULT 26,
    col_widths TEXT NOT NULL DEFAULT '{}',
    header_row INTEGER NOT NULL DEFAULT 1,
    created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_by TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE sheet_cells (
    sheet_id   TEXT NOT NULL REFERENCES sheets (id) ON DELETE CASCADE,
    r          INTEGER NOT NULL,
    c          INTEGER NOT NULL,
    v          TEXT NOT NULL DEFAULT '',
    f          TEXT,
    updated_by TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (sheet_id, r, c)
  );

  CREATE TABLE events (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    type        TEXT NOT NULL DEFAULT 'meeting' CHECK (type IN ('meeting','task','reminder','other')),
    date        TEXT NOT NULL,
    start_time  TEXT,
    end_time    TEXT,
    client_id   TEXT REFERENCES clients (id) ON DELETE SET NULL,
    project_id  TEXT REFERENCES projects (id) ON DELETE SET NULL,
    description TEXT,
    location    TEXT,
    done        INTEGER NOT NULL DEFAULT 0,
    created_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX idx_events_date ON events (date);

  CREATE TABLE vault_entries (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    url         TEXT,
    description TEXT,
    category_id TEXT REFERENCES categories (id) ON DELETE SET NULL,
    client_id   TEXT REFERENCES clients (id) ON DELETE SET NULL,
    project_id  TEXT REFERENCES projects (id) ON DELETE SET NULL,
    secret      TEXT NOT NULL,                -- AES-256-GCM ciphertext produced in the browser
    created_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );

  CREATE TABLE activity (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     TEXT REFERENCES users (id) ON DELETE SET NULL,
    action      TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id   TEXT,
    label       TEXT,
    meta        TEXT,
    client_id   TEXT,
    project_id  TEXT,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX idx_activity_created ON activity (created_at);
  CREATE INDEX idx_activity_entity ON activity (entity_type, entity_id);
  CREATE INDEX idx_activity_client ON activity (client_id);
  CREATE INDEX idx_activity_project ON activity (project_id);

  -- Only the Worker (table owner) reads and writes these tables. The Data API (PostgREST) is
  -- reachable with the public key: RLS without any policy, plus no grants, keeps it shut.
  DO $$
  DECLARE t text;
  BEGIN
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
      REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
    END IF;
  END $$;

  -- Supabase only (skipped on a bare Postgres, as in tests).
  DO $$
  BEGIN
    IF to_regclass('realtime.messages') IS NOT NULL THEN
      CREATE SCHEMA IF NOT EXISTS private;
      CREATE OR REPLACE FUNCTION private.is_active_member() RETURNS boolean
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
        AS 'SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.id = (SELECT auth.uid())::text AND u.active = 1)';
      REVOKE ALL ON FUNCTION private.is_active_member() FROM PUBLIC;
      GRANT USAGE ON SCHEMA private TO authenticated;
      GRANT EXECUTE ON FUNCTION private.is_active_member() TO authenticated;

      -- Private channel "studio": only active members may join, listen and send (presence, cursors).
      CREATE POLICY "studio members receive" ON realtime.messages FOR SELECT TO authenticated
        USING (realtime.topic() = 'studio' AND private.is_active_member());
      CREATE POLICY "studio members send" ON realtime.messages FOR INSERT TO authenticated
        WITH CHECK (realtime.topic() = 'studio' AND private.is_active_member());
    END IF;

    IF to_regclass('storage.buckets') IS NOT NULL THEN
      INSERT INTO storage.buckets (id, name, public, file_size_limit)
      VALUES ('documents', 'documents', false, 52428800), ('backups', 'backups', false, NULL)
      ON CONFLICT (id) DO NOTHING;
    END IF;
  END $$;
  `,

  /* 2: whiteboards (Excalidraw scenes, merged element by element) */ `
  CREATE TABLE drawings (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    position   DOUBLE PRECISION NOT NULL DEFAULT 0,
    background TEXT NOT NULL DEFAULT '#ffffff',
    created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_by TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- One row per element; the highest version wins (ties: lowest nonce), as in Excalidraw's own
  -- reconciliation. Deleted elements stay as tombstones so stale edits cannot resurrect them.
  CREATE TABLE drawing_elements (
    drawing_id    TEXT NOT NULL REFERENCES drawings (id) ON DELETE CASCADE,
    id            TEXT NOT NULL,
    version       INTEGER NOT NULL,
    version_nonce BIGINT NOT NULL,
    deleted       BOOLEAN NOT NULL DEFAULT false,
    data          JSONB NOT NULL,
    updated_at    TEXT NOT NULL,
    PRIMARY KEY (drawing_id, id)
  );

  -- Pasted images, immutable once added.
  CREATE TABLE drawing_files (
    drawing_id TEXT NOT NULL REFERENCES drawings (id) ON DELETE CASCADE,
    id         TEXT NOT NULL,
    mime_type  TEXT NOT NULL,
    data_url   TEXT NOT NULL,
    created    BIGINT NOT NULL,
    PRIMARY KEY (drawing_id, id)
  );

  ALTER TABLE drawings ENABLE ROW LEVEL SECURITY;
  ALTER TABLE drawing_elements ENABLE ROW LEVEL SECURITY;
  ALTER TABLE drawing_files ENABLE ROW LEVEL SECURITY;
  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON drawings, drawing_elements, drawing_files FROM anon, authenticated;
    END IF;
  END $$;
  `,

  /* 3: more than one e-mail and phone per client (the main ones stay in email / phone) */ `
  ALTER TABLE clients
    ADD COLUMN extra_emails TEXT NOT NULL DEFAULT '[]',
    ADD COLUMN extra_phones TEXT NOT NULL DEFAULT '[]';
  `,

  /* 4: team chat, reminders with notifications, payment reminders, push subscriptions */ `
  CREATE TABLE messages (
    id         TEXT PRIMARY KEY,
    user_id    TEXT REFERENCES users (id) ON DELETE SET NULL,
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    edited_at  TEXT
  );
  CREATE INDEX idx_messages_created ON messages (created_at);

  -- Where each person stopped reading the chat.
  CREATE TABLE message_reads (
    user_id      TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    last_read_at TEXT NOT NULL
  );

  -- Reminders are calendar events of type 'reminder': who they are for, and whether the
  -- due-time notification went out (date + start_time, Europe/Paris; 09:00 without a time).
  ALTER TABLE events
    ADD COLUMN assignee_id TEXT REFERENCES users (id) ON DELETE SET NULL,
    ADD COLUMN notified_at TEXT;
  CREATE INDEX idx_events_due ON events (date) WHERE type = 'reminder' AND done = 0 AND notified_at IS NULL;

  -- Payment reminders sent for an invoice (the e-mail itself goes from the user's mailbox).
  CREATE TABLE invoice_reminders (
    id         TEXT PRIMARY KEY,
    invoice_id TEXT NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
    level      INTEGER NOT NULL,
    note       TEXT,
    sent_at    TEXT NOT NULL,
    created_by TEXT REFERENCES users (id) ON DELETE SET NULL
  );
  CREATE INDEX idx_invoice_reminders_invoice ON invoice_reminders (invoice_id);

  -- Web Push subscriptions, one per installed app / browser.
  CREATE TABLE push_subscriptions (
    endpoint   TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    user_agent TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_push_user ON push_subscriptions (user_id);

  ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
  ALTER TABLE message_reads ENABLE ROW LEVEL SECURITY;
  ALTER TABLE invoice_reminders ENABLE ROW LEVEL SECURITY;
  ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON messages, message_reads, invoice_reminders, push_subscriptions FROM anon, authenticated;
    END IF;
  END $$;
  `,
  /* 5: quotes and time tracking */ `
  CREATE TABLE quotes (
    id              TEXT PRIMARY KEY,
    number          TEXT UNIQUE,
    client_id       TEXT NOT NULL REFERENCES clients (id) ON DELETE RESTRICT,
    project_id      TEXT REFERENCES projects (id) ON DELETE SET NULL,
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','declined')),
    subject         TEXT,
    issue_date      TEXT NOT NULL,
    valid_until     TEXT,
    notes           TEXT,
    subtotal        INTEGER NOT NULL DEFAULT 0,
    vat_total       INTEGER NOT NULL DEFAULT 0,
    total           INTEGER NOT NULL DEFAULT 0,
    sent_at         TEXT,
    decided_at      TEXT,
    invoice_id      TEXT REFERENCES invoices (id) ON DELETE SET NULL,
    client_snapshot TEXT,
    created_by      TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_by      TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  );
  CREATE INDEX idx_quotes_client ON quotes (client_id);
  CREATE INDEX idx_quotes_project ON quotes (project_id);

  CREATE TABLE quote_items (
    id          TEXT PRIMARY KEY,
    quote_id    TEXT NOT NULL REFERENCES quotes (id) ON DELETE CASCADE,
    position    INTEGER NOT NULL,
    description TEXT NOT NULL,
    quantity    DOUBLE PRECISION NOT NULL,
    unit_price  INTEGER NOT NULL,
    vat_rate    DOUBLE PRECISION NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_quote_items_quote ON quote_items (quote_id);

  -- Time spent on projects. A running timer has started_at set; stopping it adds the elapsed
  -- minutes. Billed entries point to the invoice they went on.
  CREATE TABLE time_entries (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    user_id     TEXT REFERENCES users (id) ON DELETE SET NULL,
    date        TEXT NOT NULL,
    minutes     INTEGER NOT NULL DEFAULT 0,
    description TEXT,
    billable    INTEGER NOT NULL DEFAULT 1,
    started_at  TEXT,
    invoice_id  TEXT REFERENCES invoices (id) ON DELETE SET NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX idx_time_project ON time_entries (project_id, date);
  CREATE INDEX idx_time_user ON time_entries (user_id, date);
  CREATE UNIQUE INDEX idx_time_running ON time_entries (user_id) WHERE started_at IS NOT NULL;

  ALTER TABLE quotes ENABLE ROW LEVEL SECURITY;
  ALTER TABLE quote_items ENABLE ROW LEVEL SECURITY;
  ALTER TABLE time_entries ENABLE ROW LEVEL SECURITY;
  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON quotes, quote_items, time_entries FROM anon, authenticated;
    END IF;
  END $$;
  `,

  /* 6: sticky notes with short checklists */ `
  -- Items are a small JSON array of { id, text, done }: a post-it is always edited as a whole.
  CREATE TABLE stickies (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL DEFAULT '',
    color      TEXT NOT NULL DEFAULT 'yellow',
    items      TEXT NOT NULL DEFAULT '[]',
    position   INTEGER NOT NULL DEFAULT 0,
    created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_by TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  ALTER TABLE stickies ENABLE ROW LEVEL SECURITY;
  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON stickies FROM anon, authenticated;
    END IF;
  END $$;
  `,
];
