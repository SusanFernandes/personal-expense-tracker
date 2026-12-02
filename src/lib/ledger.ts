// Every change to money data goes through here — used by both the UI and the chat.
// Each function returns a Change record so the chat can show it and undo it.

import { prisma } from "@/lib/db";
import {
  buildTrend,
  fixStatus,
  formatINR,
  missingRecurring,
  projectMonth,
  summarize,
  type Kind,
  type Status,
  type Summary,
  type Tx,
} from "@/lib/finance";
import { addMonths, currentMonth, isMonth } from "@/lib/month";

type TxRow = {
  id: string;
  month: string;
  kind: Kind;
  label: string;
  amount: number;
  status: Status;
  category: string | null;
  note: string | null;
  recurringId: string | null;
};
type RecRow = {
  id: string;
  kind: Kind;
  label: string;
  amount: number;
  category: string | null;
  active: boolean;
};

export type Change =
  | { op: "create"; entity: "transaction"; id: string; after: TxRow; summary: string }
  | { op: "update"; entity: "transaction"; id: string; before: TxRow; after: TxRow; summary: string }
  | { op: "delete"; entity: "transaction"; id: string; before: TxRow; summary: string }
  | { op: "create"; entity: "recurring"; id: string; after: RecRow; summary: string }
  | { op: "update"; entity: "recurring"; id: string; before: RecRow; after: RecRow; summary: string }
  | { op: "delete"; entity: "recurring"; id: string; before: RecRow; summary: string }
  | { op: "update"; entity: "settings"; id: string; before: { buffer: number }; after: { buffer: number }; summary: string };

export class LedgerError extends Error {}

const txSelect = {
  id: true,
  month: true,
  kind: true,
  label: true,
  amount: true,
  status: true,
  category: true,
  note: true,
  recurringId: true,
} as const;
const recSelect = { id: true, kind: true, label: true, amount: true, category: true, active: true } as const;

function cleanAmount(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v) || v < 0 || v > 1_000_000_000) throw new LedgerError(`Invalid amount: ${n}`);
  return v;
}
function cleanLabel(s: unknown): string {
  const v = String(s ?? "").trim().slice(0, 120);
  if (!v) throw new LedgerError("Label is required");
  return v;
}
function cleanMonth(m: unknown): string {
  if (!isMonth(m)) throw new LedgerError(`Invalid month "${m}" — use YYYY-MM`);
  return m;
}

const STATUS_WORD: Record<Status, string> = {
  PAID: "paid",
  UNPAID: "unpaid",
  RECEIVED: "received",
  EXPECTED: "expected",
  OPTIONAL: "optional",
};

// ---------------- Reads ----------------

export type MonthView = {
  month: string;
  current: string;
  isFuture: boolean;
  rows: (Tx & { id?: string; note?: string | null })[];
  summary: Summary;
};

export async function getMonthView(userId: string, month: string, buffer?: number): Promise<MonthView> {
  const current = currentMonth();
  const [txs, recurring, user] = await Promise.all([
    prisma.transaction.findMany({ where: { userId, month }, select: txSelect, orderBy: { createdAt: "asc" } }),
    prisma.recurringItem.findMany({ where: { userId }, select: recSelect, orderBy: { createdAt: "asc" } }),
    buffer === undefined ? prisma.user.findUnique({ where: { id: userId }, select: { buffer: true } }) : null,
  ]);
  const b = buffer ?? user?.buffer ?? 5000;
  const rows = projectMonth(month, current, txs, recurring);
  return { month, current, isFuture: month > current, rows, summary: summarize(rows, b) };
}

/** Per-month totals for the trend chart: `back` months before the current one, through next month. */
export async function getTrend(userId: string, buffer: number, back = 10) {
  const current = currentMonth();
  const months = Array.from({ length: back + 2 }, (_, i) => addMonths(current, i - back));
  const [txs, recurring] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, month: { gte: months[0], lte: months[months.length - 1] } },
      select: { month: true, kind: true, label: true, amount: true, status: true, recurringId: true },
    }),
    prisma.recurringItem.findMany({ where: { userId }, select: recSelect }),
  ]);
  return buildTrend(months, current, txs, recurring, buffer);
}

export async function listRecurring(userId: string) {
  return prisma.recurringItem.findMany({ where: { userId }, select: recSelect, orderBy: { createdAt: "asc" } });
}

// ---------------- Transactions ----------------

export type TxInput = {
  month: string;
  kind: Kind;
  label: string;
  amount: number;
  status: Status;
  category?: string | null;
  note?: string | null;
  recurringId?: string | null;
};

