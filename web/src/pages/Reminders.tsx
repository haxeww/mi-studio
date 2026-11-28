import { BellRing, Plus } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addDaysISO, todayISO } from '../../../shared/invoice.ts';
import type { CalEvent } from '../../../shared/types.ts';
import { ClientPicker, PageHeader } from '../components/common.tsx';
import { useCreate } from '../components/create.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Segmented, SkeletonRows } from '../components/ui/display.tsx';
import { Input } from '../components/ui/form.tsx';
import { http } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { dateLong, dateShort } from '../lib/format.ts';
import { useAction, useReminders, useUsers } from '../lib/queries.ts';

type Scope = 'mine' | 'all';

export default function Reminders() {
  const { user } = useAuth();
  const { data, isLoading } = useReminders();
  const { data: users } = useUsers();
  const create = useCreate();
  const [params, setParams] = useSearchParams();
  const [scope, setScope] = useState<Scope>('mine');
  const today = todayISO();

  // Notification links open the reminder: /reminders?open=<id>
  useEffect(() => {
    const id = params.get('open');
    if (!id) return;
    http
      .get<CalEvent>(`/events/${id}`)
      .then((ev) => create.editEvent(ev))
      .catch(() => {})
      .finally(() => setParams({}, { replace: true }));
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = useAction((ev: CalEvent) => http.patch(`/events/${ev.id}`, { done: !ev.done }), {});
  const forMe = (r: CalEvent) => !r.assignee_id || r.assignee_id === user.id;
  const list = (data ?? []).filter((r) => scope === 'all' || forMe(r));
  const open = list.filter((r) => !r.done);
  const groups: { title: string; items: CalEvent[]; tone?: string }[] = [
    { title: 'En retard', items: open.filter((r) => r.date < today), tone: 'bad-text' },
    { title: "Aujourd'hui", items: open.filter((r) => r.date === today), tone: 'accent-text' },
    { title: 'À venir', items: open.filter((r) => r.date > today) },
    { title: 'Faits ces 30 derniers jours', items: list.filter((r) => r.done) },
  ];
  const who = (r: CalEvent) => {
    if (!r.assignee_id) return 'Tout le monde';
    if (r.assignee_id === user.id) return 'Moi';
    return users?.find((u) => u.id === r.assignee_id)?.name.split(' ')[0] ?? '—';
  };

  return (
    <>
      <PageHeader
        title={
          <>
            <BellRing aria-hidden /> Rappels
          </>
        }
        actions={
          <Button size="sm" variant="primary" icon={Plus} onClick={() => create.newEvent({ type: 'reminder', date: today, assignee_id: user.id })}>
            Rappel détaillé
          </Button>
        }
      />
      <div className="panel-scroll">
        <div className="page narrow">
          <QuickAdd />
          <div className="row between mt-4 mb-3">
            <p className="subtle small">Une notification arrive sur les appareils où elle est activée, à l'heure prévue (9 h sans heure).</p>
            <Segmented
              value={scope}
              onChange={setScope}
              label="Rappels affichés"
              items={[
                { value: 'mine', label: 'Pour moi' },
                { value: 'all', label: 'Tous' },
              ]}
            />
          </div>
          {isLoading && <SkeletonRows rows={4} />}
          {data && list.length === 0 && <EmptyState icon={BellRing} title="Aucun rappel" text="Relancer un client, renouveler un domaine, préparer un rendez-vous : notez-le ici, vous serez prévenu le moment venu." />}
          <div className="agenda">
            {groups
              .filter((g) => g.items.length)
              .map((g) => (
                <section key={g.title} className="agenda-day">
                  <h3 className={`agenda-date ${g.tone ?? ''}`}>
                    {g.title} <span className="subtle">· {g.items.length}</span>
                  </h3>
                  <ul>
                    {g.items.map((r) => (
                      <li key={r.id} className={`agenda-item ${r.done ? 'is-done' : ''}`}>
                        <input type="checkbox" className="checkbox" checked={r.done} onChange={() => toggle.mutate(r)} aria-label={r.done ? 'Rouvrir' : 'Marquer comme fait'} />
                        <button type="button" className="grow" style={{ textAlign: 'left', minWidth: 0 }} onClick={() => create.editEvent(r)}>
                          <div className="medium truncate">{r.title}</div>
                          <div className="subtle small truncate">
                            {[
                              r.date === today ? "aujourd'hui" : r.date === addDaysISO(today, 1) ? 'demain' : r.date < today ? dateShort(r.date) : dateLong(r.date),
                              r.start_time ?? null,
                              r.project_name ?? r.client_name,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </button>
                        <span className="tag">{who(r)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
          </div>
        </div>
      </div>
    </>
  );
}

function QuickAdd() {
  const { user } = useAuth();
  const { data: users } = useUsers();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayISO());
  const [time, setTime] = useState('');
  const [assignee, setAssignee] = useState<string>(user.id);
  const [clientId, setClientId] = useState<string | null>(null);
  const add = useAction((body: unknown) => http.post('/events', body), {
    success: 'Rappel ajouté',
    onSuccess: () => {
      setTitle('');
      setTime('');
      setClientId(null);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    add.mutate({ title: title.trim(), type: 'reminder', date, start_time: time || null, assignee_id: assignee === 'all' ? null : assignee, client_id: clientId });
  };
  const others = (users ?? []).filter((u) => u.active && u.id !== user.id);
  return (
    <form className="card quick-reminder" onSubmit={submit}>
      <Input value={title} onChange={setTitle} placeholder="Rappeler Acme pour le devis…" aria-label="Rappel" />
      <div className="quick-reminder-row">
        <Input type="date" value={date} onChange={setDate} aria-label="Date" />
        <Input type="time" value={time} onChange={setTime} aria-label="Heure" />
        <Segmented
          value={assignee}
          onChange={setAssignee}
          label="Pour qui"
          items={[{ value: user.id, label: 'Moi' }, ...others.map((u) => ({ value: u.id, label: u.name.split(' ')[0] })), { value: 'all', label: 'Tous' }]}
        />
        <div className="grow" style={{ minWidth: 160 }}>
          <ClientPicker value={clientId} onChange={setClientId} clearable placeholder="Client (facultatif)" />
        </div>
        <Button type="submit" variant="primary" icon={Plus} loading={add.isPending} disabled={!title.trim()}>
          Ajouter
        </Button>
      </div>
    </form>
  );
}
