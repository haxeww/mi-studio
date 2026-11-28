import { ChevronLeft, ChevronRight, Pause, Play, Plus, Timer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDaysISO, todayISO } from '../../../shared/invoice.ts';
import type { TimeEntry } from '../../../shared/types.ts';
import { PageHeader } from '../components/common.tsx';
import { formatMinutes, TimeEntryDialog, TimeList, useTimer } from '../components/time.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Segmented, SkeletonRows } from '../components/ui/display.tsx';
import { useAuth } from '../lib/auth.tsx';
import { date } from '../lib/format.ts';
import { useTime } from '../lib/queries.ts';

const DAY_LABEL = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

function mondayOf(iso: string) {
  const d = new Date(`${iso}T12:00:00`);
  return addDaysISO(iso, -((d.getDay() + 6) % 7));
}

export default function TimePage() {
  const { user } = useAuth();
  const [who, setWho] = useState<'me' | 'all'>('me');
  const [week, setWeek] = useState(() => mondayOf(todayISO()));
  const end = addDaysISO(week, 6);
  const { data, isLoading } = useTime({ from: week, to: end, user: who === 'me' ? user.id : undefined });
  const { running, start, stop } = useTimer();
  const [editing, setEditing] = useState<TimeEntry | 'new' | null>(null);
  const today = todayISO();

  const entries = data ?? [];
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDaysISO(week, i)), [week]);
  const perDay = days.map((d) => entries.filter((e) => e.date === d).reduce((s, e) => s + e.minutes, 0));
  const max = Math.max(60, ...perDay);
  const total = perDay.reduce((s, m) => s + m, 0);
  const billable = entries.filter((e) => e.billable).reduce((s, e) => s + e.minutes, 0);
  const byProject = useMemo(() => {
    const m = new Map<string, { id: string; name: string; client: string; minutes: number }>();
    for (const e of entries) {
      const p = m.get(e.project_id) ?? { id: e.project_id, name: e.project_name, client: e.client_name, minutes: 0 };
      p.minutes += e.minutes;
      m.set(e.project_id, p);
    }
    return [...m.values()].sort((a, b) => b.minutes - a.minutes);
  }, [entries]);
  const recent = byProject.slice(0, 3);

  return (
    <>
      <PageHeader
        title={
          <>
            <Timer aria-hidden /> Temps
          </>
        }
        actions={
          <>
            {running && (
              <Button size="sm" variant="primary" icon={Pause} loading={stop.isPending} onClick={() => stop.mutate(undefined)}>
                <span className="truncate" style={{ maxWidth: 160 }}>
                  Arrêter · {running.project_name}
                </span>
              </Button>
            )}
            <Button size="sm" icon={Plus} onClick={() => setEditing('new')}>
              Ajouter du temps
            </Button>
          </>
        }
      />
      <div className="panel-scroll">
        <div className="page">
          <div className="row between wrap gap-2" style={{ marginBottom: 16 }}>
            <div className="row gap-1">
              <button type="button" className="icon-btn" aria-label="Semaine précédente" onClick={() => setWeek(addDaysISO(week, -7))}>
                <ChevronLeft aria-hidden />
              </button>
              <button type="button" className="icon-btn" aria-label="Semaine suivante" onClick={() => setWeek(addDaysISO(week, 7))}>
                <ChevronRight aria-hidden />
              </button>
              <span className="medium" style={{ marginLeft: 6 }}>
                {date(week, 'd MMM')} – {date(end, 'd MMM yyyy')}
              </span>
              {week !== mondayOf(today) && (
                <Button size="sm" variant="ghost" onClick={() => setWeek(mondayOf(today))}>
                  Cette semaine
                </Button>
              )}
            </div>
            <Segmented
              value={who}
              onChange={setWho}
              label="Personne"
              items={[
                { value: 'me', label: 'Moi' },
                { value: 'all', label: 'Le studio' },
              ]}
            />
          </div>

          <div className="card card-body time-week">
            <div className="row between" style={{ marginBottom: 12 }}>
              <div>
                <div className="stat-label">Total de la semaine</div>
                <div className="stat-value">{formatMinutes(total)}</div>
              </div>
              <div className="r">
                <div className="stat-label">Facturable</div>
                <div className="stat-value">{total ? `${Math.round((billable / total) * 100)} %` : '—'}</div>
              </div>
            </div>
            <div className="time-bars" role="img" aria-label={`Temps par jour : ${days.map((d, i) => `${DAY_LABEL[i]} ${formatMinutes(perDay[i])}`).join(', ')}`}>
              {days.map((d, i) => (
                <div key={d} className={`time-bar ${d === today ? 'is-today' : ''}`} title={`${date(d, 'EEEE d MMMM')} · ${formatMinutes(perDay[i])}`}>
                  <span className="time-bar-val num">{perDay[i] ? formatMinutes(perDay[i]) : ''}</span>
                  <span className="time-bar-track">
                    <span style={{ height: `${(perDay[i] / max) * 100}%` }} />
                  </span>
                  <span className="time-bar-day">{DAY_LABEL[i]}</span>
                </div>
              ))}
            </div>
          </div>

          {!running && recent.length > 0 && (
            <div className="row gap-2 wrap" style={{ margin: '16px 0 0' }}>
              <span className="subtle small">Reprendre :</span>
              {recent.map((p) => (
                <Button key={p.id} size="sm" variant="ghost" icon={Play} loading={start.isPending && start.variables?.project_id === p.id} onClick={() => start.mutate({ project_id: p.id })}>
                  {p.name}
                </Button>
              ))}
            </div>
          )}

          <div className="split" style={{ marginTop: 16 }}>
            <div className="card" style={{ minWidth: 0 }}>
              {isLoading && <SkeletonRows rows={5} />}
              {data && entries.length === 0 && (
                <EmptyState
                  compact
                  icon={Timer}
                  title="Aucun temps cette semaine"
                  text="Lancez le chronomètre depuis la barre latérale ou un projet, ou ajoutez du temps après coup."
                  actions={
                    <Button size="sm" icon={Plus} onClick={() => setEditing('new')}>
                      Ajouter du temps
                    </Button>
                  }
                />
              )}
              {entries.length > 0 && <TimeList entries={entries} showProject onEdit={setEditing} />}
            </div>
            <aside className="side-card">
              <div className="side-card-head">Par projet</div>
              {byProject.length ? (
                <ul className="time-projects">
                  {byProject.map((p) => (
                    <li key={p.id}>
                      <Link to={`/projects/${p.id}?tab=time`} className="grow truncate link">
                        {p.name}
                        <span className="subtle small"> · {p.client}</span>
                      </Link>
                      <span className="num medium">{formatMinutes(p.minutes)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="subtle small" style={{ padding: '4px 0 6px' }}>
                  Rien cette semaine.
                </div>
              )}
            </aside>
          </div>
        </div>
      </div>
      {editing && <TimeEntryDialog entry={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
