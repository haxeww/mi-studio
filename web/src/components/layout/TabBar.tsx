// Bottom navigation for phones: the four most used sections plus "Plus" for the full menu.
import { FileText, FolderKanban, LayoutDashboard, Menu as MenuIcon, Users } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useDashboard } from '../../lib/queries.ts';

const TABS = [
  { to: '/', label: 'Accueil', icon: LayoutDashboard, end: true },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/projects', label: 'Projets', icon: FolderKanban },
  { to: '/invoices', label: 'Factures', icon: FileText, badge: true },
] as const;

export function TabBar({ onMore, moreOpen }: { onMore: () => void; moreOpen: boolean }) {
  const { data: dash } = useDashboard();
  const overdue = dash?.revenue.overdue_count ?? 0;
  return (
    <nav className="tabbar" aria-label="Navigation rapide">
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} end={'end' in t ? t.end : false} className={({ isActive }) => `tabbar-item ${isActive && !moreOpen ? 'active' : ''}`}>
          <span className="tabbar-icon">
            <t.icon aria-hidden />
            {'badge' in t && overdue > 0 && (
              <span className="tabbar-badge" aria-label={`${overdue} en retard`}>
                {overdue}
              </span>
            )}
          </span>
          <span className="tabbar-label">{t.label}</span>
        </NavLink>
      ))}
      <button type="button" className={`tabbar-item ${moreOpen ? 'active' : ''}`} onClick={onMore} aria-expanded={moreOpen} aria-label="Toutes les sections">
        <span className="tabbar-icon">
          <MenuIcon aria-hidden />
        </span>
        <span className="tabbar-label">Plus</span>
      </button>
    </nav>
  );
}
