import {
  Building2,
  CalendarPlus,
  ExternalLink,
  FilePlus2,
  FileSignature,
  FolderPlus,
  Hash,
  Mail,
  MapPin,
  MoreHorizontal,
  Pencil,
  Phone,
  Sparkles,
  StickyNote,
  Trash2,
  Upload,
  UserRound,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PAYMENT_METHOD_LABEL } from '../../../shared/constants.ts';
import type { ContactValue } from '../../../shared/types.ts';
import { ActivityFeed, Amount, ClientMark, ClientStatusPill, Crumbs, PageHeader, UserName } from '../components/common.tsx';
import { useCreate } from '../components/create.tsx';
import { DocumentRows, UploadDialog } from '../components/documents.tsx';
import { EventsList, InvoicesTable, NotesList, ProjectsTable, QuotesTable, VaultMetaList, WebProjectsList } from '../components/entity-sections.tsx';
import { usePresenceLabel } from '../components/layout/AppShell.tsx';
import { Button } from '../components/ui/button.tsx';
import { DetailSkeleton, EmptyState, Tabs } from '../components/ui/display.tsx';
import { Menu, useConfirm } from '../components/ui/overlay.tsx';
import { http } from '../lib/api.ts';
import { clientContact, clientName, date, dateShort, domainOf, externalUrl, money, relative } from '../lib/format.ts';
import { useAction, useClient } from '../lib/queries.ts';

type Tab = 'overview' | 'projects' | 'quotes' | 'invoices' | 'sites' | 'documents' | 'notes' | 'access' | 'activity';

