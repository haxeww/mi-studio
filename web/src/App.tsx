import { WifiOff } from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AppShell } from './components/layout/AppShell.tsx';
import { ConfirmProvider } from './components/ui/overlay.tsx';
import { AuthProvider, useAuthState } from './lib/auth.tsx';
import { COMPACT, useMediaQuery } from './lib/media.ts';
import { lazyWithReload } from './lib/pwa.ts';
import { useTheme, resolvedTheme } from './lib/theme.ts';
import { LoginScreen, SetupScreen } from './pages/Auth.tsx';

const Dashboard = lazy(lazyWithReload(() => import('./pages/Dashboard.tsx')));
const Clients = lazy(lazyWithReload(() => import('./pages/Clients.tsx')));
const ClientDetail = lazy(lazyWithReload(() => import('./pages/ClientDetail.tsx')));
const Projects = lazy(lazyWithReload(() => import('./pages/Projects.tsx')));
const ProjectDetail = lazy(lazyWithReload(() => import('./pages/ProjectDetail.tsx')));
const Invoices = lazy(lazyWithReload(() => import('./pages/Invoices.tsx')));
const InvoiceEditor = lazy(lazyWithReload(() => import('./pages/InvoiceEditor.tsx')));
const InvoiceView = lazy(lazyWithReload(() => import('./pages/InvoiceView.tsx')));
const Quotes = lazy(lazyWithReload(() => import('./pages/Quotes.tsx')));
const QuoteView = lazy(lazyWithReload(() => import('./pages/QuoteView.tsx')));
const Stickies = lazy(lazyWithReload(() => import('./pages/Stickies.tsx')));
const TimePage = lazy(lazyWithReload(() => import('./pages/Time.tsx')));
const InvoicePrint = lazy(lazyWithReload(() => import('./pages/InvoicePrint.tsx')));
const Finance = lazy(lazyWithReload(() => import('./pages/Finance.tsx')));
const Notes = lazy(lazyWithReload(() => import('./pages/Notes.tsx')));
const Sheets = lazy(lazyWithReload(() => import('./pages/Sheets.tsx')));
const Drawings = lazy(lazyWithReload(() => import('./pages/Drawings.tsx')));
const Vault = lazy(lazyWithReload(() => import('./pages/Vault.tsx')));
const Calendar = lazy(lazyWithReload(() => import('./pages/Calendar.tsx')));
const Documents = lazy(lazyWithReload(() => import('./pages/Documents.tsx')));
const ActivityPage = lazy(lazyWithReload(() => import('./pages/ActivityPage.tsx')));
const SettingsPage = lazy(lazyWithReload(() => import('./pages/Settings.tsx')));
const Chat = lazy(lazyWithReload(() => import('./pages/Chat.tsx')));
const Reminders = lazy(lazyWithReload(() => import('./pages/Reminders.tsx')));
const PaymentReminders = lazy(lazyWithReload(() => import('./pages/PaymentReminders.tsx')));
const NotFound = lazy(lazyWithReload(() => import('./pages/NotFound.tsx')));

function PageFallback() {
  return (
    <div className="page-loading" aria-busy>
      <span className="spinner" />
    </div>
  );
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

function Gate({ children }: { children: ReactNode }) {
  const { data, isLoading, isError, refetch } = useAuthState();
  const online = useOnline();
  useEffect(() => {
    if (online && isError) void refetch();
  }, [online]); // eslint-disable-line react-hooks/exhaustive-deps
  if (isLoading) {
    return (
      <div className="splash">
        <span className="brand-mark" style={{ width: 36, height: 36, borderRadius: 11, fontSize: 15 }}>
          MI
        </span>
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className="splash col gap-3" style={{ textAlign: 'center', padding: 24 }}>
        {!online && <WifiOff size={22} className="subtle" aria-hidden style={{ margin: '0 auto' }} />}
        <p className="muted">{online ? 'Le serveur ne répond pas.' : 'Pas de connexion Internet.'}</p>
        {!online && <p className="subtle small">L'application se reconnectera dès que le réseau reviendra.</p>}
        <button className="btn btn-secondary" onClick={() => refetch()} style={{ margin: '0 auto' }}>
          Réessayer
        </button>
      </div>
    );
  }
  if (data.needsSetup) return <SetupScreen />;
  if (!data.user) return <LoginScreen />;
  return <AuthProvider user={data.user}>{children}</AuthProvider>;
}

export function App() {
  useTheme();
  const compact = useMediaQuery(COMPACT);
  return (
    <BrowserRouter>
      <ConfirmProvider>
        <Gate>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/invoices/:id/print" element={<InvoicePrint />} />
              <Route element={<AppShell />}>
                <Route index element={<Dashboard />} />
                <Route path="clients" element={<Clients />} />
                <Route path="clients/:id" element={<ClientDetail />} />
                <Route path="projects" element={<Projects />} />
                <Route path="projects/:id" element={<ProjectDetail />} />
                <Route path="invoices" element={<Invoices />} />
                <Route path="invoices/new" element={<InvoiceEditor />} />
                <Route path="invoices/:id/edit" element={<InvoiceEditor />} />
                <Route path="invoices/:id" element={<InvoiceView />} />
                <Route path="quotes" element={<Quotes />} />
                <Route path="quotes/new" element={<InvoiceEditor kind="quote" />} />
                <Route path="quotes/:id/edit" element={<InvoiceEditor kind="quote" />} />
                <Route path="quotes/:id" element={<QuoteView />} />
                <Route path="time" element={<TimePage />} />
                <Route path="finance" element={<Finance />} />
                <Route path="stickies" element={<Stickies />} />
                <Route path="notes" element={<Notes />} />
                <Route path="notes/:id" element={<Notes />} />
                <Route path="sheets" element={<Sheets />} />
                <Route path="sheets/:id" element={<Sheets />} />
                <Route path="drawings" element={<Drawings />} />
                <Route path="drawings/:id" element={<Drawings />} />
                <Route path="vault" element={<Vault />} />
                <Route path="calendar" element={<Calendar />} />
                <Route path="documents" element={<Documents />} />
                <Route path="activity" element={<ActivityPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="chat" element={<Chat />} />
                <Route path="reminders" element={<Reminders />} />
                <Route path="payment-reminders" element={<PaymentReminders />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </Suspense>
        </Gate>
      </ConfirmProvider>
      <Toaster
        position={compact ? 'top-center' : 'bottom-right'}
        theme={resolvedTheme()}
        closeButton={!compact}
        gap={8}
        offset={compact ? { top: 'calc(env(safe-area-inset-top) + 10px)' } : 16}
        mobileOffset={{ top: 'calc(env(safe-area-inset-top) + 10px)', left: 12, right: 12 }}
        swipeDirections={compact ? ['top', 'left', 'right'] : undefined}
      />
    </BrowserRouter>
  );
}
