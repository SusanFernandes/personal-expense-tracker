"use client";

import { useTransition } from "react";
import { addRecurringToMonthAction } from "@/app/(app)/actions";

export function AddRecurringButton({ month, count }: { month: string; count: number }) {
  const [pending, start] = useTransition();
  return (
    <button
      className="btn-outline text-xs"
      disabled={pending}
      onClick={() => start(async () => void (await addRecurringToMonthAction(month)))}
      title="Save your monthly items (rent, SIP…) into this month as unpaid entries"
    >
      {pending ? "Adding…" : `+ Add ${count} monthly item${count === 1 ? "" : "s"} to this month`}
    </button>
  );
}
