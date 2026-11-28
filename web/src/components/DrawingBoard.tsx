// Whiteboard editor: Excalidraw, synced element by element with the API and the other tabs.
// Local edits are sent in small batches (only elements whose version moved); remote edits are
// merged with Excalidraw's own reconciliation, so concurrent drawing never loses strokes.
import { CaptureUpdateAction, Excalidraw, MainMenu, reconcileElements } from '@excalidraw/excalidraw';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { RemoteExcalidrawElement } from '@excalidraw/excalidraw/data/reconcile';
import type { AppState, BinaryFileData, BinaryFiles, Collaborator, ExcalidrawImperativeAPI, SocketId } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import type { Drawing, DrawingElement, RealtimeChange } from '../../../shared/types.ts';
import { api as request, CLIENT_ID, http } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { useUserMap } from '../lib/queries.ts';
import { onRealtime, sendPointer, usePresence } from '../lib/realtime.ts';
import { resolvedTheme, useTheme } from '../lib/theme.ts';

// Fonts are served from our own origin (dist/fonts, copied at build time).
// Font subsets are fetched on demand. Excalidraw also lists its CDN as a fallback source: those
// URLs are refused by the CSP before any request leaves the browser (console noise only).
(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = '/';

const SAVE_DELAY = 350;
const POINTER_INTERVAL = 60;

type Remote = { drawingId: string; elements?: DrawingElement[]; files?: string[]; meta?: { name: string; background: string } };
export type SaveState = { status: 'saved' | 'pending' | 'saving' | 'error'; savedAt: number | null };

type PointerMsg = { drawingId: string; x: number; y: number; button: 'up' | 'down'; user_id: string; origin: string };

// Memoized: the page re-renders on every save status change; the editor does not need to.
export const DrawingBoard = memo(function DrawingBoard({
  drawing,
  onReload,
  onSaveState,
}: {
  drawing: Drawing;
  onReload: () => Promise<Drawing | undefined>;
  onSaveState?: (state: SaveState) => void;
}) {
  useTheme();
  const theme = resolvedTheme();
  const { user } = useAuth();
  const users = useUserMap();
  const presence = usePresence();
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  /** Highest version of each element the server has (or is being sent). */
  const synced = useRef(new Map<string, number>(drawing.elements.map((e) => [e.id, e.version])));
  const uploaded = useRef(new Set(Object.keys(drawing.files)));
  const background = useRef(drawing.background);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const failed = useRef(false);
  const savedAt = useRef<number | null>(null);
  const reportRef = useRef(onSaveState);
  reportRef.current = onSaveState;
  const lastStatus = useRef<SaveState['status'] | null>(null);
  // Only on transitions: Excalidraw calls onChange on every render, and each report re-renders
  // the page around it.
  const report = useCallback((status: SaveState['status'], justSaved = false) => {
    if (justSaved) savedAt.current = Date.now();
    if (status === lastStatus.current && !justSaved) return;
    lastStatus.current = status;
    reportRef.current?.({ status, savedAt: savedAt.current });
  }, []);
  // Freshly loaded from the server: nothing pending.
  useEffect(() => report('saved'), [report]);

  const initialData = useMemo(
    () => ({
      elements: drawing.elements as unknown as OrderedExcalidrawElement[],
      files: drawing.files as unknown as BinaryFiles,
      appState: { viewBackgroundColor: drawing.background },
      scrollToContent: true,
    }),
    // Loaded once per drawing; later changes arrive through sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drawing.id],
  );

  /** Sends what changed. `leaving`: the page is going away, so the request must outlive it. */
  const flush = useCallback(async (leaving = false): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const ex = api.current;
    if (!ex) return;
    if (inFlight.current) {
      // One request at a time; whatever changed meanwhile goes in the next one.
      await inFlight.current;
      return flush(leaving);
    }
    const elements = ex.getSceneElementsIncludingDeleted().filter((e) => (synced.current.get(e.id) ?? 0) < e.version);
    const all = ex.getFiles();
    const files = elements
      .flatMap((e) => ('fileId' in e && e.fileId && !e.isDeleted ? [e.fileId as string] : []))
      .filter((id, i, arr) => arr.indexOf(id) === i && !uploaded.current.has(id) && all[id]?.dataURL)
      .map((id) => all[id]);
    if (!elements.length && !files.length) {
      if (!failed.current) report('saved');
      return;
    }
    const previous = new Map(elements.map((e) => [e.id, synced.current.get(e.id) ?? 0]));
    for (const e of elements) synced.current.set(e.id, e.version);
    for (const f of files) uploaded.current.add(f.id);
    report('saving');
    inFlight.current = (async () => {
      try {
        const body = { elements, files };
        // keepalive requests are capped at 64 KB by browsers.
        const keepalive = leaving && JSON.stringify(body).length < 60_000;
        await request(`/drawings/${drawing.id}/elements`, { method: 'POST', body, keepalive });
        if (failed.current) toast.success('Dessin enregistré');
        failed.current = false;
        report(timer.current ? 'pending' : 'saved', true);
      } catch (err) {
        // Put them back in the queue; the next change (or the retry) sends them again.
        for (const [id, v] of previous) if (synced.current.get(id) === elements.find((e) => e.id === id)?.version) synced.current.set(id, v);
        for (const f of files) uploaded.current.delete(f.id);
        if (!failed.current) toast.error(`Enregistrement du dessin impossible : ${(err as Error).message}`);
        failed.current = true;
        report('error');
        timer.current = setTimeout(() => void flush(), 5000);
      }
    })();
    await inFlight.current;
    inFlight.current = null;
  }, [drawing.id, report]);

  const schedule = useCallback(() => {
    if (!failed.current) report('pending');
    if (timer.current) return;
    timer.current = setTimeout(() => void flush(), SAVE_DELAY);
  }, [flush, report]);

  // Save what is pending when leaving the drawing or hiding the app; warn before closing the tab
  // while something is still on its way.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush(true);
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (timer.current || inFlight.current || failed.current) {
        void flush(true);
        e.preventDefault();
      }
    };
    const onLeave = () => void flush(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('beforeunload', onUnload);
      void flush(true);
    };
  }, [flush]);

  const onChange = useCallback(
    (elements: readonly OrderedExcalidrawElement[], appState: AppState) => {
      if (elements.some((e) => (synced.current.get(e.id) ?? 0) < e.version)) schedule();
      if (appState.viewBackgroundColor !== background.current) {
        background.current = appState.viewBackgroundColor;
        http.patch(`/drawings/${drawing.id}`, { background: background.current }).catch(() => {});
      }
    },
    [drawing.id, schedule],
  );

  const merge = useCallback((remote: DrawingElement[]) => {
    const ex = api.current;
    if (!ex) return;
    const merged = reconcileElements(ex.getSceneElementsIncludingDeleted(), remote as unknown as RemoteExcalidrawElement[], ex.getAppState());
    for (const e of remote) synced.current.set(e.id, Math.max(synced.current.get(e.id) ?? 0, e.version));
    ex.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
  }, []);

  const resync = useCallback(async () => {
    const fresh = await onReload();
    const ex = api.current;
    if (!fresh || !ex) return;
    const missing = Object.values(fresh.files).filter((f) => !ex.getFiles()[f.id]);
    if (missing.length) ex.addFiles(missing as unknown as BinaryFileData[]);
    for (const f of Object.keys(fresh.files)) uploaded.current.add(f);
    merge(fresh.elements);
    if (fresh.background !== background.current) {
      background.current = fresh.background;
      ex.updateScene({ appState: { viewBackgroundColor: fresh.background }, captureUpdate: CaptureUpdateAction.NEVER });
    }
  }, [onReload, merge]);

  // Other people's edits.
  useEffect(
    () =>
      onRealtime<RealtimeChange>('change', (ch) => {
        if (ch.entity !== 'drawing' || ch.id !== drawing.id || ch.origin === CLIENT_ID || ch.action === 'deleted') return;
        const d = ch.data as Remote | undefined;
        if (d?.meta) {
          if (d.meta.background !== background.current) {
            background.current = d.meta.background;
            api.current?.updateScene({ appState: { viewBackgroundColor: d.meta.background }, captureUpdate: CaptureUpdateAction.NEVER });
          }
          return;
        }
        // Too large to relay, or a new image: fetch the scene.
        if (!d?.elements || d.files?.some((id) => !api.current?.getFiles()[id])) return void resync();
        merge(d.elements);
      }),
    [drawing.id, merge, resync],
  );
  useEffect(() => onRealtime('reconnect', () => void resync()), [resync]);

  // Live pointers of the others on this drawing.
  const pointers = useRef(new Map<string, { x: number; y: number; button: 'up' | 'down'; at: number }>());
  const here = useMemo(
    () => new Set(presence.filter((p) => p.path === `/drawings/${drawing.id}` && p.user_id !== user.id).map((p) => p.user_id)),
    [presence, drawing.id, user.id],
  );
  const paintCollaborators = useCallback(() => {
    const collaborators = new Map<SocketId, Collaborator>();
    for (const [uid, p] of pointers.current) {
      if (!here.has(uid) || Date.now() - p.at > 30_000) continue;
      const u = users.get(uid);
      const color = u?.color ?? '#6a4cff';
      collaborators.set(uid as SocketId, {
        id: uid,
        username: u?.name.split(' ')[0] ?? '',
        pointer: { x: p.x, y: p.y, tool: 'pointer' },
        button: p.button,
        color: { background: color, stroke: color },
      });
    }
    api.current?.updateScene({ collaborators });
  }, [here, users]);
  useEffect(
    () =>
      onRealtime<PointerMsg>('pointer', (m) => {
        if (m.drawingId !== drawing.id || m.origin === CLIENT_ID || m.user_id === user.id) return;
        pointers.current.set(m.user_id, { x: m.x, y: m.y, button: m.button, at: Date.now() });
        paintCollaborators();
      }),
    [drawing.id, user.id, paintCollaborators],
  );
  useEffect(paintCollaborators, [paintCollaborators]);

  const lastPointer = useRef(0);
  const onPointerUpdate = useCallback(
    ({ pointer, button }: { pointer: { x: number; y: number }; button: 'up' | 'down' }) => {
      const now = Date.now();
      if (now - lastPointer.current < POINTER_INTERVAL) return;
      lastPointer.current = now;
      sendPointer({ drawingId: drawing.id, x: Math.round(pointer.x), y: Math.round(pointer.y), button });
    },
    [drawing.id],
  );

  return (
    <div className="drawing-board">
      <Excalidraw
        excalidrawAPI={(ex) => (api.current = ex)}
        initialData={initialData}
        onChange={onChange}
        onPointerUpdate={onPointerUpdate}
        isCollaborating={here.size > 0}
        theme={theme}
        langCode="fr-FR"
        validateEmbeddable={false}
        UIOptions={{ canvasActions: { toggleTheme: false, loadScene: false } }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
          <MainMenu.DefaultItems.Help />
        </MainMenu>
      </Excalidraw>
    </div>
  );
});
