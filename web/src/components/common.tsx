// Domain components shared across pages.
import { AlertCircle, Ban, CheckCircle2, ChevronLeft, Clock, FileText, Menu as MenuIcon, Search, Send, XCircle } from 'lucide-react';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  CLIENT_STATUS_LABEL,
  INVOICE_STATUS_LABEL,
  PROJECT_STATUS_LABEL,
  PROJECT_STATUSES,
  QUOTE_STATUS_LABEL,
  type ClientStatus,
  type InvoiceDisplayStatus,
  type QuoteDisplayStatus,
  type ProjectStatus,
} from '../../../shared/constants.ts';
import type { Activity, Category, Client } from '../../../shared/types.ts';
import { activityHref, describeActivity } from '../lib/activity.ts';
import { clientName, dueLabel, moneyParts, relative } from '../lib/format.ts';
import { useCategories, useClients, useProjects, useUserMap } from '../lib/queries.ts';
import { Combobox, type ComboOption } from './ui/combobox.tsx';
import { Avatar, MonoMark, Pill } from './ui/display.tsx';
import { Menu } from './ui/overlay.tsx';

// Shell context (mobile navigation)
export const ShellContext = createContext<{ openNav: () => void; openSearch: () => void }>({ openNav: () => {}, openSearch: () => {} });

