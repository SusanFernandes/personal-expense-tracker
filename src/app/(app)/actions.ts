"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import {
  addRecurring,
  addRecurringToMonth,
  addTransaction,
  deleteRecurring,
  deleteTransaction,
  LedgerError,
  setBuffer,
  updateRecurring,
  updateTransaction,
} from "@/lib/ledger";
import { prisma } from "@/lib/db";
import type { Kind, Status } from "@/lib/finance";

export type ActionResult = { ok: true } | { ok: false; error: string };

async function run(fn: (userId: string) => Promise<unknown>): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await fn(user.id);
  } catch (e) {
    if (e instanceof LedgerError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function addEntryAction(input: {
  month: string;
  kind: Kind;
  label: string;
  amount: number;
  status: Status;
  category?: string;
}) {
  return run((uid) => addTransaction(uid, input));
}

export async function updateEntryAction(
  id: string,
  patch: { label?: string; amount?: number; status?: Status; kind?: Kind; category?: string | null; month?: string },
) {
  return run((uid) => updateTransaction(uid, id, patch));
}

export async function deleteEntryAction(id: string) {
  return run((uid) => deleteTransaction(uid, id));
}

/** Turn a forecast row (from a monthly item) into a real entry for that month. */
export async function saveProjectedAction(month: string, recurringId: string, status: Status) {
  return run(async (uid) => {
    const r = await prisma.recurringItem.findFirst({ where: { id: recurringId, userId: uid } });
    if (!r) throw new LedgerError("Monthly item not found");
    await addTransaction(uid, {
      month,
      kind: r.kind,
      label: r.label,
      amount: r.amount,
      category: r.category,
      status,
      recurringId: r.id,
    });
  });
}

export async function addRecurringToMonthAction(month: string) {
  return run((uid) => addRecurringToMonth(uid, month));
}

export async function addRecurringAction(input: { kind: Kind; label: string; amount: number; category?: string }) {
  return run((uid) => addRecurring(uid, input));
}

export async function updateRecurringAction(
  id: string,
  patch: { kind?: Kind; label?: string; amount?: number; category?: string | null; active?: boolean },
) {
  return run((uid) => updateRecurring(uid, id, patch));
}

export async function deleteRecurringAction(id: string) {
  return run((uid) => deleteRecurring(uid, id));
}

export async function setBufferAction(amount: number) {
  return run((uid) => setBuffer(uid, amount));
}
