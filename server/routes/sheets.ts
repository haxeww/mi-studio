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

async function loadSheet(id: string): Promise<Sheet | null> {
  const row = await get(
    'SELECT s.*, (SELECT COUNT(*) FROM sheet_cells sc WHERE sc.sheet_id = s.id) AS cell_count FROM sheets s WHERE s.id = ?',
    id,
  );
  if (!row) return null;
  const cells = (await all<{ r: number; c: number; v: string; f: string | null }>('SELECT r, c, v, f FROM sheet_cells WHERE sheet_id = ?', id)).map(
    (x): SheetCell => ({ r: x.r, c: x.c, v: x.v, f: parseJSON<CellFormat | null>(x.f, null) }),
  );
  return {
    ...mapSummary(row),
    col_widths: parseJSON<Record<string, number>>(row.col_widths, {}),
    header_row: bool(row.header_row),
    cells,
  };
}

sheetRoutes.get('/', async (c) => {
  const rows = await all('SELECT s.*, (SELECT COUNT(*) FROM sheet_cells sc WHERE sc.sheet_id = s.id) AS cell_count FROM sheets s ORDER BY s.position, s.created_at');
  return c.json(rows.map(mapSummary));
});

sheetRoutes.post('/', async (c) => {
  const data = await body(c, sheetSchema);
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const { max } = (await get<{ max: number | null }>('SELECT MAX(position) AS max FROM sheets'))!;
  await insert('sheets', { id, name: data.name, position: (max ?? -1) + 1, created_by: user.id, updated_by: user.id, created_at: now, updated_at: now });
  await record(c, { action: 'created', entity: 'sheet', id, label: data.name });
  return c.json(await loadSheet(id), 201);
});

sheetRoutes.get('/:id', async (c) => {
  const sheet = await loadSheet(c.req.param('id'));
  if (!sheet) throw notFound('Feuille');
  return c.json(sheet);
});

sheetRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, sheetPatchSchema);
  const before = await get<{ name: string }>('SELECT name FROM sheets WHERE id = ?', id);
  if (!before) throw notFound('Feuille');
  await update('sheets', id, {
    name: data.name,
    row_count: data.row_count,
    col_count: data.col_count,
    col_widths: data.col_widths ? JSON.stringify(data.col_widths) : undefined,
    header_row: data.header_row,
    position: data.position,
    updated_at: nowISO(),
    updated_by: c.get('user').id,
  });
  const sheet = (await loadSheet(id))!;
  const renamed = data.name !== undefined && data.name !== before.name;
  await record(c, {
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
  const sheet = await get<{ name: string; row_count: number; col_count: number }>('SELECT name, row_count, col_count FROM sheets WHERE id = ?', id);
  if (!sheet) throw notFound('Feuille');
  const userId = c.get('user').id;
  const now = nowISO();
  const applied: SheetCell[] = [];
  await tx(async () => {
    let maxR = sheet.row_count - 1;
    let maxC = sheet.col_count - 1;
    // A paste can touch hundreds of cells: read, then write, in one statement each.
    const key = (r: number, col: number) => `${r}:${col}`;
    const current = new Map(
      (
        await all<{ r: number; c: number; v: string; f: string | null }>(
          `SELECT s.r, s.c, s.v, s.f FROM sheet_cells s
           JOIN jsonb_to_recordset(?::text::jsonb) AS k(r int, c int) ON s.r = k.r AND s.c = k.c
           WHERE s.sheet_id = ?`,
          JSON.stringify(cells.map(({ r, c: col }) => ({ r, c: col }))),
          id,
        )
      ).map((x) => [key(x.r, x.c), { v: x.v, f: parseJSON<CellFormat | null>(x.f, null) }]),
    );
    const final = new Map<string, SheetCell>();
    for (const cell of cells) {
      const existing = current.get(key(cell.r, cell.c));
      const v = cell.v !== undefined ? cell.v : existing?.v ?? '';
      const f = cell.f !== undefined ? (cell.f && Object.keys(cell.f).length ? cell.f : null) : existing?.f ?? null;
      current.set(key(cell.r, cell.c), { v, f });
      final.set(key(cell.r, cell.c), { r: cell.r, c: cell.c, v, f });
      applied.push({ r: cell.r, c: cell.c, v, f });
      maxR = Math.max(maxR, cell.r);
      maxC = Math.max(maxC, cell.c);
    }
    const cleared = [...final.values()].filter((x) => x.v === '' && !x.f).map(({ r, c: col }) => ({ r, c: col }));
    const written = [...final.values()].filter((x) => x.v !== '' || x.f).map((x) => ({ ...x, f: x.f ? JSON.stringify(x.f) : null }));
    if (cleared.length) {
      await run(
        `DELETE FROM sheet_cells s USING jsonb_to_recordset(?::text::jsonb) AS k(r int, c int)
         WHERE s.sheet_id = ? AND s.r = k.r AND s.c = k.c`,
        JSON.stringify(cleared),
        id,
      );
    }
    if (written.length) {
      await run(
        `INSERT INTO sheet_cells (sheet_id, r, c, v, f, updated_by, updated_at)
         SELECT ?::text, x.r, x.c, x.v, x.f, ?::text, ?::text FROM jsonb_to_recordset(?::text::jsonb) AS x(r int, c int, v text, f text)
         ON CONFLICT (sheet_id, r, c) DO UPDATE SET v = excluded.v, f = excluded.f, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        id,
        userId,
        now,
        JSON.stringify(written),
      );
    }
    await run(
      'UPDATE sheets SET row_count = ?, col_count = ?, updated_at = ?, updated_by = ? WHERE id = ?',
      Math.min(5000, maxR + 1),
      Math.min(200, maxC + 1),
      now,
      userId,
      id,
    );
  });
  await record(c, { action: 'updated', entity: 'sheet', id, label: sheet.name, coalesce: true, data: { sheetId: id, cells: applied } });
  return c.json({ ok: true, cells: applied });
});

sheetRoutes.post('/:id/structure', async (c) => {
  const id = c.req.param('id');
  const { op, index, count } = await body(c, sheetStructureSchema);
  const sheet = await get<{ name: string; row_count: number; col_count: number; col_widths: string }>(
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

  await tx(async () => {
    if (!insertOp) await run(`DELETE FROM sheet_cells WHERE sheet_id = ? AND ${field} >= ? AND ${field} < ?`, id, index, index + count);
    const from = insertOp ? index : index + count;
    // Two-phase shift through negative indices avoids transient primary-key collisions.
    await run(`UPDATE sheet_cells SET ${field} = -(${field} + ?) - 1 WHERE sheet_id = ? AND ${field} >= ?`, delta, id, from);
    await run(`UPDATE sheet_cells SET ${field} = -${field} - 1 WHERE sheet_id = ? AND ${field} < 0`, id);
    const formulas = await all<{ r: number; c: number; v: string }>("SELECT r, c, v FROM sheet_cells WHERE sheet_id = ? AND v LIKE '=%'", id);
    const shifted = formulas.map((x) => ({ ...x, v: shiftFormula(x.v, axis, index, delta), before: x.v })).filter((x) => x.v !== x.before);
    if (shifted.length) {
      await run(
        `UPDATE sheet_cells s SET v = x.v FROM jsonb_to_recordset(?::text::jsonb) AS x(r int, c int, v text)
         WHERE s.sheet_id = ? AND s.r = x.r AND s.c = x.c`,
        JSON.stringify(shifted.map(({ r, c: col, v }) => ({ r, c: col, v }))),
        id,
      );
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
    await run(
      `UPDATE sheets SET ${axis === 'row' ? 'row_count' : 'col_count'} = ?, col_widths = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
      size + delta,
      JSON.stringify(widths),
      nowISO(),
      c.get('user').id,
      id,
    );
  });
  await record(c, { action: 'updated', entity: 'sheet', id, label: sheet.name, coalesce: true, data: { sheetId: id, structure: op } });
  return c.json(await loadSheet(id));
});

sheetRoutes.post('/:id/duplicate', async (c) => {
  const src = await loadSheet(c.req.param('id'));
  if (!src) throw notFound('Feuille');
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const name = `${src.name} (copie)`.slice(0, 80);
  await tx(async () => {
    const { max } = (await get<{ max: number | null }>('SELECT MAX(position) AS max FROM sheets'))!;
    await insert('sheets', {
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
    await run(
      `INSERT INTO sheet_cells (sheet_id, r, c, v, f, updated_by, updated_at)
       SELECT ?::text, r, c, v, f, ?::text, ?::text FROM sheet_cells WHERE sheet_id = ?`,
      id,
      user.id,
      now,
      src.id,
    );
  });
  await record(c, { action: 'created', entity: 'sheet', id, label: name, meta: { from: src.name } });
  return c.json(await loadSheet(id), 201);
});

sheetRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const row = await get<{ name: string }>('SELECT name FROM sheets WHERE id = ?', id);
  if (!row) throw notFound('Feuille');
  await run('DELETE FROM sheets WHERE id = ?', id);
  await record(c, { action: 'deleted', entity: 'sheet', id, label: row.name });
  return c.json({ ok: true });
});
