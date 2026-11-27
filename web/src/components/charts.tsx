// Hand-built SVG charts. Rules: thin marks (2px lines, ≤24px bars, 4px rounded data-ends square at the
// baseline), area washes at ~10%, hairline solid grid, one axis, legend for ≥2 series, hover tooltips,
// and an equivalent data table for assistive tech.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { money } from '../lib/format.ts';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    setW(Math.floor(ref.current.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nf * exp;
}

/** Axis labels in euros (input in cents), one style per axis. */
function axisFormatter(maxCents: number) {
  const compact = maxCents >= 1_000_000; // ≥ 10 000 €
  return (cents: number) => {
    const eur = cents / 100;
    const s = compact
      ? `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(eur / 1000)} k€`
      : `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(eur)} €`;
    return s.replace(/ /g, ' ');
  };
}

export interface Series {
  key: string;
  label: string;
  color: string; // CSS var
  values: number[]; // cents
}

export function Legend({ series }: { series: Pick<Series, 'key' | 'label' | 'color'>[] }) {
  return (
    <div className="legend">
      {series.map((s) => (
        <span key={s.key} className="legend-item">
          <span className="legend-key" style={{ background: s.color }} aria-hidden />
          {s.label}
        </span>
      ))}
    </div>
  );
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(x, 70), width - 70);
  return (
    <div className="chart-tooltip" style={{ left, top: y }}>
      {children}
    </div>
  );
}

