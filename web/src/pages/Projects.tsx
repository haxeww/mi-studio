import { useQueryClient } from '@tanstack/react-query';
import { Columns3, FolderKanban, FolderPlus, Globe, List, Plus } from 'lucide-react';
import { useEffect, useState, type DragEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { PROJECT_STATUS_LABEL, PROJECT_STATUSES, type ProjectStatus } from '../../../shared/constants.ts';
import type { Project } from '../../../shared/types.ts';
import { Amount, CategoryPicker, ClientPicker, DueDate, PageHeader, ProjectStatusIcon, ProjectStatusMenu, UserAvatar } from '../components/common.tsx';
import { useCreate } from '../components/create.tsx';
import { ProjectsTable } from '../components/entity-sections.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Segmented, SkeletonRows } from '../components/ui/display.tsx';
import { SearchInput, Switch } from '../components/ui/form.tsx';
import { http } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { COARSE, matchesMedia, useMediaQuery } from '../lib/media.ts';
import { useProjects } from '../lib/queries.ts';
import { invalidateAll } from '../lib/realtime.ts';
import { matches } from '../lib/table.ts';

type View = 'board' | 'list';
const BOARD: ProjectStatus[] = ['todo', 'in_progress', 'waiting', 'done'];

export default function Projects() {
  const { data, isLoading } = useProjects();
  const create = useCreate();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const statusFilter = params.get('status') as ProjectStatus | null;
  const [view, setView] = useState<View>(() => {
    if (statusFilter) return 'list';
    try {
      return (localStorage.getItem('mi-projects-view') as View | null) ?? 'board';
    } catch {
      return 'board';
    }
  });
  const [q, setQ] = useState('');
  const [clientId, setClientId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const [dragOver, setDragOver] = useState<ProjectStatus | null>(null);
  // On touch screens cards change column through their status button (drag & drop is mouse-only).
  const touch = useMediaQuery(COARSE);

  useEffect(() => {
    if (params.get('new') !== '1') return;
    create.newProject();
    setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const changeView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem('mi-projects-view', v);
    } catch {
      /* ignore */
    }
  };

  const filtered = (data ?? []).filter(
    (p) =>
      (!clientId || p.client_id === clientId) &&
      (!categoryId || p.category_id === categoryId) &&
      matches(q, p.name, p.client_name, p.category_name, p.web?.domain, p.description),
  );

  const move = async (p: Project, status: ProjectStatus) => {
    if (p.status === status) return;
    // Optimistic update for a snappy board.
    qc.setQueryData<Project[]>(['projects'], (old) => old?.map((x) => (x.id === p.id ? { ...x, status } : x)));
    try {
      await http.patch(`/projects/${p.id}`, { status });
      if (status === 'done') toast.success(`« ${p.name} » marqué comme terminé`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      invalidateAll(qc);
    }
  };

  const onDrop = (e: DragEvent, status: ProjectStatus) => {
    e.preventDefault();
    setDragOver(null);
    const id = e.dataTransfer.getData('text/project');
    const p = data?.find((x) => x.id === id);
    if (p) void move(p, status);
  };

  const listRows = filtered.filter((p) => !statusFilter || p.status === statusFilter);
  const columns = showCancelled ? [...BOARD, 'cancelled' as const] : BOARD;

  return (
    <>
      <PageHeader
        title={
          <>
            <FolderKanban aria-hidden /> Projets
            {data && <span className="subtle" style={{ fontWeight: 500 }}>{data.length}</span>}
          </>
        }
        actions={
          <>
            <Segmented
              value={view}
              onChange={changeView}
              label="Affichage"
              items={[
                { value: 'board', icon: Columns3, title: 'Tableau' },
                { value: 'list', icon: List, title: 'Liste' },
              ]}
            />
            <Button variant="primary" size="sm" icon={FolderPlus} onClick={() => create.newProject()}>
              Nouveau projet
            </Button>
          </>
        }
      />
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Projet, client, domaine…" size="sm" />
        <div style={{ width: 200 }} className="hide-sm">
          <ClientPicker value={clientId} onChange={setClientId} clearable placeholder="Tous les clients" />
        </div>
        <div style={{ width: 200 }} className="hide-sm">
          <CategoryPicker scope="project" value={categoryId} onChange={setCategoryId} placeholder="Toutes les prestations" />
        </div>
        <span className="spacer" />
        {view === 'board' ? (
          <Switch checked={showCancelled} onChange={setShowCancelled} label={<span className="small muted">Afficher les annulés</span>} />
        ) : (
          <div className="chips">
            <button type="button" className="chip" aria-pressed={!statusFilter} onClick={() => setParams({})}>
              Tous
            </button>
            {PROJECT_STATUSES.map((s) => (
              <button key={s} type="button" className="chip" aria-pressed={statusFilter === s} onClick={() => setParams(statusFilter === s ? {} : { status: s })}>
                <ProjectStatusIcon status={s} size={12} /> {PROJECT_STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        )}
      </div>

      {isLoading && <SkeletonRows rows={6} />}
      {data && data.length === 0 && (
        <div className="panel-scroll">
          <EmptyState
            icon={FolderKanban}
            title="Aucun projet"
            text="Suivez chaque prestation, du devis à la livraison : logos, sites, flyers, menus QR code…"
            actions={
              <Button variant="primary" icon={FolderPlus} onClick={() => create.newProject()}>
                Créer un projet
              </Button>
            }
          />
        </div>
      )}

      {data && data.length > 0 && view === 'board' && (
        <div className="board">
          {columns.map((status) => {
            const items = filtered.filter((p) => p.status === status);
            const total = items.reduce((s, p) => s + (p.price ?? 0), 0);
            return (
              <section
                key={status}
                className={`board-col ${dragOver === status ? 'is-over' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(status);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(null);
                }}
                onDrop={(e) => onDrop(e, status)}
                aria-label={PROJECT_STATUS_LABEL[status]}
              >
                <header className="board-col-head">
                  <ProjectStatusIcon status={status} />
                  <span className="medium">{PROJECT_STATUS_LABEL[status]}</span>
                  <span className="subtle num">{items.length}</span>
                  <span className="grow" />
                  {total > 0 && <span className="subtle small num">{money(total, { round: true })}</span>}
                  <button type="button" className="icon-btn sm" aria-label={`Nouveau projet ${PROJECT_STATUS_LABEL[status]}`} onClick={() => create.newProject({ status })}>
                    <Plus aria-hidden />
                  </button>
                </header>
                <div className="board-list">
                  {items.map((p) => (
                    <ProjectCard key={p.id} project={p} onMove={(s) => move(p, s)} />
                  ))}
                  {!items.length && <div className="board-empty">{touch ? 'Aucun projet' : 'Glissez un projet ici'}</div>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {data && data.length > 0 && view === 'list' && (
        <div className="panel-scroll">
          {listRows.length ? <ProjectsTable projects={listRows} showClient /> : <EmptyState compact icon={FolderKanban} title="Aucun projet ne correspond" />}
        </div>
      )}
    </>
  );
}

function ProjectCard({ project: p, onMove }: { project: Project; onMove: (s: ProjectStatus) => void }) {
  const navigate = useNavigate();
  return (
    <article
      className="pcard"
      draggable={!matchesMedia(COARSE)}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/project', p.id);
        e.dataTransfer.effectAllowed = 'move';
        (e.currentTarget as HTMLElement).classList.add('is-dragging');
      }}
      onDragEnd={(e) => (e.currentTarget as HTMLElement).classList.remove('is-dragging')}
      onClick={() => navigate(`/projects/${p.id}`)}
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && navigate(`/projects/${p.id}`)}
    >
      <div className="row start gap-2">
        <span onClick={(e) => e.stopPropagation()}>
          <ProjectStatusMenu status={p.status} onChange={onMove} compact />
        </span>
        <div className="grow" style={{ minWidth: 0, paddingTop: 4 }}>
          <div className="pcard-title">{p.name}</div>
          <Link to={`/clients/${p.client_id}`} className="pcard-client truncate hover-underline" onClick={(e) => e.stopPropagation()}>
            {p.client_name}
          </Link>
        </div>
      </div>
      <div className="pcard-meta">
        {p.category_name && (
          <span className="tag">
            <span className="swatch" style={{ background: p.category_color ?? 'var(--fg-3)' }} aria-hidden />
            <span className="truncate">{p.category_name}</span>
          </span>
        )}
        {p.is_web && (
          <span className="tag" title={p.web?.domain ?? 'Projet web'}>
            <Globe size={11} aria-hidden />
            {p.web?.domain ? <span className="truncate" style={{ maxWidth: 110 }}>{p.web.domain}</span> : 'Web'}
          </span>
        )}
      </div>
      <div className="pcard-foot">
        <span className="small">{p.status === 'done' ? <span className="subtle">Livré</span> : <DueDate date={p.due_date} done={p.status === 'cancelled'} />}</span>
        <span className="grow" />
        {p.price !== null && <Amount cents={p.price} className="small medium" />}
        <UserAvatar userId={p.updated_by} size="xs" />
      </div>
    </article>
  );
}
