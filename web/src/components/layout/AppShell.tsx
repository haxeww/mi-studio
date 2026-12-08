import { useQueryClient } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../lib/auth.tsx';
import { connectRealtime, reportLocation, useRealtimeStatus } from '../../lib/realtime.ts';
import { ShellContext } from '../common.tsx';
import { CreateProvider } from '../create.tsx';
import { CommandPalette } from './CommandPalette.tsx';
import { Notifier } from './Notifier.tsx';
import { Sidebar } from './Sidebar.tsx';
import { TabBar } from './TabBar.tsx';

const SECTION_LABEL: [RegExp, string][] = [
  [/^\/$/, 'Tableau de bord'],
  [/^\/clients\/.+/, 'Fiche client'],
  [/^\/clients/, 'Clients'],
  [/^\/projects\/.+/, 'Projet'],
  [/^\/projects/, 'Projets'],
  [/^\/quotes\/new/, 'Nouveau devis'],
  [/^\/quotes\/.+/, 'Devis'],
  [/^\/quotes/, 'Devis'],
  [/^\/time/, 'Temps'],
  [/^\/invoices\/new/, 'Nouvelle facture'],
  [/^\/invoices\/.+/, 'Facture'],
  [/^\/invoices/, 'Factures'],
  [/^\/finance/, 'Finances'],
  [/^\/notes/, 'Notes'],
  [/^\/stickies/, 'Post-it'],
  [/^\/sheets/, 'Tableur'],
  [/^\/drawings/, 'Dessins'],
  [/^\/documents/, 'Documents'],
  [/^\/vault/, 'Coffre-fort'],
  [/^\/calendar/, 'Calendrier'],
  [/^\/activity/, 'Journal'],
  [/^\/settings/, 'Paramètres'],
  [/^\/chat/, 'Discussion'],
  [/^\/reminders/, 'Rappels'],
  [/^\/payment-reminders/, 'Relances'],
];

/** Shown on phones (the sidebar, which carries the sync status on desktop, is hidden there). */
function ConnectionBanner() {
  const status = useRealtimeStatus();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (status === 'open') {
      setShow(false);
      return;
    }
    // Ignore the brief reconnections that happen when the app comes back from the background.
    const t = setTimeout(() => setShow(true), 4000);
    return () => clearTimeout(t);
  }, [status]);
  if (!show) return null;
  return (
    <div className="net-banner" role="status">
      <WifiOff aria-hidden />
      {navigator.onLine ? 'Connexion au serveur perdue · reconnexion…' : 'Hors ligne · les données se mettront à jour au retour du réseau'}
    </div>
  );
}

export function AppShell() {
  const qc = useQueryClient();
  const { logout } = useAuth();
  const location = useLocation();
  const [navOpen, setNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => connectRealtime(qc, () => void logout()), [qc, logout]);

  useEffect(() => {
    const label = SECTION_LABEL.find(([re]) => re.test(location.pathname))?.[1] ?? null;
    reportLocation(location.pathname, label);
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      if (e.key === 'Escape') setNavOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openNav = useCallback(() => setNavOpen(true), []);
  const openSearch = useCallback(() => setPaletteOpen(true), []);
  const shell = useMemo(() => ({ openNav, openSearch }), [openNav, openSearch]);

  return (
    <ShellContext.Provider value={shell}>
      <CreateProvider>
        <div className={`app ${navOpen ? 'nav-open' : ''}`}>
          <Sidebar
            onNavigate={() => setNavOpen(false)}
            onSearch={() => {
              setNavOpen(false);
              setPaletteOpen(true);
            }}
          />
          <div className="sb-backdrop" onClick={() => setNavOpen(false)} aria-hidden />
          <main className="main">
            <div className="panel">
              <ConnectionBanner />
              <Outlet />
            </div>
          </main>
          <TabBar onMore={() => setNavOpen((o) => !o)} moreOpen={navOpen} />
        </div>
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        <Notifier />
      </CreateProvider>
    </ShellContext.Provider>
  );
}

/** Lets a page refine what teammates see in the presence indicator (e.g. "Note · Idées"). */
export function usePresenceLabel(label: string | null | undefined) {
  const location = useLocation();
  useEffect(() => {
    if (label) reportLocation(location.pathname, label);
  }, [label, location.pathname]);
}
