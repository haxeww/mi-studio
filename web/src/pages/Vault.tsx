import { useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LockKeyhole,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { VaultEntry, VaultSecret } from '../../../shared/types.ts';
import { CategoryPicker, CategoryTag, ClientPicker, PageHeader, ProjectPicker, UserName } from '../components/common.tsx';
import { Button } from '../components/ui/button.tsx';
import { Callout, EmptyState, SkeletonRows } from '../components/ui/display.tsx';
import { Checkbox, Field, Input, SearchInput, Textarea } from '../components/ui/form.tsx';
import { Dialog, Menu, useConfirm } from '../components/ui/overlay.tsx';
import { http } from '../lib/api.ts';
import { domainOf, externalUrl, markStyle, relative } from '../lib/format.ts';
import { useAction, useCategories, useVaultConfig, useVaultEntries } from '../lib/queries.ts';
import { matches } from '../lib/table.ts';
import { COARSE, matchesMedia } from '../lib/media.ts';
import { invalidateAll } from '../lib/realtime.ts';
import { createVaultConfig, cryptoAvailable, decryptJSON, encryptJSON, generatePassword, openVault, passwordStrength } from '../lib/vault-crypto.ts';
import { lockVault, setVaultKey, useVaultKey } from '../lib/vault-store.ts';

export default function Vault() {
  const { data: config, isLoading } = useVaultConfig();
  const key = useVaultKey();
  return (
    <>
      <PageHeader
        title={
          <>
            <KeyRound aria-hidden /> Coffre-fort
          </>
        }
        actions={
          key && (
            <Button size="sm" variant="ghost" icon={Lock} onClick={lockVault}>
              Verrouiller
            </Button>
          )
        }
      />
      <div className="panel-scroll">
        {!cryptoAvailable() ? (
          <div className="page narrow">
            <Callout tone="bad">
              Le chiffrement du coffre-fort nécessite une connexion sécurisée (HTTPS). Ouvrez l'application via son adresse https:// ou depuis localhost.
            </Callout>
          </div>
        ) : isLoading || !config ? (
          <SkeletonRows rows={5} />
        ) : !config.configured ? (
          <VaultSetup />
        ) : !key ? (
          <VaultUnlock />
        ) : (
          <VaultBrowser cryptoKey={key} />
        )}
      </div>
    </>
  );
}

// Setup
function VaultSetup() {
  const qc = useQueryClient();
  const [pass, setPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const strength = passwordStrength(pass);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pass.length < 12) return setError('Choisissez une phrase secrète d’au moins 12 caractères.');
    if (pass !== confirmPass) return setError('Les deux saisies ne correspondent pas.');
    if (!ack) return setError('Confirmez avoir conservé la phrase secrète.');
    setBusy(true);
    setError(null);
    try {
      const { config, key } = await createVaultConfig(pass);
      await http.post('/vault/config', config);
      setVaultKey(key);
      await qc.invalidateQueries({ queryKey: ['vault-config'] });
      toast.success('Coffre-fort initialisé');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="vault-gate">
      <div className="vault-gate-card">
        <div className="vault-gate-icon">
          <ShieldCheck aria-hidden />
        </div>
        <h1 className="page-title">Créer le coffre-fort du studio</h1>
        <p className="page-lede">
          Une phrase secrète commune protège tous les accès. Elle chiffre les identifiants directement dans votre navigateur (AES-256) : le serveur ne voit jamais les mots de passe.
        </p>
        <form onSubmit={submit} className="col gap-4 mt-6">
          {error && <Callout tone="bad">{error}</Callout>}
          <Field label="Phrase secrète" hint={strength.label ? `Robustesse : ${strength.label}` : 'Au moins 12 caractères, idéalement 4 ou 5 mots'} htmlFor="v-pass">
            <Input id="v-pass" type="password" value={pass} onChange={setPass} autoComplete="new-password" autoFocus />
          </Field>
          <div className="strength" data-score={strength.score} aria-hidden>
            <span />
            <span />
            <span />
            <span />
          </div>
          <Field label="Confirmation" htmlFor="v-pass2">
            <Input id="v-pass2" type="password" value={confirmPass} onChange={setConfirmPass} autoComplete="new-password" />
          </Field>
          <Callout tone="warn">
            Partagez-la avec votre associé de vive voix et conservez-la hors ligne. Sans elle, les accès ne peuvent pas être récupérés, même par l'administrateur.
          </Callout>
          <Checkbox checked={ack} onChange={setAck} label="J'ai conservé la phrase secrète en lieu sûr" />
          <Button type="submit" variant="primary" size="lg" block loading={busy} icon={LockKeyhole}>
            Créer le coffre-fort
          </Button>
        </form>
      </div>
    </div>
  );
}

// Unlock
function VaultUnlock() {
  const { data: config } = useVaultConfig();
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!config || !pass) return;
    setBusy(true);
    setError(null);
    try {
      setVaultKey(await openVault(config, pass));
    } catch (err) {
      setError((err as Error).message);
      setPass('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="vault-gate">
      <div className="vault-gate-card">
        <div className="vault-gate-icon">
          <LockKeyhole aria-hidden />
        </div>
        <h1 className="page-title">Coffre-fort verrouillé</h1>
        <p className="page-lede">Saisissez la phrase secrète du studio pour déchiffrer les accès sur cet appareil.</p>
        <form onSubmit={submit} className="col gap-4 mt-6">
          {error && <Callout tone="bad">{error}</Callout>}
          <Field label="Phrase secrète" htmlFor="v-unlock">
            <Input id="v-unlock" type="password" value={pass} onChange={setPass} autoFocus autoComplete="current-password" invalid={!!error} />
          </Field>
          <Button type="submit" variant="primary" size="lg" block loading={busy} icon={KeyRound}>
            {busy ? 'Déchiffrement…' : 'Déverrouiller'}
          </Button>
          <p className="tiny subtle center">
            {matchesMedia(COARSE)
              ? "Verrouillage automatique après 10 minutes d'inactivité, ou dès que l'application reste plus d'une minute en arrière-plan."
              : "Verrouillage automatique après 10 minutes d'inactivité ou à la fermeture de l'onglet."}
          </p>
        </form>
      </div>
    </div>
  );
}

// Browser
function useDecrypted(key: CryptoKey, entries: VaultEntry[] | undefined) {
  const [secrets, setSecrets] = useState<Map<string, VaultSecret | null>>(new Map());
  useEffect(() => {
    if (!entries) return;
    let alive = true;
    void Promise.all(
      entries.map(async (e) => {
        try {
          return [e.id, await decryptJSON<VaultSecret>(key, e.secret)] as const;
        } catch {
          return [e.id, null] as const;
        }
      }),
    ).then((pairs) => alive && setSecrets(new Map(pairs)));
    return () => {
      alive = false;
    };
  }, [key, entries]);
  return secrets;
}

async function copySecret(entry: VaultEntry, value: string, kind: 'copy_password' | 'copy_username') {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(kind === 'copy_password' ? 'Mot de passe copié · effacé du presse-papiers dans 30 s' : 'Identifiant copié');
    void http.post(`/vault/entries/${entry.id}/access`, { action: kind }).catch(() => {});
    if (kind === 'copy_password') {
      setTimeout(() => {
        if (document.hasFocus()) navigator.clipboard.writeText('').catch(() => {});
      }, 30_000);
    }
  } catch {
    toast.error('Copie impossible');
  }
}

