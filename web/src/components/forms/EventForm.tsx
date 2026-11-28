import { Trash2 } from 'lucide-react';
import type { FormEvent } from 'react';
import { EVENT_TYPE_LABEL, EVENT_TYPES, type EventType } from '../../../../shared/constants.ts';
import { todayISO } from '../../../../shared/invoice.ts';
import { eventSchema } from '../../../../shared/schemas.ts';
import type { CalEvent } from '../../../../shared/types.ts';
import { http } from '../../lib/api.ts';
import { useAuth } from '../../lib/auth.tsx';
import { useAction, useProjects, useUsers } from '../../lib/queries.ts';
import { useForm } from '../../lib/use-form.ts';
import { ClientPicker, ProjectPicker } from '../common.tsx';
import { Button } from '../ui/button.tsx';
import { Segmented } from '../ui/display.tsx';
import { Checkbox, Field, Input, Textarea } from '../ui/form.tsx';
import { Dialog, useConfirm } from '../ui/overlay.tsx';

type Values = {
  title: string;
  type: EventType;
  date: string;
  start_time: string;
  end_time: string;
  client_id: string | null;
  project_id: string | null;
  description: string;
  location: string;
  done: boolean;
  assignee_id: string | null;
};

export function EventFormDialog({
  open,
  onClose,
  event,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  event?: CalEvent | null;
  defaults?: Partial<CalEvent>;
}) {
  const editing = !!event;
  const src = event ?? defaults;
  const confirm = useConfirm();
  const { data: projects } = useProjects();
  const { data: users } = useUsers();
  const { user } = useAuth();
  const f = useForm<Values>({
    title: src?.title ?? '',
    type: src?.type ?? 'meeting',
    date: src?.date ?? todayISO(),
    start_time: src?.start_time ?? '',
    end_time: src?.end_time ?? '',
    client_id: src?.client_id ?? null,
    project_id: src?.project_id ?? null,
    description: src?.description ?? '',
    location: src?.location ?? '',
    done: src?.done ?? false,
    assignee_id: src?.assignee_id ?? null,
  });
  const save = useAction(
    (data: unknown) => (editing ? http.patch<CalEvent>(`/events/${event!.id}`, data) : http.post<CalEvent>('/events', data)),
    { success: editing ? 'Événement mis à jour' : 'Événement ajouté au calendrier', onSuccess: onClose, onError: f.applyServerErrors, silentFieldErrors: true },
  );
  const remove = useAction(() => http.del(`/events/${event!.id}`), { success: 'Événement supprimé', onSuccess: onClose });
  const v = f.values;
  const e = f.errors;

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const data = f.validate(eventSchema);
    if (data) save.mutate(data);
  };

  return (
    <Dialog open={open} onClose={onClose} title={editing ? "Modifier l'événement" : 'Nouvel événement'}>
      <form onSubmit={submit}>
        <div className="dialog-body">
          <div className="form-section">
            <Segmented
              value={v.type}
              onChange={(t) => f.set('type', t)}
              items={EVENT_TYPES.map((t) => ({ value: t, label: EVENT_TYPE_LABEL[t] }))}
              label="Type d'événement"
            />
            <Field label="Titre" error={e.title} htmlFor="e-title">
              <Input id="e-title" value={v.title} onChange={(x) => f.set('title', x)} invalid={!!e.title} placeholder="Rendez-vous de lancement" data-autofocus />
            </Field>
            <div className="form-grid cols-3">
              <Field label="Date" error={e.date} htmlFor="e-date">
                <Input id="e-date" type="date" value={v.date} onChange={(x) => f.set('date', x)} invalid={!!e.date} />
              </Field>
              <Field label="Début" optional htmlFor="e-start" error={e.start_time}>
                <Input id="e-start" type="time" value={v.start_time} onChange={(x) => f.set('start_time', x)} />
              </Field>
              <Field label="Fin" optional htmlFor="e-end" error={e.end_time}>
                <Input id="e-end" type="time" value={v.end_time} onChange={(x) => f.set('end_time', x)} />
              </Field>
            </div>
            {v.type === 'reminder' && (
              <Field label="Pour" htmlFor="e-for" hint={v.start_time ? undefined : 'Sans heure, la notification part à 9 h.'}>
                <Segmented
                  value={v.assignee_id ?? 'all'}
                  onChange={(x) => f.set('assignee_id', x === 'all' ? null : x)}
                  label="Destinataire du rappel"
                  items={[
                    ...(users ?? [])
                      .filter((u) => u.active)
                      .sort((a, b) => (a.id === user.id ? -1 : b.id === user.id ? 1 : 0))
                      .map((u) => ({ value: u.id, label: u.id === user.id ? 'Moi' : u.name.split(' ')[0] })),
                    { value: 'all', label: 'Tout le monde' },
                  ]}
                />
              </Field>
            )}
            <div className="form-grid">
              <Field label="Client" optional htmlFor="e-client">
                <ClientPicker
                  id="e-client"
                  value={v.client_id}
                  clearable
                  placeholder="Aucun client"
                  onChange={(id) => {
                    const p = projects?.find((x) => x.id === v.project_id);
                    f.patch({ client_id: id, project_id: p && p.client_id === id ? v.project_id : null });
                  }}
                />
              </Field>
              <Field label="Projet" optional htmlFor="e-project">
                <ProjectPicker
                  id="e-project"
                  value={v.project_id}
                  clientId={v.client_id}
                  onChange={(id) => {
                    const p = projects?.find((x) => x.id === id);
                    f.patch({ project_id: id, client_id: p ? p.client_id : v.client_id });
                  }}
                />
              </Field>
            </div>
            <Field label="Lieu ou lien" optional htmlFor="e-loc">
              <Input id="e-loc" value={v.location} onChange={(x) => f.set('location', x)} placeholder="Adresse, visio…" />
            </Field>
            <Field label="Notes" optional htmlFor="e-desc">
              <Textarea id="e-desc" value={v.description} onChange={(x) => f.set('description', x)} rows={2} />
            </Field>
            {editing && <Checkbox checked={v.done} onChange={(x) => f.set('done', x)} label="Marquer comme fait" />}
          </div>
        </div>
        <div className="dialog-foot">
          {editing && (
            <Button
              variant="danger-ghost"
              icon={Trash2}
              className="left"
              loading={remove.isPending}
              onClick={async () => {
                if (await confirm({ title: 'Supprimer cet événement ?', message: `« ${event!.title} » sera retiré du calendrier.`, confirmLabel: 'Supprimer', danger: true }))
                  remove.mutate(undefined);
              }}
            >
              Supprimer
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="primary" type="submit" loading={save.isPending}>
            {editing ? 'Enregistrer' : 'Ajouter'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
