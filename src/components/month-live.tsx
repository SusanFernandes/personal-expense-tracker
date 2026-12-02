"use client";

// The month's stats + entries table. Status changes and deletes update the numbers
// instantly (optimistic), then the server saves them and the page refreshes with the
// saved data. If saving fails, the numbers snap back and an error is shown.

import { useOptimistic, useState, useTransition } from "react";
import { deleteEntryAction, saveProjectedAction, updateEntryAction } from "@/app/(app)/actions";
import { ArrowDownLeft, ArrowUpRight, PiggyBank, Receipt } from "lucide-react";
import { formatINR, isSettled, summarize, type Status, type Summary, type TrendPoint } from "@/lib/finance";
import { Stat } from "@/components/ui";
import { EntriesTable, rowKey, type Row } from "@/components/entries-table";
import { TrendChart } from "@/components/trend-chart";

type OptAction = { type: "status"; key: string; status: Status } | { type: "delete"; key: string };

export function MonthLive({
  month,
  isFuture,
  buffer,
  rows,
  monthName,
  current,
  trend,
  sidebar,
}: {
  month: string;
  isFuture: boolean;
  buffer: number;
  rows: Row[];
  monthName: string;
  current: string;
  trend: TrendPoint[];
  sidebar: React.ReactNode;
}) {
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [optRows, apply] = useOptimistic(rows, (state: Row[], a: OptAction) =>
    a.type === "delete"
      ? state.filter((r) => rowKey(r) !== a.key)
      : state.map((r) => (rowKey(r) === a.key ? { ...r, status: a.status, projected: false } : r)),
  );

  // Same maths as the server (src/lib/finance.ts), recomputed instantly on every tick.
  const s = summarize(
    optRows.map((r) => ({ kind: r.kind, label: r.label, amount: r.amount, status: r.status })),
    buffer,
  );

  const setStatus = (row: Row, status: Status) => {
    if (status === row.status) return;
    setError(null);
    startTransition(async () => {
      apply({ type: "status", key: rowKey(row), status });
      const res =
        row.projected && row.recurringId
          ? await saveProjectedAction(month, row.recurringId, status)
          : row.id
            ? await updateEntryAction(row.id, { status })
            : { ok: false as const, error: "This row can't be changed." };
      if (!res.ok) setError(res.error);
    });
  };

  const remove = (row: Row) => {
    if (!row.id) return;
    setError(null);
    startTransition(async () => {
      apply({ type: "delete", key: rowKey(row) });
      const res = await deleteEntryAction(row.id!);
      if (!res.ok) setError(res.error);
    });
  };

  // Keep the trend bar for the viewed month in sync with instant ticks.
  const liveTrend = trend.map((p) =>
    p.month === month
      ? optRows.length === 0
        ? { ...p, hasData: false, income: null, expenses: null, paid: null, left: null }
        : { ...p, hasData: true, income: s.totalIncome, expenses: s.totalExpenses, paid: s.paid, left: s.balance }
      : p,
  );

  const counted = optRows.filter((r) => r.kind === "EXPENSE" && r.status !== "OPTIONAL");
  const counts = {
    paid: counted.filter((r) => isSettled(r.kind, r.status)).length,
    unpaid: counted.filter((r) => !isSettled(r.kind, r.status)).length,
    optional: optRows.filter((r) => r.status === "OPTIONAL").length,
  };

  return (
    <>
      {/* Bento: hero + 4 tiles */}
      <div className="grid gap-4 lg:grid-cols-12 2xl:gap-5">
        <NeededHero s={s} isFuture={isFuture} monthName={monthName} counts={counts} className="lg:col-span-5" />
        <div className="grid grid-cols-2 gap-4 lg:col-span-7 2xl:gap-5">
          <Stat
            label={isFuture ? "Income expected" : "Earned"}
            value={formatINR(isFuture ? s.totalIncome : s.earned)}
            tone="good"
            icon={<ArrowDownLeft size={17} />}
            hint={
              !isFuture && s.expectedIncome > 0
                ? `+ ${formatINR(s.expectedIncome)} expected`
                : s.optionalIncome > 0
                  ? `+ ${formatINR(s.optionalIncome)} optional`
                  : "Money in this month"
            }
          />
          <Stat
            label="Spent"
            value={formatINR(s.paid)}
            icon={<ArrowUpRight size={17} />}
            hint={`of ${formatINR(s.totalExpenses)} planned`}
          />
          <Stat
            label="Still to pay"
            value={formatINR(s.unpaid)}
            tone={s.unpaid > 0 ? "warn" : "good"}
            icon={<Receipt size={17} />}
            hint={counts.unpaid ? `${counts.unpaid} bill${counts.unpaid === 1 ? "" : "s"} pending` : "All bills paid"}
          />
          <Stat
            label="Left after everything"
            value={formatINR(s.balance)}
            tone={s.balance < 0 ? "bad" : "good"}
            icon={<PiggyBank size={17} />}
            hint={
              s.optionalIncome > 0
                ? `${formatINR(s.balanceWithOptional)} if optional money comes`
                : `${formatINR(s.balanceAfterBuffer)} after buffer`
            }
          />
        </div>
      </div>

      {optRows.length === 0 && (
        <div className="card border-dashed p-8 text-center text-sm text-muted">
          Nothing here yet. Open the <span className="font-semibold text-fg">chat</span> and type something like{" "}
          <em>“salary 85767 received, rent 17000 unpaid, paid Shaun 8600”</em> — or add entries below.
        </div>
      )}

      <TrendChart points={liveTrend} current={current} selected={month} />

      <div className="grid gap-4 lg:grid-cols-12 2xl:gap-5">
        <div className="min-w-0 lg:col-span-8">
          <EntriesTable
            rows={optRows}
            month={month}
            isFuture={isFuture}
            onStatus={setStatus}
            onDelete={remove}
            error={error}
            setError={setError}
          />
        </div>
        <div className="grid content-start gap-4 lg:col-span-4 2xl:gap-5">
          {sidebar}
        </div>
      </div>
    </>
  );
}

