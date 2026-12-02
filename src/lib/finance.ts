// All money maths lives here — the AI never adds numbers up itself.

export type Kind = "INCOME" | "EXPENSE";
export type Status = "PAID" | "UNPAID" | "RECEIVED" | "EXPECTED" | "OPTIONAL";

export const INCOME_STATUSES: Status[] = ["RECEIVED", "EXPECTED", "OPTIONAL"];
export const EXPENSE_STATUSES: Status[] = ["PAID", "UNPAID", "OPTIONAL"];

export type Tx = {
  id?: string;
  kind: Kind;
  label: string;
  amount: number;
  status: Status;
  category?: string | null;
  recurringId?: string | null;
  /** true when this row comes from a recurring item and is not saved for this month yet */
  projected?: boolean;
};

export type Recurring = {
  id: string;
  kind: Kind;
  label: string;
  amount: number;
  category?: string | null;
  active: boolean;
};

export type Summary = {
  /** income already received */
  earned: number;
  /** income expected but not received yet (counted) */
  expectedIncome: number;
  /** income that may or may not come (not counted) */
  optionalIncome: number;
  /** expenses already paid */
  paid: number;
  /** expenses still to pay */
  unpaid: number;
  /** wishlist / maybe expenses (not counted) */
  optionalExpenses: number;
  /** paid + unpaid */
  totalExpenses: number;
  /** earned + expected */
  totalIncome: number;
  buffer: number;
  /** what you still need to have for this month: unpaid + buffer */
  needed: number;
  /** total money needed for the whole month: all expenses + buffer */
  totalNeeded: number;
  /** cash you should have right now: earned - paid */
  cashInHand: number;
  /** what is left once every counted expense is paid */
  balance: number;
  /** balance if optional income also arrives */
  balanceWithOptional: number;
  /** balance after keeping the buffer aside */
  balanceAfterBuffer: number;
  /** how much more money you need to cover unpaid + buffer (0 if covered) */
  shortfall: number;
};

export function normLabel(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, " ");
}

export function summarize(txs: Tx[], buffer: number): Summary {
  let earned = 0,
    expectedIncome = 0,
    optionalIncome = 0,
    paid = 0,
    unpaid = 0,
    optionalExpenses = 0;

  for (const t of txs) {
    const a = Math.round(t.amount);
    if (t.kind === "INCOME") {
      if (t.status === "RECEIVED" || t.status === "PAID") earned += a;
      else if (t.status === "EXPECTED" || t.status === "UNPAID") expectedIncome += a;
      else optionalIncome += a;
    } else {
      if (t.status === "PAID" || t.status === "RECEIVED") paid += a;
      else if (t.status === "UNPAID" || t.status === "EXPECTED") unpaid += a;
      else optionalExpenses += a;
    }
  }

  const totalExpenses = paid + unpaid;
  const totalIncome = earned + expectedIncome;
  const balance = totalIncome - totalExpenses;
  const cashInHand = earned - paid;
  const needed = unpaid + buffer;

  return {
    earned,
    expectedIncome,
    optionalIncome,
    paid,
    unpaid,
    optionalExpenses,
    totalExpenses,
    totalIncome,
    buffer,
    needed,
    totalNeeded: totalExpenses + buffer,
    cashInHand,
    balance,
    balanceWithOptional: balance + optionalIncome,
    balanceAfterBuffer: balance - buffer,
    shortfall: Math.max(0, needed - (cashInHand + expectedIncome)),
  };
}

/**
 * Rows for a month. For future months, active recurring items that are not
 * already saved for that month are added as projected rows (UNPAID / EXPECTED).
 * Current and past months only use what you actually entered.
 */
