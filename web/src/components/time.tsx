// Time tracking: the running timer, manual entries and billing time on an invoice.
import { FilePlus2, Pause, Pencil, Play, Plus, Timer, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { todayISO } from '../../../shared/invoice.ts';
import type { TimeEntry, TimeSummary } from '../../../shared/types.ts';
import { http } from '../lib/api.ts';
import { dateShort, money } from '../lib/format.ts';
import { useAction, useRunningTimer, useSettings } from '../lib/queries.ts';
import { ProjectPicker, UserAvatar } from './common.tsx';
import { Button } from './ui/button.tsx';
import { EmptyState, Pill, Segmented } from './ui/display.tsx';
import { Checkbox, Field, Input, MoneyInput } from './ui/form.tsx';
import { Dialog, useConfirm } from './ui/overlay.tsx';

export const formatMinutes = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
};

/** "1h30", "1,5", "90", "1:30" or "45m" → minutes. */
export function parseDuration(s: string): number | null {
  const t = s.trim().toLowerCase().replace(/\s+/g, '');
  if (!t) return null;
  let m = t.match(/^(\d+)[h:](\d{1,2})?(?:m|min)?$/);
  if (m) return Number(m[1]) * 60 + Number(m[2] ?? 0);
  m = t.match(/^(\d+)(?:m|min)$/);
  if (m) return Number(m[1]);
  m = t.match(/^(\d+(?:[.,]\d+)?)h?$/);
  if (m) {
    const n = Number(m[1].replace(',', '.'));
    // A bare integer above 12 reads as minutes ("90"), otherwise as hours ("1,5", "2").
    return /[.,]/.test(m[1]) || n <= 12 ? Math.round(n * 60) : Math.round(n);
  }
  return null;
}