function NeededHero({
  s,
  isFuture,
  monthName,
  counts,
  className = "",
}: {
  s: Summary;
  isFuture: boolean;
  monthName: string;
  counts: { paid: number; unpaid: number; optional: number };
  className?: string;
}) {
  const pct = s.totalExpenses > 0 ? Math.min(100, Math.round((s.paid / s.totalExpenses) * 100)) : 0;
  return (
    <section className={`card flex flex-col justify-between gap-6 p-6 lg:p-7 ${className}`} aria-label="Money needed">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="eyebrow">{isFuture ? `Needed for ${monthName}` : "Needed this month"}</p>
          <p className="mt-1 text-sm text-muted">
            {formatINR(s.unpaid)} to pay + {formatINR(s.buffer)} buffer
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
            s.shortfall > 0 ? "bg-bad-soft text-bad" : "bg-good-soft text-good"
          }`}
        >
          {s.shortfall > 0 ? `Short ${formatINR(s.shortfall)}` : "Covered"}
        </span>
      </div>

      <div className="num text-[44px] font-bold leading-none tracking-tight sm:text-[56px] 2xl:text-[64px]">
        {formatINR(s.needed)}
      </div>

      <div className="space-y-4">
        <div>
          <div className="mb-2 flex items-baseline justify-between text-sm">
            <span className="font-medium">
              <span className="num text-lg font-bold">{pct}%</span> <span className="text-muted">of bills paid</span>
            </span>
            <span className="num text-xs text-muted">
              {formatINR(s.paid)} / {formatINR(s.totalExpenses)}
            </span>
          </div>
          <div className="flex h-2.5 gap-1 overflow-hidden rounded-full" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="rounded-full bg-good transition-all duration-500" style={{ width: `${pct}%` }} />
            <div className="flex-1 rounded-full bg-warn-soft" />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Mini value={counts.paid} label="Paid" className="bg-good-soft text-good" />
          <Mini value={counts.unpaid} label="Unpaid" className="bg-warn-soft text-warn" />
          <Mini value={counts.optional} label="Optional" className="bg-card-2 text-muted" />
        </div>
      </div>
    </section>
  );
}

function Mini({ value, label, className }: { value: number; label: string; className: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5 rounded-2xl bg-card-2/60 px-2 py-2.5 sm:flex-row sm:gap-2.5 sm:px-3">
      <span className={`num flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${className}`}>
        {value}
      </span>
      <span className="text-xs font-medium text-muted">{label}</span>
    </div>
  );
}
