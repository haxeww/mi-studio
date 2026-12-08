// Query hooks (TanStack Query) and a mutation helper with toasts + cache invalidation.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { toast } from 'sonner';
import type {
  Activity,
  BackupInfo,
  CalendarItem,
  CalEvent,
  ChatPage,
  OverdueInvoice,
  Category,
  Client,
  ClientDetail,
  DashboardData,
  DocumentFile,
  FinanceData,
  Invoice,
  InvoiceDetail,
  Note,
  NoteSummary,
  Project,
  ProjectDetail,
  Quote,
  QuoteDetail,
  SearchResults,
  Sticky,
  TimeEntry,
  SessionInfo,
  Settings,
  Drawing,
  DrawingSummary,
  Sheet,
  SheetSummary,
  User,
  VaultConfig,
  VaultEntry,
} from '../../../shared/types.ts';
import type { CategoryScope } from '../../../shared/constants.ts';
import { ApiError, http } from './api.ts';
import { invalidateAll } from './realtime.ts';

const get = <T>(path: string) => () => http.get<T>(path);

export const useClients = () => useQuery({ queryKey: ['clients'], queryFn: get<Client[]>('/clients') });
export const useClient = (id: string | undefined) =>
  useQuery({ queryKey: ['client', id], queryFn: get<ClientDetail>(`/clients/${id}`), enabled: !!id });
export const useProjects = () => useQuery({ queryKey: ['projects'], queryFn: get<Project[]>('/projects') });
export const useProject = (id: string | undefined) =>
  useQuery({ queryKey: ['project', id], queryFn: get<ProjectDetail>(`/projects/${id}`), enabled: !!id });
export const useInvoices = () => useQuery({ queryKey: ['invoices'], queryFn: get<Invoice[]>('/invoices') });
export const useInvoice = (id: string | undefined) =>
  useQuery({ queryKey: ['invoice', id], queryFn: get<InvoiceDetail>(`/invoices/${id}`), enabled: !!id });
export const useNextInvoiceNumber = (year: number) =>
  useQuery({ queryKey: ['invoice-next', year], queryFn: get<{ seq: number; number: string }>(`/invoices/next-number?year=${year}`) });
export const useQuotes = () => useQuery({ queryKey: ['quotes'], queryFn: get<Quote[]>('/quotes') });
export const useQuote = (id: string | undefined) =>
  useQuery({ queryKey: ['quote', id], queryFn: get<QuoteDetail>(`/quotes/${id}`), enabled: !!id });
export const useTime = (params: { from?: string; to?: string; user?: string; project?: string } = {}) => {
  const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
  return useQuery({ queryKey: ['time', params], queryFn: get<TimeEntry[]>(`/time?${qs}`), placeholderData: (p) => p });
};
export const useStickies = () => useQuery({ queryKey: ['stickies'], queryFn: get<Sticky[]>('/stickies') });
export const useRunningTimer = () => useQuery({ queryKey: ['time-running'], queryFn: get<TimeEntry | null>('/time/running') });
export const useCategoriesAll =() => useQuery({ queryKey: ['categories'], queryFn: get<Category[]>('/categories'), staleTime: 60_000 });
export function useCategories(scope: CategoryScope) {
  const q = useCategoriesAll();
  const data = useMemo(() => (q.data ?? []).filter((c) => c.scope === scope), [q.data, scope]);
  return { ...q, data };
}
export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: get<User[]>('/users'), staleTime: 60_000 });
export function useUserMap() {
  const { data } = useUsers();
  return useMemo(() => new Map((data ?? []).map((u) => [u.id, u])), [data]);
}
export const useNotes = () => useQuery({ queryKey: ['notes'], queryFn: get<NoteSummary[]>('/notes') });
export const useNote = (id: string | undefined) =>
  useQuery({ queryKey: ['note', id], queryFn: get<Note>(`/notes/${id}`), enabled: !!id, staleTime: Infinity, refetchOnWindowFocus: false });
export const useDrawings = () => useQuery({ queryKey: ['drawings'], queryFn: get<DrawingSummary[]>('/drawings') });
export const useDrawing = (id: string | undefined) =>
  // Never served from cache: the editor only reads the scene when it opens, so a cached copy
  // would bring back an old version of a drawing edited since.
  useQuery({ queryKey: ['drawing', id], queryFn: get<Drawing>(`/drawings/${id}`), enabled: !!id, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false });
