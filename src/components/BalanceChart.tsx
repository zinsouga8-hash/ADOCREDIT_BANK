import { useState } from 'react';
import { formatMoney } from '../shared/banking.ts';

export interface ChartPoint {
  label: string;
  valueCents: number;
}

export function BalanceChart({
  points,
  currency,
  title,
}: {
  points: ChartPoint[];
  currency: string;
  title: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="flex h-52 items-center justify-center border border-slate-200 bg-white text-sm text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40 dark:text-slate-400">
        Aucune donnée chronologique disponible pour le graphique.
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padX = 20;
  const padTop = 20;
  const padBottom = 32;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const values = points.map((p) => p.valueCents);
  const maxVal = Math.max(...values, 100);
  const minVal = Math.min(...values, 0);
  const span = Math.max(maxVal - minVal, 100);

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? padX + plotW / 2
        : padX + (idx / (points.length - 1)) * plotW;
    const y = padTop + plotH - ((p.valueCents - minVal) / span) * plotH;
    return { x, y, ...p };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const activePoint = hoverIdx !== null ? coords[hoverIdx] : coords[coords.length - 1];

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
            {title}
          </h3>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            {activePoint.label}
          </p>
        </div>
        <div className="font-mono-tabular text-base font-semibold text-[#0B1F3A] dark:text-white">
          {formatMoney(activePoint.valueCents, currency)}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-48 w-full overflow-visible"
        role="img"
        aria-label={title}
      >
        <defs>
          <linearGradient id="navyAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0B1F3A" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#142D4E" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padTop + plotH * t;
          return (
            <line
              key={t}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke="currentColor"
              className="text-slate-200 dark:text-slate-800"
              strokeWidth="1"
            />
          );
        })}

        {coords.length > 1 && <path d={areaPath} fill="url(#navyAreaGrad)" />}
        {coords.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="#0B1F3A"
            className="dark:stroke-sky-400"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        )}

        {coords.map((c, idx) => (
          <g key={idx}>
            <circle
              cx={c.x}
              cy={c.y}
              r={hoverIdx === idx ? 5 : 3.5}
              className="fill-[#0B1F3A] stroke-white dark:fill-sky-300 dark:stroke-[#0B1F3A]"
              strokeWidth="2"
            />
            <rect
              x={c.x - 16}
              y={padTop}
              width={32}
              height={plotH}
              fill="transparent"
              className="cursor-pointer"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
            />
            {(coords.length <= 8 || idx === 0 || idx === coords.length - 1 || idx % 2 === 0) && (
              <text
                x={c.x}
                y={height - 8}
                textAnchor="middle"
                className="fill-[#64748B] text-[10px] dark:fill-slate-400"
              >
                {c.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}