function useElapsed(startedAt: string | null | undefined, base = 0) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);
  if (!startedAt) return 0;
  return Math.max(0, base * 60 + Math.floor((now - Date.parse(startedAt)) / 1000));
}
const clock = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`;
};

export function useTimer() {
  const { data: running } = useRunningTimer();
  const start = useAction((v: { project_id: string; description?: string | null }) => http.post<TimeEntry>('/time/start', v), { success: (e) => `Chronomètre lancé · ${e.project_name}` });
  const stop = useAction(() => http.post<TimeEntry>('/time/stop'), { success: (e) => `${formatMinutes(e.minutes)} enregistrées sur ${e.project_name}` });
  return { running: running ?? null, start, stop };
}

/** Compact timer for the sidebar: shows the running timer, or starts one on a project. */
export function SidebarTimer() {
  const { running, start, stop } = useTimer();
  const elapsed = useElapsed(running?.started_at, running?.minutes ?? 0);
  const [picking, setPicking] = useState(false);
  const [project, setProject] = useState<string | null>(null);

  if (running) {
    return (
      <div className="sb-timer is-running">
        <Link to={`/projects/${running.project_id}?tab=time`} className="sb-timer-main" title={running.description ?? running.project_name}>
          <span className="sb-timer-dot" aria-hidden />
          <span className="truncate">{running.project_name}</span>
          <span className="sb-timer-clock num">{clock(elapsed)}</span>
        </Link>
        <button type="button" className="icon-btn sm" aria-label="Arrêter le chronomètre" title="Arrêter" onClick={() => stop.mutate(undefined)} disabled={stop.isPending}>
          <Pause aria-hidden />
        </button>
      </div>
    );
  }
  return (
    <>
      <button type="button" className="sb-timer" onClick={() => setPicking(true)}>
        <Timer aria-hidden />
        <span className="grow truncate">Chronomètre</span>
        <Play aria-hidden className="sb-timer-play" />
      </button>
      <Dialog
        open={picking}
        onClose={() => setPicking(false)}
        size="sm"
        title="Lancer le chronomètre"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPicking(false)}>
              Annuler
            </Button>
            <Button
              variant="primary"
              icon={Play}
              disabled={!project}
              loading={start.isPending}
              onClick={() => project && start.mutate({ project_id: project }, { onSuccess: () => setPicking(false) })}
            >
              Démarrer
            </Button>
          </>
        }
      >
        <div className="dialog-body">
          <Field label="Projet">
            <ProjectPicker value={project} onChange={setProject} />
          </Field>
        </div>
      </Dialog>
    </>
  );
}

export function TimeEntryDialog({ entry, projectId, onClose }: { entry?: TimeEntry; projectId?: string; onClose: () => void }) {
  const [project, setProject] = useState<string | null>(entry?.project_id ?? projectId ?? null);
  const [date, setDate] = useState(entry?.date ?? todayISO());
  const [duration, setDuration] = useState(entry ? formatMinutes(entry.minutes).replace(/\s/g, '') : '');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [billable, setBillable] = useState(entry?.billable ?? true);
  const [error, setError] = useState<string | null>(null);
  const billed = !!entry?.invoice_id;
  const save = useAction((data: object) => (entry ? http.patch<TimeEntry>(`/time/${entry.id}`, data) : http.post<TimeEntry>('/time', data)), {
    success: entry ? 'Temps modifié' : 'Temps ajouté',
    onSuccess: onClose,
  });
  const submit = () => {
    const minutes = parseDuration(duration);
    if (!project) return setError('Choisissez un projet');
    if (!minutes || minutes < 1) return setError('Durée invalide : par exemple 1h30, 45min ou 2,5');
    setError(null);
    save.mutate(billed ? { date, description: description || null } : { project_id: project, date, minutes, description: description || null, billable });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={entry ? 'Modifier le temps' : 'Ajouter du temps'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form
        className="dialog-body col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {!projectId && (
          <Field label="Projet">
            <ProjectPicker value={project} onChange={setProject} />
          </Field>
        )}
        <div className="form-grid">
          <Field label="Date" htmlFor="te-date">
            <Input id="te-date" type="date" value={date} onChange={setDate} />
          </Field>
          <Field label="Durée" htmlFor="te-dur" hint="1h30, 45min, 2,5…" error={error ?? undefined}>
            <Input id="te-dur" value={duration} onChange={setDuration} placeholder="1h30" inputMode="text" data-autofocus={entry ? undefined : true} disabled={billed} />
          </Field>
        </div>
        <Field label="Description" optional htmlFor="te-desc">
          <Input id="te-desc" value={description} onChange={setDescription} placeholder="Maquettes de la page d'accueil" />
        </Field>
        <Checkbox checked={billable} onChange={setBillable} label="Facturable" disabled={billed} />
        {billed && <p className="small subtle">Ce temps figure sur la facture {entry?.invoice_number} : seules la date et la description sont modifiables.</p>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export function BillTimeDialog({ projectId, unbilled, onClose }: { projectId: string; unbilled: number; onClose: () => void }) {
  const navigate = useNavigate();
  const { data: settings } = useSettings();
  const [rate, setRate] = useState<number | null>(settings?.invoicing.hourly_rate ?? null);
  const [detail, setDetail] = useState<'entries' | 'total'>('entries');
  const bill = useAction((v: { hourly_rate: number; detail: string }) => http.post<{ invoice_id: string }>('/time/invoice', { project_id: projectId, ...v }), {
    success: 'Facture brouillon créée',
    onSuccess: (r) => navigate(`/invoices/${r.invoice_id}/edit`),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Facturer le temps"
      description={`${formatMinutes(unbilled)} facturables pas encore facturées sur ce projet.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="primary" icon={FilePlus2} disabled={!rate} loading={bill.isPending} onClick={() => rate && bill.mutate({ hourly_rate: rate, detail })}>
            Créer la facture
          </Button>
        </>
      }
    >
      <div className="dialog-body col gap-3">
        <Field label="Taux horaire HT" htmlFor="bill-rate" hint={settings?.invoicing.hourly_rate ? 'Taux par défaut des paramètres' : 'Réglez un taux par défaut dans Paramètres › Facturation'}>
          <MoneyInput id="bill-rate" value={rate} onChange={setRate} />
        </Field>
        <Field label="Lignes de la facture">
          <Segmented
            value={detail}
            onChange={setDetail}
            items={[
              { value: 'entries', label: 'Une par saisie' },
              { value: 'total', label: 'Une seule ligne' },
            ]}
          />
        </Field>
        {rate ? (
          <div className="row between">
            <span className="muted">Total HT</span>
            <span className="medium num">{money(Math.round((unbilled / 60) * rate))}</span>
          </div>
        ) : null}
        <p className="small subtle">La facture est créée en brouillon : vous pourrez la relire avant de l'émettre.</p>
      </div>
    </Dialog>
  );
}

