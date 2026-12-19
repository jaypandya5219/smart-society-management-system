import React from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

const axis = {
  tick: { fill: '#94a3b8', fontSize: 11, fontWeight: 500 },
  axisLine: false,
  tickLine: false,
};

// Keep Y-axis labels short enough to fit narrow chart columns.
const compactTick = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  const abs = Math.abs(number);
  if (abs >= 1e7) return `${Number((number / 1e7).toFixed(1))}Cr`;
  if (abs >= 1e5) return `${Number((number / 1e5).toFixed(1))}L`;
  if (abs >= 1e3) return `${Number((number / 1e3).toFixed(abs >= 1e4 ? 0 : 1))}k`;
  return String(number);
};

function ChartTooltip({ active, payload, label, formatter, prefix = '' }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2.5 shadow-soft backdrop-blur">
      {label !== undefined ? <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p> : null}
      <div className="space-y-1">
        {payload.map((p) => (
          <div key={p.dataKey ?? p.name} className="flex items-center justify-between gap-5 text-xs">
            <span className="flex items-center gap-1.5 text-slate-500">
              <span className="h-2 w-2 rounded-full" style={{ background: p.color || p.fill }} />
              {p.name}
            </span>
            <span className="font-bold text-slate-800">
              {formatter ? formatter(p.value, p) : `${prefix}${Number(p.value).toLocaleString('en-IN')}`}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TrendArea({ data = [], xKey = 'date', series = [], height = 240, formatter, showGrid = true, gradient = true }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.25} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0.01} />
            </linearGradient>
          ))}
        </defs>
        {showGrid ? <CartesianGrid strokeDasharray="4 4" stroke="#eef2f1" vertical={false} /> : null}
        <XAxis dataKey={xKey} {...axis} dy={8} />
        <YAxis {...axis} width={42} tickFormatter={compactTick} />
        <Tooltip content={<ChartTooltip formatter={formatter} />} cursor={{ stroke: '#cbd5e1', strokeDasharray: '4 4' }} />
        {series.map((s) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.name}
            stroke={s.color}
            strokeWidth={2.4}
            fill={gradient ? `url(#grad-${s.key})` : 'transparent'}
            activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }}
            dot={false}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function BarsChart({ data = [], xKey = 'month', series = [], height = 250, stacked = false, formatter, hideGrid = false }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={4}>
        {!hideGrid ? <CartesianGrid strokeDasharray="4 4" stroke="#eef2f1" vertical={false} /> : null}
        <XAxis dataKey={xKey} {...axis} dy={8} />
        <YAxis {...axis} width={42} tickFormatter={compactTick} />
        <Tooltip content={<ChartTooltip formatter={formatter} />} cursor={{ fill: 'rgba(16,185,129,0.04)' }} />
        {series.map((s) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.name}
            fill={s.color}
            stackId={stacked ? 'a' : undefined}
            radius={[6, 6, 0, 0]}
            maxBarSize={28}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function LineTrend({ data = [], xKey = 'date', series = [], height = 240, formatter }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="4 4" stroke="#eef2f1" vertical={false} />
        <XAxis dataKey={xKey} {...axis} dy={8} />
        <YAxis {...axis} width={42} tickFormatter={compactTick} />
        <Tooltip content={<ChartTooltip formatter={formatter} />} />
        {series.map((s) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.name}
            stroke={s.color}
            strokeWidth={2.5}
            dot={false}
            activeDot={{ r: 4 }}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

const PALETTE = ['#059669', '#0ea5e9', '#f59e0b', '#8b5cf6', '#f43f5e', '#14b8a6', '#64748b', '#ec4899'];

export function DonutChart({ data = [], nameKey = 'name', valueKey = 'value', height = 230, colors = PALETTE, formatter, showLegend = true }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie
          data={data}
          dataKey={valueKey}
          nameKey={nameKey}
          innerRadius="58%"
          outerRadius="82%"
          paddingAngle={3}
          stroke="none"
        >
          {data.map((entry, index) => (
            <Cell key={`cell-${index}`} fill={colors[index % colors.length]} />
          ))}
        </Pie>
        <Tooltip content={<ChartTooltip formatter={formatter} />} />
        {showLegend ? (
          <Legend
            verticalAlign="bottom"
            iconType="circle"
            iconSize={7}
            formatter={(value) => <span className="text-[11px] font-medium text-slate-500">{value}</span>}
          />
        ) : null}
      </PieChart>
    </ResponsiveContainer>
  );
}

export function HorizontalBars({ data = [], xKey = 'count', yKey = 'name', color = '#059669', height = 220 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 10, bottom: 0 }}>
        <CartesianGrid strokeDasharray="4 4" stroke="#eef2f1" horizontal={false} />
        <XAxis type="number" {...axis} hide />
        <YAxis dataKey={yKey} type="category" {...axis} width={96} />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(16,185,129,0.04)' }} />
        <Bar dataKey={xKey} name="Count" fill={color} radius={[0, 5, 5, 0]} maxBarSize={18} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function HealthRing({ value = 0, size = 120, stroke = 10, label = 'Health score' }) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.min(100, Math.max(0, value)) / 100) * circumference;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} stroke="rgba(255,255,255,0.14)" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="url(#healthGradient)"
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-1000"
        />
        <defs>
          <linearGradient id="healthGradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6ee7b7" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-extrabold text-white">{value}</span>
        <span className="text-[9px] font-semibold uppercase tracking-wider text-white/50">{label}</span>
      </div>
    </div>
  );
}

export { PALETTE };
