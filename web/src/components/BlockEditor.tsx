// Notion-like block editor: paragraphs, headings, bullets and checkboxes, with markdown shortcuts.
import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import type { NoteBlock } from '../../../shared/schemas.ts';
import { blockId } from '../lib/note-merge.ts';

type FocusReq = { id: string; pos: number | 'end' } | null;

const SHORTCUTS: [RegExp, Partial<NoteBlock>][] = [
  [/^#{1,3}\s/, { type: 'h' }],
  [/^[-*•]\s/, { type: 'bullet' }],
  [/^\[\s?\]\s/, { type: 'todo', done: false }],
  [/^\[x\]\s/i, { type: 'todo', done: true }],
];

export function BlockEditor({
  blocks,
  onChange,
  onFocusBlock,
  autoFocus,
}: {
  blocks: NoteBlock[];
  onChange: (next: NoteBlock[]) => void;
  onFocusBlock?: (id: string) => void;
  autoFocus?: boolean;
}) {
  const refs = useRef(new Map<string, HTMLTextAreaElement>());
  const focusReq = useRef<FocusReq>(null);

  useLayoutEffect(() => {
    // Resize every textarea to its content.
    refs.current.forEach((el) => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    });
    const req = focusReq.current;
    if (req) {
      const el = refs.current.get(req.id);
      if (el) {
        el.focus();
        const p = req.pos === 'end' ? el.value.length : Math.min(req.pos, el.value.length);
        el.setSelectionRange(p, p);
      }
      focusReq.current = null;
    }
  });

  useLayoutEffect(() => {
    if (autoFocus && blocks[0]) focusReq.current = { id: blocks[blocks.length - 1].id, pos: 'end' };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (id: string, patch: Partial<NoteBlock>) => onChange(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  const onText = (b: NoteBlock, text: string) => {
    if (b.type === 'p') {
      for (const [re, patch] of SHORTCUTS) {
        const m = text.match(re);
        if (m) {
          focusReq.current = { id: b.id, pos: 0 };
          update(b.id, { ...patch, text: text.slice(m[0].length) });
          return;
        }
      }
    }
    update(b.id, { text });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>, b: NoteBlock, i: number) => {
    const el = e.currentTarget;
    const pos = el.selectionStart;
    const collapsed = el.selectionStart === el.selectionEnd;

    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if ((b.type === 'todo' || b.type === 'bullet') && b.text === '') {
        update(b.id, { type: 'p', done: undefined });
        return;
      }
      const before = b.text.slice(0, pos);
      const after = b.text.slice(el.selectionEnd);
      const nextType = b.type === 'todo' || b.type === 'bullet' ? b.type : 'p';
      const nb: NoteBlock = { id: blockId(), type: nextType, text: after, ...(nextType === 'todo' ? { done: false } : {}) };
      const next = [...blocks];
      next[i] = { ...b, text: before };
      next.splice(i + 1, 0, nb);
      focusReq.current = { id: nb.id, pos: 0 };
      onChange(next);
      return;
    }
    if (e.key === 'Backspace' && collapsed && pos === 0) {
      if (b.type !== 'p') {
        e.preventDefault();
        update(b.id, { type: 'p', done: undefined });
        return;
      }
      if (i > 0) {
        e.preventDefault();
        const prev = blocks[i - 1];
        const next = blocks.filter((x) => x.id !== b.id);
        next[i - 1] = { ...prev, text: prev.text + b.text };
        focusReq.current = { id: prev.id, pos: prev.text.length };
        onChange(next);
      }
      return;
    }
    if (e.key === 'ArrowUp' && collapsed && i > 0 && !el.value.slice(0, pos).includes('\n')) {
      e.preventDefault();
      focusReq.current = { id: blocks[i - 1].id, pos: 'end' };
      onChange([...blocks]);
      return;
    }
    if (e.key === 'ArrowDown' && collapsed && i < blocks.length - 1 && !el.value.slice(pos).includes('\n')) {
      e.preventDefault();
      focusReq.current = { id: blocks[i + 1].id, pos: 0 };
      onChange([...blocks]);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && b.type === 'todo') {
      e.preventDefault();
      update(b.id, { done: !b.done });
    }
  };

  return (
    <div className="blocks">
      {blocks.map((b, i) => (
        <div key={b.id} className={`nb nb-${b.type} ${b.type === 'todo' && b.done ? 'is-done' : ''}`}>
          {b.type === 'todo' && (
            <input
              type="checkbox"
              className="checkbox nb-check"
              checked={!!b.done}
              onChange={(e) => update(b.id, { done: e.target.checked })}
              aria-label="Tâche terminée"
            />
          )}
          {b.type === 'bullet' && <span className="nb-dot" aria-hidden />}
          <textarea
            ref={(el) => {
              if (el) refs.current.set(b.id, el);
              else refs.current.delete(b.id);
            }}
            className="nb-input"
            rows={1}
            value={b.text}
            placeholder={
              blocks.length === 1 && i === 0 && b.type === 'p'
                ? 'Écrivez… « - » pour une liste, « [] » pour une case à cocher, « # » pour un titre'
                : b.type === 'h'
                  ? 'Titre'
                  : b.type === 'todo'
                    ? 'Tâche'
                    : b.type === 'bullet'
                      ? 'Élément de liste'
                      : ''
            }
            onChange={(e) => onText(b, e.target.value)}
            onKeyDown={(e) => onKeyDown(e, b, i)}
            onFocus={() => onFocusBlock?.(b.id)}
            spellCheck
          />
        </div>
      ))}
      <button
        type="button"
        className="blocks-tail"
        aria-label="Ajouter un bloc"
        onClick={() => {
          const last = blocks[blocks.length - 1];
          if (last && last.text === '' && last.type === 'p') {
            focusReq.current = { id: last.id, pos: 0 };
            onChange([...blocks]);
            return;
          }
          const nb: NoteBlock = { id: blockId(), type: 'p', text: '' };
          focusReq.current = { id: nb.id, pos: 0 };
          onChange([...blocks, nb]);
        }}
      />
    </div>
  );
}
