import {
  Activity,
  BarChart3,
  CalendarDays,
  ChevronsUpDown,
  FileText,
  FolderKanban,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  NotebookPen,
  Search,
  Settings,
  Sheet,
  Sun,
  Users,
} from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { USER_ROLE_LABEL } from '../../../../shared/constants.ts';
import { useAuth } from '../../lib/auth.tsx';
import { usePresence, useRealtimeStatus } from '../../lib/realtime.ts';
import { setTheme, useTheme } from '../../lib/theme.ts';
import { useDashboard, useUserMap } from '../../lib/queries.ts';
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
  const others = presence.filter((p) => p.user_id !== user.id);

  const Item = ({ to, icon: Icon, label, badge, end }: { to: string; icon: typeof Users; label: string; badge?: number | null; end?: boolean }) => (
    <NavLink to={to} end={end} className={({ isActive }) => `sb-item ${isActive ? 'active' : ''}`} onClick={onNavigate}>
      <Icon aria-hidden />
      <span className="truncate">{label}</span>
      {badge ? <span className="badge" aria-label={`${badge} en retard`}>{badge}</span> : null}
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
        </div>
        <div className="sb-section">
          <div className="sb-label">Activité</div>
          <Item to="/clients" icon={Users} label="Clients" />
          <Item to="/projects" icon={FolderKanban} label="Projets" />
          <Item to="/invoices" icon={FileText} label="Factures" badge={dash?.revenue.overdue_count} />
          <Item to="/finance" icon={BarChart3} label="Finances" />
        </div>
        <div className="sb-section">
          <div className="sb-label">Espace de travail</div>
          <Item to="/notes" icon={NotebookPen} label="Notes" />
          <Item to="/sheets" icon={Sheet} label="Tableur" />
          <Item to="/documents" icon={FolderOpen} label="Documents" />
          <Item to="/vault" icon={KeyRound} label="Coffre-fort" />
        </div>
        <div className="sb-section">
          <div className="sb-label">Studio</div>
          <Item to="/activity" icon={Activity} label="Journal d'activité" />
          <Item to="/settings" icon={Settings} label="Paramètres" />
        </div>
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