function VaultBrowser({ cryptoKey }: { cryptoKey: CryptoKey }) {
  const { data: entries, isLoading } = useVaultEntries();
  const { data: categories } = useCategories('vault');
  const secrets = useDecrypted(cryptoKey, entries);
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const [editing, setEditing] = useState<VaultEntry | 'new' | null>(params.get('new') ? 'new' : null);
  const [detail, setDetail] = useState<string | null>(params.get('entry'));
  const [rekey, setRekey] = useState(false);
  const newDefaults = useRef({ client_id: params.get('client'), project_id: params.get('project') });

  useEffect(() => {
    if (params.get('new') || params.get('entry')) setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const list = (entries ?? []).filter((e) => {
    const s = secrets.get(e.id);
    return (!cat || e.category_id === cat) && (!clientId || e.client_id === clientId) && matches(q, e.name, e.url, e.description, s?.username, e.client_name, e.project_name);
  });
  const detailEntry = entries?.find((e) => e.id === detail) ?? null;

  return (
    <>
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Service, identifiant, URL…" size="sm" />
        <div style={{ width: 200 }} className="hide-sm">
          <ClientPicker value={clientId} onChange={setClientId} clearable placeholder="Tous les clients" />
        </div>
        <div className="chips hide-md">
          <button type="button" className="chip" aria-pressed={!cat} onClick={() => setCat(null)}>
            Tous
          </button>
          {categories.map((c) => (
            <button key={c.id} type="button" className="chip" aria-pressed={cat === c.id} onClick={() => setCat(cat === c.id ? null : c.id)}>
              <span className="swatch" style={{ width: 8, height: 8, borderRadius: 3, background: c.color }} aria-hidden />
              {c.name}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <Menu
          align="end"
          trigger={(p) => (
            <button type="button" className="icon-btn" aria-label="Options du coffre" {...p}>
              <MoreHorizontal aria-hidden />
            </button>
          )}
          items={[
            { label: 'Changer la phrase secrète', icon: RefreshCw, onSelect: () => setRekey(true) },
            { label: 'Verrouiller maintenant', icon: Lock, onSelect: lockVault },
          ]}
        />
        <Button size="sm" variant="primary" icon={Plus} onClick={() => setEditing('new')}>
          Nouvel accès
        </Button>
      </div>
      {isLoading && <SkeletonRows rows={6} />}
      {entries && entries.length === 0 && (
        <EmptyState
          icon={KeyRound}
          title="Aucun accès enregistré"
          text="Hébergeurs, registrars, back-offices, comptes clients : tout est chiffré avant de quitter votre navigateur."
          actions={
            <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
              Ajouter un accès
            </Button>
          }
        />
      )}
      {entries && entries.length > 0 && list.length === 0 && <EmptyState compact icon={KeyRound} title="Aucun accès ne correspond" />}
      {list.length > 0 && (
        <div className="vault-list">
          {list.map((e) => (
            <VaultRow key={e.id} entry={e} secret={secrets.get(e.id)} category={categories.find((c) => c.id === e.category_id)} onOpen={() => setDetail(e.id)} onEdit={() => setEditing(e)} />
          ))}
        </div>
      )}
      <div className="vault-foot">
        <ShieldCheck size={14} aria-hidden /> Chiffrement AES-256-GCM côté navigateur · clé dérivée par PBKDF2 (600 000 itérations) · chaque consultation est journalisée
      </div>

      {editing && (
        <EntryDialog
          key={editing === 'new' ? 'new' : editing.id}
          cryptoKey={cryptoKey}
          entry={editing === 'new' ? null : editing}
          secret={editing === 'new' ? null : (secrets.get(editing.id) ?? null)}
          defaults={editing === 'new' ? newDefaults.current : undefined}
          onClose={() => setEditing(null)}
        />
      )}
      {detailEntry && (
        <EntryDetail
          entry={detailEntry}
          secret={secrets.get(detailEntry.id) ?? null}
          onClose={() => setDetail(null)}
          onEdit={() => {
            setDetail(null);
            setEditing(detailEntry);
          }}
        />
      )}
      {rekey && entries && <RekeyDialog entries={entries} secrets={secrets} onClose={() => setRekey(false)} />}
    </>
  );
}

function SecretField({ entry, value, kind, mono = true }: { entry: VaultEntry; value: string | undefined; kind: 'password' | 'username'; mono?: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(false), 20_000);
    return () => clearTimeout(t);
  }, [shown]);
  if (value === undefined) return <span className="faint">…</span>;
  if (!value) return <span className="faint">—</span>;
  const isPwd = kind === 'password';
  return (
    <span className="secret">
      <span className={`secret-value ${mono ? 'mono' : ''}`}>{isPwd && !shown ? '••••••••••••' : value}</span>
      {isPwd && (
        <button
          type="button"
          className="icon-btn sm"
          aria-label={shown ? 'Masquer' : 'Afficher'}
          title={shown ? 'Masquer' : 'Afficher (20 s)'}
          onClick={(e) => {
            e.stopPropagation();
            if (!shown) void http.post(`/vault/entries/${entry.id}/access`, { action: 'reveal' }).catch(() => {});
            setShown(!shown);
          }}
        >
          {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </button>
      )}
      <button
        type="button"
        className="icon-btn sm"
        aria-label={isPwd ? 'Copier le mot de passe' : "Copier l'identifiant"}
        title="Copier"
        onClick={(e) => {
          e.stopPropagation();
          void copySecret(entry, value, isPwd ? 'copy_password' : 'copy_username');
        }}
      >
        <Copy aria-hidden />
      </button>
    </span>
  );
}

function VaultRow({
  entry: e,
  secret,
  category,
  onOpen,
  onEdit,
}: {
  entry: VaultEntry;
  secret: VaultSecret | null | undefined;
  category?: { name: string; color: string };
  onOpen: () => void;
  onEdit: () => void;
}) {
  return (
    <div className="vault-row" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(ev) => ev.key === 'Enter' && onOpen()}>
      <span className="mono-mark" style={markStyle(e.name) as React.CSSProperties} aria-hidden>
        {e.name.slice(0, 1).toUpperCase()}
      </span>
      <div className="vault-main">
        <div className="medium truncate">{e.name}</div>
        <div className="subtle small truncate">
          {[domainOf(e.url), e.project_name ?? e.client_name].filter(Boolean).join(' · ') || e.description || 'Accès'}
        </div>
      </div>
      <div className="vault-cell hide-md">{secret === null ? <span className="bad-text small">Illisible</span> : <SecretField entry={e} value={secret?.username} kind="username" mono={false} />}</div>
      <div className="vault-cell">{secret === null ? null : <SecretField entry={e} value={secret?.password} kind="password" />}</div>
      <div className="vault-cell hide-sm">{category ? <CategoryTag category={category} /> : null}</div>
      <div className="row gap-1" onClick={(ev) => ev.stopPropagation()}>
        {e.url && (
          <a className="icon-btn" href={externalUrl(e.url)} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir le site" title="Ouvrir">
            <ExternalLink aria-hidden />
          </a>
        )}
        <button type="button" className="icon-btn" aria-label="Modifier" title="Modifier" onClick={onEdit}>
          <Pencil aria-hidden />
        </button>
      </div>
    </div>
  );
}

function EntryDetail({ entry, secret, onClose, onEdit }: { entry: VaultEntry; secret: VaultSecret | null; onClose: () => void; onEdit: () => void }) {
  const confirm = useConfirm();
  const remove = useAction(() => http.del(`/vault/entries/${entry.id}`), { success: 'Accès supprimé', onSuccess: onClose });
  return (
    <Dialog
      open
      onClose={onClose}
      title={entry.name}
      description={entry.url ? domainOf(entry.url) : undefined}
      footer={
        <>
          <Button
            variant="danger-ghost"
            icon={Trash2}
            className="left"
            onClick={async () => {
              if (await confirm({ title: `Supprimer « ${entry.name} » ?`, message: 'Cet accès sera définitivement supprimé du coffre.', confirmLabel: 'Supprimer', danger: true })) remove.mutate(undefined);
            }}
          >
            Supprimer
          </Button>
          <Button icon={Pencil} onClick={onEdit}>
            Modifier
          </Button>
        </>
      }
    >
      <div className="dialog-body">
        <dl className="props wide">
          <dt>Identifiant</dt>
          <dd>{secret ? <SecretField entry={entry} value={secret.username} kind="username" /> : '—'}</dd>
          <dt>Mot de passe</dt>
          <dd>{secret ? <SecretField entry={entry} value={secret.password} kind="password" /> : '—'}</dd>
          <dt>URL</dt>
          <dd>
            {entry.url ? (
              <a href={externalUrl(entry.url)} target="_blank" rel="noopener noreferrer" className="link">
                {entry.url}
              </a>
            ) : (
              <span className="faint">—</span>
            )}
          </dd>
          <dt>Client</dt>
          <dd>{entry.client_id ? <Link to={`/clients/${entry.client_id}`} className="link">{entry.client_name}</Link> : <span className="faint">—</span>}</dd>
          <dt>Projet</dt>
          <dd>{entry.project_id ? <Link to={`/projects/${entry.project_id}`} className="link">{entry.project_name}</Link> : <span className="faint">—</span>}</dd>
          <dt>Description</dt>
          <dd className={entry.description ? 'pre' : 'empty'}>{entry.description ?? '—'}</dd>
          <dt>Notes</dt>
          <dd className={secret?.notes ? 'pre' : 'empty'}>{secret?.notes || '—'}</dd>
          <dt>Modifié</dt>
          <dd>
            {relative(entry.updated_at)} par <UserName userId={entry.updated_by} />
          </dd>
        </dl>
      </div>
    </Dialog>
  );
}

function EntryDialog({
  cryptoKey,
  entry,
  secret,
  defaults,
  onClose,
}: {
  cryptoKey: CryptoKey;
  entry: VaultEntry | null;
  secret: VaultSecret | null;
  defaults?: { client_id: string | null; project_id: string | null };
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    name: entry?.name ?? '',
    url: entry?.url ?? '',
    description: entry?.description ?? '',
    category_id: entry?.category_id ?? null,
    client_id: entry?.client_id ?? defaults?.client_id ?? null,
    project_id: entry?.project_id ?? defaults?.project_id ?? null,
    username: secret?.username ?? '',
    password: secret?.password ?? '',
    notes: secret?.notes ?? '',
  });
  const [show, setShow] = useState(!entry);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((cur) => ({ ...cur, [k]: val }));
  const strength = passwordStrength(v.password);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!v.name.trim()) return setError('Donnez un nom à cet accès');
    setBusy(true);
    setError(null);
    try {
      const encrypted = await encryptJSON(cryptoKey, { username: v.username, password: v.password, notes: v.notes } satisfies VaultSecret);
      const body = {
        name: v.name.trim(),
        url: v.url || null,
        description: v.description || null,
        category_id: v.category_id,
        client_id: v.client_id,
        project_id: v.project_id,
        secret: encrypted,
      };
      if (entry) await http.patch(`/vault/entries/${entry.id}`, body);
      else await http.post('/vault/entries', body);
      invalidateAll(qc);
      toast.success(entry ? 'Accès mis à jour' : 'Accès enregistré et chiffré');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} size="lg" title={entry ? "Modifier l'accès" : 'Nouvel accès'} description="Identifiant, mot de passe et notes sont chiffrés avant l'envoi.">
      <form onSubmit={submit}>
        <div className="dialog-body">
          <div className="form-section">
            {error && <Callout tone="bad">{error}</Callout>}
            <div className="form-grid">
              <Field label="Nom" htmlFor="ve-name">
                <Input id="ve-name" value={v.name} onChange={(x) => set('name', x)} placeholder="OVH · lapausecezanne.fr" data-autofocus />
              </Field>
              <Field label="URL de connexion" optional htmlFor="ve-url">
                <Input id="ve-url" value={v.url} onChange={(x) => set('url', x)} placeholder="https://www.ovh.com/manager" />
              </Field>
              <Field label="Identifiant" htmlFor="ve-user">
                <Input id="ve-user" value={v.username} onChange={(x) => set('username', x)} autoComplete="off" spellCheck={false} />
              </Field>
              <Field label="Mot de passe" htmlFor="ve-pass" hint={strength.label ? `Robustesse : ${strength.label}` : undefined}>
                <div className="input-group">
                  <input
                    id="ve-pass"
                    className="input mono"
                    type={show ? 'text' : 'password'}
                    value={v.password}
                    onChange={(e) => set('password', e.target.value)}
                    autoComplete="new-password"
                    spellCheck={false}
                  />
                  <button type="button" className="icon-btn sm" onClick={() => setShow(!show)} aria-label={show ? 'Masquer' : 'Afficher'} title={show ? 'Masquer' : 'Afficher'}>
                    {show ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                  </button>
                  <button
                    type="button"
                    className="icon-btn sm"
                    style={{ marginRight: 4 }}
                    onClick={() => {
                      set('password', generatePassword(20));
                      setShow(true);
                    }}
                    aria-label="Générer un mot de passe"
                    title="Générer un mot de passe robuste"
                  >
                    <Wand2 aria-hidden />
                  </button>
                </div>
              </Field>
            </div>
          </div>
          <div className="form-section">
            <div className="form-grid cols-3">
              <Field label="Catégorie" htmlFor="ve-cat">
                <CategoryPicker id="ve-cat" scope="vault" value={v.category_id} onChange={(x) => set('category_id', x)} />
              </Field>
              <Field label="Client" optional htmlFor="ve-client">
                <ClientPicker id="ve-client" value={v.client_id} onChange={(x) => setV((cur) => ({ ...cur, client_id: x, project_id: null }))} clearable placeholder="Aucun" />
              </Field>
              <Field label="Projet" optional htmlFor="ve-project">
                <ProjectPicker id="ve-project" value={v.project_id} clientId={v.client_id} onChange={(x) => set('project_id', x)} />
              </Field>
            </div>
            <Field label="Description" optional htmlFor="ve-desc" hint="Non chiffrée : sert à la recherche. N'y mettez pas d'information sensible.">
              <Textarea id="ve-desc" value={v.description} onChange={(x) => set('description', x)} rows={1} autoGrow placeholder="Back-office WordPress du site" />
            </Field>
            <Field label="Notes chiffrées" optional htmlFor="ve-notes" hint="Codes de secours, questions de sécurité, PIN…">
              <Textarea id="ve-notes" value={v.notes} onChange={(x) => set('notes', x)} rows={3} />
            </Field>
          </div>
        </div>
        <div className="dialog-foot">
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" variant="primary" loading={busy} icon={LockKeyhole}>
            Chiffrer et enregistrer
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function RekeyDialog({ entries, secrets, onClose }: { entries: VaultEntry[]; secrets: Map<string, VaultSecret | null>; onClose: () => void }) {
  const qc = useQueryClient();
  const [pass, setPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unreadable = useMemo(() => entries.filter((e) => !secrets.get(e.id)).length, [entries, secrets]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pass.length < 12) return setError('Au moins 12 caractères');
    if (pass !== confirmPass) return setError('Les deux saisies ne correspondent pas');
    if (unreadable) return setError(`${unreadable} accès ne peuvent pas être déchiffrés : rechargez la page et réessayez.`);
    setBusy(true);
    setError(null);
    try {
      const { config, key } = await createVaultConfig(pass);
      const reencrypted = await Promise.all(entries.map(async (en) => ({ id: en.id, secret: await encryptJSON(key, secrets.get(en.id)!) })));
      await http.post('/vault/rekey', { ...config, entries: reencrypted });
      setVaultKey(key);
      invalidateAll(qc);
      toast.success('Phrase secrète changée · communiquez-la à votre associé');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} size="sm" title="Changer la phrase secrète" description={`Les ${entries.length} accès seront re-chiffrés avec la nouvelle clé.`}>
      <form onSubmit={submit}>
        <div className="dialog-body col gap-4">
          {error && <Callout tone="bad">{error}</Callout>}
          <Field label="Nouvelle phrase secrète" htmlFor="rk-1">
            <Input id="rk-1" type="password" value={pass} onChange={setPass} autoComplete="new-password" />
          </Field>
          <Field label="Confirmation" htmlFor="rk-2">
            <Input id="rk-2" type="password" value={confirmPass} onChange={setConfirmPass} autoComplete="new-password" />
          </Field>
        </div>
        <div className="dialog-foot">
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" variant="primary" loading={busy}>
            Re-chiffrer le coffre
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