function DataTable({ labels, series }: { labels: string[]; series: Series[] }) {
  return (
    <table className="sr-only">
      <thead>
        <tr>
          <th>Période</th>
          {series.map((s) => (
            <th key={s.key}>{s.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {labels.map((l, i) => (
          <tr key={l}>
            <td>{l}</td>
            {series.map((s) => (
              <td key={s.key}>{money(s.values[i])}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Area / line chart
export function AreaChart({
  labels,
  series,
  height = 220,
  tooltipTitle,
}: {
  labels: string[];
  series: Series[];
  height?: number;
  tooltipTitle?: (i: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 52;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const n = labels.length;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)) * 1.08);
  const fmt = axisFormatter(max);
  const iw = Math.max(0, width - padL - padR);
  const ih = height - padT - padB;
  const x = (i: number) => padL + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => padT + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const labelEvery = width < 520 ? 2 : 1;

  const linePath = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const areaPath = (vals: number[]) => `${linePath(vals)} L${x(n - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;

  return (
    <div className="chart" ref={ref} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={series.map((s) => s.label).join(', ')}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} shapeRendering="crispEdges" />
              <text x={padL - 10} y={y(t)} dy="0.32em" textAnchor="end" className="chart-axis">
                {fmt(t)}
              </text>
            </g>
          ))}
          {labels.map((l, i) =>
            i % labelEvery === 0 || i === n - 1 ? (
              <text key={l} x={x(i)} y={height - 7} textAnchor="middle" className="chart-axis" style={{ fill: hover === i ? 'var(--fg)' : undefined }}>
                {l}
              </text>
            ) : null,
          )}
          {series.map((s) => (
            <g key={s.key}>
              <path d={areaPath(s.values)} fill={s.color} opacity={0.1} />
              <path d={linePath(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {hover === null && n > 0 && (
                <circle cx={x(n - 1)} cy={y(s.values[n - 1])} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
              )}
            </g>
          ))}
          {hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + ih} stroke="var(--line-strong)" strokeWidth={1} />
              {series.map((s) => (
                <circle key={s.key} cx={x(hover)} cy={y(s.values[hover])} r={4.5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
              ))}
            </g>
          )}
          <rect
            x={padL}
            y={padT}
            width={iw}
            height={ih}
            fill="transparent"
            onMouseMove={(e) => {
              const rect = (e.currentTarget as SVGRectElement).getBoundingClientRect();
              const rel = (e.clientX - rect.left) / Math.max(1, rect.width);
              setHover(Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1)))));
            }}
            onMouseLeave={() => setHover(null)}
          />
        </svg>
      )}
      {hover !== null && width > 0 && (
        <Tooltip x={x(hover)} y={Math.min(...series.map((s) => y(s.values[hover]))) - 12} width={width}>
          <div className="chart-tooltip-title">{tooltipTitle ? tooltipTitle(hover) : labels[hover]}</div>
          {series.map((s) => (
            <div key={s.key} className="chart-tooltip-row">
              <span className="legend-key" style={{ background: s.color }} aria-hidden />
              <span className="grow">{s.label}</span>
              <span className="num strong">{money(s.values[hover])}</span>
            </div>
          ))}
        </Tooltip>
      )}
      <DataTable labels={labels} series={series} />
    </div>
  );
}

// Grouped column chart
export function ColumnChart({
  labels,
  series,
  height = 260,
  tooltipTitle,
}: {
  labels: string[];
  series: Series[];
  height?: number;
  tooltipTitle?: (i: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 52;
  const padR = 8;
  const padT = 14;
  const padB = 26;
  const n = labels.length;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)) * 1.08);
  const fmt = axisFormatter(max);
  const iw = Math.max(0, width - padL - padR);
  const ih = height - padT - padB;
  const band = n ? iw / n : 0;
  const gap = 2;
  const barW = Math.max(3, Math.min(24, (band * 0.62 - gap * (series.length - 1)) / series.length));
  const groupW = barW * series.length + gap * (series.length - 1);
  const y = (v: number) => padT + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const labelEvery = band < 34 ? 2 : 1;

  /** Column with 4px rounded top, square at the baseline. */
  const col = (x0: number, v: number) => {
    const top = y(v);
    const h = padT + ih - top;
    if (h <= 0.5) return '';
    const r = Math.min(4, barW / 2, h);
    const x1 = x0 + barW;
    const base = padT + ih;
    return `M${x0},${base} L${x0},${top + r} Q${x0},${top} ${x0 + r},${top} L${x1 - r},${top} Q${x1},${top} ${x1},${top + r} L${x1},${base} Z`;
  };

  return (
    <div className="chart" ref={ref} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={series.map((s) => s.label).join(' et ')}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} shapeRendering="crispEdges" />
              <text x={padL - 10} y={y(t)} dy="0.32em" textAnchor="end" className="chart-axis">
                {fmt(t)}
              </text>
            </g>
          ))}
          {labels.map((l, i) => {
            const bx = padL + i * band;
            const gx = bx + (band - groupW) / 2;
            return (
              <g key={l}>
                {hover === i && <rect x={bx + 2} y={padT} width={band - 4} height={ih} rx={6} fill="var(--hover)" />}
                {series.map((s, si) => (
                  <path key={s.key} d={col(gx + si * (barW + gap), s.values[i])} fill={s.color} opacity={hover === null || hover === i ? 1 : 0.55} />
                ))}
                {(i % labelEvery === 0 || i === n - 1) && (
                  <text x={bx + band / 2} y={height - 7} textAnchor="middle" className="chart-axis" style={{ fill: hover === i ? 'var(--fg)' : undefined }}>
                    {l}
                  </text>
                )}
                <rect x={bx} y={padT} width={band} height={ih + padB} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && width > 0 && (
        <Tooltip x={padL + hover * band + band / 2} y={Math.min(...series.map((s) => y(s.values[hover]))) - 10} width={width}>
          <div className="chart-tooltip-title">{tooltipTitle ? tooltipTitle(hover) : labels[hover]}</div>
          {series.map((s) => (
            <div key={s.key} className="chart-tooltip-row">
              <span className="legend-key" style={{ background: s.color }} aria-hidden />
              <span className="grow">{s.label}</span>
              <span className="num strong">{money(s.values[hover])}</span>
            </div>
          ))}
        </Tooltip>
      )}
      <DataTable labels={labels} series={series} />
    </div>
  );
}

// Ranked horizontal bars (single hue = magnitude)
export function BarList({
  rows,
  color = 'var(--series-1)',
  empty = 'Aucune donnée sur la période',
  format = money,
}: {
  rows: { key: string; label: ReactNode; value: number; sub?: ReactNode; swatch?: string | null; href?: string }[];
  color?: string;
  empty?: string;
  format?: (v: number) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const total = rows.reduce((s, r) => s + r.value, 0);
  if (!rows.length) return <div className="subtle small" style={{ padding: '18px 0' }}>{empty}</div>;
  return (
    <ul className="barlist">
      {rows.map((r) => {
        const content = (
          <>
            <div className="barlist-head">
              <span className="barlist-label truncate">
                {r.swatch && <span className="swatch" style={{ background: r.swatch }} aria-hidden />}
                {r.label}
              </span>
              <span className="barlist-value num">
                {format(r.value)}
                <span className="subtle"> · {Math.round((r.value / Math.max(1, total)) * 100)} %</span>
              </span>
            </div>
            <div className="barlist-track" title={`${format(r.value)}`}>
              <span style={{ width: `${(r.value / max) * 100}%`, background: color }} />
            </div>
            {r.sub && <div className="barlist-sub">{r.sub}</div>}
          </>
        );
        return (
          <li key={r.key}>
            {r.href ? (
              <Link to={r.href} className="barlist-item">
                {content}
              </Link>
            ) : (
              <div className="barlist-item">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
