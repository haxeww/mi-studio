import { shiftFormula } from '../../shared/formula-refs.ts';
import { cellsSchema, sheetPatchSchema, sheetSchema, sheetStructureSchema, type CellFormat } from '../../shared/schemas.ts';
import type { Sheet, SheetCell, SheetSummary } from '../../shared/types.ts';
import { all, get, insert, run, tx, update, type Row } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, HttpError, notFound, router } from '../lib/http.ts';
import { bool, newId, nowISO, parseJSON } from '../lib/util.ts';

export const sheetRoutes = router();

function mapSummary(r: Row): SheetSummary {
  return {
    id: r.id as string,
    name: r.name as string,
    position: Number(r.position),
    row_count: Number(r.row_count),
    col_count: Number(r.col_count),
    cell_count: Number(r.cell_count ?? 0),
    updated_by: (r.updated_by as string) ?? null,
    updated_at: r.updated_at as string,
    created_at: r.created_at as string,
  };
}

function loadSheet(id: string): Sheet | null {
  const row = get(
    'SELECT s.*, (SELECT COUNT(*) FROM sheet_cells sc WHERE sc.sheet_id = s.id) AS cell_count FROM sheets s WHERE s.id = ?',
    id,
  );
  if (!row) return null;
  const cells = all<{ r: number; c: number; v: string; f: string | null }>('SELECT r, c, v, f FROM sheet_cells WHERE sheet_id = ?', id).map(
    (x): SheetCell => ({ r: x.r, c: x.c, v: x.v, f: parseJSON<CellFormat | null>(x.f, null) }),
  );
  return {
    ...mapSummary(row),
    col_widths: parseJSON<Record<string, number>>(row.col_widths, {}),
    header_row: bool(row.header_row),
    cells,
  };
}

sheetRoutes.get('/', (c) => {
  const rows = all('SELECT s.*, (SELECT COUNT(*) FROM sheet_cells sc WHERE sc.sheet_id = s.id) AS cell_count FROM sheets s ORDER BY s.position, s.created_at');
  return c.json(rows.map(mapSummary));
});

sheetRoutes.post('/', async (c) => {
  const data = await body(c, sheetSchema);
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const { max } = get<{ max: number | null }>('SELECT MAX(position) AS max FROM sheets')!;
  insert('sheets', { id, name: data.name, position: (max ?? -1) + 1, created_by: user.id, updated_by: user.id, created_at: now, updated_at: now });
  record(c, { action: 'created', entity: 'sheet', id, label: data.name });
  return c.json(loadSheet(id), 201);
});

sheetRoutes.get('/:id', (c) => {
  const sheet = loadSheet(c.req.param('id'));
  if (!sheet) throw notFound('Feuille');
  return c.json(sheet);
});

sheetRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, sheetPatchSchema);
  const before = get<{ name: string }>('SELECT name FROM sheets WHERE id = ?', id);
  if (!before) throw notFound('Feuille');
  update('sheets', id, {
    name: data.name,
    row_count: data.row_count,
    col_count: data.col_count,
    col_widths: data.col_widths ? JSON.stringify(data.col_widths) : undefined,
    header_row: data.header_row,
    position: data.position,
    updated_at: nowISO(),
    updated_by: c.get('user').id,
  });
  const sheet = loadSheet(id)!;
  const renamed = data.name !== undefined && data.name !== before.name;
  record(c, {
    action: renamed ? 'renamed' : 'updated',
    entity: 'sheet',
    id,
    label: sheet.name,
    meta: renamed ? { from: before.name } : null,
    log: renamed,
    data: { sheetId: id, meta: true },
  });
  return c.json(sheet);
});

