import type { LucideIcon } from 'lucide-react';
import { Check, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Button } from './button.tsx';

// Dialog
let openDialogs = 0;

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size,
  dismissable = true,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  dismissable?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    openDialogs++;
    document.body.style.overflow = 'hidden';
    const t = requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      const target =
        el.querySelector<HTMLElement>('[data-autofocus]') ??
        el.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]), textarea, select') ??
        el;
      target.focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissable) {
        e.stopPropagation();
        onCloseRef.current();
      }
      if (e.key === 'Tab' && ref.current) {
        const focusables = [...ref.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(
          (n) => !n.hasAttribute('disabled') && n.offsetParent !== null,
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(t);
      document.removeEventListener('keydown', onKey, true);
      openDialogs--;
      if (openDialogs <= 0) document.body.style.overflow = '';
      prevFocus?.focus?.({ preventScroll: true });
    };
  }, [open, dismissable]);

  if (!open) return null;
  return createPortal(
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && dismissable) onClose();
      }}
    >
      <div ref={ref} className={`dialog ${size && size !== 'md' ? size : ''} ${className ?? ''}`} role="dialog" aria-modal="true" tabIndex={-1}>
        {(title || description) && (
          <div className="dialog-head">
            <div className="grow">
              {title && <div className="dialog-title">{title}</div>}
              {description && <div className="dialog-desc">{description}</div>}
            </div>
            {dismissable && (
              <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
                <X aria-hidden />
              </button>
            )}
          </div>
        )}
        {children}
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// Popover (anchored, viewport-aware)
export function Popover({
  anchor,
  open,
  onClose,
  children,
  align = 'start',
  className,
  style,
  matchWidth,
  offset = 6,
}: {
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: 'start' | 'end';
  className?: string;
  style?: CSSProperties;
  matchWidth?: boolean;
  offset?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width?: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const place = useCallback(() => {
    if (!anchor || !ref.current) return;
    const a = anchor.getBoundingClientRect();
    const p = ref.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = matchWidth ? Math.max(a.width, p.width) : p.width;
    let left = align === 'end' ? a.right - width : a.left;
    left = Math.max(8, Math.min(left, vw - width - 8));
    let top = a.bottom + offset;
    if (top + p.height > vh - 8 && a.top - offset - p.height > 8) top = a.top - offset - p.height;
    top = Math.max(8, Math.min(top, vh - p.height - 8));
    setPos({ top, left, width: matchWidth ? a.width : undefined });
  }, [anchor, align, matchWidth, offset]);

  useLayoutEffect(() => {
    if (open) place();
    else setPos(null);
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onCloseRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        anchor?.focus();
      }
    };
    const ro = new ResizeObserver(() => place());
    if (ref.current) ro.observe(ref.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, place, anchor]);

  if (!open) return null;
  return createPortal(
    <div
      ref={ref}
      className={`popover ${className ?? ''}`}
      style={{
        top: pos?.top ?? -9999,
        left: pos?.left ?? -9999,
        minWidth: pos?.width,
        // opacity (not visibility) so children can take focus before the first positioning pass
        opacity: pos ? undefined : 0,
        ...style,
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

// Dropdown menu
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type IconLike = LucideIcon | ComponentType<any>;
export type MenuEntry =
  | { label: string; icon?: IconLike; onSelect: () => void; danger?: boolean; checked?: boolean; hint?: string; disabled?: boolean; keepOpen?: boolean }
  | { section: string }
  | 'sep'
  | null
  | false;

export function Menu({
  trigger,
  items,
  align = 'start',
  width,
}: {
  trigger: (props: { ref: (el: HTMLElement | null) => void; onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode;
  items: MenuEntry[];
  align?: 'start' | 'end';
  width?: number;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const entries = items.filter(Boolean) as Exclude<MenuEntry, null | false>[];
  const actionable = entries
    .map((e, i) => ({ e, i }))
    .filter((x) => typeof x.e === 'object' && 'label' in x.e && !x.e.disabled);

  useEffect(() => {
    if (!open) return;
    setActive(-1);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        setActive((cur) => {
          const idx = actionable.findIndex((x) => x.i === cur);
          const next = ev.key === 'ArrowDown' ? (idx + 1) % actionable.length : (idx - 1 + actionable.length) % actionable.length;
          return actionable[next]?.i ?? -1;
        });
      } else if (ev.key === 'Enter') {
        const entry = entries[active];
        if (entry && typeof entry === 'object' && 'label' in entry) {
          ev.preventDefault();
          if (!entry.keepOpen) setOpen(false);
          entry.onSelect();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active, items]);

  return (
    <>
      {trigger({ ref: setAnchor, onClick: () => setOpen((o) => !o), 'aria-expanded': open, 'aria-haspopup': 'menu' })}
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align={align} style={width ? { width } : undefined}>
        <div role="menu">
          {entries.map((e, i) => {
            if (e === 'sep') return <div key={i} className="menu-sep" />;
            if ('section' in e)
              return (
                <div key={i} className="menu-label">
                  {e.section}
                </div>
              );
            const Icon = e.icon;
            return (
              <button
                key={i}
                type="button"
                role="menuitem"
                className={`menu-item ${e.danger ? 'danger' : ''}`}
                data-active={active === i}
                disabled={e.disabled}
                style={e.disabled ? { opacity: 0.45, cursor: 'default' } : undefined}
                onMouseEnter={() => setActive(i)}
                onClick={() => {
                  if (!e.keepOpen) setOpen(false);
                  e.onSelect();
                }}
              >
                {Icon && <Icon aria-hidden />}
                <span className="truncate">{e.label}</span>
                {e.checked && <Check className="check" aria-hidden />}
                {e.hint && <span className="hint">{e.hint}</span>}
              </button>
            );
          })}
        </div>
      </Popover>
    </>
  );
}

// Confirm dialog (promise-based)
interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}
type ConfirmFn = (o: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<ConfirmFn>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback<ConfirmFn>((o) => new Promise((resolve) => setState({ ...o, resolve })), []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog
        open={!!state}
        onClose={() => close(false)}
        size="sm"
        title={state?.title}
        footer={
          <>
            <Button variant="ghost" onClick={() => close(false)}>
              {state?.cancelLabel ?? 'Annuler'}
            </Button>
            <Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => close(true)} data-autofocus>
              {state?.confirmLabel ?? 'Confirmer'}
            </Button>
          </>
        }
      >
        {state?.message && <div className="dialog-body muted" style={{ paddingTop: 6, fontSize: 13.5 }}>{state.message}</div>}
      </Dialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  return useContext(ConfirmContext);
}
