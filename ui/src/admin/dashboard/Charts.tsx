import { useCallback, useState, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts';
import { minorUnitDigits } from '@gl/shared';
import { useSettings } from '@/context/SettingsContext';
import { formatDate, money } from '@/lib/format';
import { statusLabel } from '@/components/OrderParts';
import { compactMoney, type RevenuePoint, type SplitPoint, type StatusPoint } from './stats';

/** Colours are CSS variables from the design tokens, so light and dark both resolve at paint time. */
const C = (name: string) => `rgb(var(--color-${name}))`;
export const STATUS_COLOR: Record<StatusPoint['status'], string> = {
  pending: C('warning'), confirmed: C('info'), ready: C('accent'), completed: C('success'), cancelled: C('error'),
};
const AXIS = { fill: C('text-muted'), fontSize: 12 };
const FALLBACK_WIDTH = 600;

/**
 * Measures its own width. Recharts' ResponsiveContainer renders nothing at width 0, which is what jsdom (and a hidden
 * tab) reports, so fall back to a fixed width until a real measurement arrives.
 */
function ChartBox({ height, label, children }: { height: number; label: string; children: (width: number) => ReactNode }) {
  const [width, setWidth] = useState(0);
  const attach = useCallback((el: HTMLDivElement | null) => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = () => setWidth(Math.floor(el.getBoundingClientRect().width));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // A real browser reports a width on first layout, so draw nothing until then (a 600 px guess would force sideways scroll on phones).
  // Without ResizeObserver (jsdom) there is nothing to wait for, so use the fixed fallback.
  const w = width > 0 ? width : typeof ResizeObserver === 'undefined' ? FALLBACK_WIDTH : 0;
  return <div ref={attach} className="w-full min-w-0 overflow-hidden" style={{ height }} role="img" aria-label={label}>{w > 0 && children(w)}</div>;
}

const tooltipStyle = { background: C('surface-raised'), border: `1px solid ${C('border')}`, borderRadius: 8, color: C('text') };

export function RevenueChart({ data }: { data: RevenuePoint[] }) {
  const s = useSettings();
  const digits = minorUnitDigits(s.currency, s.locale);
  return (
    <ChartBox height={256} label="Revenue per day (the same figures are in the table below)">
      {(w) => (
        <AreaChart accessibilityLayer={false} width={w} height={256} data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="rev-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={C('primary')} stopOpacity={0.35} />
              <stop offset="100%" stopColor={C('primary')} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={C('border')} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: C('border') }} minTickGap={24} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => compactMoney(v, s.currency, s.locale, digits)} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: C('border-strong') }} formatter={(v) => [money(Number(v), s.currency, s.locale), 'Revenue']} />
          <Area type="monotone" dataKey="revenueCents" stroke={C('primary')} strokeWidth={2} fill="url(#rev-fill)" isAnimationActive={false} />
        </AreaChart>
      )}
    </ChartBox>
  );
}

export function StatusChart({ data }: { data: StatusPoint[] }) {
  const rows = data.map((d) => ({ ...d, name: statusLabel(d.status) }));
  return (
    <ChartBox height={224} label="Orders by status">
      {(w) => (
        <BarChart accessibilityLayer={false} width={w} height={224} data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={C('border')} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={{ stroke: C('border') }} />
          <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} width={32} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ fill: C('surface') }} formatter={(v) => [String(v), 'Orders']} />
          <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {rows.map((r) => <Cell key={r.status} fill={STATUS_COLOR[r.status]} />)}
          </Bar>
        </BarChart>
      )}
    </ChartBox>
  );
}

export const SPLIT_LABEL = { pickup: 'Pickup', delivery: 'Delivery' } as const;
const SPLIT_COLOR = { pickup: C('secondary'), delivery: C('primary') } as const;

export function SplitDonut({ data }: { data: SplitPoint[] }) {
  const empty = data.every((d) => d.count === 0);
  const rows = empty ? [{ fulfillment: 'pickup' as const, count: 1, revenueCents: 0, share: 0 }] : data.filter((d) => d.count > 0);
  return (
    <ChartBox height={192} label="Pickup versus delivery orders">
      {(w) => (
        <PieChart accessibilityLayer={false} width={w} height={192}>
          <Pie data={rows} dataKey="count" nameKey="fulfillment" innerRadius={52} outerRadius={80} paddingAngle={empty ? 0 : 2} stroke={C('surface-raised')} isAnimationActive={false}>
            {rows.map((r) => <Cell key={r.fulfillment} fill={empty ? C('border') : SPLIT_COLOR[r.fulfillment]} />)}
          </Pie>
        </PieChart>
      )}
    </ChartBox>
  );
}
export const splitColor = (f: SplitPoint['fulfillment']): string => SPLIT_COLOR[f];

/** Screen-reader equivalent of the revenue chart. */
export function RevenueTable({ data }: { data: RevenuePoint[] }) {
  const s = useSettings();
  return (
    <table className="sr-only">
      <caption>Revenue and orders by day</caption>
      <thead><tr><th scope="col">Day</th><th scope="col">Revenue</th><th scope="col">Orders</th></tr></thead>
      <tbody>{data.map((d) => <tr key={d.date}><th scope="row">{formatDate(d.date, s.locale)}</th><td>{money(d.revenueCents, s.currency, s.locale)}</td><td>{d.orders}</td></tr>)}</tbody>
    </table>
  );
}
