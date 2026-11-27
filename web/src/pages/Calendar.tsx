import { addDays, addMonths, endOfMonth, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { fr } from 'date-fns/locale';
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, LayoutGrid, List } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { addDaysISO, todayISO } from '../../../shared/invoice.ts';
import type { CalEvent, CalendarItem, CalendarItemKind } from '../../../shared/types.ts';
import { PageHeader } from '../components/common.tsx';
import { useCreate } from '../components/create.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Segmented } from '../components/ui/display.tsx';
import { Dialog } from '../components/ui/overlay.tsx';
import { itemMeta, KIND_META } from '../components/upcoming.tsx';
import { http } from '../lib/api.ts';
import { dateLong, money } from '../lib/format.ts';
import { PHONE, useMediaQuery } from '../lib/media.ts';
import { useAction, useCalendar } from '../lib/queries.ts';

type View = 'month' | 'agenda';
const KINDS: { value: CalendarItemKind; label: string }[] = [
  { value: 'event', label: 'Rendez-vous & tâches' },
  { value: 'project_due', label: 'Livraisons' },
  { value: 'invoice_due', label: 'Échéances' },
  { value: 'domain_expiry', label: 'Domaines' },
];
const iso = (d: Date) => format(d, 'yyyy-MM-dd');

export default function Calendar() {
  const create = useCreate();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [view, setView] = useState<View>(() => (window.matchMedia('(max-width: 720px)').matches ? 'agenda' : 'month'));
  const [hidden, setHidden] = useState<Set<CalendarItemKind>>(new Set());
  const [dayOpen, setDayOpen] = useState<string | null>(null);
  const phone = useMediaQuery(PHONE);

  const gridStart = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const today = todayISO();
  const range = view === 'month' ? { from: iso(days[0]), to: iso(days[41]) } : { from: iso(startOfMonth(month)), to: iso(endOfMonth(addMonths(month, 2))) };
  const { data } = useCalendar(range.from, range.to);
  const items = (data ?? []).filter((i) => !hidden.has(i.kind));
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarItem[]>();
    for (const it of items) m.set(it.date, [...(m.get(it.date) ?? []), it]);
    return m;
  }, [items]);

  // Deep link: /calendar?event=id opens the event.
  useEffect(() => {
    const id = params.get('event');
    if (!id) return;
    http
      .get<CalEvent>(`/events/${id}`)
      .then((ev) => {
        setMonth(startOfMonth(parseISO(ev.date)));
        create.editEvent(ev);
      })
      .catch(() => {})
      .finally(() => setParams({}, { replace: true }));
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleDone = useAction((ev: CalEvent) => http.patch(`/events/${ev.id}`, { done: !ev.done }), {});
  const openItem = (it: CalendarItem) => (it.kind === 'event' && it.event ? create.editEvent(it.event) : navigate(it.href));

  return (
    <>
      <PageHeader
        title={
          <>
            <CalendarDays aria-hidden /> Calendrier
          </>
        }
        actions={
          <Button size="sm" variant="primary" icon={CalendarPlus} onClick={() => create.newEvent({ date: today })}>
            Événement
          </Button>
        }
      />
      <div className="toolbar">
        <div className="row gap-1">
          <button type="button" className="icon-btn" onClick={() => setMonth((m) => addMonths(m, -1))} aria-label="Mois précédent">
            <ChevronLeft aria-hidden />
          </button>
          <button type="button" className="icon-btn" onClick={() => setMonth((m) => addMonths(m, 1))} aria-label="Mois suivant">
            <ChevronRight aria-hidden />
          </button>
          <h2 className="cal-title">{format(month, 'MMMM yyyy', { locale: fr })}</h2>
          <Button size="sm" variant="ghost" onClick={() => setMonth(startOfMonth(new Date()))}>
            Aujourd'hui
          </Button>
        </div>
        <span className="spacer" />
        <div className="chips hide-sm">
          {KINDS.map((k) => {
            const meta = KIND_META[k.value];
            const on = !hidden.has(k.value);
            return (
              <button
                key={k.value}
                type="button"
                className="chip"
                aria-pressed={on}
                onClick={() =>
                  setHidden((h) => {
                    const n = new Set(h);
                    if (n.has(k.value)) n.delete(k.value);
                    else n.add(k.value);
                    return n;
                  })
                }
                style={on ? { background: 'var(--surface)', color: 'var(--fg)', boxShadow: 'inset 0 0 0 1px var(--line-2)' } : { opacity: 0.55 }}
              >
                <span className="dot" style={{ color: meta.color }} aria-hidden /> {k.label}
              </button>
            );
          })}
        </div>
        <Segmented
          value={view}
          onChange={setView}
          label="Affichage"
          items={[
            { value: 'month', icon: LayoutGrid, title: 'Mois' },
            { value: 'agenda', icon: List, title: 'Agenda' },
          ]}
        />
      </div>

      {view === 'month' ? (
        <div className="cal">
          <div className="cal-head">
            {['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="cal-grid">
            {days.map((d) => {
              const key = iso(d);
              const list = byDay.get(key) ?? [];
              const outside = !isSameMonth(d, month);
              return (
                <div
                  key={key}
                  className={`cal-day ${outside ? 'is-outside' : ''} ${key === today ? 'is-today' : ''} ${d.getDay() === 0 || d.getDay() === 6 ? 'is-weekend' : ''}`}
                  onClick={(e) => {
                    // On a phone the cells are too small to aim at a chip: a tap opens the day.
                    if (phone) setDayOpen(key);
                    else if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('cal-num')) create.newEvent({ date: key });
                  }}
                >
                  <span className="cal-num">{d.getDate()}</span>
                  <div className="cal-items">
                    {list.slice(0, phone ? 4 : 3).map((it) => {
                      const meta = itemMeta(it);
                      return (
                        <button
                          key={it.key}
                          type="button"
                          className={`cal-chip ${it.done ? 'is-done' : ''}`}
                          style={{ ['--k' as string]: meta.color, ['--ks' as string]: meta.soft }}
                          onClick={(e) => {
                            if (phone) return; // handled by the day cell
                            e.stopPropagation();
                            openItem(it);
                          }}
                          tabIndex={phone ? -1 : undefined}
                          title={[it.time, it.title, it.subtitle].filter(Boolean).join(' · ')}
                        >
                          {it.time && <span className="cal-time">{it.time}</span>}
                          <span className="truncate">{it.title}</span>
                        </button>
                      );
                    })}
                    {!phone && list.length > 3 && (
                      <button
                        type="button"
                        className="cal-more"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDayOpen(key);
                        }}
                      >
                        + {list.length - 3} autre{list.length - 3 > 1 ? 's' : ''}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="panel-scroll">
          <div className="page narrow">
            {items.length === 0 && <EmptyState icon={CalendarDays} title="Rien de prévu" text="Aucun événement ni échéance sur ces trois mois." />}
            <Agenda items={items} today={today} onOpen={openItem} onToggle={(ev) => toggleDone.mutate(ev)} />
          </div>
        </div>
      )}

      <Dialog open={!!dayOpen} onClose={() => setDayOpen(null)} title={dayOpen ? dateLong(dayOpen) : ''} size="sm">
        <div className="dialog-body" style={{ paddingTop: 8 }}>
          {dayOpen && !byDay.get(dayOpen)?.length && <p className="subtle small" style={{ padding: '6px 0 4px' }}>Rien de prévu ce jour-là.</p>}
          <Agenda items={dayOpen ? (byDay.get(dayOpen) ?? []) : []} today={today} onOpen={(it) => { setDayOpen(null); openItem(it); }} onToggle={(ev) => toggleDone.mutate(ev)} flat />
          <Button className="mt-3" size="sm" icon={CalendarPlus} onClick={() => { const d = dayOpen; setDayOpen(null); create.newEvent({ date: d ?? today }); }}>
            Ajouter ce jour-là
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function Agenda({
  items,
  today,
  onOpen,
  onToggle,
  flat,
}: {
  items: CalendarItem[];
  today: string;
  onOpen: (it: CalendarItem) => void;
  onToggle: (ev: CalEvent) => void;
  flat?: boolean;
}) {
  const groups = useMemo(() => {
    const m = new Map<string, CalendarItem[]>();
    for (const it of items) m.set(it.date, [...(m.get(it.date) ?? []), it]);
    return [...m.entries()];
  }, [items]);
  return (
    <div className="agenda">
      {groups.map(([day, list]) => (
        <section key={day} className="agenda-day">
          {!flat && (
            <h3 className={`agenda-date ${day === today ? 'is-today' : ''} ${day < today ? 'is-past' : ''}`}>
              {day === today ? "Aujourd'hui" : day === addDaysISO(today, 1) ? 'Demain' : dateLong(day)}
            </h3>
          )}
          <ul>
            {list.map((it) => {
              const meta = itemMeta(it);
              const Icon = meta.icon;
              const isTask = it.kind === 'event' && (it.event_type === 'task' || it.event_type === 'reminder');
              return (
                <li key={it.key} className={`agenda-item ${it.done ? 'is-done' : ''}`}>
                  {isTask && it.event ? (
                    <input type="checkbox" className="checkbox" checked={it.done} onChange={() => onToggle(it.event!)} aria-label="Marquer comme fait" />
                  ) : (
                    <span className="upcoming-icon" style={{ color: meta.color, background: meta.soft }}>
                      <Icon aria-hidden />
                    </span>
                  )}
                  <button type="button" className="grow" style={{ textAlign: 'left', minWidth: 0 }} onClick={() => onOpen(it)}>
                    <div className="medium truncate">{it.title}</div>
                    <div className="subtle small truncate">{[it.time && `${it.time}${it.event?.end_time ? `–${it.event.end_time}` : ''}`, it.subtitle, it.amount ? money(it.amount) : null].filter(Boolean).join(' · ') || meta.label}</div>
                  </button>
                  <span className="tag">{meta.label}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
