import {
  Activity,
  BarChart3,
  BellRing,
  CalendarDays,
  ChevronsUpDown,
  FileSignature,
  FileText,
  FolderKanban,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MailWarning,
  MessageCircle,
  Monitor,
  Moon,
  NotebookPen,
  StickyNote,
  PenTool,
  Search,
  Settings,
  Sheet,
  Sun,
  Timer,
  Users,
} from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { USER_ROLE_LABEL } from '../../../../shared/constants.ts';
import { useAuth } from '../../lib/auth.tsx';
import { SidebarTimer } from '../time.tsx';
import { usePresence, useRealtimeStatus } from '../../lib/realtime.ts';
import { setTheme, useTheme } from '../../lib/theme.ts';
import { useChatUnread, useDashboard, useReminders, useStickies, useUserMap } from '../../lib/queries.ts';
import { todayISO } from '../../../../shared/invoice.ts';
import { Avatar, Kbd } from '../ui/display.tsx';
import { Menu } from '../ui/overlay.tsx';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';

export function Sidebar({ onNavigate, onSearch }: { onNavigate: () => void; onSearch: () => void }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const theme = useTheme();
  const presence = usePresence();
  const status = useRealtimeStatus();
  const users = useUserMap();
  const { data: dash } = useDashboard();
  const { data: unread } = useChatUnread();
  const { data: reminders } = useReminders();
  const today = todayISO();
  const dueReminders = (reminders ?? []).filter((r) => !r.done && r.date <= today && (!r.assignee_id || r.assignee_id === user.id)).length;
  const { data: stickies } = useStickies();
  const openTasks = (stickies ?? []).reduce((n, s) => n + s.items.filter((i) => !i.done && i.text).length, 0);
  const others = presence.filter((p) => p.user_id !== user.id);

  const Item = ({ to, icon: Icon, label, badge, badgeLabel = 'en retard', tone, end }: { to: string; icon: typeof Users; label: string; badge?: number | null; badgeLabel?: string; tone?: 'accent' | 'neutral'; end?: boolean }) => (
    <NavLink to={to} end={end} className={({ isActive }) => `sb-item ${isActive ? 'active' : ''}`} onClick={onNavigate}>
      <Icon aria-hidden />
      <span className="truncate">{label}</span>
      {badge ? <span className={`badge ${tone ?? ''}`} aria-label={`${badge} ${badgeLabel}`}>{badge}</span> : null}
    </NavLink>
  );

  return (
    <nav className="sidebar" aria-label="Navigation principale">
      <Menu
        trigger={(p) => (
          <button type="button" className="sb-brand" {...p}>
            <span className="brand-mark">MI</span>
            <span className="grow">
              <div className="brand-name">
                MI Design<span className="dot-accent">.</span>
              </div>
              <div className="brand-sub">Studio · espace interne</div>
            </span>
            <ChevronsUpDown size={14} className="subtle" aria-hidden />
          </button>
        )}
        width={240}
        items={[
          { section: 'Apparence' },
          { label: 'Système', icon: Monitor, checked: theme === 'system', onSelect: () => setTheme('system'), keepOpen: true },
          { label: 'Clair', icon: Sun, checked: theme === 'light', onSelect: () => setTheme('light'), keepOpen: true },
          { label: 'Sombre', icon: Moon, checked: theme === 'dark', onSelect: () => setTheme('dark'), keepOpen: true },
          'sep',
          {
            label: 'Paramètres',
            icon: Settings,
            onSelect: () => {
              navigate('/settings');
              onNavigate();
            },
          },
          { label: 'Se déconnecter', icon: LogOut, onSelect: logout, danger: true },
        ]}
      />
      <button type="button" className="sb-search" onClick={onSearch}>
        <Search aria-hidden />
        <span className="grow">Rechercher…</span>
        <Kbd>{MOD} K</Kbd>
      </button>

      <div className="sb-scroll">
        <div className="sb-section">
          <Item to="/" end icon={LayoutDashboard} label="Tableau de bord" />
          <Item to="/calendar" icon={CalendarDays} label="Calendrier" />
          <Item to="/chat" icon={MessageCircle} label="Discussion" badge={unread?.count} badgeLabel="non lus" tone="accent" />
          <Item to="/reminders" icon={BellRing} label="Rappels" badge={dueReminders} badgeLabel="à faire" tone="accent" />
        </div>
        <div className="sb-section">
          <div className="sb-label">Activité</div>
          <Item to="/clients" icon={Users} label="Clients" />
          <Item to="/projects" icon={FolderKanban} label="Projets" />
          <Item to="/quotes" icon={FileSignature} label="Devis" />
          <Item to="/invoices" icon={FileText} label="Factures" />
          <Item to="/time" icon={Timer} label="Temps" />
          <Item to="/payment-reminders" icon={MailWarning} label="Relances" badge={dash?.revenue.overdue_count} badgeLabel="factures en retard" />
          <Item to="/finance" icon={BarChart3} label="Finances" />
        </div>
        <div className="sb-section">
          <div className="sb-label">Espace de travail</div>
          <Item to="/notes" icon={NotebookPen} label="Notes" />
          <Item to="/stickies" icon={StickyNote} label="Post-it" badge={openTasks} badgeLabel="tâches à faire" tone="neutral" />
          <Item to="/sheets" icon={Sheet} label="Tableur" />
          <Item to="/drawings" icon={PenTool} label="Dessins" />
          <Item to="/documents" icon={FolderOpen} label="Documents" />
          <Item to="/vault" icon={KeyRound} label="Coffre-fort" />
        </div>
        <div className="sb-section">
          <div className="sb-label">Studio</div>
          <Item to="/activity" icon={Activity} label="Journal d'activité" />
          <Item to="/settings" icon={Settings} label="Paramètres" />
        </div>
      </div>

      <div className="sb-timer-wrap">
        <SidebarTimer />
      </div>

      <div className="sb-foot">
        <div className="sb-presence" title={status === 'open' ? 'Synchronisation en temps réel active' : 'Reconnexion…'}>
          <span
            className="dot"
            style={{ color: status === 'open' ? '#22c55e' : 'var(--warn)', animation: status === 'open' ? undefined : 'pulse-dot 1.2s infinite' }}
            aria-hidden
          />
          {status !== 'open' ? (
            <span>Reconnexion…</span>
          ) : others.length ? (
            <span className="row gap-2 truncate">
              <span className="avatar-stack">
                {others.map((p) => {
                  const u = users.get(p.user_id);
                  return <Avatar key={p.user_id} name={u?.name} color={u?.color} size="xs" />;
                })}
              </span>
              <span className="truncate">
                {others.map((p) => users.get(p.user_id)?.name.split(' ')[0]).join(', ')} en ligne
                {others[0]?.label ? ` · ${others[0].label}` : ''}
              </span>
            </span>
          ) : (
            <span>Synchronisé</span>
          )}
        </div>
        <NavLink to="/settings" className="sb-user" onClick={onNavigate}>
          <Avatar name={user.name} color={user.color} size="md" />
          <span className="grow" style={{ minWidth: 0 }}>
            <div className="name truncate">{user.name}</div>
            <div className="role truncate">{USER_ROLE_LABEL[user.role]}</div>
          </span>
        </NavLink>
      </div>
    </nav>
  );
}
