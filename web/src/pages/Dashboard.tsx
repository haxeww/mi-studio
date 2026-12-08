import {
  ArrowUpRight,
  CalendarPlus,
  FilePlus2,
  FileSignature,
  FolderKanban,
  FolderPlus,
  Hourglass,
  LayoutDashboard,
  Plus,
  StickyNote,
  Users,
  Wallet,
  CheckCircle2,
  UserPlus,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AreaChart } from '../components/charts.tsx';
import {
  ActivityFeed,
  Amount,
  ClientMark,
  ClientStatusPill,
  DueDate,
  InvoiceStatusPill,
  PageHeader,
  ProjectStatusIcon,
} from '../components/common.tsx';
import { useCreate } from '../components/create.tsx';
import { InstallBanner } from '../components/install.tsx';
import { NotificationPrompt } from '../components/notifications.tsx';
import { StickyBoard } from '../components/stickies.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../components/ui/display.tsx';
import { Menu } from '../components/ui/overlay.tsx';
import { UpcomingList } from '../components/upcoming.tsx';
import { useAuth } from '../lib/auth.tsx';
import { clientName, dateLong, dateShort, monthLabel, moneyCompact, number, plural, relative } from '../lib/format.ts';
import { useDashboard } from '../lib/queries.ts';
import { todayISO } from '../../../shared/invoice.ts';

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Bonne nuit';
  if (h < 18) return 'Bonjour';
  return 'Bonsoir';
}

