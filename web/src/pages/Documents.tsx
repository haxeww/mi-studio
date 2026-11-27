import { Download, FolderOpen, LayoutGrid, List, Trash2, UploadCloud } from 'lucide-react';
import { useEffect, useState, type DragEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DOCUMENT_KIND_LABEL, DOCUMENT_KINDS, type DocumentKind } from '../../../shared/constants.ts';
import type { DocumentFile } from '../../../shared/types.ts';
import { ClientPicker, PageHeader, ProjectPicker, UserName } from '../components/common.tsx';
import { DocIcon, docVisual, onDownloadClick, UploadDialog } from '../components/documents.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Segmented, SkeletonRows } from '../components/ui/display.tsx';
import { Field, Input, SearchInput, Select, Textarea } from '../components/ui/form.tsx';
import { Dialog, useConfirm } from '../components/ui/overlay.tsx';
import { fileUrl, http } from '../lib/api.ts';
import { bytes, dateShort, relative } from '../lib/format.ts';
import { useAction, useDocuments } from '../lib/queries.ts';
import { matches } from '../lib/table.ts';

export default function Documents() {
  const { data, isLoading } = useDocuments();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<DocumentKind | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [upload, setUpload] = useState<File[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [openId, setOpenId] = useState<string | null>(params.get('doc'));

  useEffect(() => {
    if (params.get('doc')) setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const list = (data ?? []).filter(
    (d) =>
      (!kind || d.kind === kind) &&
      (!clientId || d.client_id === clientId) &&
      (!projectId || d.project_id === projectId) &&
      matches(q, d.name, d.original_name, d.description, d.client_name, d.project_name, d.invoice_number),
  );
  const counts = Object.fromEntries(DOCUMENT_KINDS.map((k) => [k, (data ?? []).filter((d) => d.kind === k).length]));
  const totalSize = (data ?? []).reduce((s, d) => s + d.size, 0);
  const open = data?.find((d) => d.id === openId) ?? null;

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) setUpload([...e.dataTransfer.files]);
  };

  return (
    <>
      <PageHeader
        title={
          <>
            <FolderOpen aria-hidden /> Documents
            {data && <span className="subtle" style={{ fontWeight: 500 }}>{data.length}</span>}
          </>
        }
        actions={
          <>
            <Segmented
              value={view}
              onChange={setView}
              label="Affichage"
              items={[
                { value: 'grid', icon: LayoutGrid, title: 'Grille' },
                { value: 'list', icon: List, title: 'Liste' },
              ]}
            />
            <Button size="sm" variant="primary" icon={UploadCloud} onClick={() => setUpload([])}>
              Ajouter
            </Button>
          </>
        }
      />
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Nom, client, projet…" size="sm" />
        <div style={{ width: 190 }} className="hide-sm">
          <ClientPicker value={clientId} onChange={(id) => { setClientId(id); setProjectId(null); }} clearable placeholder="Tous les clients" />
        </div>
        <div style={{ width: 190 }} className="hide-md">
          <ProjectPicker value={projectId} onChange={setProjectId} clientId={clientId} placeholder="Tous les projets" />
        </div>
        <span className="spacer" />
        <span className="subtle small hide-md">{bytes(totalSize)} stockés</span>
      </div>
      <div className="toolbar" style={{ paddingTop: 8, paddingBottom: 8 }}>
        <div className="chips">
          <button type="button" className="chip" aria-pressed={!kind} onClick={() => setKind(null)}>
            Tous
          </button>
          {DOCUMENT_KINDS.filter((k) => counts[k] > 0 || k !== 'other').map((k) => (
            <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)}>
              {DOCUMENT_KIND_LABEL[k]} <span className="count">{counts[k]}</span>
            </button>
          ))}
        </div>
      </div>
      <div
        className={`panel-scroll ${dragging ? 'is-dropping' : ''}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
        }}
        onDrop={onDrop}
      >
        {dragging && (
          <div className="drop-overlay">
            <UploadCloud aria-hidden />
            Déposez pour ajouter les fichiers
          </div>
        )}
        {isLoading && <SkeletonRows rows={6} />}
        {data && data.length === 0 && (
          <EmptyState
            icon={FolderOpen}
            title="Aucun document"
            text="Devis, contrats, logos, fichiers sources, documents administratifs. Glissez-déposez vos fichiers ici."
            actions={
              <Button variant="primary" icon={UploadCloud} onClick={() => setUpload([])}>
                Ajouter des documents
              </Button>
            }
          />
        )}
        {data && data.length > 0 && list.length === 0 && <EmptyState compact icon={FolderOpen} title="Aucun document ne correspond" />}
        {list.length > 0 && view === 'grid' && (
          <div className="doc-grid">
            {list.map((d) => (
              <button key={d.id} type="button" className="doc-card" onClick={() => setOpenId(d.id)}>
                <div className="doc-thumb">
                  {d.mime.startsWith('image/') && d.mime !== 'image/svg+xml' ? (
                    <img src={fileUrl(d.id)} alt="" loading="lazy" />
                  ) : (
                    <>
                      <DocIcon doc={d} size={44} />
                      <span className="doc-ext">{docVisual(d).ext}</span>
                    </>
                  )}
                </div>
                <div className="doc-info">
                  <div className="truncate medium small">{d.name}</div>
                  <div className="truncate tiny subtle">
                    {DOCUMENT_KIND_LABEL[d.kind]} · {bytes(d.size)}
                  </div>
                  {(d.client_name || d.project_name) && <div className="truncate tiny subtle">{d.project_name ?? d.client_name}</div>}
                </div>
              </button>
            ))}
          </div>
        )}
        {list.length > 0 && view === 'list' && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Nom</th>
                  <th className="hide-sm">Type</th>
                  <th className="hide-md">Client / projet</th>
                  <th className="hide-sm num">Taille</th>
                  <th className="hide-md">Ajouté</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.id} className="clickable" onClick={() => setOpenId(d.id)}>
                    <td>
                      <div className="cell-flex">
                        <DocIcon doc={d} size={28} />
                        <span className="cell-main truncate" style={{ maxWidth: 360 }}>
                          {d.name}
                        </span>
                      </div>
                    </td>
                    <td className="hide-sm muted">{DOCUMENT_KIND_LABEL[d.kind]}</td>
                    <td className="hide-md muted truncate" style={{ maxWidth: 240 }}>
                      {[d.client_name, d.project_name].filter(Boolean).join(' · ') || <span className="faint">—</span>}
                    </td>
                    <td className="hide-sm num subtle">{bytes(d.size)}</td>
                    <td className="hide-md subtle small">{dateShort(d.created_at)}</td>
                    <td className="right">
                      <a className="icon-btn" href={fileUrl(d.id, true)} onClick={(e) => onDownloadClick(e, d)} aria-label="Télécharger" title="Télécharger">
                        <Download aria-hidden />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {upload && <UploadDialog open onClose={() => setUpload(null)} initialFiles={upload} defaults={{ client_id: clientId, project_id: projectId, kind: kind ?? 'other' }} />}
      {open && <DocumentDialog doc={open} onClose={() => setOpenId(null)} />}
    </>
  );
}

function DocumentDialog({ doc, onClose }: { doc: DocumentFile; onClose: () => void }) {
  const confirm = useConfirm();
  const [v, setV] = useState({ name: doc.name, kind: doc.kind, client_id: doc.client_id, project_id: doc.project_id, description: doc.description ?? '' });
  const save = useAction(() => http.patch(`/documents/${doc.id}`, v), { success: 'Document mis à jour', onSuccess: onClose });
  const remove = useAction(() => http.del(`/documents/${doc.id}`), { success: 'Document supprimé', onSuccess: onClose });
  const isImage = doc.mime.startsWith('image/') && doc.mime !== 'image/svg+xml';
  const isPdf = doc.mime === 'application/pdf';
  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={doc.name}
      description={`${bytes(doc.size)} · ajouté ${relative(doc.created_at)}`}
      footer={
        <>
          <Button
            variant="danger-ghost"
            icon={Trash2}
            className="left"
            onClick={async () => {
              if (await confirm({ title: 'Supprimer ce document ?', message: `« ${doc.name} » sera définitivement supprimé.`, confirmLabel: 'Supprimer', danger: true })) remove.mutate(undefined);
            }}
          >
            Supprimer
          </Button>
          <a className="btn btn-secondary" href={fileUrl(doc.id, true)} onClick={(e) => onDownloadClick(e, doc)}>
            <Download aria-hidden /> <span className="btn-label">Télécharger</span>
          </a>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="dialog-body doc-dialog">
        <div className="doc-preview">
          {isImage && <img src={fileUrl(doc.id)} alt={doc.name} />}
          {isPdf && <iframe src={fileUrl(doc.id)} title={doc.name} />}
          {!isImage && !isPdf && (
            <div className="col" style={{ alignItems: 'center', gap: 10 }}>
              <DocIcon doc={doc} size={64} />
              <span className="subtle small">Aperçu indisponible pour ce format</span>
            </div>
          )}
        </div>
        <div className="col gap-4">
          <Field label="Nom" htmlFor="d-name">
            <Input id="d-name" value={v.name} onChange={(x) => setV({ ...v, name: x })} />
          </Field>
          <Field label="Type" htmlFor="d-kind">
            <Select id="d-kind" value={v.kind} onChange={(x) => setV({ ...v, kind: x })} options={DOCUMENT_KINDS.map((k) => ({ value: k, label: DOCUMENT_KIND_LABEL[k] }))} />
          </Field>
          <Field label="Client" htmlFor="d-client">
            <ClientPicker id="d-client" value={v.client_id} onChange={(x) => setV({ ...v, client_id: x, project_id: null })} clearable placeholder="Aucun client" />
          </Field>
          <Field label="Projet" htmlFor="d-project">
            <ProjectPicker id="d-project" value={v.project_id} clientId={v.client_id} onChange={(x) => setV({ ...v, project_id: x })} />
          </Field>
          <Field label="Description" optional htmlFor="d-desc">
            <Textarea id="d-desc" value={v.description} onChange={(x) => setV({ ...v, description: x })} rows={3} />
          </Field>
          <div className="tiny subtle">
            Fichier d'origine : {doc.original_name} · ajouté par <UserName userId={doc.uploaded_by} />
            {doc.invoice_id && (
              <>
                {' '}
                · lié à la facture{' '}
                <Link className="link" to={`/invoices/${doc.invoice_id}`}>
                  {doc.invoice_number ?? 'brouillon'}
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
