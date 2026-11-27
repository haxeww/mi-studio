import { useQueryClient } from '@tanstack/react-query';
import { Copy, Pencil, Plus, Sheet as SheetIcon, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import type { RealtimeChange, Sheet, SheetSummary } from '../../../shared/types.ts';
import { PageHeader } from '../components/common.tsx';
import { usePresenceLabel } from '../components/layout/AppShell.tsx';
import { SheetGrid } from '../components/SheetGrid.tsx';
import { Button } from '../components/ui/button.tsx';
import { Avatar, EmptyState, Skeleton } from '../components/ui/display.tsx';
import { Popover, useConfirm } from '../components/ui/overlay.tsx';
import { CLIENT_ID, http } from '../lib/api.ts';
import { relative } from '../lib/format.ts';
import { useAction, useSheet, useSheets, useUserMap } from '../lib/queries.ts';
import { onRealtime, usePresence } from '../lib/realtime.ts';
import { useAuth } from '../lib/auth.tsx';
import { toast } from 'sonner';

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
        {id && <SheetPresence id={id} />}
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
      {sheets && sheets.length > 0 && <SheetTabs sheets={sheets} activeId={id} onCreate={() => create.mutate(`Feuille ${sheets.length + 1}`)} />}
    </>
  );
}

function SheetPresence({ id }: { id: string }) {
  const presence = usePresence();
  const users = useUserMap();
  const { user } = useAuth();
  const here = presence.filter((p) => p.user_id !== user.id && p.path === `/sheets/${id}`);
  if (!here.length) return null;
  return (
    <span className="ph-presence">
      {here.map((p) => {
        const u = users.get(p.user_id);
        return <Avatar key={p.user_id} name={u?.name} color={u?.color} size="xs" online />;
      })}
      <span className="hide-sm">{here.map((p) => users.get(p.user_id)?.name.split(' ')[0]).join(', ')} édite aussi</span>
    </span>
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

function SheetTabs({ sheets, activeId, onCreate }: { sheets: SheetSummary[]; activeId?: string; onCreate: () => void }) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [menu, setMenu] = useState<{ sheet: SheetSummary; anchor: HTMLElement } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const rename = useAction(({ id, name }: { id: string; name: string }) => http.patch(`/sheets/${id}`, { name }), {});
  const dup = useAction((id: string) => http.post<Sheet>(`/sheets/${id}/duplicate`), { success: 'Feuille dupliquée', onSuccess: (s) => navigate(`/sheets/${s.id}`) });
  const remove = useAction((id: string) => http.del(`/sheets/${id}`), {
    success: 'Feuille supprimée',
    onSuccess: (_r, id) => {
      const next = sheets.find((s) => s.id !== id);
      navigate(next ? `/sheets/${next.id}` : '/sheets');
    },
  });

  return (
    <div className="sheet-tabs" role="tablist">
      {sheets.map((s) =>
        renaming === s.id ? (
          <input
            key={s.id}
            className="input input-sm sheet-tab-input"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              if (name.trim() && name.trim() !== s.name) rename.mutate({ id: s.id, name: name.trim() });
              setRenaming(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setRenaming(null);
            }}
          />
        ) : (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={s.id === activeId}
            className="sheet-tab"
            onClick={(e) => {
              // Clicking (or tapping) the sheet already open shows its options: works without a right-click.
              if (s.id === activeId) setMenu({ sheet: s, anchor: e.currentTarget });
              else navigate(`/sheets/${s.id}`);
            }}
            onDoubleClick={() => {
              setName(s.name);
              setRenaming(s.id);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ sheet: s, anchor: e.currentTarget });
            }}
            title={`Modifiée ${relative(s.updated_at)}${s.id === activeId ? ' · cliquez pour renommer, dupliquer ou supprimer' : ''}`}
          >
            {s.name}
          </button>
        ),
      )}
      <button type="button" className="icon-btn sm" onClick={onCreate} aria-label="Nouvelle feuille" title="Nouvelle feuille">
        <Plus aria-hidden />
      </button>
      <span className="grow" />
      <span className="subtle tiny hide-sm" style={{ paddingRight: 12 }}>
        Cliquez sur l'onglet ouvert pour le renommer, le dupliquer ou le supprimer
      </span>
      <Popover anchor={menu?.anchor ?? null} open={!!menu} onClose={() => setMenu(null)}>
        {menu && (
          <div role="menu">
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setName(menu.sheet.name);
                setRenaming(menu.sheet.id);
                setMenu(null);
              }}
            >
              <Pencil aria-hidden /> Renommer
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                dup.mutate(menu.sheet.id);
                setMenu(null);
              }}
            >
              <Copy aria-hidden /> Dupliquer
            </button>
            <div className="menu-sep" />
            <button
              type="button"
              className="menu-item danger"
              onClick={async () => {
                const s = menu.sheet;
                setMenu(null);
                if (await confirm({ title: `Supprimer « ${s.name} » ?`, message: `${s.cell_count} cellule(s) remplie(s) seront supprimées pour toute l'équipe.`, confirmLabel: 'Supprimer', danger: true }))
                  remove.mutate(s.id);
              }}
            >
              <Trash2 aria-hidden /> Supprimer
            </button>
          </div>
        )}
      </Popover>
    </div>
  );
}
