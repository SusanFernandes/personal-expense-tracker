"use client";

import { useState, useTransition } from "react";
import { Pencil, Plus, X } from "lucide-react";
import { addEntryAction, updateEntryAction } from "@/app/(app)/actions";
import { formatINR, isSettled, statusesFor, toggledStatus, type Kind, type Status } from "@/lib/finance";
import { STATUS_LABEL, STATUS_STYLE } from "@/components/ui";

export type Row = {
  id: string | null;
  kind: Kind;
  label: string;
  amount: number;
  status: Status;
  category: string | null;
  recurringId: string | null;
  projected: boolean;
};

export const rowKey = (r: Row) => r.id ?? `p-${r.recurringId}`;

type Handlers = {
  onStatus: (row: Row, status: Status) => void;
  onDelete: (row: Row) => void;
  setError: (e: string | null) => void;
};

export function EntriesTable({
  rows,
  month,
  isFuture,
  error,
  ...handlers
}: { rows: Row[]; month: string; isFuture: boolean; error: string | null } & Handlers) {
  const income = rows.filter((r) => r.kind === "INCOME");
  const expenses = rows.filter((r) => r.kind === "EXPENSE");

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-5 lg:px-6">
        <h2 className="text-base font-semibold">Entries</h2>
        <span className="text-xs text-muted">Tap ○ to mark paid / unpaid</span>
      </div>
      <Section title="Income" doneWord="received" rows={income} {...handlers} />
      <Section title="Expenses" doneWord="paid" rows={expenses} {...handlers} />
      {error && <p className="px-6 py-2 text-sm text-bad">{error}</p>}
      <AddRow month={month} isFuture={isFuture} onError={handlers.setError} />
    </div>
  );
}

function Section({ title, doneWord, rows, ...handlers }: { title: string; doneWord: string; rows: Row[] } & Handlers) {
  const counted = rows.filter((r) => r.status !== "OPTIONAL");
  const total = counted.reduce((a, r) => a + r.amount, 0);
  const done = counted.filter((r) => isSettled(r.kind, r.status)).reduce((a, r) => a + r.amount, 0);
  return (
    <div className="px-2 pb-2 lg:px-3">
      <div className="mx-3 mt-3 flex items-center justify-between gap-2 border-b border-border/70 pb-2">
        <span className="eyebrow">{title}</span>
        <span className="num text-xs text-muted">
          {rows.length > 0 && (
            <span className="font-normal">
              {formatINR(done)} {doneWord} ·{" "}
            </span>
          )}
          {formatINR(total)}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="px-3 py-4 text-sm text-muted">No {title.toLowerCase()} yet.</p>
      ) : (
        <ul className="mt-1 space-y-0.5">
          {rows.map((r) => (
            <EntryRow key={rowKey(r)} row={r} {...handlers} />
          ))}
        </ul>
      )}
    </div>
  );
}

