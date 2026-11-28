// Bottom tab bar for multi-document pages (spreadsheets, drawings): switch, rename, duplicate,
// delete. Plus the "X edits too" indicator shown in the page header.
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { http } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { relative } from '../lib/format.ts';
import { useAction, useUserMap } from '../lib/queries.ts';
import { usePresence } from '../lib/realtime.ts';
import { Avatar } from './ui/display.tsx';
import { Popover, useConfirm } from './ui/overlay.tsx';

interface TabItem {
  id: string;
  name: string;
  updated_at: string;
}

export interface DocTabsLabels {
  create: string;
  duplicated: string;
  deleted: string;
  deleteMessage: (item: TabItem) => string;
}

/** `path` is both the route and the API collection, e.g. "/sheets". */
export function DocTabs<T extends TabItem>({
  items,
  activeId,
  path,
  labels,
  onCreate,
}: {
  items: T[];
  activeId?: string;
  path: string;
  labels: DocTabsLabels;
  onCreate: () => void;
}) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [menu, setMenu] = useState<{ item: T; anchor: HTMLElement } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const rename = useAction(({ id, name }: { id: string; name: string }) => http.patch(`${path}/${id}`, { name }), {});
  const dup = useAction((id: string) => http.post<{ id: string }>(`${path}/${id}/duplicate`), {
    success: labels.duplicated,
    onSuccess: (d) => navigate(`${path}/${d.id}`),
  });
  const remove = useAction((id: string) => http.del(`${path}/${id}`), {
    success: labels.deleted,
    onSuccess: (_r, id) => {
      const next = items.find((s) => s.id !== id);
      navigate(next ? `${path}/${next.id}` : path);
    },
  });

  return (
    <div className="sheet-tabs" role="tablist">
      {items.map((s) =>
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
              // Clicking (or tapping) the open tab shows its options: works without a right-click.
              if (s.id === activeId) setMenu({ item: s, anchor: e.currentTarget });
              else navigate(`${path}/${s.id}`);
            }}
            onDoubleClick={() => {
              setName(s.name);
              setRenaming(s.id);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ item: s, anchor: e.currentTarget });
            }}
            title={`Dernière modification ${relative(s.updated_at)}${s.id === activeId ? ' · cliquez pour renommer, dupliquer ou supprimer' : ''}`}
          >
            {s.name}
          </button>
        ),
      )}
      <button type="button" className="icon-btn sm" onClick={onCreate} aria-label={labels.create} title={labels.create}>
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
                setName(menu.item.name);
                setRenaming(menu.item.id);
                setMenu(null);
              }}
            >
              <Pencil aria-hidden /> Renommer
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                dup.mutate(menu.item.id);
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
                const s = menu.item;
                setMenu(null);
                if (await confirm({ title: `Supprimer « ${s.name} » ?`, message: labels.deleteMessage(s), confirmLabel: 'Supprimer', danger: true }))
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

/** Avatars of the other people who have this page open. */
export function PagePresence({ path }: { path: string }) {
  const presence = usePresence();
  const users = useUserMap();
  const { user } = useAuth();
  const here = presence.filter((p) => p.user_id !== user.id && p.path === path);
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
