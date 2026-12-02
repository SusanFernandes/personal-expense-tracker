"use client";

// Month-by-month income / expenses / money left. Months with nothing entered show
// only a dashed line on the baseline — no bars, no fake zeros. Next month is a
// lighter "forecast" bar built from monthly items. Click a month to open it.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatINR, type TrendPoint } from "@/lib/finance";

const SERIES = [
  { key: "income", label: "Income", color: "var(--good)" },
  { key: "expenses", label: "Expenses", color: "var(--warn)" },
  { key: "left", label: "Left", color: "var(--fg)" },
] as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortName = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
const longName = (m: string) => `${shortName(m)} ${m.slice(0, 4)}`;

/** Round the axis top up to a tidy number (85,767 → 1,00,000) so tick labels never collide. */
function niceMax(max: number): number {
  const m = Math.max(max, 1000);
  const p = 10 ** Math.floor(Math.log10(m));
  const n = m / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

type Datum = TrendPoint & { leftBar: number | null; empty: number | null };

export function TrendChart({
  points,
  current,
  selected,
}: {
  points: TrendPoint[];
  current: string;
  selected: string;
}) {
  const router = useRouter();
  const [range, setRange] = useState<6 | 12>(6);
  const shown = points.slice(-range);
  const data: Datum[] = shown.map((p) => ({
    ...p,
    leftBar: p.left === null ? null : Math.max(0, p.left),
    // tiny value so the "empty month" bar exists and draws its dashed baseline
    empty: p.hasData ? null : 0.0001,
  }));
  const filled = shown.filter((p) => p.hasData).length;

  return (
    <section className="card p-5 lg:p-6" aria-label="Monthly trend">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Monthly trend</h2>
          <p className="mt-0.5 text-xs text-muted">
            {filled === 0 ? "No months with data yet" : "Tap a month to open it · dashed line = no data"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted md:flex">
            {SERIES.map((s) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-muted/40" />
              Forecast
            </span>
          </div>
          <div className="flex rounded-full border border-border/70 bg-card p-1" role="group" aria-label="Range">
            {([6, 12] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                aria-pressed={range === r}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  range === r ? "bg-ink text-ink-fg" : "text-muted hover:text-fg"
                }`}
              >
                {r}M
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="h-60 w-full text-xs sm:h-64 2xl:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            margin={{ top: 4, right: 0, left: -12, bottom: 0 }}
            barGap={4}
            barCategoryGap={range === 12 ? "18%" : "26%"}
            onClick={(state) => {
              const idx = Number(state?.activeTooltipIndex);
              if (Number.isInteger(idx) && data[idx]) router.push(`/?m=${data[idx].month}`);
            }}
            style={{ cursor: "pointer" }}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 6" />
            <XAxis
              xAxisId="main"
              dataKey="month"
              tickLine={false}
              axisLine={false}
              interval={0}
              dy={6}
              tick={(props) => <MonthTick {...props} current={current} selected={selected} compact={range === 12} />}
            />
            {/* Second, hidden axis so the dashed "no data" marker spans the whole month slot */}
            <XAxis xAxisId="empty" dataKey="month" hide />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={44}
              domain={[0, niceMax]}
              tickCount={5}
              tick={{ fill: "var(--muted)", fontSize: 11 }}
              tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)))}
            />
            <Tooltip cursor={{ fill: "var(--card-2)", radius: 16 }} content={<TrendTooltip />} />
            {SERIES.map((s) => (
              <Bar
                key={s.key}
                xAxisId="main"
                dataKey={s.key === "left" ? "leftBar" : s.key}
                name={s.label}
                fill={s.color}
                radius={[999, 999, 999, 999]}
                maxBarSize={range === 12 ? 12 : 18}
              >
                {data.map((d) => (
                  <Cell key={d.month} fillOpacity={d.isForecast ? 0.35 : 1} />
                ))}
              </Bar>
            ))}
            <Bar xAxisId="empty" dataKey="empty" shape={DashedBaseline} isAnimationActive={false} legendType="none" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

/** Draws a dashed line along the bottom of an empty month's slot. */
function DashedBaseline(props: unknown) {
  const { x, y, width, height } = props as { x: number; y: number; width: number; height: number };
  if (![x, y, width, height].every(Number.isFinite)) return <g />;
  const base = y + height;
  const pad = Math.min(10, width * 0.15);
  return (
    <line
      x1={x + pad}
      x2={x + width - pad}
      y1={base - 1}
      y2={base - 1}
      stroke="var(--muted)"
      strokeOpacity={0.7}
      strokeWidth={2}
      strokeDasharray="5 5"
      strokeLinecap="round"
    />
  );
}

function MonthTick(props: {
  x?: number | string;
  y?: number | string;
  payload?: { value: string };
  current: string;
  selected: string;
  compact: boolean;
}) {
  const { x = 0, y = 0, payload, current, selected, compact } = props;
  const m = payload?.value ?? "";
  if (!m) return <g />;
  const isSel = m === selected;
  const showYear = m.endsWith("-01") || compact === false;
  return (
    <g transform={`translate(${x},${y})`}>
      <text
        textAnchor="middle"
        dy={10}
        fontSize={12}
        fontWeight={isSel ? 700 : 500}
        fill={isSel ? "var(--fg)" : "var(--muted)"}
      >
        {shortName(m)}
      </text>
      {(showYear || m === current) && (
        <text textAnchor="middle" dy={25} fontSize={10} fill="var(--muted)">
          {m === current ? "now" : `'${m.slice(2, 4)}`}
        </text>
      )}
    </g>
  );
}

function TrendTooltip({ active, payload }: { active?: boolean; payload?: { payload: Datum }[] }) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  return (
    <div className="min-w-44 rounded-2xl border border-border bg-card px-3.5 py-3 text-xs shadow-lg">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <span className="font-semibold text-fg">{longName(d.month)}</span>
        {d.isForecast && d.hasData && <span className="rounded-full bg-info-soft px-2 py-0.5 text-info">Forecast</span>}
      </div>
      {!d.hasData ? (
        <p className="text-muted">No data for this month</p>
      ) : (
        <dl className="space-y-1">
          <Row label="Income" value={d.income} color="var(--good)" />
          <Row label="Expenses" value={d.expenses} color="var(--warn)" />
          {!d.isForecast && <Row label="Paid so far" value={d.paid} color="var(--muted)" />}
          <Row label="Left" value={d.left} color="var(--fg)" />
        </dl>
      )}
    </div>
  );
}

function Row({ label, value, color }: { label: string; value: number | null; color: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="flex items-center gap-1.5 text-muted">
        <span className="h-2 w-2 rounded-full" style={{ background: color }} />
        {label}
      </dt>
      <dd className="num font-semibold text-fg">{value === null ? "—" : formatINR(value)}</dd>
    </div>
  );
}