export function projectMonth(
  month: string,
  current: string,
  txs: Tx[],
  recurring: Recurring[],
): Tx[] {
  if (month <= current) return txs;
  const savedIds = new Set(txs.map((t) => t.recurringId).filter(Boolean));
  const savedLabels = new Set(txs.map((t) => `${t.kind}:${normLabel(t.label)}`));
  const extra: Tx[] = recurring
    .filter(
      (r) =>
        r.active &&
        !savedIds.has(r.id) &&
        !savedLabels.has(`${r.kind}:${normLabel(r.label)}`),
    )
    .map((r) => ({
      kind: r.kind,
      label: r.label,
      amount: r.amount,
      category: r.category ?? null,
      status: r.kind === "INCOME" ? "EXPECTED" : "UNPAID",
      recurringId: r.id,
      projected: true,
    }));
  return [...txs, ...extra];
}

/** Recurring items missing from a month (used by "add monthly items to this month"). */
export function missingRecurring(txs: Tx[], recurring: Recurring[]): Recurring[] {
  const savedIds = new Set(txs.map((t) => t.recurringId).filter(Boolean));
  const savedLabels = new Set(txs.map((t) => `${t.kind}:${normLabel(t.label)}`));
  return recurring.filter(
    (r) =>
      r.active && !savedIds.has(r.id) && !savedLabels.has(`${r.kind}:${normLabel(r.label)}`),
  );
}

/** True when an expense is paid / an income is received. */
export function isSettled(kind: Kind, status: Status): boolean {
  return kind === "INCOME" ? status === "RECEIVED" : status === "PAID";
}

/**
 * One-tap toggle used by the checkbox on each row:
 * expense Unpaid/Optional → Paid, Paid → Unpaid; income Expected/Optional → Received, Received → Expected.
 */
export function toggledStatus(kind: Kind, status: Status): Status {
  if (isSettled(kind, status)) return kind === "INCOME" ? "EXPECTED" : "UNPAID";
  return kind === "INCOME" ? "RECEIVED" : "PAID";
}

export function statusesFor(kind: Kind): Status[] {
  return kind === "INCOME" ? INCOME_STATUSES : EXPENSE_STATUSES;
}

/** Make a status valid for its kind (e.g. "PAID" income -> "RECEIVED"). */
export function fixStatus(kind: Kind, status: Status): Status {
  if (kind === "INCOME") {
    if (status === "PAID") return "RECEIVED";
    if (status === "UNPAID") return "EXPECTED";
  } else {
    if (status === "RECEIVED") return "PAID";
    if (status === "EXPECTED") return "UNPAID";
  }
  return status;
}

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
export function formatINR(n: number): string {
  const sign = n < 0 ? "−" : "";
  return `${sign}₹${inr.format(Math.abs(Math.round(n)))}`;
}

// ---------------- Monthly trend ----------------

export type TrendPoint = {
  month: string;
  /** false when nothing was entered (and nothing forecast) for this month */
  hasData: boolean;
  /** month after the current one — built from monthly items */
  isForecast: boolean;
  income: number | null;
  expenses: number | null;
  paid: number | null;
  left: number | null;
};

/**
 * One point per month for the trend chart. Months with no entries get null values
 * (the chart draws only a dashed baseline for them — no fake zeros).
 */
export function buildTrend(
  months: string[],
  current: string,
  txs: (Tx & { month: string })[],
  recurring: Recurring[],
  buffer: number,
): TrendPoint[] {
  const byMonth = new Map<string, Tx[]>();
  for (const t of txs) {
    const list = byMonth.get(t.month) ?? [];
    list.push(t);
    byMonth.set(t.month, list);
  }
  return months.map((month) => {
    const rows = projectMonth(month, current, byMonth.get(month) ?? [], recurring);
    const isForecast = month > current;
    if (rows.length === 0) {
      return { month, hasData: false, isForecast, income: null, expenses: null, paid: null, left: null };
    }
    const s = summarize(rows, buffer);
    return {
      month,
      hasData: true,
      isForecast,
      income: s.totalIncome,
      expenses: s.totalExpenses,
      paid: s.paid,
      left: s.balance,
    };
  });
}
