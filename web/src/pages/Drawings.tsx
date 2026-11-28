import { useQueryClient } from '@tanstack/react-query';
import { Check, CloudOff, Loader2, PenTool, Plus } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { Drawing, DrawingSummary, RealtimeChange } from '../../../shared/types.ts';
import { PageHeader } from '../components/common.tsx';
import { DocTabs, PagePresence, type DocTabsLabels } from '../components/doc-tabs.tsx';
import { usePresenceLabel } from '../components/layout/AppShell.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../components/ui/display.tsx';
import { CLIENT_ID, http } from '../lib/api.ts';
import { relative } from '../lib/format.ts';
import { lazyWithReload } from '../lib/pwa.ts';
import { useAction, useDrawing, useDrawings } from '../lib/queries.ts';
import { onRealtime } from '../lib/realtime.ts';
import type { SaveState } from '../components/DrawingBoard.tsx';

// Excalidraw is large: it only loads when a drawing is opened.
const DrawingBoard = lazy(lazyWithReload(() => import('../components/DrawingBoard.tsx').then((m) => ({ default: m.DrawingBoard }))));

const TABS: DocTabsLabels = {
  create: 'Nouveau dessin',
  duplicated: 'Dessin dupliqué',
  deleted: 'Dessin supprimé',
  deleteMessage: (d) => `${(d as DrawingSummary).element_count} élément(s) seront supprimés pour toute l'équipe.`,
};

export default function Drawings() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: drawings, isLoading } = useDrawings();
  const [save, setSave] = useState<SaveState | null>(null);
  const create = useAction((name: string) => http.post<Drawing>('/drawings', { name }), {
    onSuccess: (d) => navigate(`/drawings/${d.id}`),
  });

  if (!id && drawings?.length) return <Navigate to={`/drawings/${drawings[0].id}`} replace />;

  return (
    <>
      <PageHeader
        title={
          <>
            <PenTool aria-hidden /> Dessins
          </>
        }
        actions={
          <Button variant="primary" size="sm" icon={Plus} onClick={() => create.mutate(`Dessin ${(drawings?.length ?? 0) + 1}`)} loading={create.isPending}>
            Nouveau dessin
          </Button>
        }
      >
        {id && save && <SaveIndicator state={save} />}
        {id && <PagePresence path={`/drawings/${id}`} />}
      </PageHeader>
      {isLoading && (
        <div className="page">
          <Skeleton h={320} />
        </div>
      )}
      {drawings && drawings.length === 0 && (
        <div className="panel-scroll">
          <EmptyState
            icon={PenTool}
            title="Aucun dessin"
            text="Croquis, maquettes de logo, arborescences de site, schémas pour un client : un tableau blanc partagé, modifiable à plusieurs en direct."
            actions={
              <Button variant="primary" icon={Plus} onClick={() => create.mutate('Premier croquis')}>
                Créer un dessin
              </Button>
            }
          />
        </div>
      )}
      {id && drawings && <DrawingLoader key={id} id={id} onSaveState={setSave} />}
      {drawings && drawings.length > 0 && (
        <DocTabs items={drawings} activeId={id} path="/drawings" labels={TABS} onCreate={() => create.mutate(`Dessin ${drawings.length + 1}`)} />
      )}
    </>
  );
}

/** Saving is automatic: this only tells where it stands. */
function SaveIndicator({ state }: { state: SaveState }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  if (state.status === 'error') {
    return (
      <span className="save-state bad" role="status">
        <CloudOff aria-hidden /> Non enregistré · nouvel essai…
      </span>
    );
  }
  if (state.status === 'saving' || state.status === 'pending') {
    return (
      <span className="save-state" role="status">
        <Loader2 aria-hidden className="spin" /> Enregistrement…
      </span>
    );
  }
  return (
    <span className="save-state ok" role="status" title="Chaque modification est enregistrée automatiquement">
      <Check aria-hidden /> Enregistré{state.savedAt ? ` ${relative(new Date(state.savedAt).toISOString())}` : ''}
    </span>
  );
}

function DrawingLoader({ id, onSaveState }: { id: string; onSaveState: (s: SaveState | null) => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data, error } = useDrawing(id);
  usePresenceLabel(data ? `Dessin · ${data.name}` : null);
  const reload = useCallback(async () => {
    try {
      return await qc.fetchQuery({ queryKey: ['drawing', id], queryFn: () => http.get<Drawing>(`/drawings/${id}`), staleTime: 0 });
    } catch {
      return undefined;
    }
  }, [qc, id]);

  useEffect(
    () =>
      onRealtime<RealtimeChange>('change', (ch) => {
        if (ch.entity === 'drawing' && ch.id === id && ch.action === 'deleted' && ch.origin !== CLIENT_ID) {
          toast('Ce dessin a été supprimé');
          navigate('/drawings');
        }
      }),
    [id, navigate],
  );

  const loading = (
    <div className="page">
      <Skeleton h={360} />
    </div>
  );
  if (error) return <EmptyState icon={PenTool} title="Dessin introuvable" />;
  if (!data) return loading;
  return (
    <Suspense fallback={loading}>
      <DrawingBoard key={id} drawing={data} onReload={reload} onSaveState={onSaveState} />
    </Suspense>
  );
}
