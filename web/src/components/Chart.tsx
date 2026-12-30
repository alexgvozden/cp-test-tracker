import { formatMinutes } from '../lib/format';

export interface ChartPoint {
  weekStart: string;
  minutes: number;
}

function shortWeek(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[m - 1]}`;
}

/**
 * A hand-drawn SVG bar chart: one bar per week, drawn from the weekly minutes
 * returned by the API. No chart library.
 */
export function WeeklyChart({ data, title }: { data: ChartPoint[]; title: string }) {
  const width = 640;
  const height = 220;
  const padLeft = 44;
  const padRight = 12;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxMinutes = Math.max(60, ...data.map((d) => d.minutes));
  // Round the top of the scale up to a nice hour step.
  const stepHours = maxMinutes <= 240 ? 2 : maxMinutes <= 600 ? 4 : 8;
  const topHours = Math.ceil(maxMinutes / 60 / stepHours) * stepHours;
  const topMinutes = topHours * 60;
  const ticks: number[] = [];
  for (let h = 0; h <= topHours; h += stepHours) ticks.push(h);

  const slot = data.length > 0 ? plotW / data.length : plotW;
  const barW = Math.min(44, Math.max(10, slot * 0.56));
  const total = data.reduce((s, d) => s + d.minutes, 0);

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title}. Bar chart of hours per week.`} className="chart-svg">
        {ticks.map((h) => {
          const y = padTop + plotH - (h / topHours) * plotH;
          return (
            <g key={h}>
              <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke="#e6dccd" strokeWidth={h === 0 ? 1.5 : 1} strokeDasharray={h === 0 ? undefined : '3 5'} />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#7a6f63">
                {h}h
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const h = (d.minutes / topMinutes) * plotH;
          const x = padLeft + i * slot + (slot - barW) / 2;
          const y = padTop + plotH - h;
          return (
            <g key={d.weekStart}>
              <rect x={x} y={y} width={barW} height={Math.max(0, h)} rx={4} fill={d.minutes > 0 ? '#b5542f' : '#eadfce'} opacity={d.minutes > 0 ? 0.9 : 1} />
              {d.minutes > 0 && (
                <text x={x + barW / 2} y={y - 5} textAnchor="middle" fontSize="10.5" fill="#4b4036">
                  {formatMinutes(d.minutes)}
                </text>
              )}
              <text x={x + barW / 2} y={height - 12} textAnchor="middle" fontSize="10.5" fill="#7a6f63">
                {shortWeek(d.weekStart)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption>
        {title}: <strong>{formatMinutes(total)}</strong> over {data.length} weeks
      </figcaption>
    </figure>
  );
}
