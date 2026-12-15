// Small charts for the statistics page, in HTML/CSS so they follow the theme and accent and size to their card.
// One series each, in the accent color; values are in tooltips, labels and a table, never in color alone.

import { useState, type ReactNode } from 'react';

export type Bar = { key: string; value: number; label: string; tip: ReactNode; strong?: boolean };

// Keeps a tooltip near the plot's edges inside it: anchored by its left part on the left side, by its right on the right.
const shift = (at: number) => `${-Math.round(Math.min(0.9, Math.max(0.1, at)) * 100)}%`;

const niceMax = (v: number) => {
  if (v <= 5) return 5;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
};

/**
 * Columns from a zero baseline. Hovering (or focusing) a column shows its tooltip; the whole column height is the
 * hit target. `ticks` picks which x labels to print; `goal` draws a dashed reference line.
 */
export function BarChart({ bars, goal, goalLabel, ticks, height = 180, ariaLabel }: {
  bars: Bar[]; goal?: number; goalLabel?: string; ticks: (i: number) => boolean; height?: number; ariaLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const top = niceMax(Math.max(1, goal ?? 0, ...bars.map((b) => b.value)));
  const pct = (v: number) => `${(v / top) * 100}%`;
  const h = hover !== null ? bars[hover] : null;
  return (
    <div className="bars" role="img" aria-label={ariaLabel}>
      <div className="bars-y" aria-hidden="true"><span>{top}</span><span>{top / 2}</span><span>0</span></div>
      <div className="bars-plot" style={{ height }} onMouseLeave={() => setHover(null)}>
        <div className="grid-line" style={{ bottom: '100%' }} />
        <div className="grid-line" style={{ bottom: '50%' }} />
        {goal !== undefined && goal > 0 && (
          <div className="goal-line" style={{ bottom: pct(goal) }}><span>{goalLabel}</span></div>
        )}
        <div className="bars-cols">
          {bars.map((b, i) => (
            <div key={b.key} className={`bar-col${hover === i ? ' hover' : ''}`} tabIndex={0} aria-label={`${b.label}: ${b.value}`}
              onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
              {b.value > 0 && <div className={`chart-bar${b.strong ? ' strong' : ''}`} style={{ height: pct(b.value) }} />}
            </div>
          ))}
        </div>
        {h && hover !== null && (
          <div className="chart-tip" style={{ left: `${((hover + 0.5) / bars.length) * 100}%`, ['--tx' as string]: shift((hover + 0.5) / bars.length) }}>
            <strong>{h.label}</strong>{h.tip}
          </div>
        )}
      </div>
      <div className="bars-x" aria-hidden="true">
        {bars.map((b, i) => <span key={b.key}>{ticks(i) ? b.label : ''}</span>)}
      </div>
    </div>
  );
}

export type Cell = { key: string; value: number; label: string; tip: ReactNode; future?: boolean };

/** Calendar of weeks (columns) × weekdays (rows), shaded by value in five steps of the accent. */
export function Heatmap({ weeks, rowLabels, monthLabels, ariaLabel, less, more }: {
  weeks: Cell[][]; rowLabels: string[]; monthLabels: string[]; ariaLabel: string; less: string; more: string;
}) {
  const [hover, setHover] = useState<{ w: number; d: number } | null>(null);
  const values = weeks.flat().filter((c) => !c.future && c.value > 0).map((c) => c.value).sort((a, b) => a - b);
  // steps by quartile of the active days, so one huge day does not wash out the rest
  const q = [0.25, 0.5, 0.75].map((p) => values[Math.floor(p * (values.length - 1))] ?? 0);
  const level = (v: number) => (v <= 0 ? 0 : v <= q[0] ? 1 : v <= q[1] ? 2 : v <= q[2] ? 3 : 4);
  const cell = hover ? weeks[hover.w][hover.d] : null;
  // drawn in SVG units: 12px cells, 3px gaps, room for weekday labels on the left and months on top
  const step = 15, left = 26, top = 16;
  const width = left + weeks.length * step, height = top + 7 * step;
  return (
    <div className="heat" role="img" aria-label={ariaLabel}>
      <div className="heat-body" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${width} ${height}`} className="heat-svg" aria-hidden="true">
          {rowLabels.map((l, d) => <text key={d} x={0} y={top + d * step + 10} className="heat-label">{l}</text>)}
          {weeks.map((week, w) => (
            <g key={w}>
              {monthLabels[w] && <text x={left + w * step} y={10} className="heat-label">{monthLabels[w]}</text>}
              {week.map((c, d) => (
                <rect key={c.key} x={left + w * step} y={top + d * step} width={12} height={12} rx={3}
                  className={`heat-cell l${c.future ? 'x' : level(c.value)}`} onMouseEnter={() => !c.future && setHover({ w, d })} />
              ))}
            </g>
          ))}
        </svg>
        {cell && hover && (
          <div className="chart-tip" style={{ left: `${((left + hover.w * step + 6) / width) * 100}%`, top: `${((top + hover.d * step) / height) * 100}%`,
            ['--tx' as string]: shift((hover.w + 0.5) / weeks.length) }}>
            <strong>{cell.label}</strong>{cell.tip}
          </div>
        )}
      </div>
      <div className="heat-legend" aria-hidden="true">
        <span>{less}</span>{[0, 1, 2, 3, 4].map((l) => <i key={l} className={`heat-cell l${l}`} />)}<span>{more}</span>
      </div>
    </div>
  );
}

/** One bar split into ordered parts (new → learning → learned), with a legend that carries the numbers. */
export function SplitBar({ parts }: { parts: { key: string; label: string; value: number }[] }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  return (
    <div className="split">
      <div className="split-bar" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(', ')}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <div key={p.key} className={`split-part s-${p.key}`} style={{ flexGrow: p.value }} title={`${p.label}: ${p.value}`} />
        ))}
      </div>
      <ul className="split-legend">
        {parts.map((p) => (
          <li key={p.key}>
            <i className={`split-dot s-${p.key}`} />
            <span>{p.label}</span>
            <strong>{p.value}</strong>
            <span className="muted">{total ? Math.round((p.value / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