export default function ClientDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const create = useCreate();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'overview';
  const setTab = (t: Tab) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true });
  const { data, isLoading, error } = useClient(id);
  const [upload, setUpload] = useState(false);
  const remove = useAction(() => http.del(`/clients/${id}`), {
    success: 'Client supprimé',
    onSuccess: () => navigate('/clients'),
  });
  usePresenceLabel(data ? `Client · ${clientName(data.client)}` : null);

  if (error) {
    return (
      <>
        <PageHeader title={<Crumbs items={[{ label: 'Clients', to: '/clients' }, { label: 'Introuvable' }]} />} />
        <EmptyState icon={Users} title="Client introuvable" text="Il a peut-être été supprimé." actions={<Link to="/clients" className="btn btn-secondary">Retour aux clients</Link>} />
      </>
    );
  }

  const c = data?.client;
  const name = c ? clientName(c) : '';
  const contact = c ? clientContact(c) : null;
  const remaining = data ? data.invoices.filter((i) => i.status === 'sent').reduce((s, i) => s + i.total - i.paid_total, 0) : 0;
  const webCount = data?.projects.filter((p) => p.is_web).length ?? 0;
  const upcomingEvents = data?.events.filter((e) => e.date >= new Date().toISOString().slice(0, 10)).reverse() ?? [];

  return (
    <>
      <PageHeader
        title={<Crumbs items={[{ label: 'Clients', to: '/clients' }, { label: name || '…' }]} />}
        actions={
          c && (
            <>
              <Button size="sm" icon={Pencil} onClick={() => create.editClient(c)}>
                Modifier
              </Button>
              <Menu
                align="end"
                trigger={(p) => (
                  <button type="button" className="icon-btn" aria-label="Plus d'actions" {...p}>
                    <MoreHorizontal aria-hidden />
                  </button>
                )}
                items={[
                  { label: 'Nouvelle note', icon: StickyNote, onSelect: () => create.newNote({ client_id: c.id, title: `Note · ${name}` }) },
                  { label: 'Planifier un rendez-vous', icon: CalendarPlus, onSelect: () => create.newEvent({ client_id: c.id, title: `Rendez-vous ${name}` }) },
                  { label: 'Ajouter un document', icon: Upload, onSelect: () => setUpload(true) },
                  'sep',
                  {
                    label: 'Supprimer le client',
                    icon: Trash2,
                    danger: true,
                    onSelect: async () => {
                      if (
                        await confirm({
                          title: `Supprimer ${name} ?`,
                          message: 'Ses projets, brouillons de facture et liens seront supprimés. Les factures émises empêchent la suppression : passez plutôt le client en « Inactif ».',
                          confirmLabel: 'Supprimer définitivement',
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
          {isLoading || !data || !c ? (
            <DetailSkeleton />
          ) : (
            <>
              <div className="hero">
                <ClientMark client={c} size="xl" />
                <div style={{ minWidth: 0 }} className="grow">
                  <h1 className="hero-title">{name}</h1>
                  <div className="hero-meta">
                    <ClientStatusPill status={c.status} />
                    {contact && (
                      <span className="row gap-1">
                        <UserRound size={13} aria-hidden /> {contact}
                      </span>
                    )}
                    {c.city && (
                      <span className="row gap-1">
                        <MapPin size={13} aria-hidden /> {c.city}
                      </span>
                    )}
                    <span>Client depuis {date(c.first_contact_date ?? c.created_at.slice(0, 10), 'MMMM yyyy')}</span>
                  </div>
                </div>
                <div className="hero-actions">
                  <Button size="sm" icon={FolderPlus} onClick={() => create.newProject({ client_id: c.id }, { navigate: false })}>
                    Projet
                  </Button>
                  <Button size="sm" icon={FileSignature} onClick={() => create.newQuote({ client_id: c.id })} className="hide-sm">
                    Devis
                  </Button>
                  <Button size="sm" variant="primary" icon={FilePlus2} onClick={() => create.newInvoice({ client_id: c.id })}>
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
                      { value: 'overview', label: "Vue d'ensemble" },
                      { value: 'projects', label: 'Projets', count: data.projects.length },
                      { value: 'quotes', label: 'Devis', count: data.quotes.length, hidden: !data.quotes.length },
                      { value: 'invoices', label: 'Factures', count: data.invoices.length },
                      { value: 'sites', label: 'Sites & domaines', count: webCount },
                      { value: 'documents', label: 'Documents', count: data.documents.length },
                      { value: 'notes', label: 'Notes', count: data.notes.length },
                      { value: 'access', label: 'Accès', count: data.vault.length },
                      { value: 'activity', label: 'Historique' },
                    ]}
                  />
                  <div className="tab-panel">
                    {tab === 'overview' && (
                      <div className="col gap-5">
                        <div className="stat-strip" style={{ ['--cols' as string]: 4 }}>
                          <div className="stat">
                            <span className="stat-label">Facturé HT</span>
                            <span className="stat-value">{money(c.invoiced_total ?? 0, { round: true })}</span>
                          </div>
                          <div className="stat">
                            <span className="stat-label">Encaissé</span>
                            <span className="stat-value">{money(c.paid_total ?? 0, { round: true })}</span>
                          </div>
                          <div className="stat">
                            <span className="stat-label">Reste à percevoir</span>
                            <span className={`stat-value ${remaining ? 'warn-text' : ''}`}>{money(remaining, { round: true })}</span>
                          </div>
                          <div className="stat">
                            <span className="stat-label">Projets</span>
                            <span className="stat-value">
                              {data.projects.length}
                              {c.open_project_count ? (
                                <span className="unit">
                                  {' '}
                                  · {c.open_project_count} actif{c.open_project_count > 1 ? 's' : ''}
                                </span>
                              ) : null}
                            </span>
                          </div>
                        </div>

                        <section>
                          <div className="section-title">
                            Projets <span className="count">{data.projects.length}</span>
                            <span className="grow" />
                            <Button size="sm" variant="ghost" icon={FolderPlus} onClick={() => create.newProject({ client_id: c.id }, { navigate: false })}>
                              Ajouter
                            </Button>
                          </div>
                          {data.projects.length ? (
                            <div className="card">
                              <ProjectsTable projects={data.projects.slice(0, 5)} />
                            </div>
                          ) : (
                            <div className="card">
                              <EmptyState compact icon={Sparkles} title="Aucun projet" text="Créez le premier projet de ce client." />
                            </div>
                          )}
                        </section>

                        <section>
                          <div className="section-title">
                            Factures <span className="count">{data.invoices.length}</span>
                          </div>
                          {data.invoices.length ? (
                            <div className="card">
                              <InvoicesTable invoices={data.invoices.slice(0, 5)} />
                            </div>
                          ) : (
                            <div className="card">
                              <EmptyState
                                compact
                                icon={FilePlus2}
                                title="Aucune facture"
                                actions={
                                  <Button size="sm" icon={FilePlus2} onClick={() => create.newInvoice({ client_id: c.id })}>
                                    Créer une facture
                                  </Button>
                                }
                              />
                            </div>
                          )}
                        </section>

                        {c.notes && (
                          <section>
                            <div className="section-title">Notes sur le client</div>
                            <div className="card card-body pre muted" style={{ fontSize: 13.5 }}>
                              {c.notes}
                            </div>
                          </section>
                        )}
                      </div>
                    )}

                    {tab === 'projects' &&
                      (data.projects.length ? (
                        <div className="card">
                          <ProjectsTable projects={data.projects} />
                        </div>
                      ) : (
                        <EmptyState
                          icon={Sparkles}
                          title="Aucun projet"
                          actions={
                            <Button icon={FolderPlus} onClick={() => create.newProject({ client_id: c.id }, { navigate: false })}>
                              Nouveau projet
                            </Button>
                          }
                        />
                      ))}

                    {tab === 'quotes' && (
                      <div className="card">
                        <QuotesTable quotes={data.quotes} />
                      </div>
                    )}

                    {tab === 'invoices' && (
                      <div className="col gap-5">
                        {data.invoices.length ? (
                          <div className="card">
                            <InvoicesTable invoices={data.invoices} />
                          </div>
                        ) : (
                          <EmptyState icon={FilePlus2} title="Aucune facture" />
                        )}
                        <section>
                          <div className="section-title">
                            Historique des paiements <span className="count">{data.payments.length}</span>
                          </div>
                          {data.payments.length ? (
                            <div className="card">
                              <div className="list">
                                {data.payments.map((p) => (
                                  <Link key={p.id} to={`/invoices/${p.invoice_id}`} className="list-item">
                                    <span className="mono subtle small" style={{ width: 84 }}>
                                      {dateShort(p.date)}
                                    </span>
                                    <span className="grow truncate small">
                                      {PAYMENT_METHOD_LABEL[p.method]} · <span className="mono">{p.invoice_number}</span>
                                      {p.reference && <span className="subtle"> · {p.reference}</span>}
                                    </span>
                                    <Amount cents={p.amount} className="medium" />
                                  </Link>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div className="subtle small">Aucun paiement reçu.</div>
                          )}
                        </section>
                      </div>
                    )}

                    {tab === 'sites' && <WebProjectsList projects={data.projects} />}

                    {tab === 'documents' && (
                      <div className="col gap-3">
                        <div className="row between">
                          <span className="subtle small">Documents du client et de ses projets</span>
                          <Button size="sm" icon={Upload} onClick={() => setUpload(true)}>
                            Ajouter
                          </Button>
                        </div>
                        {data.documents.length ? (
                          <div className="card">
                            <DocumentRows docs={data.documents} />
                          </div>
                        ) : (
                          <EmptyState compact icon={Upload} title="Aucun document" text="Devis, contrats, logos, fichiers sources…" />
                        )}
                      </div>
                    )}

                    {tab === 'notes' && (
                      <div className="card">
                        <NotesList notes={data.notes} onCreate={() => create.newNote({ client_id: c.id, title: `Note · ${name}` })} />
                      </div>
                    )}

                    {tab === 'access' && (
                      <div className="card">
                        <VaultMetaList entries={data.vault} newHref={`/vault?new=1&client=${c.id}`} />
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
                    <div className="side-card-head">Coordonnées</div>
                    <dl className="props">
                      <dt>
                        <Mail aria-hidden /> E-mail
                      </dt>
                      <dd className={c.email || c.extra_emails.length ? '' : 'empty'}>
                        {c.email ? <a href={`mailto:${c.email}`} className="link">{c.email}</a> : !c.extra_emails.length && 'Non renseigné'}
                        <ExtraContactList items={c.extra_emails} href={(v) => `mailto:${v}`} />
                      </dd>
                      <dt>
                        <Phone aria-hidden /> Téléphone
                      </dt>
                      <dd className={c.phone || c.extra_phones.length ? '' : 'empty'}>
                        {c.phone ? <a href={`tel:${c.phone.replace(/\s/g, '')}`} className="link">{c.phone}</a> : !c.extra_phones.length && 'Non renseigné'}
                        <ExtraContactList items={c.extra_phones} href={(v) => `tel:${v.replace(/\s/g, '')}`} />
                      </dd>
                      <dt>
                        <MapPin aria-hidden /> Adresse
                      </dt>
                      <dd className={c.address || c.city ? '' : 'empty'}>
                        {c.address || c.city ? (
                          <>
                            {c.address && <div className="pre">{c.address}</div>}
                            <div>{[c.postal_code, c.city].filter(Boolean).join(' ')}</div>
                            {c.country && c.country !== 'France' && <div>{c.country}</div>}
                          </>
                        ) : (
                          'Non renseignée'
                        )}
                      </dd>
                      <dt>
                        <ExternalLink aria-hidden /> Site
                      </dt>
                      <dd className={c.website ? '' : 'empty'}>
                        {c.website ? (
                          <a href={externalUrl(c.website)} target="_blank" rel="noopener noreferrer" className="link">
                            {domainOf(c.website)}
                          </a>
                        ) : (
                          '—'
                        )}
                      </dd>
                    </dl>
                  </div>
                  <div className="side-card">
                    <div className="side-card-head">Informations</div>
                    <dl className="props">
                      <dt>
                        <Building2 aria-hidden /> Entreprise
                      </dt>
                      <dd className={c.company ? '' : 'empty'}>{c.company ?? 'Particulier'}</dd>
                      <dt>
                        <Hash aria-hidden /> SIRET
                      </dt>
                      <dd className={c.siret ? 'mono' : 'empty'}>{c.siret ? c.siret.replace(/(\d{3})(\d{3})(\d{3})(\d{5})/, '$1 $2 $3 $4') : '—'}</dd>
                      <dt>Premier contact</dt>
                      <dd>{date(c.first_contact_date)}</dd>
                      <dt>Origine</dt>
                      <dd className={c.source ? '' : 'empty'}>{c.source ?? '—'}</dd>
                      <dt>Ajouté</dt>
                      <dd>
                        {relative(c.created_at)} par <UserName userId={c.created_by} />
                      </dd>
                      <dt>Modifié</dt>
                      <dd>
                        {relative(c.updated_at)} par <UserName userId={c.updated_by} />
                      </dd>
                    </dl>
                  </div>
                  <div className="side-card">
                    <div className="side-card-head">
                      Rendez-vous
                      <button type="button" className="icon-btn sm" aria-label="Planifier" title="Planifier" onClick={() => create.newEvent({ client_id: c.id })}>
                        <CalendarPlus aria-hidden />
                      </button>
                    </div>
                    <EventsList events={upcomingEvents.length ? upcomingEvents : data.events} />
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>
      </div>
      {upload && c && <UploadDialog open onClose={() => setUpload(false)} defaults={{ client_id: c.id, kind: 'client_file' }} />}
    </>
  );
}

function ExtraContactList({ items, href }: { items: ContactValue[]; href: (value: string) => string }) {
  if (!items.length) return null;
  return (
    <div className="extra-contact-list">
      {items.map((x, i) => (
        <div key={i}>
          <a href={href(x.value)} className="link">
            {x.value}
          </a>
          {x.label && <span className="subtle"> · {x.label}</span>}
        </div>
      ))}
    </div>
  );
}