export const useSheets = () => useQuery({ queryKey: ['sheets'], queryFn: get<SheetSummary[]>('/sheets') });
export const useSheet = (id: string | undefined) =>
  useQuery({ queryKey: ['sheet', id], queryFn: get<Sheet>(`/sheets/${id}`), enabled: !!id, staleTime: Infinity, refetchOnWindowFocus: false });
export const useCalendar = (from: string, to: string) =>
  useQuery({ queryKey: ['calendar', from, to], queryFn: get<CalendarItem[]>(`/calendar?from=${from}&to=${to}`), placeholderData: (p) => p });
export const useDocuments = () => useQuery({ queryKey: ['documents'], queryFn: get<DocumentFile[]>('/documents') });
export const useVaultConfig = () => useQuery({ queryKey: ['vault-config'], queryFn: get<VaultConfig>('/vault/config') });
export const useVaultEntries = (enabled = true) =>
  useQuery({ queryKey: ['vault-entries'], queryFn: get<VaultEntry[]>('/vault/entries'), enabled });
export const useDashboard = () => useQuery({ queryKey: ['dashboard'], queryFn: get<DashboardData>('/dashboard') });
export const useFinance = (from: string, to: string) =>
  useQuery({ queryKey: ['finance', from, to], queryFn: get<FinanceData>(`/finance?from=${from}&to=${to}`), placeholderData: (p) => p });
export const useActivity = (params: { user?: string; entity?: string; limit?: number } = {}) => {
  const qs = new URLSearchParams();
  if (params.user) qs.set('user', params.user);
  if (params.entity) qs.set('entity', params.entity);
  qs.set('limit', String(params.limit ?? 80));
  return useQuery({ queryKey: ['activity', params], queryFn: get<Activity[]>(`/activity?${qs}`), placeholderData: (p) => p });
};
export const useChatUnread = () => useQuery({ queryKey: ['chat-unread'], queryFn: get<{ count: number }>('/chat/unread') });
export const useChat = () => useQuery({ queryKey: ['chat'], queryFn: get<ChatPage>('/chat'), refetchOnWindowFocus: true });
export const useReminders = () => useQuery({ queryKey: ['reminders'], queryFn: get<CalEvent[]>('/events/reminders') });
export const useOverdue = () => useQuery({ queryKey: ['overdue'], queryFn: get<OverdueInvoice[]>('/invoices/overdue') });
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: get<Settings>('/settings'), staleTime: 60_000 });
export const useBackups = (enabled: boolean) => useQuery({ queryKey: ['backups'], queryFn: get<BackupInfo[]>('/backups'), enabled });
export const useSessions = () => useQuery({ queryKey: ['sessions'], queryFn: get<SessionInfo[]>('/auth/sessions') });
export const useSearch = (q: string) =>
  useQuery({
    queryKey: ['search', q],
    queryFn: ({ signal }) => http.get<SearchResults>(`/search?q=${encodeURIComponent(q)}`, signal),
    enabled: q.trim().length > 0,
    placeholderData: (p) => p,
    staleTime: 5_000,
  });

/**
 * Wraps a mutation: invalidates cached data on success (other tabs/users are notified by the server),
 * shows a success toast if a message is given, and an error toast unless the form shows field errors.
 */
export function useAction<V, R>(
  fn: (vars: V) => Promise<R>,
  opts: {
    success?: string | ((r: R, v: V) => string | null);
    onSuccess?: (r: R, v: V) => void;
    onError?: (e: ApiError) => void;
    silentFieldErrors?: boolean;
  } = {},
) {
  const qc = useQueryClient();
  return useMutation<R, ApiError, V>({
    mutationFn: fn,
    onSuccess: (r, v) => {
      invalidateAll(qc);
      const msg = typeof opts.success === 'function' ? opts.success(r, v) : opts.success;
      if (msg) toast.success(msg);
      opts.onSuccess?.(r, v);
    },
    onError: (e) => {
      opts.onError?.(e);
      const hasFields = e instanceof ApiError && Object.keys(e.fields).length > 0;
      if (!(opts.silentFieldErrors && hasFields)) toast.error(e.message || 'Une erreur est survenue');
    },
  });
}