function EntryRow({ row, onStatus, onDelete, setError }: { row: Row } & Handlers) {
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(row.label);
  const [amount, setAmount] = useState(String(row.amount));
  const settled = isSettled(row.kind, row.status);
  const doneWord = row.kind === "INCOME" ? "received" : "paid";
  const notDoneWord = row.kind === "INCOME" ? "not received" : "unpaid";

  const save = () => {
    if (!row.id) return;
    start(async () => {
      const res = await updateEntryAction(row.id!, { label, amount: Number(amount) });
      if (res.ok) {
        setEditing(false);
        setError(null);
      } else setError(res.error);
    });
  };

  if (editing) {
    return (
      <li className={`flex flex-wrap items-center gap-2 rounded-2xl bg-card-2/60 px-3 py-2.5 text-sm ${pending ? "opacity-60" : ""}`}>
        <input className="input min-w-0 flex-1 py-1.5" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Name" />
        <input
          className="input num w-28 py-1.5"
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
          onKeyDown={(e) => e.key === "Enter" && save()}
          aria-label="Amount"
        />
        <button className="btn-primary py-1.5" onClick={save} disabled={pending}>Save</button>
        <button className="btn-ghost py-1.5" onClick={() => setEditing(false)}>Cancel</button>
      </li>
    );
  }

  return (
    <li className="group flex items-center gap-3 rounded-2xl px-3 py-3 text-sm transition-colors hover:bg-card-2/60">
      {/* One-tap paid / unpaid */}
      <button
        type="button"
        role="checkbox"
        aria-checked={settled}
        onClick={() => onStatus(row, toggledStatus(row.kind, row.status))}
        title={settled ? `Mark as ${notDoneWord}` : `Mark as ${doneWord}`}
        aria-label={settled ? `Mark ${row.label} as ${notDoneWord}` : `Mark ${row.label} as ${doneWord}`}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[1.5px] transition ${
          settled ? "border-good bg-good text-bg" : "border-muted/60 hover:border-good hover:bg-good-soft"
        }`}
      >
        {settled && (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" aria-hidden="true">
            <path d="M5 12l5 5L20 7" />
          </svg>
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div className={`line-clamp-2 break-words font-medium sm:line-clamp-1 ${row.status === "OPTIONAL" || settled ? "text-muted" : ""}`}>{row.label}</div>
        {(row.category || row.projected) && (
          <div className="truncate text-xs text-muted">
            {row.projected ? "Monthly item · not saved for this month" : row.category}
          </div>
        )}
      </div>
      <span
        className={`num shrink-0 font-semibold ${row.status === "OPTIONAL" ? "text-muted line-through decoration-muted/40" : ""}`}
      >
        {formatINR(row.amount)}
      </span>
      <select
        value={row.status}
        onChange={(e) => onStatus(row, e.target.value as Status)}
        aria-label={`Status of ${row.label}`}
        className={`shrink-0 cursor-pointer appearance-none rounded-full border-0 px-3 py-1 text-center text-xs font-medium outline-none ${STATUS_STYLE[row.status]}`}
      >
        {statusesFor(row.kind).map((s) => (
          <option key={s} value={s}>
            {STATUS_LABEL[s]}
          </option>
        ))}
      </select>
      {row.id ? (
        <div className="flex shrink-0 items-center opacity-70 transition group-hover:opacity-100">
          <button className="btn-ghost px-1.5 py-1 text-muted" onClick={() => setEditing(true)} aria-label={`Edit ${row.label}`} title="Edit">
            <Pencil size={14} />
          </button>
          <button
            className="btn-ghost px-1.5 py-1 text-muted hover:text-bad"
            onClick={() => confirm(`Delete “${row.label}”?`) && onDelete(row)}
            aria-label={`Delete ${row.label}`}
            title="Delete"
          >
            <X size={15} />
          </button>
        </div>
      ) : (
        <span className="w-[60px] shrink-0" />
      )}
    </li>
  );
}

function AddRow({ month, isFuture, onError }: { month: string; isFuture: boolean; onError: (e: string | null) => void }) {
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<Kind>("EXPENSE");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState<Status>("UNPAID");

  const setKindAndStatus = (k: Kind) => {
    setKind(k);
    setStatus(k === "INCOME" ? (isFuture ? "EXPECTED" : "RECEIVED") : "UNPAID");
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !amount) return onError("Enter a name and amount.");
    start(async () => {
      const res = await addEntryAction({ month, kind, label, amount: Number(amount), status });
      if (res.ok) {
        setLabel("");
        setAmount("");
        onError(null);
      } else onError(res.error);
    });
  };

  return (
    <form onSubmit={submit} className="m-3 mt-1 flex flex-wrap items-center gap-2 rounded-[22px] bg-card-2/70 p-2 lg:m-4 lg:mt-1">
      <select className="input w-auto py-1.5" value={kind} onChange={(e) => setKindAndStatus(e.target.value as Kind)} aria-label="Type">
        <option value="EXPENSE">Expense</option>
        <option value="INCOME">Income</option>
      </select>
      <input className="input min-w-32 flex-1 py-1.5" placeholder="Name (e.g. Rent)" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Name" />
      <input
        className="input num w-28 py-1.5"
        placeholder="₹ Amount"
        inputMode="numeric"
        value={amount}
        onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
        aria-label="Amount"
      />
      <select className="input w-auto py-1.5" value={status} onChange={(e) => setStatus(e.target.value as Status)} aria-label="Status">
        {statusesFor(kind).map((s) => (
          <option key={s} value={s}>
            {STATUS_LABEL[s]}
          </option>
        ))}
      </select>
      <button className="btn-primary py-1.5" disabled={pending}>
        <Plus size={15} /> {pending ? "Adding…" : "Add"}
      </button>
    </form>
  );
}
