import { PROJECT_STATUS_LABEL } from '../../shared/constants.ts';
import { todayISO } from '../../shared/invoice.ts';
import { projectPatchSchema, projectSchema } from '../../shared/schemas.ts';
import type { ProjectDetail, ProjectWeb } from '../../shared/types.ts';
import { all, get, insert, run, tx, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, HttpError, notFound, router } from '../lib/http.ts';
import {
  activityFor,
  CLIENT_SELECT,
  DOCUMENT_SELECT,
  EVENT_SELECT,
  INVOICE_SELECT,
  mapClient,
  mapDocument,
  mapEvent,
  mapInvoice,
  mapQuote,
  timeSummary,
  QUOTE_SELECT,
  mapNoteSummary,
  mapProject,
  NOTE_SELECT,
  PROJECT_SELECT,
  VAULT_SELECT,
  vaultMeta,
} from '../lib/queries.ts';
import { newId, nowISO } from '../lib/util.ts';

export const projectRoutes = router();

async function upsertWeb(projectId: string, web: Partial<ProjectWeb>) {
  const now = nowISO();
  if (await get('SELECT 1 FROM project_web WHERE project_id = ?', projectId)) {
    await update('project_web', projectId, { ...web, updated_at: now }, 'project_id');
  } else {
    await insert('project_web', { project_id: projectId, ...web, updated_at: now });
  }
}

const loadProject = async (id: string) => {
  const row = await get(`${PROJECT_SELECT} WHERE p.id = ?`, id);
  return row ? mapProject(row) : null;
};

projectRoutes.get('/', async (c) => {
  const rows = await all(`${PROJECT_SELECT} ORDER BY p.position, p.created_at DESC`);
  return c.json(rows.map(mapProject));
});

projectRoutes.post('/', async (c) => {
  const { web, ...data } = await body(c, projectSchema);
  if (!(await get('SELECT 1 FROM clients WHERE id = ?', data.client_id))) throw new HttpError(422, 'Client introuvable', { client_id: 'Client introuvable' });
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const { min } = (await get<{ min: number | null }>('SELECT MIN(position) AS min FROM projects WHERE status = ?', data.status))!;
  await tx(async () => {
    await insert('projects', {
      id,
      ...data,
      delivered_date: data.status === 'done' && !data.delivered_date ? todayISO() : data.delivered_date,
      position: (min ?? 1) - 1,
      created_by: user.id,
      updated_by: user.id,
      created_at: now,
      updated_at: now,
    });
    if (data.is_web || web) await upsertWeb(id, web ?? {});
  });
  const project = (await loadProject(id))!;
  await record(c, { action: 'created', entity: 'project', id, label: project.name, clientId: project.client_id, projectId: id });
  return c.json(project, 201);
});

projectRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const project = await loadProject(id);
  if (!project) throw notFound('Projet');
  const detail: ProjectDetail = {
    project,
    client: mapClient((await get(`${CLIENT_SELECT} WHERE c.id = ?`, project.client_id))!),
    invoices: (await all(`${INVOICE_SELECT} WHERE i.project_id = ? ORDER BY i.issue_date DESC`, id)).map((r) => mapInvoice(r)),
    quotes: (await all(`${QUOTE_SELECT} WHERE q.project_id = ? ORDER BY q.issue_date DESC`, id)).map((r) => mapQuote(r)),
    time: await timeSummary('t.project_id = ?', [id]),
    documents: (await all(`${DOCUMENT_SELECT} WHERE d.project_id = ? ORDER BY d.created_at DESC`, id)).map(mapDocument),
    notes: (await all(`${NOTE_SELECT} WHERE n.project_id = ? ORDER BY n.pinned DESC, n.updated_at DESC`, id)).map(mapNoteSummary),
    events: (await all(`${EVENT_SELECT} WHERE e.project_id = ? ORDER BY e.date DESC`, id)).map(mapEvent),
    vault: (await all(`${VAULT_SELECT} WHERE v.project_id = ? ORDER BY v.name`, id)).map(vaultMeta),
    activity: await activityFor('project_id = ?', [id], 60),
  };
  return c.json(detail);
});

projectRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const { web, ...data } = await body(c, projectPatchSchema);
  const before = await get<Record<string, unknown>>('SELECT * FROM projects WHERE id = ?', id);
  if (!before) throw notFound('Projet');
  if (data.client_id && !(await get('SELECT 1 FROM clients WHERE id = ?', data.client_id))) {
    throw new HttpError(422, 'Client introuvable', { client_id: 'Client introuvable' });
  }
  const statusChanged = data.status !== undefined && data.status !== before.status;
  const patch: Record<string, unknown> = { ...data, updated_by: c.get('user').id, updated_at: nowISO() };
  if (statusChanged && data.status === 'done' && !before.delivered_date && data.delivered_date === undefined) {
    patch.delivered_date = todayISO();
  }
  await tx(async () => {
    await update('projects', id, patch as Record<string, string | number | null | boolean>);
    if (web) await upsertWeb(id, web);
    else if (data.is_web && !(await get('SELECT 1 FROM project_web WHERE project_id = ?', id))) await upsertWeb(id, {});
  });
  const project = (await loadProject(id))!;
  const onlyPosition = Object.keys(data).every((k) => k === 'position' || k === 'status') && !statusChanged;
  await record(c, {
    action: statusChanged ? 'status' : 'updated',
    entity: 'project',
    id,
    label: project.name,
    meta: statusChanged ? { from: before.status, to: data.status, label: PROJECT_STATUS_LABEL[data.status!] } : null,
    clientId: project.client_id,
    projectId: id,
    coalesce: !statusChanged,
    log: !onlyPosition,
  });
  return c.json(project);
});

projectRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const row = await get<{ name: string; client_id: string }>('SELECT name, client_id FROM projects WHERE id = ?', id);
  if (!row) throw notFound('Projet');
  await run('DELETE FROM projects WHERE id = ?', id);
  await record(c, { action: 'deleted', entity: 'project', id, label: row.name, clientId: row.client_id });
  return c.json({ ok: true });
});