export function PageHeader({ title, actions, children }: { title?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  const { openNav, openSearch } = useContext(ShellContext);
  return (
    <header className="ph">
      <button type="button" className="icon-btn ph-menu" onClick={openNav} aria-label="Ouvrir la navigation">
        <MenuIcon aria-hidden />
      </button>
      <div className="ph-title">{title}</div>
      {children}
      <div className="ph-actions">
        <button type="button" className="icon-btn ph-search" onClick={openSearch} aria-label="Rechercher">
          <Search aria-hidden />
        </button>
        {actions}
      </div>
    </header>
  );
}

export function Crumbs({ items }: { items: { label: ReactNode; to?: string }[] }) {
  // On phones only the current page is named, with a back arrow to its parent.
  const parent = items.slice(0, -1).reverse().find((it) => it.to);
  return (
    <>
      {parent?.to && (
        <Link to={parent.to} className="icon-btn ph-back" aria-label={typeof parent.label === 'string' ? `Retour : ${parent.label}` : 'Retour'}>
          <ChevronLeft aria-hidden />
        </Link>
      )}
      {items.map((it, i) => (
        <span key={i} className="row gap-2 crumb-part" style={{ minWidth: 0 }}>
          {i > 0 && <span className="crumb-sep">/</span>}
          {it.to ? (
            <Link to={it.to} className="crumb">
              {it.label}
            </Link>
          ) : (
            <span className="truncate">{it.label}</span>
          )}
        </span>
      ))}
    </>
  );
}

// Project status (Linear-style glyphs)
const PROJECT_TONE: Record<ProjectStatus, string> = {
  todo: 'var(--fg-3)',
  in_progress: 'var(--accent)',
  waiting: 'var(--warn)',
  done: 'var(--ok)',
  cancelled: 'var(--fg-4)',
};

export function ProjectStatusIcon({ status, size = 14 }: { status: ProjectStatus; size?: number }) {
  const c = PROJECT_TONE[status];
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden style={{ flexShrink: 0 }}>
      {status === 'todo' && <circle cx="7" cy="7" r="5.6" fill="none" stroke={c} strokeWidth="1.6" />}
      {status === 'in_progress' && (
        <>
          <circle cx="7" cy="7" r="5.6" fill="none" stroke={c} strokeWidth="1.6" />
          <path d="M7 3.2a3.8 3.8 0 0 1 0 7.6z" fill={c} />
        </>
      )}
      {status === 'waiting' && (
        <>
          <circle cx="7" cy="7" r="5.6" fill="none" stroke={c} strokeWidth="1.6" />
          <path d="M5.6 4.9v4.2M8.4 4.9v4.2" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
      {status === 'done' && (
        <>
          <circle cx="7" cy="7" r="6.4" fill={c} />
          <path d="m4.4 7.2 1.8 1.8 3.5-3.7" fill="none" stroke="var(--surface)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {status === 'cancelled' && (
        <>
          <circle cx="7" cy="7" r="6.4" fill={c} />
          <path d="m5 5 4 4M9 5 5 9" stroke="var(--surface)" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function ProjectStatusLabel({ status }: { status: ProjectStatus }) {
  return (
    <span className="row gap-2" style={{ gap: 7, fontSize: 13 }}>
      <ProjectStatusIcon status={status} />
      <span>{PROJECT_STATUS_LABEL[status]}</span>
    </span>
  );
}

export function ProjectStatusMenu({
  status,
  onChange,
  compact,
}: {
  status: ProjectStatus;
  onChange: (s: ProjectStatus) => void;
  compact?: boolean;
}) {
  return (
    <Menu
      trigger={(p) => (
        <button
          type="button"
          {...p}
          className={compact ? 'icon-btn' : 'btn btn-secondary btn-sm'}
          title="Changer le statut"
          onClick={(e) => {
            e.stopPropagation();
            p.onClick();
          }}
        >
          <ProjectStatusIcon status={status} />
          {!compact && <span>{PROJECT_STATUS_LABEL[status]}</span>}
        </button>
      )}
      items={PROJECT_STATUSES.map((s) => ({
        label: PROJECT_STATUS_LABEL[s],
        icon: () => <ProjectStatusIcon status={s} size={15} />,
        checked: s === status,
        onSelect: () => s !== status && onChange(s),
      }))}
    />
  );
}

// Invoice & client status
export function QuoteStatusPill({ status }: { status: QuoteDisplayStatus }) {
  const map = {
    draft: { tone: 'neutral', icon: FileText },
    sent: { tone: 'info', icon: Send },
    accepted: { tone: 'ok', icon: CheckCircle2 },
    declined: { tone: 'outline', icon: XCircle },
    expired: { tone: 'warn', icon: Clock },
  } as const;
  const { tone, icon } = map[status];
  return (
    <Pill tone={tone} icon={icon}>
      {QUOTE_STATUS_LABEL[status]}
    </Pill>
  );
}

export function InvoiceStatusPill({ status }: { status: InvoiceDisplayStatus }) {
  const map = {
    draft: { tone: 'neutral', icon: FileText },
    sent: { tone: 'info', icon: Send },
    paid: { tone: 'ok', icon: CheckCircle2 },
    overdue: { tone: 'bad', icon: AlertCircle },
    cancelled: { tone: 'outline', icon: Ban },
  } as const;
  const { tone, icon } = map[status];
  return (
    <Pill tone={tone} icon={icon}>
      {INVOICE_STATUS_LABEL[status]}
    </Pill>
  );
}

export function ClientStatusPill({ status }: { status: ClientStatus }) {
  const tone = status === 'active' ? 'ok' : status === 'lead' ? 'accent' : 'neutral';
  return (
    <Pill tone={tone} dot>
      {CLIENT_STATUS_LABEL[status]}
    </Pill>
  );
}

export function DueDate({ date, done }: { date: string | null; done?: boolean }) {
  if (!date) return <span className="faint">—</span>;
  const { text, tone } = dueLabel(date);
  if (done) return <span className="subtle">{text}</span>;
  return <span className={tone === 'bad' ? 'bad-text medium' : tone === 'warn' ? 'warn-text medium' : 'muted'}>{text}</span>;
}

/** Amount with the cents de-emphasised: 1 299<span>,00 €</span> */
export function Amount({ cents, className, muted }: { cents: number; className?: string; muted?: boolean }) {
  const { int, dec } = moneyParts(cents);
  return (
    <span className={`num ${className ?? ''}`} style={muted ? { color: 'var(--fg-3)' } : undefined}>
      {int}
      <span style={{ color: 'var(--fg-3)' }}>{dec} €</span>
    </span>
  );
}

export function ClientMark({ client, size }: { client: Pick<Client, 'id' | 'company' | 'first_name' | 'last_name'>; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const name = clientName(client);
  return <MonoMark seed={client.id} label={name} size={size} />;
}

export function CategoryTag({ category }: { category: Pick<Category, 'name' | 'color'> | null | undefined }) {
  if (!category) return <span className="faint">—</span>;
  return (
    <span className="tag">
      <span className="swatch" style={{ background: category.color }} aria-hidden />
      <span className="truncate">{category.name}</span>
    </span>
  );
}

// Pickers
export function ClientPicker(props: {
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  invalid?: boolean;
  clearable?: boolean;
  placeholder?: string;
  id?: string;
  onCreate?: (q: string) => void;
}) {
  const { data } = useClients();
  const options = useMemo<ComboOption[]>(
    () =>
      (data ?? []).map((c) => ({
        value: c.id,
        label: clientName(c),
        sub: c.company ? [c.first_name, c.last_name].filter(Boolean).join(' ') || null : c.city,
        keywords: [c.email, c.phone, c.city].filter(Boolean).join(' '),
        leading: <MonoMark seed={c.id} label={clientName(c)} size="sm" style={{ ['--size' as string]: '20px', borderRadius: 6 }} />,
      })),
    [data],
  );
  return (
    <Combobox
      {...props}
      options={options}
      placeholder={props.placeholder ?? 'Choisir un client'}
      searchPlaceholder="Rechercher un client…"
      emptyText="Aucun client trouvé"
      createLabel="Nouveau client"
    />
  );
}

export function ProjectPicker({
  value,
  onChange,
  clientId,
  invalid,
  id,
  placeholder,
}: {
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  clientId?: string | null;
  invalid?: boolean;
  id?: string;
  placeholder?: string;
}) {
  const { data } = useProjects();
  const options = useMemo<ComboOption[]>(
    () =>
      (data ?? [])
        .filter((p) => !clientId || p.client_id === clientId)
        .map((p) => ({
          value: p.id,
          label: p.name,
          sub: clientId ? p.category_name : p.client_name,
          leading: <ProjectStatusIcon status={p.status} />,
        })),
    [data, clientId],
  );
  return (
    <Combobox
      id={id}
      value={value}
      onChange={onChange}
      options={options}
      clearable
      invalid={invalid}
      placeholder={placeholder ?? (clientId ? 'Aucun projet' : 'Choisir un projet')}
      searchPlaceholder="Rechercher un projet…"
      emptyText={clientId ? 'Aucun projet pour ce client' : 'Aucun projet'}
    />
  );
}

export function CategoryPicker({
  scope,
  value,
  onChange,
  id,
  placeholder = 'Sans catégorie',
}: {
  scope: 'project' | 'note' | 'vault';
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  id?: string;
  placeholder?: string;
}) {
  const { data } = useCategories(scope);
  const options = useMemo<ComboOption[]>(
    () =>
      data.map((c) => ({
        value: c.id,
        label: c.name,
        leading: <span className="swatch" style={{ width: 9, height: 9, borderRadius: 3, background: c.color, flexShrink: 0 }} aria-hidden />,
      })),
    [data],
  );
  return <Combobox id={id} value={value} onChange={onChange} options={options} clearable placeholder={placeholder} searchPlaceholder="Rechercher…" />;
}

// People & activity
export function UserAvatar({ userId, size = 'sm', online }: { userId: string | null | undefined; size?: 'xs' | 'sm' | 'md' | 'lg'; online?: boolean }) {
  const users = useUserMap();
  const u = userId ? users.get(userId) : null;
  return <Avatar name={u?.name ?? 'Système'} color={u?.color} size={size} online={online} />;
}

export function UserName({ userId }: { userId: string | null | undefined }) {
  const users = useUserMap();
  const u = userId ? users.get(userId) : null;
  return <>{u?.name.split(' ')[0] ?? 'Système'}</>;
}

export function ActivityFeed({ items, empty = 'Aucune activité pour le moment.', dense }: { items: Activity[]; empty?: string; dense?: boolean }) {
  const users = useUserMap();
  if (!items.length) return <div className="subtle small" style={{ padding: '10px 0' }}>{empty}</div>;
  return (
    <ol className="feed" data-dense={dense || undefined}>
      {items.map((a) => {
        const u = a.user_id ? users.get(a.user_id) : null;
        const { verb, target, detail } = describeActivity(a);
        const href = activityHref(a);
        return (
          <li key={`${a.id}-${a.created_at}`} className="feed-item">
            <Avatar name={u?.name ?? 'Système'} color={u?.color} size="xs" />
            <div className="feed-text">
              <span className="medium">{u?.name.split(' ')[0] ?? 'Système'}</span> <span className="muted">{verb}</span>{' '}
              {target &&
                (href ? (
                  <Link to={href} className="feed-target">
                    {target}
                  </Link>
                ) : (
                  <span className="feed-target">{target}</span>
                ))}
              {detail && <span className="subtle"> · {detail}</span>}
            </div>
            <time className="feed-time" dateTime={a.created_at} title={new Date(a.created_at).toLocaleString('fr-FR')}>
              {relative(a.created_at)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
