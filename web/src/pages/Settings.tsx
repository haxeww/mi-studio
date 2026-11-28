import {
  DatabaseBackup,
  Download,
  Globe,
  KeyRound,
  Laptop,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Settings as SettingsIcon,
  ShieldCheck,
  Sun,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { USER_ROLE_LABEL, SWATCHES, type CategoryScope, type UserRole } from '../../../shared/constants.ts';
import {
  invoicingSettingsSchema,
  passwordChangeSchema,
  studioSettingsSchema,
  userCreateSchema,
  type InvoicingSettings,
  type StudioSettings,
} from '../../../shared/schemas.ts';
import type { Category, Settings, User } from '../../../shared/types.ts';
import { PageHeader } from '../components/common.tsx';
import { InstallSettings } from '../components/install.tsx';
import { NotificationSettings } from '../components/notifications.tsx';
import { Button } from '../components/ui/button.tsx';
import { Avatar, Callout, Pill, Tabs } from '../components/ui/display.tsx';
import { ColorPicker, Field, Input, MoneyInput, Select, Switch, Textarea } from '../components/ui/form.tsx';
import { Dialog, Menu, useConfirm } from '../components/ui/overlay.tsx';
import { http } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { bytes, dateTime, money, relative } from '../lib/format.ts';
import { useAction, useBackups, useCategoriesAll, useSessions, useSettings, useUsers } from '../lib/queries.ts';
import { setTheme, useTheme } from '../lib/theme.ts';
import { useForm } from '../lib/use-form.ts';

type Tab = 'profile' | 'team' | 'studio' | 'invoicing' | 'categories' | 'backups' | 'appearance';

export default function SettingsPage() {
  const { isOwner } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'profile';
  const { data: settings } = useSettings();
  return (
    <>
      <PageHeader
        title={
          <>
            <SettingsIcon aria-hidden /> Paramètres
          </>
        }
      />
      <div className="panel-scroll">
        <div className="page narrow">
          <Tabs
            value={tab}
            onChange={(t) => setParams({ tab: t }, { replace: true })}
            items={[
              { value: 'profile', label: 'Mon compte' },
              { value: 'team', label: 'Équipe' },
              { value: 'studio', label: 'Studio' },
              { value: 'invoicing', label: 'Facturation' },
              { value: 'categories', label: 'Catégories' },
              { value: 'backups', label: 'Sauvegardes', hidden: !isOwner },
              { value: 'appearance', label: 'Cet appareil' },
            ]}
          />
          <div className="tab-panel">
            {tab === 'profile' && <ProfileTab />}
            {tab === 'team' && <TeamTab />}
            {tab === 'studio' && settings && <StudioTab key={JSON.stringify(settings.studio)} settings={settings} />}
            {tab === 'invoicing' && settings && <InvoicingTab key={JSON.stringify(settings.invoicing)} settings={settings} />}
            {tab === 'categories' && <CategoriesTab />}
            {tab === 'backups' && isOwner && <BackupsTab />}
            {tab === 'appearance' && <AppearanceTab />}
          </div>
        </div>
      </div>
    </>
  );
}

function Section({ title, description, children, actions }: { title: string; description?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <div>
          <h2 className="settings-title">{title}</h2>
          {description && <p className="settings-desc">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

// Profile
function ProfileTab() {
  const { user, refresh } = useAuth();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [color, setColor] = useState(user.color);
  const saveProfile = useAction(() => http.patch<User>(`/users/${user.id}`, { name, email, color }), { success: 'Profil mis à jour', onSuccess: () => void refresh() });
  const pw = useForm({ current: '', next: '', confirm: '' });
  const changePw = useAction((d: unknown) => http.post('/auth/password', d), {
    success: 'Mot de passe changé · vos autres appareils ont été déconnectés',
    onSuccess: () => pw.reset({ current: '', next: '', confirm: '' }),
    onError: pw.applyServerErrors,
    silentFieldErrors: true,
  });
  const { data: sessions } = useSessions();
  const revoke = useAction((id: string) => http.del(`/auth/sessions/${id}`), { success: 'Session révoquée' });

  const submitPw = (e: FormEvent) => {
    e.preventDefault();
    const d = pw.validate(passwordChangeSchema);
    if (!d) return;
    if (pw.values.next !== pw.values.confirm) return pw.setErrors({ confirm: 'Les mots de passe ne correspondent pas' });
    changePw.mutate(d);
  };

  return (
    <>
      <Section title="Profil" description="Votre nom et votre couleur apparaissent dans l'activité et la présence en direct.">
        <div className="card card-body col gap-4">
          <div className="row gap-4">
            <Avatar name={name} color={color} size="xl" />
            <ColorPicker value={color} onChange={setColor} colors={SWATCHES} />
          </div>
          <div className="form-grid">
            <Field label="Nom" htmlFor="me-name">
              <Input id="me-name" value={name} onChange={setName} />
            </Field>
            <Field label="E-mail de connexion" htmlFor="me-email">
              <Input id="me-email" type="email" value={email} onChange={setEmail} />
            </Field>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="primary" loading={saveProfile.isPending} onClick={() => saveProfile.mutate(undefined)}>
              Enregistrer
            </Button>
          </div>
        </div>
      </Section>

      <Section title="Mot de passe" description="10 caractères minimum. Changer de mot de passe déconnecte vos autres appareils.">
        <form className="card card-body col gap-4" onSubmit={submitPw}>
          <div className="form-grid cols-3">
            <Field label="Mot de passe actuel" error={pw.errors.current} htmlFor="pw-cur">
              <Input id="pw-cur" type="password" value={pw.values.current} onChange={(v) => pw.set('current', v)} autoComplete="current-password" invalid={!!pw.errors.current} />
            </Field>
            <Field label="Nouveau" error={pw.errors.next} htmlFor="pw-new">
              <Input id="pw-new" type="password" value={pw.values.next} onChange={(v) => pw.set('next', v)} autoComplete="new-password" invalid={!!pw.errors.next} />
            </Field>
            <Field label="Confirmation" error={pw.errors.confirm} htmlFor="pw-conf">
              <Input id="pw-conf" type="password" value={pw.values.confirm} onChange={(v) => pw.set('confirm', v)} autoComplete="new-password" invalid={!!pw.errors.confirm} />
            </Field>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button type="submit" loading={changePw.isPending}>
              Changer le mot de passe
            </Button>
          </div>
        </form>
      </Section>

      <Section title="Sessions actives" description="Appareils actuellement connectés à votre compte.">
        <div className="card">
          <div className="list">
            {sessions?.map((s) => (
              <div key={s.id} className="list-item">
                <Laptop size={16} className="subtle shrink-0" aria-hidden />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="small medium truncate">{describeUA(s.user_agent)}</div>
                  <div className="tiny subtle truncate">
                    {s.ip ?? 'IP inconnue'} · active {relative(s.last_used_at)}
                    {s.expires_at && <> · expire le {dateTime(s.expires_at)}</>}
                  </div>
                </div>
                {s.current ? (
                  <Pill tone="ok">Cet appareil</Pill>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.id)}>
                    Déconnecter
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      </Section>
    </>
  );
}

function describeUA(ua: string | null): string {
  if (!ua) return 'Navigateur inconnu';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navigateur';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' · ');
}

// Team
function TeamTab() {
  const { user: me, isOwner } = useAuth();
  const { data: users } = useUsers();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [resetFor, setResetFor] = useState<User | null>(null);
  const update = useAction(({ id, patch }: { id: string; patch: Partial<User> }) => http.patch(`/users/${id}`, patch), { success: 'Compte mis à jour' });
  return (
    <Section
      title="Équipe"
      description="Les comptes qui accèdent à l'espace du studio. Toutes les données sont communes."
      actions={
        isOwner && (
          <Button size="sm" variant="primary" icon={UserPlus} onClick={() => setAdding(true)}>
            Ajouter un membre
          </Button>
        )
      }
    >
      <div className="card">
        <div className="list">
          {users?.map((u) => (
            <div key={u.id} className="list-item" style={{ opacity: u.active ? 1 : 0.55 }}>
              <Avatar name={u.name} color={u.color} size="lg" />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="medium truncate">
                  {u.name} {u.id === me.id && <span className="subtle small">(vous)</span>}
                </div>
                <div className="small subtle truncate">
                  {u.email} · {u.last_seen_at ? `vu ${relative(u.last_seen_at)}` : 'jamais connecté'}
                </div>
              </div>
              {!u.active && <Pill>Désactivé</Pill>}
              <Pill tone={u.role === 'owner' ? 'accent' : 'neutral'}>{USER_ROLE_LABEL[u.role]}</Pill>
              {isOwner && u.id !== me.id && (
                <Menu
                  align="end"
                  trigger={(p) => (
                    <button type="button" className="icon-btn" aria-label="Gérer le compte" {...p}>
                      <Pencil aria-hidden />
                    </button>
                  )}
                  items={[
                    { label: u.role === 'owner' ? 'Passer en membre' : 'Passer administrateur', icon: ShieldCheck, onSelect: () => update.mutate({ id: u.id, patch: { role: (u.role === 'owner' ? 'member' : 'owner') as UserRole } }) },
                    { label: 'Réinitialiser le mot de passe', icon: KeyRound, onSelect: () => setResetFor(u) },
                    'sep',
                    u.active
                      ? {
                          label: 'Désactiver le compte',
                          icon: Trash2,
                          danger: true,
                          onSelect: async () => {
                            if (await confirm({ title: `Désactiver ${u.name} ?`, message: 'Le compte sera déconnecté immédiatement et ne pourra plus se connecter. Son historique est conservé.', confirmLabel: 'Désactiver', danger: true }))
                              update.mutate({ id: u.id, patch: { active: false } });
                          },
                        }
                      : { label: 'Réactiver le compte', icon: ShieldCheck, onSelect: () => update.mutate({ id: u.id, patch: { active: true } }) },
                  ]}
                />
              )}
            </div>
          ))}
        </div>
      </div>
      <p className="tiny subtle mt-3">
        Les administrateurs gèrent les comptes, les informations légales du studio, la facturation et les sauvegardes. Les membres ont accès à tout le reste.
      </p>
      {adding && <AddUserDialog onClose={() => setAdding(false)} />}
      {resetFor && <ResetPasswordDialog user={resetFor} onClose={() => setResetFor(null)} />}
    </Section>
  );
}

function AddUserDialog({ onClose }: { onClose: () => void }) {
  const f = useForm<{ name: string; email: string; password: string; role: UserRole }>({ name: '', email: '', password: '', role: 'owner' });
  const save = useAction((d: unknown) => http.post('/users', d), { success: 'Compte créé', onSuccess: onClose, onError: f.applyServerErrors, silentFieldErrors: true });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const d = f.validate(userCreateSchema);
    if (d) save.mutate(d);
  };
  return (
    <Dialog open onClose={onClose} title="Ajouter un membre" description="Communiquez-lui le mot de passe provisoire : il pourra le changer dans « Mon compte ».">
      <form onSubmit={submit}>
        <div className="dialog-body form-section">
          <div className="form-grid">
            <Field label="Nom" error={f.errors.name} htmlFor="nu-name">
              <Input id="nu-name" value={f.values.name} onChange={(v) => f.set('name', v)} invalid={!!f.errors.name} data-autofocus />
            </Field>
            <Field label="E-mail" error={f.errors.email} htmlFor="nu-email">
              <Input id="nu-email" type="email" value={f.values.email} onChange={(v) => f.set('email', v)} invalid={!!f.errors.email} />
            </Field>
            <Field label="Mot de passe provisoire" error={f.errors.password} hint="10 caractères minimum" htmlFor="nu-pw">
              <Input id="nu-pw" value={f.values.password} onChange={(v) => f.set('password', v)} invalid={!!f.errors.password} autoComplete="off" className="mono" />
            </Field>
            <Field label="Rôle" htmlFor="nu-role">
              <Select id="nu-role" value={f.values.role} onChange={(v) => f.set('role', v)} options={[{ value: 'owner', label: 'Administrateur (associé)' }, { value: 'member', label: 'Membre' }]} />
            </Field>
          </div>
        </div>
        <div className="dialog-foot">
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" variant="primary" loading={save.isPending}>
            Créer le compte
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ResetPasswordDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const save = useAction(() => http.post(`/users/${user.id}/password`, { password }), { success: 'Mot de passe réinitialisé', onSuccess: onClose });
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`Nouveau mot de passe pour ${user.name}`}
      description="Ses sessions ouvertes seront déconnectées."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="primary" loading={save.isPending} disabled={password.length < 10} onClick={() => save.mutate(undefined)}>
            Réinitialiser
          </Button>
        </>
      }
    >
      <div className="dialog-body">
        <Input value={password} onChange={setPassword} placeholder="10 caractères minimum" className="mono" autoFocus />
      </div>
    </Dialog>
  );
}

// Studio
function StudioTab({ settings }: { settings: Settings }) {
  const { isOwner } = useAuth();
  const f = useForm<Record<keyof StudioSettings, string>>(
    Object.fromEntries(Object.entries(settings.studio).map(([k, v]) => [k, v ?? ''])) as Record<keyof StudioSettings, string>,
  );
  const save = useAction((d: unknown) => http.put('/settings/studio', d), { success: 'Informations enregistrées', onError: f.applyServerErrors, silentFieldErrors: true });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const d = f.validate(studioSettingsSchema);
    if (d) save.mutate(d);
  };
  const field = (k: keyof StudioSettings, label: string, props: { span?: boolean; placeholder?: string; mono?: boolean } = {}) => (
    <Field label={label} error={f.errors[k]} className={props.span ? 'span-2' : undefined} htmlFor={`st-${k}`}>
      <Input id={`st-${k}`} value={f.values[k]} onChange={(v) => f.set(k, v)} disabled={!isOwner} placeholder={props.placeholder} className={props.mono ? 'mono' : undefined} invalid={!!f.errors[k]} />
    </Field>
  );
  return (
    <Section title="Informations du studio" description="Utilisées sur les factures : identité, adresse, mentions légales et coordonnées bancaires.">
      {!isOwner && <Callout>Seuls les administrateurs peuvent modifier ces informations.</Callout>}
      <form className="card card-body col gap-4 mt-3" onSubmit={submit}>
        <div className="form-grid">
          {field('name', 'Nom commercial')}
          {field('legal_name', 'Raison sociale / nom légal', { placeholder: 'Prénom Nom EI' })}
          {field('address', 'Adresse', { span: true })}
          {field('postal_code', 'Code postal')}
          {field('city', 'Ville')}
          {field('email', 'E-mail')}
          {field('phone', 'Téléphone')}
          {field('website', 'Site internet', { span: true })}
          {field('siret', 'SIRET', { mono: true })}
          {field('vat_number', 'N° de TVA intracommunautaire', { mono: true })}
          {field('iban', 'IBAN', { mono: true })}
          {field('bic', 'BIC', { mono: true })}
        </div>
        {isOwner && (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Enregistrer
            </Button>
          </div>
        )}
      </form>
    </Section>
  );
}

// Invoicing
function InvoicingTab({ settings }: { settings: Settings }) {
  const { isOwner } = useAuth();
  const inv = settings.invoicing;
  const f = useForm({
    prefix: inv.prefix,
    default_vat_rate: String(inv.default_vat_rate),
    vat_exempt_mention: inv.vat_exempt_mention ?? '',
    payment_terms_days: String(inv.payment_terms_days),
    late_penalty: inv.late_penalty ?? '',
    footer: inv.footer ?? '',
    next_number: String(inv.next_number),
    hourly_rate: inv.hourly_rate ?? null,
    quote_prefix: inv.quote_prefix ?? 'D',
    quote_validity_days: String(inv.quote_validity_days ?? 30),
  });
  const save = useAction((d: unknown) => http.put('/settings/invoicing', d), { success: 'Paramètres de facturation enregistrés', onError: f.applyServerErrors, silentFieldErrors: true });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const payload: InvoicingSettings = {
      prefix: f.values.prefix,
      default_vat_rate: Number(f.values.default_vat_rate.replace(',', '.')) || 0,
      vat_exempt_mention: f.values.vat_exempt_mention,
      payment_terms_days: Number(f.values.payment_terms_days) || 0,
      late_penalty: f.values.late_penalty,
      footer: f.values.footer,
      next_number: Number(f.values.next_number) !== inv.next_number ? Number(f.values.next_number) : undefined,
      hourly_rate: f.values.hourly_rate ?? undefined,
      quote_prefix: f.values.quote_prefix,
      quote_validity_days: Number(f.values.quote_validity_days) || 30,
    };
    const d = f.validate(invoicingSettingsSchema, payload);
    if (d) save.mutate(d);
  };
  const preview = `${f.values.prefix ? `${f.values.prefix}-` : ''}${inv.year}-${String(Number(f.values.next_number) || 1).padStart(3, '0')}`;
  return (
    <Section title="Facturation" description="Numérotation, TVA par défaut et mentions obligatoires.">
      {!isOwner && <Callout>Seuls les administrateurs peuvent modifier ces paramètres.</Callout>}
      <form className="card card-body col gap-4 mt-3" onSubmit={submit}>
        <div className="form-grid cols-3">
          <Field label="Préfixe" error={f.errors.prefix} htmlFor="iv-prefix">
            <Input id="iv-prefix" value={f.values.prefix} onChange={(v) => f.set('prefix', v)} disabled={!isOwner} className="mono" />
          </Field>
          <Field label={`Prochain numéro ${inv.year}`} error={f.errors.next_number} hint={`Prochaine facture : ${preview}`} htmlFor="iv-next">
            <Input id="iv-next" value={f.values.next_number} onChange={(v) => f.set('next_number', v.replace(/\D/g, ''))} disabled={!isOwner} inputMode="numeric" />
          </Field>
          <Field label="Délai de paiement (jours)" error={f.errors.payment_terms_days} htmlFor="iv-terms">
            <Input id="iv-terms" value={f.values.payment_terms_days} onChange={(v) => f.set('payment_terms_days', v.replace(/\D/g, ''))} disabled={!isOwner} inputMode="numeric" />
          </Field>
          <Field label="TVA par défaut (%)" error={f.errors.default_vat_rate} hint="0 % en franchise de TVA (micro-entreprise)" htmlFor="iv-vat">
            <Input id="iv-vat" value={f.values.default_vat_rate} onChange={(v) => f.set('default_vat_rate', v)} disabled={!isOwner} inputMode="decimal" />
          </Field>
          <Field label="Mention si TVA à 0 %" className="span-2" htmlFor="iv-mention">
            <Input id="iv-mention" value={f.values.vat_exempt_mention} onChange={(v) => f.set('vat_exempt_mention', v)} disabled={!isOwner} />
          </Field>
        </div>
        <div className="form-grid cols-3">
          <Field label="Préfixe des devis" error={f.errors.quote_prefix} hint={`Prochain devis : ${f.values.quote_prefix ? `${f.values.quote_prefix}-` : ''}${inv.year}-…`} htmlFor="iv-qprefix">
            <Input id="iv-qprefix" value={f.values.quote_prefix} onChange={(v) => f.set('quote_prefix', v)} disabled={!isOwner} className="mono" />
          </Field>
          <Field label="Validité des devis (jours)" error={f.errors.quote_validity_days} htmlFor="iv-qdays">
            <Input id="iv-qdays" value={f.values.quote_validity_days} onChange={(v) => f.set('quote_validity_days', v.replace(/\D/g, ''))} disabled={!isOwner} inputMode="numeric" />
          </Field>
          <Field label="Taux horaire HT" optional error={f.errors.hourly_rate} hint="Pour facturer le temps passé" htmlFor="iv-rate">
            <MoneyInput id="iv-rate" value={f.values.hourly_rate} onChange={(v) => f.set('hourly_rate', v)} disabled={!isOwner} />
          </Field>
        </div>
        <Field label="Pénalités de retard (mention légale)" htmlFor="iv-pen">
          <Textarea id="iv-pen" value={f.values.late_penalty} onChange={(v) => f.set('late_penalty', v)} rows={3} disabled={!isOwner} />
        </Field>
        <Field label="Message de pied de facture" htmlFor="iv-foot">
          <Input id="iv-foot" value={f.values.footer} onChange={(v) => f.set('footer', v)} disabled={!isOwner} />
        </Field>
        <Callout tone="info">
          Les numéros sont attribués à l'émission, dans une suite continue par année. Une facture émise ne peut plus être supprimée, seulement annulée.
        </Callout>
        {isOwner && (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Enregistrer
            </Button>
          </div>
        )}
      </form>
    </Section>
  );
}

// Categories
const SCOPES: { scope: CategoryScope; title: string; desc: string }[] = [
  { scope: 'project', title: 'Prestations', desc: 'Types de projets, avec un prix indicatif repris sur les factures.' },
  { scope: 'note', title: 'Catégories de notes', desc: 'Pour classer le bloc-notes partagé.' },
  { scope: 'vault', title: 'Catégories du coffre-fort', desc: 'Pour organiser les accès.' },
];

function CategoriesTab() {
  const { data } = useCategoriesAll();
  const [editing, setEditing] = useState<{ scope: CategoryScope; cat: Category | null } | null>(null);
  const confirm = useConfirm();
  const remove = useAction((id: string) => http.del(`/categories/${id}`), { success: 'Catégorie supprimée' });
  return (
    <>
      {SCOPES.map(({ scope, title, desc }) => (
        <Section
          key={scope}
          title={title}
          description={desc}
          actions={
            <Button size="sm" icon={Plus} onClick={() => setEditing({ scope, cat: null })}>
              Ajouter
            </Button>
          }
        >
          <div className="card">
            <div className="list">
              {(data ?? [])
                .filter((c) => c.scope === scope)
                .map((c) => (
                  <div key={c.id} className="list-item">
                    <span className="swatch" style={{ width: 12, height: 12, borderRadius: 4, background: c.color, flexShrink: 0 }} aria-hidden />
                    <span className="grow medium truncate">{c.name}</span>
                    {c.is_web && (
                      <span className="tag">
                        <Globe size={11} aria-hidden /> Web
                      </span>
                    )}
                    {c.default_price !== null && <span className="small muted num">{money(c.default_price)}</span>}
                    <span className="tiny subtle num" style={{ width: 64, textAlign: 'right' }}>
                      {c.usage ?? 0} utilisé{(c.usage ?? 0) > 1 ? 's' : ''}
                    </span>
                    <button type="button" className="icon-btn sm" aria-label="Modifier" onClick={() => setEditing({ scope, cat: c })}>
                      <Pencil aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="icon-btn sm"
                      aria-label="Supprimer"
                      onClick={async () => {
                        if (await confirm({ title: `Supprimer « ${c.name} » ?`, message: c.usage ? `${c.usage} élément(s) l'utilisent : ils resteront, sans catégorie.` : undefined, confirmLabel: 'Supprimer', danger: true }))
                          remove.mutate(c.id);
                      }}
                    >
                      <Trash2 aria-hidden />
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </Section>
      ))}
      {editing && <CategoryDialog scope={editing.scope} cat={editing.cat} onClose={() => setEditing(null)} />}
    </>
  );
}

function CategoryDialog({ scope, cat, onClose }: { scope: CategoryScope; cat: Category | null; onClose: () => void }) {
  const [name, setName] = useState(cat?.name ?? '');
  const [color, setColor] = useState(cat?.color ?? SWATCHES[0]);
  const [price, setPrice] = useState<number | null>(cat?.default_price ?? null);
  const [isWeb, setIsWeb] = useState(cat?.is_web ?? false);
  const save = useAction(
    () => {
      const body = { name, color, ...(scope === 'project' ? { default_price: price, is_web: isWeb } : {}) };
      return cat ? http.patch(`/categories/${cat.id}`, body) : http.post('/categories', { ...body, scope });
    },
    { success: cat ? 'Catégorie mise à jour' : 'Catégorie ajoutée', onSuccess: onClose },
  );
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={cat ? 'Modifier la catégorie' : 'Nouvelle catégorie'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="primary" disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate(undefined)}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="dialog-body col gap-4">
        <Field label="Nom" htmlFor="cat-name">
          <Input id="cat-name" value={name} onChange={setName} data-autofocus />
        </Field>
        <Field label="Couleur">
          <ColorPicker value={color} onChange={setColor} />
        </Field>
        {scope === 'project' && (
          <>
            <Field label="Prix indicatif HT" optional htmlFor="cat-price">
              <MoneyInput id="cat-price" value={price} onChange={setPrice} />
            </Field>
            <Switch checked={isWeb} onChange={setIsWeb} label="Prestation web (domaine, hébergement, accès)" />
          </>
        )}
      </div>
    </Dialog>
  );
}

// Backups
function BackupsTab() {
  const { data } = useBackups(true);
  const create = useAction(() => http.post('/backups'), { success: 'Sauvegarde créée' });
  return (
    <Section
      title="Sauvegardes"
      description="Une copie complète et cohérente de la base est réalisée automatiquement chaque nuit. Les 21 dernières sont conservées."
      actions={
        <Button size="sm" icon={DatabaseBackup} loading={create.isPending} onClick={() => create.mutate(undefined)}>
          Sauvegarder maintenant
        </Button>
      }
    >
      <div className="card">
        <div className="list">
          {data?.length === 0 && <div className="list-item subtle small">Aucune sauvegarde pour le moment.</div>}
          {data?.map((b) => (
            <div key={b.name} className="list-item">
              <DatabaseBackup size={16} className="subtle shrink-0" aria-hidden />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="small medium mono truncate">{b.name}</div>
                <div className="tiny subtle">
                  {dateTime(b.created_at)} · {bytes(b.size)} {b.name.includes('manual') ? '· manuelle' : '· automatique'}
                </div>
              </div>
              <a className="btn btn-ghost btn-sm" href={`/api/backups/${encodeURIComponent(b.name)}`}>
                <Download aria-hidden /> Télécharger
              </a>
            </div>
          ))}
        </div>
      </div>
      <Callout tone="info">
        Chaque sauvegarde est un export JSON de toutes les tables. Les fichiers envoyés (documents) sont conservés à part, dans le stockage Supabase. Pour une copie hors ligne, téléchargez régulièrement la dernière sauvegarde.
      </Callout>
    </Section>
  );
}

// Appearance
function AppearanceTab() {
  const theme = useTheme();
  const options = [
    { value: 'system' as const, label: 'Système', icon: Monitor },
    { value: 'light' as const, label: 'Clair', icon: Sun },
    { value: 'dark' as const, label: 'Sombre', icon: Moon },
  ];
  return (
    <>
      <Section title="Thème" description="Préférence enregistrée sur cet appareil.">
        <div className="theme-cards">
          {options.map((o) => (
            <button key={o.value} type="button" className="theme-card" aria-pressed={theme === o.value} onClick={() => setTheme(o.value)}>
              <span className={`theme-preview ${o.value}`} aria-hidden>
                <span />
                <span />
              </span>
              <span className="row gap-2 medium small">
                <o.icon size={14} aria-hidden /> {o.label}
              </span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Notifications" description="Messages de la discussion, vos rappels et ceux qu'on vous assigne, même quand l'application est fermée. À activer sur chaque appareil.">
        <NotificationSettings />
      </Section>
      <Section title="Application" description="Installez MI Studio sur l'écran d'accueil de votre téléphone ou sur votre ordinateur : il s'ouvre en plein écran, comme une application.">
        <InstallSettings />
        <p className="tiny subtle mt-3">
          Sur téléphone, le coffre-fort se verrouille dès que l'application reste plus d'une minute en arrière-plan.
        </p>
      </Section>
    </>
  );
}