export async function addTransaction(userId: string, input: TxInput): Promise<Change> {
  const kind = input.kind === "INCOME" ? "INCOME" : "EXPENSE";
  const row = await prisma.transaction.create({
    data: {
      userId,
      month: cleanMonth(input.month),
      kind,
      label: cleanLabel(input.label),
      amount: cleanAmount(input.amount),
      status: fixStatus(kind, input.status),
      category: input.category?.trim() || null,
      note: input.note?.trim() || null,
      recurringId: input.recurringId ?? null,
    },
    select: txSelect,
  });
  return {
    op: "create",
    entity: "transaction",
    id: row.id,
    after: row,
    summary: `Added ${row.label} ${formatINR(row.amount)} (${STATUS_WORD[row.status]}, ${row.month})`,
  };
}

export async function updateTransaction(
  userId: string,
  id: string,
  patch: Partial<Omit<TxInput, "recurringId">>,
): Promise<Change> {
  const before = await prisma.transaction.findFirst({ where: { id, userId }, select: txSelect });
  if (!before) throw new LedgerError(`No entry with id ${id}`);
  const kind = patch.kind ?? before.kind;
  const status = fixStatus(kind, patch.status ?? before.status);
  const after = await prisma.transaction.update({
    where: { id },
    data: {
      kind,
      status,
      ...(patch.month !== undefined && { month: cleanMonth(patch.month) }),
      ...(patch.label !== undefined && { label: cleanLabel(patch.label) }),
      ...(patch.amount !== undefined && { amount: cleanAmount(patch.amount) }),
      ...(patch.category !== undefined && { category: patch.category?.trim() || null }),
      ...(patch.note !== undefined && { note: patch.note?.trim() || null }),
    },
    select: txSelect,
  });
  const bits: string[] = [];
  if (before.status !== after.status) bits.push(`${STATUS_WORD[before.status]} → ${STATUS_WORD[after.status]}`);
  if (before.amount !== after.amount) bits.push(`${formatINR(before.amount)} → ${formatINR(after.amount)}`);
  if (before.label !== after.label) bits.push(`renamed from “${before.label}”`);
  if (before.month !== after.month) bits.push(`moved to ${after.month}`);
  if (before.kind !== after.kind) bits.push(`now ${after.kind.toLowerCase()}`);
  return {
    op: "update",
    entity: "transaction",
    id,
    before,
    after,
    summary: `Updated ${after.label}${bits.length ? `: ${bits.join(", ")}` : ""}`,
  };
}

export async function deleteTransaction(userId: string, id: string): Promise<Change> {
  const before = await prisma.transaction.findFirst({ where: { id, userId }, select: txSelect });
  if (!before) throw new LedgerError(`No entry with id ${id}`);
  await prisma.transaction.delete({ where: { id } });
  return {
    op: "delete",
    entity: "transaction",
    id,
    before,
    summary: `Removed ${before.label} ${formatINR(before.amount)} (${before.month})`,
  };
}

/** Saves recurring items into a month as real entries (unpaid / expected). */
export async function addRecurringToMonth(userId: string, month: string): Promise<Change[]> {
  cleanMonth(month);
  const [txs, recurring] = await Promise.all([
    prisma.transaction.findMany({ where: { userId, month }, select: txSelect }),
    prisma.recurringItem.findMany({ where: { userId }, select: recSelect }),
  ]);
  const changes: Change[] = [];
  for (const r of missingRecurring(txs, recurring)) {
    changes.push(
      await addTransaction(userId, {
        month,
        kind: r.kind,
        label: r.label,
        amount: r.amount,
        category: r.category,
        status: r.kind === "INCOME" ? "EXPECTED" : "UNPAID",
        recurringId: r.id,
      }),
    );
  }
  return changes;
}

// ---------------- Recurring ----------------

export type RecurringInput = { kind: Kind; label: string; amount: number; category?: string | null; active?: boolean };

export async function addRecurring(userId: string, input: RecurringInput): Promise<Change> {
  const row = await prisma.recurringItem.create({
    data: {
      userId,
      kind: input.kind === "INCOME" ? "INCOME" : "EXPENSE",
      label: cleanLabel(input.label),
      amount: cleanAmount(input.amount),
      category: input.category?.trim() || null,
      active: input.active ?? true,
    },
    select: recSelect,
  });
  return {
    op: "create",
    entity: "recurring",
    id: row.id,
    after: row,
    summary: `Monthly ${row.kind === "INCOME" ? "income" : "expense"}: ${row.label} ${formatINR(row.amount)}`,
  };
}

