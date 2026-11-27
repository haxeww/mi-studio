// Block-level three-way merge for collaborative notes.
// base = last version both sides agreed on, local = this tab's edits, remote = the newer server version.
import type { NoteBlock } from '../../../shared/schemas.ts';

export const blockId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);

const same = (a: NoteBlock | undefined, b: NoteBlock | undefined) =>
  !!a && !!b && a.type === b.type && a.text === b.text && !!a.done === !!b.done;

export function mergeBlocks(base: NoteBlock[], local: NoteBlock[], remote: NoteBlock[]): NoteBlock[] {
  const baseMap = new Map(base.map((b) => [b.id, b]));
  const localMap = new Map(local.map((b) => [b.id, b]));
  const remoteIds = new Set(remote.map((b) => b.id));
  const result: NoteBlock[] = [];

  // Walk the remote order; keep local edits where this tab changed a block.
  for (const rb of remote) {
    const bb = baseMap.get(rb.id);
    const lb = localMap.get(rb.id);
    const deletedLocally = !!bb && !lb;
    if (deletedLocally) {
      // Local deletion wins unless the other person edited that block meanwhile.
      if (same(rb, bb)) continue;
      result.push(rb);
      continue;
    }
    if (lb && bb && !same(lb, bb)) result.push(lb);
    else result.push(rb);
  }

  // Re-insert blocks created locally, right after their local predecessor.
  local.forEach((lb, i) => {
    if (baseMap.has(lb.id) || remoteIds.has(lb.id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const idx = result.findIndex((b) => b.id === local[j].id);
      if (idx >= 0) {
        at = idx + 1;
        break;
      }
    }
    result.splice(at, 0, lb);
  });

  return result.length ? result : [{ id: blockId(), type: 'p', text: '' }];
}

export function mergeText(base: string, local: string, remote: string): string {
  return local !== base ? local : remote;
}

export function sameBlocks(a: NoteBlock[], b: NoteBlock[]) {
  return a.length === b.length && a.every((x, i) => same(x, b[i]) && x.id === b[i].id);
}