export function TimeList({ entries, showProject, onEdit }: { entries: TimeEntry[]; showProject?: boolean; onEdit: (e: TimeEntry) => void }) {
  const confirm = useConfirm();
  const remove = useAction((id: string) => http.del(`/time/${id}`), { success: 'Temps supprimé' });
  return (
    <ul className="time-list">
      {entries.map((e) => (
        <li key={e.id} className={e.started_at ? 'is-running' : ''}>
          <UserAvatar userId={e.user_id} size="sm" />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="truncate medium">{showProject ? e.project_name : (e.description ?? <span className="subtle">Sans description</span>)}</div>
            <div className="subtle small truncate">
              {dateShort(e.date)}
              {showProject && e.description ? ` · ${e.description}` : ''}
              {showProject ? ` · ${e.client_name}` : ''}
            </div>
          </div>
          {e.started_at ? (
            <Pill tone="accent" dot>
              En cours
            </Pill>
          ) : e.invoice_id ? (
            <Link to={`/invoices/${e.invoice_id}`} className="pill ok" title="Déjà facturé">
              {e.invoice_number ?? 'Facturé'}
            </Link>
          ) : !e.billable ? (
            <Pill tone="outline">Non facturable</Pill>
          ) : null}
          <span className="time-dur num">{formatMinutes(e.minutes)}</span>
          {!e.started_at && (
            <span className="row gap-1">
              <button type="button" className="icon-btn sm" aria-label="Modifier" title="Modifier" onClick={() => onEdit(e)}>
                <Pencil aria-hidden />
              </button>
              {!e.invoice_id && (
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Supprimer"
                  title="Supprimer"
                  onClick={async () => {
                    if (await confirm({ title: 'Supprimer ce temps ?', message: `${formatMinutes(e.minutes)} du ${dateShort(e.date)}.`, confirmLabel: 'Supprimer', danger: true })) remove.mutate(e.id);
                  }}
                >
                  <Trash2 aria-hidden />
                </button>
              )}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The "Temps" tab of a project. */
export function ProjectTime({ projectId, time, price }: { projectId: string; time: TimeSummary; price: number | null }) {
  const { running, start, stop } = useTimer();
  const here = running?.project_id === projectId;
  const elapsed = useElapsed(here ? running?.started_at : null, running?.minutes ?? 0);
  const [editing, setEditing] = useState<TimeEntry | 'new' | null>(null);
  const [billing, setBilling] = useState(false);
  const effective = price && time.total_minutes ? Math.round(price / (time.total_minutes / 60)) : null;

  return (
    <div className="col gap-3">
      <div className="stat-strip card" style={{ ['--cols' as string]: 3 }}>
        <div className="stat">
          <span className="stat-label">Temps passé</span>
          <span className="stat-value">{formatMinutes(time.total_minutes)}</span>
          <span className="stat-sub">{formatMinutes(time.billable_minutes)} facturables</span>
        </div>
        <div className="stat">
          <span className="stat-label">À facturer</span>
          <span className="stat-value">{formatMinutes(time.unbilled_minutes)}</span>
          <span className="stat-sub">{time.unbilled_minutes ? 'pas encore sur une facture' : 'Rien en attente'}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Taux réel</span>
          <span className="stat-value">{effective ? `${money(effective, { round: true })}/h` : '—'}</span>
          <span className="stat-sub">{price ? `prix du projet ÷ temps passé` : 'Indiquez un prix sur le projet'}</span>
        </div>
      </div>
      <div className="row gap-2 wrap">
        {here ? (
          <Button variant="primary" icon={Pause} loading={stop.isPending} onClick={() => stop.mutate(undefined)}>
            Arrêter · <span className="num">{clock(elapsed)}</span>
          </Button>
        ) : (
          <Button variant="primary" icon={Play} loading={start.isPending} onClick={() => start.mutate({ project_id: projectId })} title={running ? `Arrête le chronomètre sur ${running.project_name}` : undefined}>
            Lancer le chronomètre
          </Button>
        )}
        <Button icon={Plus} onClick={() => setEditing('new')}>
          Ajouter du temps
        </Button>
        <span className="spacer" />
        {time.unbilled_minutes > 0 && (
          <Button icon={FilePlus2} onClick={() => setBilling(true)}>
            Facturer le temps
          </Button>
        )}
      </div>
      <div className="card">
        {time.entries.length ? (
          <TimeList entries={time.entries} onEdit={setEditing} />
        ) : (
          <EmptyState compact icon={Timer} title="Aucun temps saisi" text="Lancez le chronomètre en travaillant, ou ajoutez le temps passé après coup." />
        )}
      </div>
      {editing && <TimeEntryDialog entry={editing === 'new' ? undefined : editing} projectId={projectId} onClose={() => setEditing(null)} />}
      {billing && <BillTimeDialog projectId={projectId} unbilled={time.unbilled_minutes} onClose={() => setBilling(false)} />}
    </div>
  );
}