export default function Dashboard() {
  const { user } = useAuth();
  const create = useCreate();
  const navigate = useNavigate();
  const { data, isLoading } = useDashboard();
  const first = user.name.split(' ')[0];

  return (
    <>
      <PageHeader
        title={
          <>
            <LayoutDashboard aria-hidden /> Tableau de bord
          </>
        }
        actions={
          <Menu
            align="end"
            trigger={(p) => (
              <Button {...p} variant="primary" icon={Plus} size="sm">
                Créer
              </Button>
            )}
            items={[
              { label: 'Client', icon: UserPlus, onSelect: () => create.newClient() },
              { label: 'Projet', icon: FolderPlus, onSelect: () => create.newProject() },
              { label: 'Devis', icon: FileSignature, onSelect: () => create.newQuote() },
              { label: 'Facture', icon: FilePlus2, onSelect: () => create.newInvoice() },
              { label: 'Note', icon: StickyNote, onSelect: () => create.newNote() },
              { label: 'Événement', icon: CalendarPlus, onSelect: () => create.newEvent() },
            ]}
          />
        }
      />
      <div className="panel-scroll">
        <div className="page">
          <InstallBanner />
          <NotificationPrompt />
          <div className="dash-hello">
            <div>
              <div className="dash-date">{dateLong(todayISO())}</div>
              <h1 className="dash-greeting">
                {greeting()}, {first}.
              </h1>
              <p className="page-lede">
                {data
                  ? summaryLine(data.counts.projects_in_progress, data.upcoming.filter((u) => u.date === todayISO()).length, data.revenue.overdue_count)
                  : ' '}
              </p>
            </div>
            <div className="quick-actions">
              <button type="button" className="quick" onClick={() => create.newClient()}>
                <UserPlus aria-hidden /> Client
              </button>
              <button type="button" className="quick" onClick={() => create.newProject()}>
                <FolderPlus aria-hidden /> Projet
              </button>
              <button type="button" className="quick" onClick={() => create.newInvoice()}>
                <FilePlus2 aria-hidden /> Facture
              </button>
              <button type="button" className="quick" onClick={() => create.newNote()}>
                <StickyNote aria-hidden /> Note
              </button>
            </div>
          </div>

          <div className="stat-strip" style={{ ['--cols' as string]: 5 }}>
            <Link to="/clients" className="stat">
              <span className="stat-label">
                <Users aria-hidden /> Clients
              </span>
              <span className="stat-value">{data ? number(data.counts.clients) : <Skeleton w={40} h={22} />}</span>
              <span className="stat-sub">{data ? `+${data.counts.clients_new_30d} sur 30 jours` : ' '}</span>
            </Link>
            <Link to="/projects" className="stat">
              <span className="stat-label">
                <FolderKanban aria-hidden /> Projets en cours
              </span>
              <span className="stat-value">{data ? number(data.counts.projects_open) : <Skeleton w={40} h={22} />}</span>
              <span className="stat-sub">{data ? `dont ${data.counts.projects_in_progress} en production` : ' '}</span>
            </Link>
            <Link to="/projects?status=done" className="stat">
              <span className="stat-label">
                <CheckCircle2 aria-hidden /> Projets terminés
              </span>
              <span className="stat-value">{data ? number(data.counts.projects_done) : <Skeleton w={40} h={22} />}</span>
              <span className="stat-sub">{data ? `${data.counts.projects_done_30d} livrés sur 30 jours` : ' '}</span>
            </Link>
            <Link to="/finance" className="stat">
              <span className="stat-label">
                <Wallet aria-hidden /> Chiffre d'affaires
              </span>
              <span className="stat-value">{data ? moneyCompact(data.revenue.invoiced_ht) : <Skeleton w={90} h={22} />}</span>
              <span className="stat-sub">{data ? `${moneyCompact(data.revenue.invoiced_ht_year)} HT cette année` : ' '}</span>
            </Link>
            <Link to="/invoices?status=open" className="stat">
              <span className="stat-label">
                <Hourglass aria-hidden /> En attente de paiement
              </span>
              <span className="stat-value">{data ? moneyCompact(data.revenue.pending) : <Skeleton w={90} h={22} />}</span>
              <span className={`stat-sub ${data?.revenue.overdue_count ? 'bad-text' : ''}`}>
                {data ? (data.revenue.overdue_count ? `${moneyCompact(data.revenue.overdue)} en retard (${data.revenue.overdue_count})` : 'Aucun retard') : ' '}
              </span>
            </Link>
          </div>

          <div className="dash-grid mt-4">
            <section className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">Encaissements</div>
                  <div className="card-sub">12 derniers mois · TTC</div>
                </div>
                <div className="actions">
                  <Link to="/finance" className="btn btn-ghost btn-sm">
                    Finances <ArrowUpRight aria-hidden />
                  </Link>
                </div>
              </div>
              <div className="card-body" style={{ paddingTop: 8 }}>
                {data ? (
                  <AreaChart
                    labels={data.series.map((p) => monthLabel(p.month))}
                    tooltipTitle={(i) => monthLabel(data.series[i].month, true)}
                    series={[{ key: 'collected', label: 'Encaissé', color: 'var(--series-1)', values: data.series.map((p) => p.collected) }]}
                    height={232}
                  />
                ) : (
                  <Skeleton h={232} />
                )}
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">Prochaines échéances</div>
                  <div className="card-sub">Livraisons, factures, domaines, rendez-vous</div>
                </div>
                <div className="actions">
                  <Link to="/calendar" className="icon-btn" aria-label="Ouvrir le calendrier" title="Ouvrir le calendrier">
                    <ArrowUpRight aria-hidden />
                  </Link>
                </div>
              </div>
              <div className="card-body flush">{data ? <UpcomingList items={data.upcoming} /> : <SkeletonBlock />}</div>
            </section>
          </div>

          <section className="card mt-4">
            <div className="card-head">
              <div>
                <div className="card-title">Post-it</div>
                <div className="card-sub">Petites tâches du moment</div>
              </div>
              <div className="actions">
                <Link to="/stickies" className="btn btn-ghost btn-sm">
                  Tout voir <ArrowUpRight aria-hidden />
                </Link>
              </div>
            </div>
            <div className="card-body">
              <StickyBoard limit={4} />
            </div>
          </section>

          <div className="dash-grid mt-4">
            <section className="card">
              <div className="card-head">
                <div className="card-title">Dernières factures</div>
                <div className="actions">
                  <Link to="/invoices" className="btn btn-ghost btn-sm">
                    Tout voir
                  </Link>
                </div>
              </div>
              <div className="card-body flush">
                {data && data.latest_invoices.length === 0 && (
                  <EmptyState
                    compact
                    icon={FilePlus2}
                    title="Aucune facture émise"
                    text="Créez votre première facture : la numérotation est automatique."
                    actions={
                      <Button size="sm" variant="secondary" icon={Plus} onClick={() => create.newInvoice()}>
                        Nouvelle facture
                      </Button>
                    }
                  />
                )}
                {data && data.latest_invoices.length > 0 && (
                  <div className="table-wrap">
                    <table className="table inset compact">
                      <tbody>
                        {data.latest_invoices.map((inv) => (
                          <tr key={inv.id} className="clickable" onClick={() => navigate(`/invoices/${inv.id}`)}>
                            <td>
                              <div className="cell-main mono">{inv.number}</div>
                              <div className="cell-sub truncate" style={{ maxWidth: 220 }}>
                                {inv.client_name}
                              </div>
                            </td>
                            <td className="hide-sm subtle small">{dateShort(inv.issue_date)}</td>
                            <td>
                              <InvoiceStatusPill status={inv.display_status} />
                            </td>
                            <td className="num">
                              <Amount cents={inv.total} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {!data && <SkeletonBlock />}
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <div className="card-title">Projets actifs</div>
                <div className="actions">
                  <Link to="/projects" className="btn btn-ghost btn-sm">
                    Tableau
                  </Link>
                </div>
              </div>
              <div className="card-body flush">
                {data && data.active_projects.length === 0 && (
                  <div className="subtle small" style={{ padding: '12px 16px 18px' }}>
                    Aucun projet en cours.
                  </div>
                )}
                <div className="list">
                  {data?.active_projects.map((p) => (
                    <Link key={p.id} to={`/projects/${p.id}`} className="list-item">
                      <ProjectStatusIcon status={p.status} size={15} />
                      <span className="grow" style={{ minWidth: 0 }}>
                        <div className="truncate medium" style={{ fontSize: 13.5 }}>
                          {p.name}
                        </div>
                        <div className="truncate subtle small">{p.client_name}</div>
                      </span>
                      <span className="small shrink-0">
                        <DueDate date={p.due_date} />
                      </span>
                    </Link>
                  ))}
                </div>
                {!data && <SkeletonBlock />}
              </div>
            </section>
          </div>

          <div className="dash-grid mt-4">
            <section className="card">
              <div className="card-head">
                <div className="card-title">Derniers clients</div>
                <div className="actions">
                  <Link to="/clients" className="btn btn-ghost btn-sm">
                    Tous les clients
                  </Link>
                </div>
              </div>
              <div className="card-body flush">
                {data && data.latest_clients.length === 0 && (
                  <EmptyState
                    compact
                    icon={Users}
                    title="Votre carnet est vide"
                    text="Ajoutez un premier client pour commencer à suivre vos projets."
                    actions={
                      <Button size="sm" variant="secondary" icon={UserPlus} onClick={() => create.newClient()}>
                        Ajouter un client
                      </Button>
                    }
                  />
                )}
                <div className="list">
                  {data?.latest_clients.map((c) => (
                    <Link key={c.id} to={`/clients/${c.id}`} className="list-item">
                      <ClientMark client={c} size="sm" />
                      <span className="grow" style={{ minWidth: 0 }}>
                        <div className="truncate medium" style={{ fontSize: 13.5 }}>
                          {clientName(c)}
                        </div>
                        <div className="truncate subtle small">
                          {[c.city, plural(c.project_count ?? 0, 'projet')].filter(Boolean).join(' · ')}
                        </div>
                      </span>
                      <span className="hide-sm">
                        <ClientStatusPill status={c.status} />
                      </span>
                      <span className="subtle small shrink-0">{relative(c.created_at)}</span>
                    </Link>
                  ))}
                </div>
                {!data && <SkeletonBlock />}
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <div className="card-title">Activité récente</div>
                <div className="actions">
                  <Link to="/activity" className="btn btn-ghost btn-sm">
                    Journal
                  </Link>
                </div>
              </div>
              <div className="card-body" style={{ paddingTop: 6 }}>
                {data ? <ActivityFeed items={data.activity} dense /> : <SkeletonBlock />}
              </div>
            </section>
          </div>
          {isLoading && <span className="sr-only">Chargement…</span>}
        </div>
      </div>
    </>
  );
}

function summaryLine(inProgress: number, today: number, overdue: number): string {
  const parts: string[] = [];
  parts.push(inProgress ? `${plural(inProgress, 'projet')} en production` : 'Aucun projet en production');
  if (today) parts.push(`${plural(today, 'échéance')} aujourd'hui`);
  if (overdue) parts.push(`${plural(overdue, 'facture')} en retard`);
  return `${parts.join(' · ')}.`;
}

function SkeletonBlock() {
  return (
    <div className="col gap-3" style={{ padding: '10px 16px 16px' }}>
      <Skeleton h={12} w="70%" />
      <Skeleton h={12} w="55%" />
      <Skeleton h={12} w="62%" />
    </div>
  );
}
