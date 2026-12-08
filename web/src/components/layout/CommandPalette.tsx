import {
  Activity,
  BarChart3,
  BellRing,
  MailWarning,
  MessageCircle,
  CalendarDays,
  CalendarPlus,
  CornerDownLeft,
  FilePlus2,
  FileSignature,
  FileText,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  KeyRound,
  LayoutDashboard,
  Moon,
  NotebookPen,
  Search,
  Settings,
  PenTool,
  Sheet,
  StickyNote,
  Sun,
  Timer,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useSearch } from '../../lib/queries.ts';
import { resolvedTheme, setTheme } from '../../lib/theme.ts';
import { useCreate } from '../create.tsx';
import { Kbd } from '../ui/display.tsx';

interface Cmd {
  id: string;
  group: string;
  label: string;
  sub?: string | null;
  icon: LucideIcon;
  run: () => void;
  keywords?: string;
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const create = useCreate();
  const debounced = useDebounced(q, 120);
  const { data: results } = useSearch(open ? debounced : '');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
    }
  }, [open]);

  const commands = useMemo<Cmd[]>(() => {
    const go = (path: string) => () => navigate(path);
    const base: Cmd[] = [
      { id: 'new-client', group: 'Créer', label: 'Nouveau client', icon: UserPlus, run: () => create.newClient(), keywords: 'ajouter crm' },
      { id: 'new-project', group: 'Créer', label: 'Nouveau projet', icon: FolderPlus, run: () => create.newProject(), keywords: 'prestation' },
      { id: 'new-invoice', group: 'Créer', label: 'Nouvelle facture', icon: FilePlus2, run: () => create.newInvoice(), keywords: 'facturer' },
      { id: 'new-quote', group: 'Créer', label: 'Nouveau devis', icon: FileSignature, run: () => create.newQuote(), keywords: 'proposition estimation' },
      { id: 'new-note', group: 'Créer', label: 'Nouvelle note', icon: NotebookPen, run: () => create.newNote(), keywords: 'bloc-notes' },
      { id: 'new-event', group: 'Créer', label: 'Nouvel événement', icon: CalendarPlus, run: () => create.newEvent(), keywords: 'rendez-vous rdv rappel' },
      { id: 'go-dash', group: 'Aller à', label: 'Tableau de bord', icon: LayoutDashboard, run: go('/') },
      { id: 'go-cal', group: 'Aller à', label: 'Calendrier', icon: CalendarDays, run: go('/calendar') },
      { id: 'go-clients', group: 'Aller à', label: 'Clients', icon: Users, run: go('/clients') },
      { id: 'go-projects', group: 'Aller à', label: 'Projets', icon: FolderKanban, run: go('/projects') },
      { id: 'go-quotes', group: 'Aller à', label: 'Devis', icon: FileSignature, run: go('/quotes') },
      { id: 'go-invoices', group: 'Aller à', label: 'Factures', icon: FileText, run: go('/invoices') },
      { id: 'go-time', group: 'Aller à', label: 'Suivi du temps', icon: Timer, run: go('/time') },
      { id: 'go-chat', group: 'Aller à', label: 'Discussion', icon: MessageCircle, run: go('/chat'), keywords: 'chat messages associé' },
      { id: 'go-reminders', group: 'Aller à', label: 'Rappels', icon: BellRing, run: go('/reminders'), keywords: 'tâches à faire notification' },
      { id: 'go-dunning', group: 'Aller à', label: 'Relances', icon: MailWarning, run: go('/payment-reminders'), keywords: 'impayés retard factures relancer' },
      { id: 'go-finance', group: 'Aller à', label: 'Finances', icon: BarChart3, run: go('/finance'), keywords: "chiffre d'affaires revenus" },
      { id: 'go-notes', group: 'Aller à', label: 'Notes', icon: NotebookPen, run: go('/notes') },
      { id: 'go-stickies', group: 'Aller à', label: 'Post-it', icon: StickyNote, run: go('/stickies'), keywords: 'tâches checklist liste à faire todo' },
      { id: 'go-sheets', group: 'Aller à', label: 'Tableur', icon: Sheet, run: go('/sheets'), keywords: 'excel feuilles' },
      { id: 'go-drawings', group: 'Aller à', label: 'Dessins', icon: PenTool, run: go('/drawings'), keywords: 'tableau blanc croquis schéma excalidraw' },
      { id: 'go-docs', group: 'Aller à', label: 'Documents', icon: FolderOpen, run: go('/documents'), keywords: 'fichiers' },
      { id: 'go-vault', group: 'Aller à', label: 'Coffre-fort', icon: KeyRound, run: go('/vault'), keywords: 'mots de passe accès identifiants' },
      { id: 'go-activity', group: 'Aller à', label: "Journal d'activité", icon: Activity, run: go('/activity') },
      { id: 'go-settings', group: 'Aller à', label: 'Paramètres', icon: Settings, run: go('/settings') },
      {
        id: 'theme',
        group: 'Préférences',
        label: resolvedTheme() === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre',
        icon: resolvedTheme() === 'dark' ? Sun : Moon,
        run: () => setTheme(resolvedTheme() === 'dark' ? 'light' : 'dark'),
        keywords: 'thème apparence',
      },
    ];
    const nq = norm(q.trim());
    const filtered = nq ? base.filter((c) => norm(`${c.label} ${c.keywords ?? ''}`).includes(nq)) : base.filter((c) => c.group !== 'Préférences');
    if (!nq || !results) return filtered;
    const r: Cmd[] = [
      ...results.clients.map((x) => ({ id: `c-${x.id}`, group: 'Clients', label: x.title, sub: x.subtitle, icon: Users, run: go(`/clients/${x.id}`) })),
      ...results.projects.map((x) => ({ id: `p-${x.id}`, group: 'Projets', label: x.title, sub: x.subtitle, icon: FolderKanban, run: go(`/projects/${x.id}`) })),
      ...results.invoices.map((x) => ({ id: `i-${x.id}`, group: 'Factures', label: x.title, sub: x.subtitle, icon: FileText, run: go(`/invoices/${x.id}`) })),
      ...results.notes.map((x) => ({ id: `n-${x.id}`, group: 'Notes', label: x.title, sub: x.subtitle, icon: NotebookPen, run: go(`/notes/${x.id}`) })),
      ...results.documents.map((x) => ({ id: `d-${x.id}`, group: 'Documents', label: x.title, sub: x.subtitle, icon: FolderOpen, run: go(`/documents?doc=${x.id}`) })),
      ...results.vault.map((x) => ({ id: `v-${x.id}`, group: 'Coffre-fort', label: x.title, sub: x.subtitle, icon: KeyRound, run: go(`/vault?entry=${x.id}`) })),
    ];
    return [...r, ...filtered];
  }, [q, results, navigate, create]);

  useEffect(() => {
    setActive((a) => Math.min(a, Math.max(0, commands.length - 1)));
  }, [commands.length]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const run = (c: Cmd | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  let lastGroup = '';
  return createPortal(
    <div className="overlay cmdk-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cmdk" role="dialog" aria-label="Palette de commandes">
        <div className="cmdk-input">
          <Search aria-hidden />
          <input
            autoFocus
            value={q}
            placeholder="Rechercher un client, un projet, une facture… ou une action"
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, commands.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(commands[active]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
          />
          <span className="hide-coarse">
            <Kbd>Échap</Kbd>
          </span>
          <button type="button" className="cmdk-cancel show-coarse" onClick={onClose}>
            Annuler
          </button>
        </div>
        <div className="cmdk-list" ref={listRef}>
          {commands.length === 0 && <div className="combo-empty">Aucun résultat pour « {q} »</div>}
          {commands.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            const Icon = c.icon;
            return (
              <div key={c.id}>
                {header && <div className="cmdk-group">{header}</div>}
                <button
                  type="button"
                  className="cmdk-item"
                  data-index={i}
                  data-active={i === active}
                  onMouseMove={() => i !== active && setActive(i)}
                  onClick={() => run(c)}
                >
                  <Icon aria-hidden />
                  <span className="truncate">
                    {c.label}
                    {c.sub && <span className="sub">{c.sub}</span>}
                  </span>
                  {i === active && (
                    <span className="hint">
                      <CornerDownLeft size={13} aria-hidden />
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
        <div className="cmdk-foot">
          <span>
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> naviguer
          </span>
          <span>
            <Kbd>↵</Kbd> ouvrir
          </span>
          <span className="grow" />
          <span>Recherche dans clients, projets, factures, notes, documents et accès</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
