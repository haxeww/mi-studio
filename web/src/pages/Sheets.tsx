import { useQueryClient } from '@tanstack/react-query';
import { Plus, Sheet as SheetIcon } from 'lucide-react';
import { useCallback, useEffect } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import type { RealtimeChange, Sheet, SheetSummary } from '../../../shared/types.ts';
import { PageHeader } from '../components/common.tsx';
import { DocTabs, PagePresence, type DocTabsLabels } from '../components/doc-tabs.tsx';
import { usePresenceLabel } from '../components/layout/AppShell.tsx';
import { SheetGrid } from '../components/SheetGrid.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../components/ui/display.tsx';
import { CLIENT_ID, http } from '../lib/api.ts';
import { useAction, useSheet, useSheets } from '../lib/queries.ts';
import { onRealtime } from '../lib/realtime.ts';
import { toast } from 'sonner';

const SHEET_TABS: DocTabsLabels = {
  create: 'Nouvelle feuille',
  duplicated: 'Feuille dupliquée',
  deleted: 'Feuille supprimée',
  deleteMessage: (s) => `${(s as SheetSummary).cell_count} cellule(s) remplie(s) seront supprimées pour toute l'équipe.`,
};

export default function Sheets() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: sheets, isLoading } = useSheets();
  const create = useAction((name: string) => http.post<Sheet>('/sheets', { name }), {
    onSuccess: (s) => navigate(`/sheets/${s.id}`),
  });

  if (!id && sheets?.length) return <Navigate to={`/sheets/${sheets[0].id}`} replace />;

  return (
    <>
      <PageHeader
        title={
          <>
            <SheetIcon aria-hidden /> Tableur
          </>
        }
        actions={
          <Button variant="primary" size="sm" icon={Plus} onClick={() => create.mutate(`Feuille ${(sheets?.length ?? 0) + 1}`)} loading={create.isPending}>
            Nouvelle feuille
          </Button>
        }
      >
        {id && <PagePresence path={`/sheets/${id}`} />}
      </PageHeader>
      {isLoading && (
        <div className="page">
          <Skeleton h={320} />
        </div>
      )}
      {sheets && sheets.length === 0 && (
        <div className="panel-scroll">
          <EmptyState
            icon={SheetIcon}
            title="Aucune feuille de calcul"
            text="Dépenses, grilles tarifaires, calculs, idées : un tableur partagé avec formules, tri et filtres."
            actions={
              <>
                <Button variant="primary" icon={Plus} onClick={() => create.mutate('Dépenses')}>
                  Créer une feuille
                </Button>
              </>
            }
          />
        </div>
      )}
      {id && sheets && <SheetLoader id={id} />}
      {sheets && sheets.length > 0 && (
        <DocTabs
          items={sheets}
          activeId={id}
          path="/sheets"
          labels={SHEET_TABS}
          onCreate={() => create.mutate(`Feuille ${sheets.length + 1}`)}
        />
      )}
    </>
  );
}

function SheetLoader({ id }: { id: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data, error } = useSheet(id);
  usePresenceLabel(data ? `Tableur · ${data.name}` : null);
  const reload = useCallback(async () => {
    try {
      const s = await qc.fetchQuery({ queryKey: ['sheet', id], queryFn: () => http.get<Sheet>(`/sheets/${id}`), staleTime: 0 });
      return s;
    } catch {
      return undefined;
    }
  }, [qc, id]);

  useEffect(
    () =>
      onRealtime<RealtimeChange>('change', (ch) => {
        if (ch.entity === 'sheet' && ch.id === id && ch.action === 'deleted' && ch.origin !== CLIENT_ID) {
          toast('Cette feuille a été supprimée');
          navigate('/sheets');
        }
      }),
    [id, navigate],
  );
  useEffect(() => onRealtime('reconnect', () => void reload()), [reload]);

  if (error) return <EmptyState icon={SheetIcon} title="Feuille introuvable" />;
  if (!data) {
    return (
      <div className="page">
        <Skeleton h={360} />
      </div>
    );
  }
  return <SheetGrid key={id} sheet={data} onReload={reload} />;
}
