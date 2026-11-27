import { Globe } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PROJECT_STATUS_LABEL, PROJECT_STATUSES, type ProjectStatus } from '../../../../shared/constants.ts';
import { todayISO } from '../../../../shared/invoice.ts';
import { projectPatchSchema, projectSchema } from '../../../../shared/schemas.ts';
import type { Client, Project, ProjectWeb } from '../../../../shared/types.ts';
import { http } from '../../lib/api.ts';
import { useAction, useCategories } from '../../lib/queries.ts';
import { useForm } from '../../lib/use-form.ts';
import { CategoryPicker, ClientPicker, ProjectStatusIcon } from '../common.tsx';
import { Button } from '../ui/button.tsx';
import { Combobox } from '../ui/combobox.tsx';
import { Field, Input, MoneyInput, Switch, Textarea } from '../ui/form.tsx';
import { Dialog } from '../ui/overlay.tsx';
import { ClientFormDialog } from './ClientForm.tsx';

type Values = {
  name: string;
  client_id: string | null;
  category_id: string | null;
  description: string;
  price: number | null;
  start_date: string;
  due_date: string;
  delivered_date: string;
  status: ProjectStatus;
  internal_notes: string;
  is_web: boolean;
  web: Record<keyof ProjectWeb, string>;
};

const emptyWeb = (w?: ProjectWeb | null): Record<keyof ProjectWeb, string> => ({
  domain: w?.domain ?? '',
  registrar: w?.registrar ?? '',
  domain_purchase_date: w?.domain_purchase_date ?? '',
  domain_expiry_date: w?.domain_expiry_date ?? '',
  host: w?.host ?? '',
  site_url: w?.site_url ?? '',
  cms: w?.cms ?? '',
  tech_notes: w?.tech_notes ?? '',
});