export async function updateRecurring(userId: string, id: string, patch: Partial<RecurringInput>): Promise<Change> {
  const before = await prisma.recurringItem.findFirst({ where: { id, userId }, select: recSelect });
  if (!before) throw new LedgerError(`No monthly item with id ${id}`);
  const after = await prisma.recurringItem.update({
    where: { id },
    data: {
      ...(patch.kind !== undefined && { kind: patch.kind }),
      ...(patch.label !== undefined && { label: cleanLabel(patch.label) }),
      ...(patch.amount !== undefined && { amount: cleanAmount(patch.amount) }),
      ...(patch.category !== undefined && { category: patch.category?.trim() || null }),
      ...(patch.active !== undefined && { active: patch.active }),
    },
    select: recSelect,
  });
  return {
    op: "update",
    entity: "recurring",
    id,
    before,
    after,
    summary: `Monthly item ${after.label}: ${formatINR(after.amount)}${after.active ? "" : " (paused)"}`,
  };
}

/** Add a monthly item, or update it if one with the same name already exists. */
export async function upsertRecurring(userId: string, input: RecurringInput): Promise<Change> {
  const existing = await prisma.recurringItem.findFirst({
    where: { userId, kind: input.kind, label: { equals: input.label.trim(), mode: "insensitive" } },
    select: { id: true },
  });
  return existing ? updateRecurring(userId, existing.id, input) : addRecurring(userId, input);
}

export async function deleteRecurring(userId: string, id: string): Promise<Change> {
  const before = await prisma.recurringItem.findFirst({ where: { id, userId }, select: recSelect });
  if (!before) throw new LedgerError(`No monthly item with id ${id}`);
  await prisma.recurringItem.delete({ where: { id } });
  return { op: "delete", entity: "recurring", id, before, summary: `Removed monthly item ${before.label}` };
}

// ---------------- Settings ----------------

export async function setBuffer(userId: string, amount: number): Promise<Change> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { buffer: true } });
  const buffer = cleanAmount(amount);
  await prisma.user.update({ where: { id: userId }, data: { buffer } });
  return {
    op: "update",
    entity: "settings",
    id: userId,
    before: { buffer: user.buffer },
    after: { buffer },
    summary: `Buffer set to ${formatINR(buffer)}`,
  };
}

// ---------------- Undo ----------------

/**
 * Reverts chat changes, newest first. An update is only reverted if the row still looks
 * exactly like the chat left it — if the user has since edited it on the website (e.g.
 * ticked it paid), their edit wins and that item is skipped. Returns skipped summaries.
 */
export async function undoChanges(userId: string, changes: Change[]): Promise<{ skipped: string[] }> {
  const skipped: string[] = [];
  const same = (a: Record<string, unknown>, b: Record<string, unknown>, keys: string[]) =>
    keys.every((k) => (a[k] ?? null) === (b[k] ?? null));
  for (const c of [...changes].reverse()) {
    if (c.entity === "transaction") {
      if (c.op === "create") {
        await prisma.transaction.deleteMany({ where: { id: c.id, userId } });
      } else if (c.op === "update") {
        const now = await prisma.transaction.findFirst({ where: { id: c.id, userId }, select: txSelect });
        if (!now || !same(now, c.after, ["month", "kind", "label", "amount", "status", "category"])) {
          skipped.push(c.after.label);
          continue;
        }
        const { id, ...data } = c.before;
        await prisma.transaction.updateMany({ where: { id, userId }, data });
      } else {
        const { recurringId, ...data } = c.before;
        const recOk = recurringId
          ? await prisma.recurringItem.findFirst({ where: { id: recurringId, userId }, select: { id: true } })
          : null;
        await prisma.transaction.create({ data: { ...data, userId, recurringId: recOk ? recurringId : null } });
      }
    } else if (c.entity === "recurring") {
      if (c.op === "create") {
        await prisma.recurringItem.deleteMany({ where: { id: c.id, userId } });
      } else if (c.op === "update") {
        const now = await prisma.recurringItem.findFirst({ where: { id: c.id, userId }, select: recSelect });
        if (!now || !same(now, c.after, ["kind", "label", "amount", "category", "active"])) {
          skipped.push(c.after.label);
          continue;
        }
        const { id, ...data } = c.before;
        await prisma.recurringItem.updateMany({ where: { id, userId }, data });
      } else {
        await prisma.recurringItem.create({ data: { ...c.before, userId } });
      }
    } else if (c.entity === "settings") {
      await prisma.user.update({ where: { id: userId }, data: { buffer: c.before.buffer } });
    }
  }
  return { skipped };
}

export { addMonths, currentMonth };
