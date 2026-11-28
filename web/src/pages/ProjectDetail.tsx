import {
  CalendarPlus,
  Copy,
  ExternalLink,
  FilePlus2,
  FileSignature,
  FolderKanban,
  Globe,
  KeyRound,
  MoreHorizontal,
  Pencil,
  Plus,
  StickyNote,
  Trash2,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { ProjectStatus } from '../../../shared/constants.ts';
import {
  ActivityFeed,
  Amount,
  CategoryTag,
  ClientMark,
  Crumbs,
  DueDate,
  PageHeader,
  ProjectStatusMenu,
  UserName,
} from '../components/common.tsx';
import { useCreate } from '../components/create.tsx';
import { DocumentRows, UploadDialog } from '../components/documents.tsx';
import { EventsList, InvoicesTable, NotesList, QuotesTable, VaultMetaList } from '../components/entity-sections.tsx';
import { formatMinutes, ProjectTime } from '../components/time.tsx';
import { usePresenceLabel } from '../components/layout/AppShell.tsx';
import { Button } from '../components/ui/button.tsx';
import { DetailSkeleton, EmptyState, Pill, Tabs } from '../components/ui/display.tsx';
import { Menu, useConfirm } from '../components/ui/overlay.tsx';
import { http } from '../lib/api.ts';
import { clientName, date, daysUntil, domainOf, externalUrl, money, relative } from '../lib/format.ts';
import { useAction, useProject } from '../lib/queries.ts';

type Tab = 'overview' | 'web' | 'time' | 'files' | 'quotes' | 'invoices' | 'notes' | 'access' | 'activity';

function Planning({ start, due, delivered }: { start: string | null; due: string | null; delivered: string | null }) {
  if (!start || !due) return null;
  const s = Date.parse(start);
  const d = Date.parse(due);
  const now = delivered ? Date.parse(delivered) : Date.now();
  const total = Math.max(1, d - s);
  const pct = Math.max(0, Math.min(1, (now - s) / total));
  const late = !delivered && now > d;
  return (
    <div className="planning">
      <div className="row between small">
        <span className="subtle">Début · {date(start)}</span>
        <span className={late ? 'bad-text medium' : 'subtle'}>
          {delivered ? `Livré le ${date(delivered)}` : late ? `En retard de ${-daysUntil(due)} j` : `Livraison · ${date(due)}`}
        </span>
      </div>
      <div className="planning-track">
        <span className={late ? 'late' : delivered ? 'done' : ''} style={{ width: `${pct * 100}%` }} />
      </div>
    </div>
  );
}

function CopyValue({ value, label }: { value: string | null; label: string }) {
  if (!value) return <span className="faint">—</span>;
  return (
    <span className="row gap-1" style={{ minWidth: 0 }}>
      <span className="truncate">{value}</span>
      <button
        type="button"
        className="icon-btn sm"
        aria-label={`Copier ${label}`}
        title="Copier"
        onClick={() => navigator.clipboard.writeText(value).then(() => toast.success(`${label} copié`))}
      >
        <Copy aria-hidden />
      </button>
    </span>
  );
}

export default function ProjectDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const create = useCreate();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'overview';
  const setTab = (t: Tab) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true });
  const { data, isLoading, error } = useProject(id);
  const [upload, setUpload] = useState(false);
  const setStatus = useAction((status: ProjectStatus) => http.patch(`/projects/${id}`, { status }), { success: 'Statut mis à jour' });
  const remove = useAction(() => http.del(`/projects/${id}`), { success: 'Projet supprimé', onSuccess: () => navigate('/projects') });
  usePresenceLabel(data ? `Projet · ${data.project.name}` : null);

  if (error) {
    return (
      <>
        <PageHeader title={<Crumbs items={[{ label: 'Projets', to: '/projects' }, { label: 'Introuvable' }]} />} />
        <EmptyState icon={FolderKanban} title="Projet introuvable" actions={<Link to="/projects" className="btn btn-secondary">Retour aux projets</Link>} />
      </>
    );
  }
  const p = data?.project;
  const w = p?.web;
  const expiry = w?.domain_expiry_date ? daysUntil(w.domain_expiry_date) : null;

  return (
    <>
      <PageHeader
        title={<Crumbs items={[{ label: 'Projets', to: '/projects' }, { label: p?.name ?? '…' }]} />}
        actions={
          p && (
            <>
              <ProjectStatusMenu status={p.status} onChange={(s) => setStatus.mutate(s)} />
              <Button size="sm" icon={Pencil} onClick={() => create.editProject(p)}>
                <span className="hide-sm">Modifier</span>
              </Button>
              <Menu
                align="end"
                trigger={(t) => (
                  <button type="button" className="icon-btn" aria-label="Plus d'actions" {...t}>
                    <MoreHorizontal aria-hidden />
                  </button>
                )}
                items={[
                  { label: 'Faire un devis', icon: FileSignature, onSelect: () => create.newQuote({ client_id: p.client_id, project_id: p.id }) },
                  { label: 'Facturer ce projet', icon: FilePlus2, onSelect: () => create.newInvoice({ client_id: p.client_id, project_id: p.id }) },
                  { label: 'Nouvelle note', icon: StickyNote, onSelect: () => create.newNote({ project_id: p.id, client_id: p.client_id, title: p.name }) },
                  { label: 'Planifier un événement', icon: CalendarPlus, onSelect: () => create.newEvent({ project_id: p.id, client_id: p.client_id }) },
                  { label: 'Ajouter un fichier', icon: Upload, onSelect: () => setUpload(true) },
                  'sep',
                  {
                    label: 'Supprimer le projet',
                    icon: Trash2,
                    danger: true,
                    onSelect: async () => {
                      if (
                        await confirm({
                          title: `Supprimer « ${p.name} » ?`,
                          message: 'Les factures liées sont conservées (sans lien vers le projet). Les fichiers restent dans Documents.',
                          confirmLabel: 'Supprimer',
                          danger: true,
                        })
                      )
                        remove.mutate(undefined);
                    },
                  },
                ]}
              />
            </>
          )
        }
      />
      <div className="panel-scroll">
        <div className="page">
          {isLoading || !data || !p ? (
            <DetailSkeleton />
          ) : (
            <>
              <div className="hero">
                <div className="project-glyph" style={{ ['--c' as string]: p.category_color ?? 'var(--accent)' }} aria-hidden>
                  {p.is_web ? <Globe /> : <FolderKanban />}
                </div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <h1 className="hero-title">{p.name}</h1>
                  <div className="hero-meta">
                    <Link to={`/clients/${data.client.id}`} className="row gap-2 hover-underline" style={{ color: 'var(--fg-2)' }}>
                      <ClientMark client={data.client} size="sm" />
                      {clientName(data.client)}
                    </Link>
                    {p.category_name && <CategoryTag category={{ name: p.category_name, color: p.category_color ?? 'var(--fg-3)' }} />}
                    {p.price !== null && <span className="medium" style={{ color: 'var(--fg)' }}>{money(p.price)} HT</span>}
                  </div>
                </div>
                <div className="hero-actions">
                  <Button size="sm" icon={FileSignature} onClick={() => create.newQuote({ client_id: p.client_id, project_id: p.id })} className="hide-sm">
                    Devis
                  </Button>
                  <Button size="sm" variant="primary" icon={FilePlus2} onClick={() => create.newInvoice({ client_id: p.client_id, project_id: p.id })}>
                    Facturer
                  </Button>
                </div>
              </div>

              <div className="split">
                <div style={{ minWidth: 0 }}>
                  <Tabs
                    value={tab}
                    onChange={setTab}
                    items={[
                      { value: 'overview', label: 'Aperçu' },
                      { value: 'web', label: 'Site & domaine', hidden: !p.is_web },
                      { value: 'time', label: data.time.total_minutes ? `Temps · ${formatMinutes(data.time.total_minutes)}` : 'Temps' },
                      { value: 'files', label: 'Fichiers', count: data.documents.length },
                      { value: 'quotes', label: 'Devis', count: data.quotes.length, hidden: !data.quotes.length },
                      { value: 'invoices', label: 'Factures', count: data.invoices.length },
                      { value: 'notes', label: 'Notes', count: data.notes.length },
                      { value: 'access', label: 'Accès', count: data.vault.length },
                      { value: 'activity', label: 'Historique' },
                    ]}
                  />
                  <div className="tab-panel">
                    {tab === 'overview' && (
                      <div className="col gap-5">
                        <Planning start={p.start_date} due={p.due_date} delivered={p.status === 'done' ? p.delivered_date : null} />
                        <section>
                          <div className="section-title">Description</div>
                          {p.description ? (
                            <div className="prose pre">{p.description}</div>
                          ) : (
                            <button type="button" className="subtle small hover-underline" onClick={() => create.editProject(p)}>
                              Ajouter une description…
                            </button>
                          )}
                        </section>
                        {p.internal_notes && (
                          <section>
                            <div className="section-title">Notes internes</div>
                            <div className="internal-note pre">{p.internal_notes}</div>
                          </section>
                        )}
                        {p.is_web && (
                          <section>
                            <div className="section-title">Site</div>
                            <div className="card card-body row gap-4 wrap">
                              <span className="row gap-2">
                                <Globe size={15} className="subtle" aria-hidden />
                                {w?.site_url ? (
                                  <a href={externalUrl(w.site_url)} target="_blank" rel="noopener noreferrer" className="link">
                                    {domainOf(w.site_url)}
                                  </a>
                                ) : (
                                  <span className="medium">{w?.domain ?? 'Domaine non renseigné'}</span>
                                )}
                              </span>
                              {w?.host && <span className="subtle small">Hébergé chez {w.host}</span>}
                              {expiry !== null && (
                                <Pill tone={expiry < 0 ? 'bad' : expiry <= 45 ? 'warn' : 'ok'}>
                                  {expiry < 0 ? 'Domaine expiré' : `Expire dans ${expiry} j`}
                                </Pill>
                              )}
                              <span className="grow" />
                              <Button size="sm" variant="ghost" onClick={() => setTab('web')}>
                                Détails
                              </Button>
                            </div>
                          </section>
                        )}
                        {data.documents.length > 0 && (
                          <section>
                            <div className="section-title">
                              Derniers fichiers <span className="count">{data.documents.length}</span>
                            </div>
                            <div className="card">
                              <DocumentRows docs={data.documents.slice(0, 4)} />
                            </div>
                          </section>
                        )}
                      </div>
                    )}

                    {tab === 'web' && (
                      <div className="col gap-5">
                        <div className="card">
                          <div className="card-head">
                            <div className="card-title">Domaine & hébergement</div>
                            <div className="actions">
                              <Button size="sm" variant="ghost" icon={Pencil} onClick={() => create.editProject(p)}>
                                Modifier
                              </Button>
                            </div>
                          </div>
                          <div className="card-body">
                            <dl className="props wide">
                              <dt>Nom de domaine</dt>
                              <dd>
                                <CopyValue value={w?.domain ?? null} label="Domaine" />
                              </dd>
                              <dt>URL du site</dt>
                              <dd>
                                {w?.site_url ? (
                                  <a href={externalUrl(w.site_url)} target="_blank" rel="noopener noreferrer" className="link row gap-1">
                                    {w.site_url} <ExternalLink size={12} aria-hidden />
                                  </a>
                                ) : (
                                  <span className="faint">—</span>
                                )}
                              </dd>
                              <dt>Fournisseur du domaine</dt>
                              <dd className={w?.registrar ? '' : 'empty'}>{w?.registrar ?? '—'}</dd>
                              <dt>Date d'achat</dt>
                              <dd className={w?.domain_purchase_date ? '' : 'empty'}>{date(w?.domain_purchase_date)}</dd>
                              <dt>Expiration</dt>
                              <dd>
                                {w?.domain_expiry_date ? (
                                  <span className="row gap-2">
                                    {date(w.domain_expiry_date)}
                                    <DueDate date={w.domain_expiry_date} />
                                  </span>
                                ) : (
                                  <span className="faint">—</span>
                                )}
                              </dd>
                              <dt>Hébergeur</dt>
                              <dd className={w?.host ? '' : 'empty'}>{w?.host ?? '—'}</dd>
                              <dt>CMS / technologie</dt>
                              <dd className={w?.cms ? '' : 'empty'}>{w?.cms ?? '—'}</dd>
                            </dl>
                          </div>
                        </div>
                        <section>
                          <div className="section-title">Informations techniques</div>
                          {w?.tech_notes ? <div className="card card-body pre mono" style={{ fontSize: 12.5, lineHeight: 1.7 }}>{w.tech_notes}</div> : <div className="subtle small">Aucune information technique.</div>}
                        </section>
                        <section>
                          <div className="section-title">
                            <KeyRound size={14} aria-hidden /> Identifiants associés <span className="count">{data.vault.length}</span>
                            <span className="grow" />
                            <Link to={`/vault?new=1&project=${p.id}&client=${p.client_id}`} className="btn btn-ghost btn-sm">
                              <Plus aria-hidden /> Ajouter un accès
                            </Link>
                          </div>
                          <div className="card">
                            <VaultMetaList entries={data.vault} newHref={`/vault?new=1&project=${p.id}&client=${p.client_id}`} />
                          </div>
                        </section>
                      </div>
                    )}

                    {tab === 'files' && (
                      <div className="col gap-3">
                        <div className="row between">
                          <span className="subtle small">Maquettes, fichiers sources, livrables…</span>
                          <Button size="sm" icon={Upload} onClick={() => setUpload(true)}>
                            Ajouter
                          </Button>
                        </div>
                        {data.documents.length ? (
                          <div className="card">
                            <DocumentRows docs={data.documents} />
                          </div>
                        ) : (
                          <EmptyState compact icon={Upload} title="Aucun fichier" />
                        )}
                      </div>
                    )}

                    {tab === 'time' && <ProjectTime projectId={p.id} time={data.time} price={p.price} />}

                    {tab === 'quotes' && (
                      <div className="card">
                        <QuotesTable quotes={data.quotes} />
                      </div>
                    )}

                    {tab === 'invoices' &&
                      (data.invoices.length ? (
                        <div className="card">
                          <InvoicesTable invoices={data.invoices} />
                        </div>
                      ) : (
                        <EmptyState
                          compact
                          icon={FilePlus2}
                          title="Pas encore facturé"
                          actions={
                            <Button size="sm" icon={FilePlus2} onClick={() => create.newInvoice({ client_id: p.client_id, project_id: p.id })}>
                              Créer la facture
                            </Button>
                          }
                        />
                      ))}

                    {tab === 'notes' && (
                      <div className="card">
                        <NotesList notes={data.notes} onCreate={() => create.newNote({ project_id: p.id, client_id: p.client_id, title: p.name })} />
                      </div>
                    )}

                    {tab === 'access' && (
                      <div className="card">
                        <VaultMetaList entries={data.vault} newHref={`/vault?new=1&project=${p.id}&client=${p.client_id}`} />
                      </div>
                    )}

                    {tab === 'activity' && (
                      <div className="card card-body">
                        <ActivityFeed items={data.activity} />
                      </div>
                    )}
                  </div>
                </div>

                <aside>
                  <div className="side-card">
                    <div className="side-card-head">Propriétés</div>
                    <dl className="props">
                      <dt>Client</dt>
                      <dd>
                        <Link to={`/clients/${data.client.id}`} className="link">
                          {clientName(data.client)}
                        </Link>
                      </dd>
                      <dt>Prestation</dt>
                      <dd>{p.category_name ? <CategoryTag category={{ name: p.category_name, color: p.category_color ?? 'var(--fg-3)' }} /> : <span className="faint">—</span>}</dd>
                      <dt>Prix convenu</dt>
                      <dd>{p.price !== null ? <Amount cents={p.price} /> : <span className="faint">—</span>}</dd>
                      <dt>Facturé HT</dt>
                      <dd>
                        <Amount cents={p.invoiced_total ?? 0} />
                        {p.price !== null && (p.invoiced_total ?? 0) < p.price && <div className="tiny subtle">reste {money(p.price - (p.invoiced_total ?? 0))} à facturer</div>}
                      </dd>
                      <dt>Début</dt>
                      <dd className={p.start_date ? '' : 'empty'}>{date(p.start_date)}</dd>
                      <dt>Livraison prévue</dt>
                      <dd>{p.due_date ? <span className="row gap-2">{date(p.due_date)}{p.status !== 'done' && p.status !== 'cancelled' && <DueDate date={p.due_date} />}</span> : <span className="faint">—</span>}</dd>
                      <dt>Livraison effective</dt>
                      <dd className={p.delivered_date ? '' : 'empty'}>{date(p.delivered_date)}</dd>
                      <dt>Créé</dt>
                      <dd>
                        {relative(p.created_at)} par <UserName userId={p.created_by} />
                      </dd>
                      <dt>Modifié</dt>
                      <dd>
                        {relative(p.updated_at)} par <UserName userId={p.updated_by} />
                      </dd>
                    </dl>
                  </div>
                  <div className="side-card">
                    <div className="side-card-head">
                      Rendez-vous & tâches
                      <button type="button" className="icon-btn sm" aria-label="Planifier" title="Planifier" onClick={() => create.newEvent({ project_id: p.id, client_id: p.client_id })}>
                        <CalendarPlus aria-hidden />
                      </button>
                    </div>
                    <EventsList events={data.events} />
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>
      </div>
      {upload && p && <UploadDialog open onClose={() => setUpload(false)} defaults={{ client_id: p.client_id, project_id: p.id, kind: 'creative' }} />}
    </>
  );
}