export function ProjectFormDialog({
  open,
  onClose,
  project,
  defaults,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  project?: Project | null;
  defaults?: Partial<Project>;
  onSaved?: (p: Project) => void;
}) {
  const editing = !!project;
  const src = project ?? defaults;
  const { data: categories } = useCategories('project');
  const [newClient, setNewClient] = useState<string | null>(null);
  const f = useForm<Values>({
    name: src?.name ?? '',
    client_id: src?.client_id ?? null,
    category_id: src?.category_id ?? null,
    description: src?.description ?? '',
    price: src?.price ?? null,
    start_date: src?.start_date ?? (editing ? '' : todayISO()),
    due_date: src?.due_date ?? '',
    delivered_date: src?.delivered_date ?? '',
    status: src?.status ?? 'todo',
    internal_notes: src?.internal_notes ?? '',
    is_web: src?.is_web ?? false,
    web: emptyWeb(project?.web),
  });
  const save = useAction(
    (data: unknown) => (editing ? http.patch<Project>(`/projects/${project!.id}`, data) : http.post<Project>('/projects', data)),
    {
      success: editing ? 'Projet mis à jour' : 'Projet créé',
      onSuccess: (p) => {
        onSaved?.(p);
        onClose();
      },
      onError: f.applyServerErrors,
      silentFieldErrors: true,
    },
  );
  const v = f.values;
  const e = f.errors;
  const setWeb = (k: keyof ProjectWeb, val: string) => f.set('web', { ...v.web, [k]: val });

  const onCategory = (id: string | null) => {
    const cat = categories.find((c) => c.id === id);
    f.patch({
      category_id: id,
      ...(cat && v.price === null && cat.default_price !== null ? { price: cat.default_price } : {}),
      ...(cat && !editing ? { is_web: cat.is_web } : {}),
      ...(cat && !v.name.trim() ? { name: cat.name } : {}),
    });
  };

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const payload = { ...v, web: v.is_web ? v.web : undefined };
    const data = f.validate(editing ? projectPatchSchema : projectSchema, payload);
    if (data) save.mutate(data);
  };

  return (
    <>
      <Dialog open={open && !newClient} onClose={onClose} size="lg" title={editing ? 'Modifier le projet' : 'Nouveau projet'}>
        <form onSubmit={submit}>
          <div className="dialog-body">
            <div className="form-section">
              <div className="form-grid">
                <Field label="Client" error={e.client_id} htmlFor="p-client">
                  <ClientPicker
                    id="p-client"
                    value={v.client_id}
                    onChange={(id) => f.set('client_id', id)}
                    invalid={!!e.client_id}
                    onCreate={(q) => setNewClient(q || ' ')}
                  />
                </Field>
                <Field label="Prestation" htmlFor="p-cat">
                  <CategoryPicker id="p-cat" scope="project" value={v.category_id} onChange={onCategory} placeholder="Choisir une prestation" />
                </Field>
                <Field label="Nom du projet" className="span-2" error={e.name} htmlFor="p-name">
                  <Input id="p-name" value={v.name} onChange={(x) => f.set('name', x)} invalid={!!e.name} placeholder="Site vitrine, logo, carte de fidélité…" data-autofocus />
                </Field>
                <Field label="Statut" htmlFor="p-status">
                  <Combobox
                    id="p-status"
                    value={v.status}
                    onChange={(s) => s && f.set('status', s as ProjectStatus)}
                    options={PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_LABEL[s], leading: <ProjectStatusIcon status={s} /> }))}
                  />
                </Field>
                <Field label="Prix convenu (HT)" error={e.price} htmlFor="p-price">
                  <MoneyInput id="p-price" value={v.price} onChange={(c) => f.set('price', c)} invalid={!!e.price} />
                </Field>
              </div>
            </div>
            <div className="form-section">
              <div className="form-section-title">Planning</div>
              <div className="form-grid cols-3">
                <Field label="Début" htmlFor="p-start" error={e.start_date}>
                  <Input id="p-start" type="date" value={v.start_date} onChange={(x) => f.set('start_date', x)} />
                </Field>
                <Field label="Livraison prévue" htmlFor="p-due" error={e.due_date}>
                  <Input id="p-due" type="date" value={v.due_date} onChange={(x) => f.set('due_date', x)} />
                </Field>
                <Field label="Livraison effective" htmlFor="p-delivered" error={e.delivered_date}>
                  <Input id="p-delivered" type="date" value={v.delivered_date} onChange={(x) => f.set('delivered_date', x)} />
                </Field>
              </div>
            </div>
            <div className="form-section">
              <div className="form-grid">
                <Field label="Description" className="span-2" htmlFor="p-desc">
                  <Textarea id="p-desc" value={v.description} onChange={(x) => f.set('description', x)} rows={3} placeholder="Périmètre, livrables, attentes du client…" />
                </Field>
                <Field label="Notes internes" className="span-2" htmlFor="p-notes" hint="Visibles uniquement par l'équipe.">
                  <Textarea id="p-notes" value={v.internal_notes} onChange={(x) => f.set('internal_notes', x)} rows={2} />
                </Field>
              </div>
            </div>
            <div className="form-section">
              <Switch
                checked={v.is_web}
                onChange={(x) => f.set('is_web', x)}
                label={
                  <span className="row gap-2">
                    <Globe size={15} className="subtle" aria-hidden /> Projet web : domaine, hébergement et informations techniques
                  </span>
                }
              />
              {v.is_web && (
                <div className="form-grid" style={{ animation: 'rise-in 200ms var(--ease-out)' }}>
                  <Field label="Nom de domaine" htmlFor="w-domain">
                    <Input id="w-domain" value={v.web.domain} onChange={(x) => setWeb('domain', x)} placeholder="exemple.fr" />
                  </Field>
                  <Field label="URL du site" htmlFor="w-url">
                    <Input id="w-url" value={v.web.site_url} onChange={(x) => setWeb('site_url', x)} placeholder="https://exemple.fr" />
                  </Field>
                  <Field label="Fournisseur du domaine" htmlFor="w-reg">
                    <Input id="w-reg" value={v.web.registrar} onChange={(x) => setWeb('registrar', x)} placeholder="OVH, Cloudflare, IONOS…" />
                  </Field>
                  <Field label="Hébergeur" htmlFor="w-host">
                    <Input id="w-host" value={v.web.host} onChange={(x) => setWeb('host', x)} placeholder="Cloudflare, o2switch, Vercel…" />
                  </Field>
                  <Field label="Achat du domaine" htmlFor="w-buy" error={e['web.domain_purchase_date']}>
                    <Input id="w-buy" type="date" value={v.web.domain_purchase_date} onChange={(x) => setWeb('domain_purchase_date', x)} />
                  </Field>
                  <Field label="Expiration du domaine" htmlFor="w-exp" error={e['web.domain_expiry_date']} hint="Rappel automatique dans le calendrier.">
                    <Input id="w-exp" type="date" value={v.web.domain_expiry_date} onChange={(x) => setWeb('domain_expiry_date', x)} />
                  </Field>
                  <Field label="CMS / technologie" htmlFor="w-cms">
                    <Input id="w-cms" value={v.web.cms} onChange={(x) => setWeb('cms', x)} placeholder="WordPress, Webflow, sur mesure…" />
                  </Field>
                  <Field label="Informations techniques" className="span-2" htmlFor="w-tech" hint="Les identifiants se rangent dans le coffre-fort, chiffrés.">
                    <Textarea id="w-tech" value={v.web.tech_notes} onChange={(x) => setWeb('tech_notes', x)} rows={3} placeholder="DNS, e-mails, déploiement, extensions…" />
                  </Field>
                </div>
              )}
            </div>
          </div>
          <div className="dialog-foot">
            <Button variant="ghost" onClick={onClose}>
              Annuler
            </Button>
            <Button variant="primary" type="submit" loading={save.isPending}>
              {editing ? 'Enregistrer' : 'Créer le projet'}
            </Button>
          </div>
        </form>
      </Dialog>
      {newClient && (
        <ClientFormDialog
          open
          onClose={() => setNewClient(null)}
          defaults={{ company: newClient.trim() || null }}
          onSaved={(c: Client) => {
            f.set('client_id', c.id);
            setNewClient(null);
          }}
        />
      )}
    </>
  );
}
