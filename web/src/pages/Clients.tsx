import { Download, Mail, Phone, UserPlus, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CLIENT_STATUS_LABEL, CLIENT_STATUSES, type ClientStatus } from '../../../shared/constants.ts';
import { Amount, ClientMark, ClientStatusPill, PageHeader } from '../components/common.tsx';
import { useCreate } from '../components/create.tsx';
import { ClientCards } from '../components/mobile-lists.tsx';
import { PHONE, useMediaQuery } from '../lib/media.ts';
import { SortTh } from '../components/SortHeader.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, SkeletonRows } from '../components/ui/display.tsx';
import { SearchInput } from '../components/ui/form.tsx';
import { clientContact, clientName, dateShort } from '../lib/format.ts';
import { useClients } from '../lib/queries.ts';
import { downloadCSV, matches, useSort } from '../lib/table.ts';

export default function Clients() {
  const { data, isLoading } = useClients();
  const create = useCreate();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const status = (params.get('status') as ClientStatus | null) ?? null;
  const phone = useMediaQuery(PHONE);

  // Home-screen shortcut "Nouveau client" lands here with ?new=1.
  useEffect(() => {
    if (params.get('new') !== '1') return;
    create.newClient();
    setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = (data ?? []).filter(
    (c) => (!status || c.status === status) && matches(q, c.company, c.first_name, c.last_name, c.email, c.phone, c.city, c.siret, ...c.extra_emails.map((x) => x.value), ...c.extra_phones.map((x) => x.value)),
  );
  const { sorted, sort, toggle } = useSort(
    filtered,
    {
      name: (c) => clientName(c),
      projects: (c) => c.project_count ?? 0,
      revenue: (c) => c.invoiced_total ?? 0,
      created: (c) => c.created_at,
      city: (c) => c.city,
    },
    { key: 'created', dir: 'desc' },
  );
  const counts = Object.fromEntries(CLIENT_STATUSES.map((s) => [s, (data ?? []).filter((c) => c.status === s).length]));

  const exportCsv = () =>
    downloadCSV(
      `clients-mi-design-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Entreprise', 'Prénom', 'Nom', 'E-mail', 'Téléphone', 'Autres e-mails', 'Autres téléphones', 'Adresse', 'Code postal', 'Ville', 'SIRET', 'Statut', 'Premier contact', 'CA HT (€)'],
      sorted.map((c) => [
        c.company,
        c.first_name,
        c.last_name,
        c.email,
        c.phone,
        c.extra_emails.map((x) => (x.label ? `${x.value} (${x.label})` : x.value)).join(', '),
        c.extra_phones.map((x) => (x.label ? `${x.value} (${x.label})` : x.value)).join(', '),
        c.address,
        c.postal_code,
        c.city,
        c.siret,
        CLIENT_STATUS_LABEL[c.status],
        c.first_contact_date,
        ((c.invoiced_total ?? 0) / 100).toFixed(2).replace('.', ','),
      ]),
    );

  return (
    <>
      <PageHeader
        title={
          <>
            <Users aria-hidden /> Clients
            {data && <span className="subtle" style={{ fontWeight: 500 }}>{data.length}</span>}
          </>
        }
        actions={
          <>
            <Button variant="ghost" size="sm" icon={Download} onClick={exportCsv} disabled={!sorted.length} className="hide-sm">
              Exporter
            </Button>
            <Button variant="primary" size="sm" icon={UserPlus} onClick={() => create.newClient()}>
              Nouveau client
            </Button>
          </>
        }
      />
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Nom, e-mail, téléphone, ville…" size="sm" />
        <div className="chips">
          <button type="button" className="chip" aria-pressed={!status} onClick={() => setParams({})}>
            Tous <span className="count">{data?.length ?? 0}</span>
          </button>
          {CLIENT_STATUSES.map((s) => (
            <button key={s} type="button" className="chip" aria-pressed={status === s} onClick={() => setParams(status === s ? {} : { status: s })}>
              {CLIENT_STATUS_LABEL[s]}s <span className="count">{counts[s]}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="panel-scroll">
        {isLoading && <SkeletonRows rows={8} />}
        {data && data.length === 0 && (
          <EmptyState
            icon={Users}
            title="Aucun client pour l'instant"
            text="Chaque client centralise ses projets, factures, sites, documents et accès."
            actions={
              <Button variant="primary" icon={UserPlus} onClick={() => create.newClient()}>
                Ajouter un client
              </Button>
            }
          />
        )}
        {data && data.length > 0 && sorted.length === 0 && <EmptyState icon={Users} title="Aucun résultat" text="Essayez une autre recherche ou retirez le filtre." compact />}
        {sorted.length > 0 && phone && <ClientCards clients={sorted} />}
        {sorted.length > 0 && !phone && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <SortTh k="name" sort={sort} onSort={toggle}>
                    Client
                  </SortTh>
                  <th className="hide-md">Contact</th>
                  <SortTh k="city" sort={sort} onSort={toggle} className="hide-md">
                    Ville
                  </SortTh>
                  <SortTh k="projects" sort={sort} onSort={toggle} className="num hide-sm">
                    Projets
                  </SortTh>
                  <SortTh k="revenue" sort={sort} onSort={toggle} className="num">
                    CA HT
                  </SortTh>
                  <th className="hide-sm">Statut</th>
                  <SortTh k="created" sort={sort} onSort={toggle} className="hide-md">
                    Ajouté
                  </SortTh>
                </tr>
              </thead>
              <tbody>
                {sorted.map((c) => (
                  <tr key={c.id} className="clickable" onClick={() => navigate(`/clients/${c.id}`)}>
                    <td>
                      <div className="cell-flex">
                        <ClientMark client={c} size="sm" />
                        <div style={{ minWidth: 0 }}>
                          <div className="cell-main truncate">{clientName(c)}</div>
                          <div className="cell-sub truncate">{clientContact(c) ?? c.email ?? '—'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="hide-md">
                      <div className="col" style={{ gap: 2 }}>
                        {c.email && (
                          <a href={`mailto:${c.email}`} className="row gap-1 small muted hover-underline" onClick={(e) => e.stopPropagation()}>
                            <Mail size={12} aria-hidden /> <span className="truncate" style={{ maxWidth: 220 }}>{c.email}</span>
                          </a>
                        )}
                        {c.phone && (
                          <a href={`tel:${c.phone.replace(/\s/g, '')}`} className="row gap-1 small subtle hover-underline" onClick={(e) => e.stopPropagation()}>
                            <Phone size={12} aria-hidden /> {c.phone}
                          </a>
                        )}
                        {!c.email && !c.phone && <span className="faint">—</span>}
                      </div>
                    </td>
                    <td className="hide-md muted">{c.city ?? <span className="faint">—</span>}</td>
                    <td className="num hide-sm">
                      {c.project_count ? (
                        <span>
                          {c.project_count}
                          {c.open_project_count ? <span className="subtle small"> · {c.open_project_count} actif{c.open_project_count > 1 ? 's' : ''}</span> : null}
                        </span>
                      ) : (
                        <span className="faint">0</span>
                      )}
                    </td>
                    <td className="num">{c.invoiced_total ? <Amount cents={c.invoiced_total} /> : <span className="faint">—</span>}</td>
                    <td className="hide-sm">
                      <ClientStatusPill status={c.status} />
                    </td>
                    <td className="hide-md subtle small">{dateShort(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