sheetRoutes.post('/:id/cells', async (c) => {
  const id = c.req.param('id');
  const { cells } = await body(c, cellsSchema);
  const sheet = get<{ name: string; row_count: number; col_count: number }>('SELECT name, row_count, col_count FROM sheets WHERE id = ?', id);
  if (!sheet) throw notFound('Feuille');
  const userId = c.get('user').id;
  const now = nowISO();
  const applied: SheetCell[] = [];
  tx(() => {
    let maxR = sheet.row_count - 1;
    let maxC = sheet.col_count - 1;
    for (const cell of cells) {
      const existing = get<{ v: string; f: string | null }>('SELECT v, f FROM sheet_cells WHERE sheet_id = ? AND r = ? AND c = ?', id, cell.r, cell.c);
      const v = cell.v !== undefined ? cell.v : existing?.v ?? '';
      const f = cell.f !== undefined ? (cell.f && Object.keys(cell.f).length ? cell.f : null) : parseJSON<CellFormat | null>(existing?.f, null);
      if (v === '' && !f) {
        run('DELETE FROM sheet_cells WHERE sheet_id = ? AND r = ? AND c = ?', id, cell.r, cell.c);
      } else {
        run(
          `INSERT INTO sheet_cells (sheet_id, r, c, v, f, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(sheet_id, r, c) DO UPDATE SET v = excluded.v, f = excluded.f, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
          id,
          cell.r,
          cell.c,
          v,
          f ? JSON.stringify(f) : null,
          userId,
          now,
        );
      }
      applied.push({ r: cell.r, c: cell.c, v, f });
      maxR = Math.max(maxR, cell.r);
      maxC = Math.max(maxC, cell.c);
    }
    run(
      'UPDATE sheets SET row_count = ?, col_count = ?, updated_at = ?, updated_by = ? WHERE id = ?',
      Math.min(5000, maxR + 1),
      Math.min(200, maxC + 1),
      now,
      userId,
      id,
    );
  });
  record(c, { action: 'updated', entity: 'sheet', id, label: sheet.name, coalesce: true, data: { sheetId: id, cells: applied } });
  return c.json({ ok: true, cells: applied });
});

sheetRoutes.post('/:id/structure', async (c) => {
  const id = c.req.param('id');
  const { op, index, count } = await body(c, sheetStructureSchema);
  const sheet = get<{ name: string; row_count: number; col_count: number; col_widths: string }>(
    'SELECT name, row_count, col_count, col_widths FROM sheets WHERE id = ?',
    id,
  );
  if (!sheet) throw notFound('Feuille');
  const axis = op.endsWith('row') ? 'row' : 'col';
  const field = axis === 'row' ? 'r' : 'c';
  const insertOp = op.startsWith('insert');
  const delta = insertOp ? count : -count;
  const size = axis === 'row' ? sheet.row_count : sheet.col_count;
  if (!insertOp && size - count < 1) throw new HttpError(400, 'La feuille doit garder au moins une ligne et une colonne');
  const limit = axis === 'row' ? 5000 : 200;
  if (insertOp && size + count > limit) throw new HttpError(400, `Limite de ${limit} ${axis === 'row' ? 'lignes' : 'colonnes'} atteinte`);

  tx(() => {
    if (!insertOp) run(`DELETE FROM sheet_cells WHERE sheet_id = ? AND ${field} >= ? AND ${field} < ?`, id, index, index + count);
    const from = insertOp ? index : index + count;
    // Two-phase shift through negative indices avoids transient primary-key collisions.
    run(`UPDATE sheet_cells SET ${field} = -(${field} + ?) - 1 WHERE sheet_id = ? AND ${field} >= ?`, delta, id, from);
    run(`UPDATE sheet_cells SET ${field} = -${field} - 1 WHERE sheet_id = ? AND ${field} < 0`, id);
    for (const cell of all<{ r: number; c: number; v: string }>("SELECT r, c, v FROM sheet_cells WHERE sheet_id = ? AND v LIKE '=%'", id)) {
      const next = shiftFormula(cell.v, axis, index, delta);
      if (next !== cell.v) run('UPDATE sheet_cells SET v = ? WHERE sheet_id = ? AND r = ? AND c = ?', next, id, cell.r, cell.c);
    }
    let widths = parseJSON<Record<string, number>>(sheet.col_widths, {});
    if (axis === 'col') {
      const shifted: Record<string, number> = {};
      for (const [k, w] of Object.entries(widths)) {
        const ci = Number(k);
        if (ci < index) shifted[ci] = w;
        else if (insertOp) shifted[ci + count] = w;
        else if (ci >= index + count) shifted[ci - count] = w;
      }
      widths = shifted;
    }
    run(
      `UPDATE sheets SET ${axis === 'row' ? 'row_count' : 'col_count'} = ?, col_widths = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
      size + delta,
      JSON.stringify(widths),
      nowISO(),
      c.get('user').id,
      id,
    );
  });
  record(c, { action: 'updated', entity: 'sheet', id, label: sheet.name, coalesce: true, data: { sheetId: id, structure: op } });
  return c.json(loadSheet(id));
});

sheetRoutes.post('/:id/duplicate', (c) => {
  const src = loadSheet(c.req.param('id'));
  if (!src) throw notFound('Feuille');
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const name = `${src.name} (copie)`.slice(0, 80);
  tx(() => {
    const { max } = get<{ max: number | null }>('SELECT MAX(position) AS max FROM sheets')!;
    insert('sheets', {
      id,
      name,
      position: (max ?? -1) + 1,
      row_count: src.row_count,
      col_count: src.col_count,
      col_widths: JSON.stringify(src.col_widths),
      header_row: src.header_row,
      created_by: user.id,
      updated_by: user.id,
      created_at: now,
      updated_at: now,
    });
    for (const cell of src.cells) {
      insert('sheet_cells', { sheet_id: id, r: cell.r, c: cell.c, v: cell.v, f: cell.f ? JSON.stringify(cell.f) : null, updated_by: user.id, updated_at: now });
    }
  });
  record(c, { action: 'created', entity: 'sheet', id, label: name, meta: { from: src.name } });
  return c.json(loadSheet(id), 201);
});

sheetRoutes.delete('/:id', (c) => {
  const id = c.req.param('id');
  const row = get<{ name: string }>('SELECT name FROM sheets WHERE id = ?', id);
  if (!row) throw notFound('Feuille');
  run('DELETE FROM sheets WHERE id = ?', id);
  record(c, { action: 'deleted', entity: 'sheet', id, label: row.name });
  return c.json({ ok: true });
});
