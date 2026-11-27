import { useQueryClient } from '@tanstack/react-query';
import { Download, File, FileArchive, FileImage, FileSpreadsheet, FileText, FileType2, MoreHorizontal, PenTool, Trash2, UploadCloud, X } from 'lucide-react';
import { useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { toast } from 'sonner';
import { DOCUMENT_KIND_LABEL, DOCUMENT_KINDS, MAX_UPLOAD_BYTES, type DocumentKind } from '../../../shared/constants.ts';
import type { DocumentFile } from '../../../shared/types.ts';
import { fileUrl, http, upload } from '../lib/api.ts';
import { bytes, relative } from '../lib/format.ts';
import { isIOS, isStandalone, saveFile } from '../lib/pwa.ts';
import { useAction } from '../lib/queries.ts';
import { invalidateAll } from '../lib/realtime.ts';
import { ClientPicker, ProjectPicker, UserName } from './common.tsx';
import { Button } from './ui/button.tsx';
import { Meter } from './ui/display.tsx';
import { Field, Select } from './ui/form.tsx';
import { Dialog, Menu, useConfirm } from './ui/overlay.tsx';

export function docVisual(d: Pick<DocumentFile, 'mime' | 'name'>) {
  const ext = d.name.split('.').pop()?.toLowerCase() ?? '';
  if (d.mime.startsWith('image/')) return { icon: FileImage, tone: 'var(--info)', ext };
  if (d.mime === 'application/pdf') return { icon: FileText, tone: 'var(--bad)', ext: 'pdf' };
  if (['ai', 'psd', 'eps', 'indd', 'fig', 'sketch', 'xd', 'svg'].includes(ext)) return { icon: PenTool, tone: 'var(--accent)', ext };
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return { icon: FileSpreadsheet, tone: 'var(--ok)', ext };
  if (['zip', 'rar', '7z'].includes(ext)) return { icon: FileArchive, tone: 'var(--warn)', ext };
  if (['doc', 'docx', 'odt', 'txt', 'md'].includes(ext)) return { icon: FileType2, tone: 'var(--info)', ext };
  return { icon: File, tone: 'var(--fg-3)', ext };
}

/**
 * A home-screen app on iPhone has no browser chrome: new windows lose the session and a
 * navigated-to file has no back button. Files are handed to the share sheet there instead.
 */
const inIosApp = () => isIOS() && isStandalone();
const fileName = (d: Pick<DocumentFile, 'name' | 'original_name'>) => {
  const ext = d.original_name.includes('.') ? d.original_name.slice(d.original_name.lastIndexOf('.')) : '';
  return d.name.toLowerCase().endsWith(ext.toLowerCase()) ? d.name : `${d.name}${ext}`;
};
export function onDownloadClick(e: ReactMouseEvent, d: Pick<DocumentFile, 'id' | 'name' | 'original_name'>) {
  e.stopPropagation();
  if (!inIosApp()) return; // regular <a download> link
  e.preventDefault();
  saveFile(fileUrl(d.id, true), fileName(d), { share: true }).catch((err) => toast.error((err as Error).message));
}
export function openDocument(d: Pick<DocumentFile, 'id' | 'name' | 'original_name'>) {
  if (inIosApp()) {
    saveFile(fileUrl(d.id), fileName(d), { share: true }).catch((err) => toast.error((err as Error).message));
    return;
  }
  window.open(fileUrl(d.id), '_blank', 'noopener');
}

export function DocIcon({ doc, size = 32 }: { doc: Pick<DocumentFile, 'mime' | 'name'>; size?: number }) {
  const { icon: Icon, tone } = docVisual(doc);
  return (
    <span className="doc-icon" style={{ width: size, height: size, color: tone }}>
      <Icon aria-hidden style={{ width: size * 0.5, height: size * 0.5 }} />
    </span>
  );
}

/** Compact document rows used inside client/project/invoice pages. */
export function DocumentRows({ docs, onOpen }: { docs: DocumentFile[]; onOpen?: (d: DocumentFile) => void }) {
  const confirm = useConfirm();
  const remove = useAction((id: string) => http.del(`/documents/${id}`), { success: 'Document supprimé' });
  if (!docs.length) return null;
  return (
    <div className="list">
      {docs.map((d) => (
        <div key={d.id} className="list-item">
          <DocIcon doc={d} />
          <button type="button" className="grow" style={{ minWidth: 0, textAlign: 'left' }} onClick={() => (onOpen ? onOpen(d) : openDocument(d))}>
            <div className="truncate medium" style={{ fontSize: 13.5 }}>
              {d.name}
            </div>
            <div className="truncate subtle small">
              {DOCUMENT_KIND_LABEL[d.kind]} · {bytes(d.size)} · {relative(d.created_at)} par <UserName userId={d.uploaded_by} />
            </div>
          </button>
          <a className="icon-btn" href={fileUrl(d.id, true)} onClick={(e) => onDownloadClick(e, d)} aria-label="Télécharger" title="Télécharger">
            <Download aria-hidden />
          </a>
          <Menu
            align="end"
            trigger={(p) => (
              <button type="button" className="icon-btn" aria-label="Plus d'actions" {...p}>
                <MoreHorizontal aria-hidden />
              </button>
            )}
            items={[
              {
                label: 'Supprimer',
                icon: Trash2,
                danger: true,
                onSelect: async () => {
                  if (await confirm({ title: 'Supprimer ce document ?', message: `« ${d.name} » sera définitivement supprimé du serveur.`, confirmLabel: 'Supprimer', danger: true }))
                    remove.mutate(d.id);
                },
              },
            ]}
          />
        </div>
      ))}
    </div>
  );
}

// Upload dialog
export function UploadDialog({
  open,
  onClose,
  defaults,
  initialFiles,
}: {
  open: boolean;
  onClose: () => void;
  defaults?: { kind?: DocumentKind; client_id?: string | null; project_id?: string | null; invoice_id?: string | null };
  initialFiles?: File[];
}) {
  const qc = useQueryClient();
  const [files, setFiles] = useState<File[]>(initialFiles ?? []);
  const [kind, setKind] = useState<DocumentKind>(defaults?.kind ?? 'other');
  const [clientId, setClientId] = useState<string | null>(defaults?.client_id ?? null);
  const [projectId, setProjectId] = useState<string | null>(defaults?.project_id ?? null);
  const [progress, setProgress] = useState<number | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const add = (list: FileList | File[]) => {
    const arr = [...list];
    const tooBig = arr.filter((f) => f.size > MAX_UPLOAD_BYTES);
    if (tooBig.length) toast.error(`${tooBig.map((f) => f.name).join(', ')} : ${MAX_UPLOAD_BYTES / 1024 / 1024} Mo maximum par fichier`);
    setFiles((prev) => [...prev, ...arr.filter((f) => f.size <= MAX_UPLOAD_BYTES)]);
  };

  const send = async () => {
    if (!files.length) return;
    const form = new FormData();
    files.forEach((f) => form.append('file', f, f.name));
    form.append('kind', kind);
    if (clientId) form.append('client_id', clientId);
    if (projectId) form.append('project_id', projectId);
    if (defaults?.invoice_id) form.append('invoice_id', defaults.invoice_id);
    setProgress(0);
    try {
      await upload('/documents', form, setProgress);
      toast.success(files.length > 1 ? `${files.length} documents ajoutés` : 'Document ajouté');
      invalidateAll(qc);
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
      setProgress(null);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (e.dataTransfer.files.length) add(e.dataTransfer.files);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Ajouter des documents"
      description="PDF, images, fichiers sources, contrats… 50 Mo maximum par fichier."
      dismissable={progress === null}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={progress !== null}>
            Annuler
          </Button>
          <Button variant="primary" icon={UploadCloud} onClick={send} disabled={!files.length} loading={progress !== null}>
            {files.length > 1 ? `Envoyer ${files.length} fichiers` : 'Envoyer'}
          </Button>
        </>
      }
    >
      <div className="dialog-body col gap-4">
        <div
          className={`dropzone ${drag ? 'is-drag' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          onClick={() => input.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
        >
          <UploadCloud aria-hidden />
          <div className="medium">Glissez vos fichiers ici</div>
          <div className="subtle small">ou cliquez pour parcourir</div>
          <input ref={input} type="file" multiple hidden onChange={(e) => e.target.files && add(e.target.files)} />
        </div>
        {files.length > 0 && (
          <div className="card" style={{ padding: '4px 0' }}>
            {files.map((f, i) => (
              <div key={`${f.name}-${i}`} className="list-item" style={{ minHeight: 42, padding: '6px 12px' }}>
                <DocIcon doc={{ mime: f.type || 'application/octet-stream', name: f.name }} size={26} />
                <span className="grow truncate small medium">{f.name}</span>
                <span className="subtle small">{bytes(f.size)}</span>
                {progress === null && (
                  <button type="button" className="icon-btn sm" aria-label={`Retirer ${f.name}`} onClick={() => setFiles((arr) => arr.filter((_, j) => j !== i))}>
                    <X aria-hidden />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {progress !== null && <Meter value={progress} />}
        <div className="form-grid">
          <Field label="Type de document" htmlFor="up-kind">
            <Select id="up-kind" value={kind} onChange={setKind} options={DOCUMENT_KINDS.map((k) => ({ value: k, label: DOCUMENT_KIND_LABEL[k] }))} />
          </Field>
          <Field label="Client" optional htmlFor="up-client">
            <ClientPicker id="up-client" value={clientId} onChange={(id) => { setClientId(id); setProjectId(null); }} clearable placeholder="Aucun client" />
          </Field>
          <Field label="Projet" optional htmlFor="up-project" className="span-2">
            <ProjectPicker id="up-project" value={projectId} onChange={setProjectId} clientId={clientId} />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}
