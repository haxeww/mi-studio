import type { FormEvent } from 'react';
import { CLIENT_STATUS_LABEL, CLIENT_STATUSES, type ClientStatus } from '../../../../shared/constants.ts';
import { todayISO } from '../../../../shared/invoice.ts';
import { clientPatchSchema, clientSchema } from '../../../../shared/schemas.ts';
import type { Client } from '../../../../shared/types.ts';
import { http } from '../../lib/api.ts';
import { useAction } from '../../lib/queries.ts';
import { useForm } from '../../lib/use-form.ts';
import { Button } from '../ui/button.tsx';
import { Field, Input, Select, Textarea } from '../ui/form.tsx';
import { Dialog } from '../ui/overlay.tsx';

type Values = {
  company: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  address: string;
  postal_code: string;
  city: string;
  country: string;
  siret: string;
  website: string;
  first_contact_date: string;
  status: ClientStatus;
  source: string;
  notes: string;
};

function initialValues(c?: Partial<Client> | null): Values {
  return {
    company: c?.company ?? '',
    first_name: c?.first_name ?? '',
    last_name: c?.last_name ?? '',
    email: c?.email ?? '',
    phone: c?.phone ?? '',
    address: c?.address ?? '',
    postal_code: c?.postal_code ?? '',
    city: c?.city ?? '',
    country: c?.country ?? 'France',
    siret: c?.siret ?? '',
    website: c?.website ?? '',
    first_contact_date: c?.first_contact_date ?? todayISO(),
    status: c?.status ?? 'active',
    source: c?.source ?? '',
    notes: c?.notes ?? '',
  };
}

export function ClientFormDialog({
  open,
  onClose,
  client,
  defaults,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  client?: Client | null;
  defaults?: Partial<Client>;
  onSaved?: (c: Client) => void;
}) {
  const editing = !!client;
  const f = useForm<Values>(initialValues(client ?? defaults));
  const save = useAction(
    (data: unknown) => (editing ? http.patch<Client>(`/clients/${client!.id}`, data) : http.post<Client>('/clients', data)),
    {
      success: editing ? 'Fiche client mise à jour' : 'Client ajouté',
      onSuccess: (c) => {
        onSaved?.(c);
        onClose();
      },
      onError: f.applyServerErrors,
      silentFieldErrors: true,
    },
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const data = f.validate(editing ? clientPatchSchema : clientSchema);
    if (data) save.mutate(data);
  };
  const v = f.values;
  const e = f.errors;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? 'Modifier le client' : 'Nouveau client'}
      description={editing ? undefined : 'Une entreprise ou un particulier. Seul un nom est obligatoire.'}
    >
      <form onSubmit={submit} className="col" style={{ minHeight: 0, gap: 0 }}>
        <div className="dialog-body">
          <div className="form-section">
            <div className="form-grid">
              <Field label="Entreprise" className="span-2" error={e.company} htmlFor="c-company">
                <Input id="c-company" value={v.company} onChange={(x) => f.set('company', x)} placeholder="La Pause Cézanne" data-autofocus />
              </Field>
              <Field label="Prénom du contact" error={e.first_name} htmlFor="c-first">
                <Input id="c-first" value={v.first_name} onChange={(x) => f.set('first_name', x)} autoComplete="off" />
              </Field>
              <Field label="Nom du contact" error={e.last_name} htmlFor="c-last">
                <Input id="c-last" value={v.last_name} onChange={(x) => f.set('last_name', x)} invalid={!!e.last_name} autoComplete="off" />
              </Field>
              <Field label="E-mail" error={e.email} htmlFor="c-email">
                <Input id="c-email" type="email" value={v.email} onChange={(x) => f.set('email', x)} invalid={!!e.email} placeholder="contact@entreprise.fr" />
              </Field>
              <Field label="Téléphone" error={e.phone} htmlFor="c-phone">
                <Input id="c-phone" type="tel" value={v.phone} onChange={(x) => f.set('phone', x)} placeholder="06 12 34 56 78" />
              </Field>
            </div>
          </div>
          <div className="form-section">
            <div className="form-section-title">Adresse & société</div>
            <div className="form-grid cols-3">
              <Field label="Adresse" className="span-2" htmlFor="c-addr" error={e.address}>
                <Input id="c-addr" value={v.address} onChange={(x) => f.set('address', x)} placeholder="12 rue Cardinale" />
              </Field>
              <Field label="Code postal" htmlFor="c-zip" error={e.postal_code}>
                <Input id="c-zip" value={v.postal_code} onChange={(x) => f.set('postal_code', x)} inputMode="numeric" />
              </Field>
              <Field label="Ville" htmlFor="c-city" error={e.city}>
                <Input id="c-city" value={v.city} onChange={(x) => f.set('city', x)} />
              </Field>
              <Field label="Pays" htmlFor="c-country" error={e.country}>
                <Input id="c-country" value={v.country} onChange={(x) => f.set('country', x)} />
              </Field>
              <Field label="SIRET" optional htmlFor="c-siret" error={e.siret}>
                <Input id="c-siret" value={v.siret} onChange={(x) => f.set('siret', x)} invalid={!!e.siret} inputMode="numeric" placeholder="14 chiffres" />
              </Field>
              <Field label="Site internet" className="span-2" htmlFor="c-web" error={e.website}>
                <Input id="c-web" value={v.website} onChange={(x) => f.set('website', x)} placeholder="https://" />
              </Field>
              <Field label="Premier contact" htmlFor="c-first-date" error={e.first_contact_date}>
                <Input id="c-first-date" type="date" value={v.first_contact_date} onChange={(x) => f.set('first_contact_date', x)} />
              </Field>
            </div>
          </div>
          <div className="form-section">
            <div className="form-section-title">Suivi</div>
            <div className="form-grid">
              <Field label="Statut" htmlFor="c-status">
                <Select
                  id="c-status"
                  value={v.status}
                  onChange={(x) => f.set('status', x)}
                  options={CLIENT_STATUSES.map((s) => ({ value: s, label: CLIENT_STATUS_LABEL[s] }))}
                />
              </Field>
              <Field label="Origine du contact" htmlFor="c-source" hint="Bouche-à-oreille, Instagram, Snapchat…">
                <Input id="c-source" value={v.source} onChange={(x) => f.set('source', x)} />
              </Field>
              <Field label="Notes" className="span-2" htmlFor="c-notes">
                <Textarea id="c-notes" value={v.notes} onChange={(x) => f.set('notes', x)} rows={3} placeholder="Préférences, contexte, informations utiles…" />
              </Field>
            </div>
          </div>
        </div>
        <div className="dialog-foot">
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="primary" type="submit" loading={save.isPending}>
            {editing ? 'Enregistrer' : 'Ajouter le client'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
