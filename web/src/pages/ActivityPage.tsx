import { Activity as ActivityIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { ActivityFeed, PageHeader } from '../components/common.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, SkeletonRows } from '../components/ui/display.tsx';
import { Select } from '../components/ui/form.tsx';
import { ENTITY_LABEL } from '../lib/activity.ts';
import { useActivity, useUsers } from '../lib/queries.ts';

export default function ActivityPage() {
  const { data: users } = useUsers();
  const [user, setUser] = useState('');
  const [entity, setEntity] = useState('');
  const [limit, setLimit] = useState(100);
  const { data, isLoading, isFetching } = useActivity({ user: user || undefined, entity: entity || undefined, limit });

  const groups = useMemo(() => {
    const m = new Map<string, NonNullable<typeof data>>();
    for (const a of data ?? []) {
      const day = a.created_at.slice(0, 10);
      m.set(day, [...(m.get(day) ?? []), a]);
    }
    return [...m.entries()];
  }, [data]);

  return (
    <>
      <PageHeader
        title={
          <>
            <ActivityIcon aria-hidden /> Journal d'activité
          </>
        }
      />
      <div className="toolbar">
        <div style={{ width: 200 }}>
          <Select value={user} onChange={setUser} placeholder="Toute l'équipe" options={(users ?? []).map((u) => ({ value: u.id, label: u.name }))} size="sm" aria-label="Filtrer par personne" />
        </div>
        <div style={{ width: 200 }}>
          <Select value={entity} onChange={setEntity} placeholder="Tous les modules" options={Object.entries(ENTITY_LABEL).map(([value, label]) => ({ value, label }))} size="sm" aria-label="Filtrer par module" />
        </div>
        <span className="spacer" />
        <span className="subtle small">Chaque création, modification, paiement et accès au coffre est horodaté.</span>
      </div>
      <div className="panel-scroll">
        <div className="page narrow">
          {isLoading && <SkeletonRows rows={10} />}
          {data && data.length === 0 && <EmptyState icon={ActivityIcon} title="Aucune activité" />}
          {groups.map(([day, items]) => (
            <section key={day} className="activity-day">
              <h3 className="agenda-date">{format(parseISO(day), 'EEEE d MMMM yyyy', { locale: fr })}</h3>
              <div className="card card-body">
                <ActivityFeed items={items} />
              </div>
            </section>
          ))}
          {data && data.length >= limit && (
            <div className="center mt-4">
              <Button size="sm" loading={isFetching} onClick={() => setLimit((l) => Math.min(200, l + 100))} disabled={limit >= 200}>
                {limit >= 200 ? 'Affinez avec les filtres pour remonter plus loin' : 'Afficher plus'}
              </Button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
