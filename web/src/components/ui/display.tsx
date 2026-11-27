import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, Info } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { initials, markStyle } from '../../lib/format.ts';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'accent' | 'neutral' | 'outline';

export function Pill({ tone = 'neutral', icon: Icon, dot, children, title }: { tone?: Tone; icon?: LucideIcon; dot?: boolean; children: ReactNode; title?: string }) {
  return (
    <span className={`pill ${tone === 'neutral' ? '' : tone}`} title={title}>
      {Icon ? <Icon aria-hidden /> : dot ? <span className="dot" aria-hidden /> : null}
      {children}
    </span>
  );
}

export function Tag({ color, children, href, onClick }: { color?: string | null; children: ReactNode; href?: string; onClick?: () => void }) {
  const content = (
    <>
      {color && <span className="swatch" style={{ background: color }} aria-hidden />}
      <span className="truncate">{children}</span>
    </>
  );
  if (href) {
    return (
      <a className="tag" href={href} onClick={onClick}>
        {content}
      </a>
    );
  }
  return <span className="tag">{content}</span>;
}

export function Avatar({
  name,
  color,
  size,
  online,
  title,
}: {
  name: string | null | undefined;
  color?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  title?: string;
}) {
  return (
    <span className={`avatar ${size && size !== 'md' ? size : ''}`} style={{ background: color ?? 'var(--fg-3)' }} title={title ?? name ?? undefined} aria-label={name ?? undefined}>
      {initials(name)}
      {online && <span className="online" aria-label="En ligne" />}
    </span>
  );
}

export function MonoMark({ seed, label, size, style }: { seed: string; label: string; size?: 'sm' | 'md' | 'lg' | 'xl'; style?: CSSProperties }) {
  return (
    <span className={`mono-mark ${size && size !== 'md' ? size : ''}`} style={{ ...(markStyle(seed) as CSSProperties), ...style }} aria-hidden>
      {initials(label)}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function EmptyState({
  icon: Icon,
  title,
  text,
  actions,
  compact,
}: {
  icon: LucideIcon;
  title: string;
  text?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`empty ${compact ? 'compact' : ''}`}>
      <div className="empty-icon">
        <Icon aria-hidden />
      </div>
      <div className="empty-title">{title}</div>
      {text && <div className="empty-text">{text}</div>}
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function Skeleton({ w, h = 12, r, style }: { w?: number | string; h?: number; r?: number; style?: CSSProperties }) {
  return <div className="skeleton" style={{ width: w ?? '100%', height: h, borderRadius: r, ...style }} />;
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="col gap-3" style={{ padding: '16px 20px' }} aria-busy>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="row gap-3">
          <Skeleton w={28} h={28} r={8} />
          <div className="col grow gap-1">
            <Skeleton w={`${40 + ((i * 17) % 35)}%`} h={11} />
            <Skeleton w={`${20 + ((i * 11) % 20)}%`} h={9} />
          </div>
          <Skeleton w={64} h={11} />
        </div>
      ))}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="col gap-4" aria-busy>
      <div className="row gap-4">
        <Skeleton w={64} h={64} r={17} />
        <div className="col gap-2 grow">
          <Skeleton w="38%" h={20} />
          <Skeleton w="24%" h={12} />
        </div>
      </div>
      <Skeleton h={40} />
      <Skeleton h={220} r={12} />
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  items,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: string; count?: number; icon?: LucideIcon; hidden?: boolean }[];
  className?: string;
}) {
  return (
    <div className={`tabs ${className ?? ''}`} role="tablist">
      {items
        .filter((i) => !i.hidden)
        .map(({ value: v, label, count, icon: Icon }) => (
          <button key={v} role="tab" type="button" className="tab" aria-selected={v === value} onClick={() => onChange(v)}>
            {Icon && <Icon size={15} aria-hidden />}
            {label}
            {count !== undefined && count > 0 && <span className="count">{count}</span>}
          </button>
        ))}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  items,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label?: string; icon?: LucideIcon; title?: string }[];
  label?: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {items.map(({ value: v, label: l, icon: Icon, title }) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} title={title ?? l} aria-label={title ?? l}>
          {Icon && <Icon aria-hidden />}
          {l}
        </button>
      ))}
    </div>
  );
}

export function Callout({ tone = 'neutral', icon, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) {
  const Icon = icon ?? (tone === 'warn' || tone === 'bad' ? AlertTriangle : Info);
  return (
    <div className={`callout ${tone}`}>
      <Icon aria-hidden />
      <div className="grow">{children}</div>
    </div>
  );
}

export function Meter({ value, tone }: { value: number; tone?: 'ok' }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className={`meter ${tone ?? ''}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}
