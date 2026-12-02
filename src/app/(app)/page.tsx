import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getMonthView, getTrend, listRecurring } from "@/lib/ledger";
import { formatINR, missingRecurring, type Summary } from "@/lib/finance";
import { addMonths, currentMonth, isMonth, monthLabel } from "@/lib/month";
import { MonthLive } from "@/components/month-live";
import { AddRecurringButton } from "@/components/add-recurring-button";

export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const user = await requireUser();
  const { m } = await searchParams;
  const cur = currentMonth();
  const month = isMonth(m) ? m : cur;
  const next = addMonths(month, 1);

  const [view, nextView, recurring, trend] = await Promise.all([
    getMonthView(user.id, month, user.buffer),
    getMonthView(user.id, next, user.buffer),
    listRecurring(user.id),
    getTrend(user.id, user.buffer),
  ]);
  const missing =
    month >= cur ? missingRecurring(view.rows.filter((r) => !r.projected), recurring).length : 0;

  return (
    <div className="space-y-5 2xl:space-y-6">
      {/* Title row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{view.isFuture ? "Forecast" : month < cur ? "Past month" : "Overview"}</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl 2xl:text-5xl">{monthLabel(month)}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {missing > 0 && <AddRecurringButton month={month} count={missing} />}
          <div className="flex items-center gap-1.5 rounded-full border border-border/70 bg-card p-1">
            <Link href={`/?m=${addMonths(month, -1)}`} className="icon-btn h-9 w-9 border-0" aria-label="Previous month">
              <ChevronLeft size={17} />
            </Link>
            <Link
              href="/"
              aria-current={month === cur ? "date" : undefined}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                month === cur ? "bg-ink text-ink-fg" : "text-muted hover:bg-card-2 hover:text-fg"
              }`}
            >
              This month
            </Link>
            <Link href={`/?m=${addMonths(month, 1)}`} className="icon-btn h-9 w-9 border-0" aria-label="Next month">
              <ChevronRight size={17} />
            </Link>
          </div>
        </div>
      </div>

      <MonthLive
        month={month}
        isFuture={view.isFuture}
        buffer={user.buffer}
        monthName={monthLabel(month).split(" ")[0]}
        current={cur}
        trend={trend}
        rows={view.rows.map((r) => ({
          id: r.id ?? null,
          kind: r.kind,
          label: r.label,
          amount: r.amount,
          status: r.status,
          category: r.category ?? null,
          recurringId: r.recurringId ?? null,
          projected: Boolean(r.projected),
        }))}
        sidebar={<ForecastCard name={monthLabel(next)} month={next} s={nextView.summary} />}
      />
    </div>
  );
}

function ForecastCard({ name, month, s }: { name: string; month: string; s: Summary }) {
  const empty = s.totalIncome === 0 && s.totalExpenses === 0;
  const rows: [string, number][] = [
    ["Income expected", s.totalIncome],
    ["All expenses", s.totalExpenses],
    ["Buffer", s.buffer],
  ];
  return (
    <section className="flex flex-col gap-5 rounded-[28px] bg-ink p-6 text-ink-fg lg:p-7" aria-label={`${name} forecast`}>
      <div className="flex items-center justify-between gap-3">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium">Next month</span>
        <span className="text-xs text-ink-muted">{name}</span>
      </div>
      {empty ? (
        <p className="text-sm leading-relaxed text-ink-muted">
          Add your monthly items (rent, SIP, salary…) or tell the chat “next month my expenses will be…” to see a
          forecast here.
        </p>
      ) : (
        <>
          <div>
            <p className="text-sm text-ink-muted">Total needed</p>
            <p className="num mt-1 text-4xl font-bold tracking-tight">{formatINR(s.totalNeeded)}</p>
          </div>
          <dl className="space-y-2.5 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-ink-muted">{k}</dt>
                <dd className="num font-medium">{formatINR(v)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-t border-white/10 pt-2.5">
              <dt className="text-ink-muted">Left over</dt>
              <dd className={`num font-bold ${s.balance < 0 ? "text-[#e9a59d]" : "text-[#a9cdb0]"}`}>{formatINR(s.balance)}</dd>
            </div>
          </dl>
          {s.totalIncome === 0 && <p className="text-xs text-[#e9b8ae]">No income set — add Salary as a monthly item.</p>}
        </>
      )}
      <Link
        href={empty ? "/monthly" : `/?m=${month}`}
        className="flex items-center justify-center gap-2 rounded-full bg-ink-fg px-4 py-2.5 text-sm font-semibold text-ink transition hover:opacity-90"
      >
        {empty ? "Add monthly items" : "Open forecast"} <ArrowRight size={15} />
      </Link>
    </section>
  );
}
