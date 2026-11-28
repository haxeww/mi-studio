// Global "create / edit" entry points so any page, the command palette or a shortcut can open the same forms.
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { CalEvent, Client, Note, Project } from '../../../shared/types.ts';
import { http } from '../lib/api.ts';
import { invalidateAll } from '../lib/realtime.ts';
import { ClientFormDialog } from './forms/ClientForm.tsx';
import { EventFormDialog } from './forms/EventForm.tsx';
import { ProjectFormDialog } from './forms/ProjectForm.tsx';

type State =
  | { kind: 'client'; client?: Client; defaults?: Partial<Client>; navigate?: boolean }
  | { kind: 'project'; project?: Project; defaults?: Partial<Project>; navigate?: boolean }
  | { kind: 'event'; event?: CalEvent; defaults?: Partial<CalEvent> }
  | null;

interface CreateApi {
  newClient: (defaults?: Partial<Client>, opts?: { navigate?: boolean }) => void;
  editClient: (c: Client) => void;
  newProject: (defaults?: Partial<Project>, opts?: { navigate?: boolean }) => void;
  editProject: (p: Project) => void;
  newEvent: (defaults?: Partial<CalEvent>) => void;
  editEvent: (e: CalEvent) => void;
  newInvoice: (defaults?: { client_id?: string; project_id?: string }) => void;
  newQuote: (defaults?: { client_id?: string; project_id?: string }) => void;
  newNote: (defaults?: { client_id?: string | null; project_id?: string | null; title?: string }) => Promise<void>;
}

const CreateContext = createContext<CreateApi | null>(null);

function withRefs(path: string, d?: { client_id?: string; project_id?: string }) {
  const qs = new URLSearchParams();
  if (d?.client_id) qs.set('client', d.client_id);
  if (d?.project_id) qs.set('project', d.project_id);
  return qs.size ? `${path}?${qs}` : path;
}

export function CreateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(null);
  const [seq, setSeq] = useState(0);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const open = useCallback((s: State) => {
    setSeq((n) => n + 1);
    setState(s);
  }, []);
  const close = useCallback(() => setState(null), []);

  const api = useMemo<CreateApi>(
    () => ({
      newClient: (defaults, opts) => open({ kind: 'client', defaults, navigate: opts?.navigate ?? true }),
      editClient: (client) => open({ kind: 'client', client }),
      newProject: (defaults, opts) => open({ kind: 'project', defaults, navigate: opts?.navigate ?? true }),
      editProject: (project) => open({ kind: 'project', project }),
      newEvent: (defaults) => open({ kind: 'event', defaults }),
      editEvent: (event) => open({ kind: 'event', event }),
      newInvoice: (d) => navigate(withRefs('/invoices/new', d)),
      newQuote: (d) => navigate(withRefs('/quotes/new', d)),
      newNote: async (d) => {
        try {
          const note = await http.post<Note>('/notes', {
            title: d?.title ?? '',
            content: [{ id: Math.random().toString(36).slice(2, 10), type: 'p', text: '' }],
            client_id: d?.client_id ?? null,
            project_id: d?.project_id ?? null,
          });
          invalidateAll(qc);
          navigate(`/notes/${note.id}`);
        } catch (e) {
          toast.error((e as Error).message);
        }
      },
    }),
    [open, navigate, qc],
  );

  return (
    <CreateContext.Provider value={api}>
      {children}
      {state?.kind === 'client' && (
        <ClientFormDialog
          key={seq}
          open
          onClose={close}
          client={state.client}
          defaults={state.defaults}
          onSaved={(c) => {
            if (!state.client && state.navigate) navigate(`/clients/${c.id}`);
          }}
        />
      )}
      {state?.kind === 'project' && (
        <ProjectFormDialog
          key={seq}
          open
          onClose={close}
          project={state.project}
          defaults={state.defaults}
          onSaved={(p) => {
            if (!state.project && state.navigate) navigate(`/projects/${p.id}`);
          }}
        />
      )}
      {state?.kind === 'event' && <EventFormDialog key={seq} open onClose={close} event={state.event} defaults={state.defaults} />}
    </CreateContext.Provider>
  );
}

export function useCreate(): CreateApi {
  const ctx = useContext(CreateContext);
  if (!ctx) throw new Error('useCreate outside CreateProvider');
  return ctx;
}
