"use client";

import { useState, useTransition } from "react";
import { Pencil, Plus, X } from "lucide-react";
import {
  addRecurringAction,
  deleteRecurringAction,
  updateRecurringAction,
} from "@/app/(app)/actions";
import { formatINR, type Kind } from "@/lib/finance";

type Item = { id: string; kind: Kind; label: string; amount: number; category: string | null; active: boolean };

export function MonthlyItems({ items }: { items: Item[] }) {
  const [error, setError] = useState<string | null>(null);
  const groups: [string, Item[]][] = [
    ["Income", items.filter((i) => i.kind === "INCOME")],
    ["Expenses", items.filter((i) => i.kind === "EXPENSE")],
  ];
  return (
    <div className="card overflow-hidden">
      <div className="px-5 pb-1 pt-5 lg:px-6">
        <h2 className="text-base font-semibold">Repeats every month</h2>
      </div>
      {groups.map(([title, list]) => (
        <div key={title} className="px-2 pb-2 lg:px-3">
          <div className="mx-3 mt-3 flex justify-between border-b border-border/70 pb-2">
            <span className="eyebrow">{title}</span>
            <span className="num text-xs text-muted">
              {formatINR(list.filter((i) => i.active).reduce((a, i) => a + i.amount, 0))}
            </span>
          </div>
          {list.length === 0 ? (
            <p className="px-3 py-4 text-sm text-muted">None yet.</p>
          ) : (
            <ul className="mt-1 space-y-0.5">
              {list.map((i) => (
                <ItemRow key={i.id} item={i} onError={setError} />
              ))}
            </ul>
          )}
        </div>
      ))}
      {error && <p className="px-6 py-2 text-sm text-bad">{error}</p>}
      <AddItem onError={setError} />
    </div>
  );
}

function ItemRow({ item, onError }: { item: Item; onError: (e: string | null) => void }) {
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(item.label);
  const [amount, setAmount] = useState(String(item.amount));

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) =>
    start(async () => {
      const res = await fn();
      onError(res.ok ? null : (res.error ?? "Error"));
      if (res.ok) after?.();
    });

  return (
    <li className={`group flex flex-wrap items-center gap-3 rounded-2xl px-3 py-3 text-sm transition-colors hover:bg-card-2/60 ${pending ? "opacity-60" : ""}`}>
      {editing ? (
        <>
          <input className="input flex-1 py-1.5" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Name" />
          <input
            className="input num w-28 py-1.5"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
            aria-label="Amount"
          />
          <button
            className="btn-primary py-1.5"
            onClick={() => act(() => updateRecurringAction(item.id, { label, amount: Number(amount) }), () => setEditing(false))}
          >
            Save
          </button>
          <button className="btn-ghost py-1.5" onClick={() => setEditing(false)}>Cancel</button>
        </>
      ) : (
        <>
          <span className={`min-w-0 flex-1 truncate font-medium ${item.active ? "" : "text-muted line-through"}`}>{item.label}</span>
          <span className="num font-semibold">{formatINR(item.amount)}</span>
          <button
            className={`rounded-full px-3 py-1 text-xs font-medium ${item.active ? "bg-good-soft text-good" : "bg-card-2 text-muted"}`}
            onClick={() => act(() => updateRecurringAction(item.id, { active: !item.active }))}
            title={item.active ? "Pause (stop counting it)" : "Resume"}
          >
            {item.active ? "Active" : "Paused"}
          </button>
          <button className="btn-ghost px-1.5 py-1 text-muted" onClick={() => setEditing(true)} aria-label={`Edit ${item.label}`}><Pencil size={14} /></button>
          <button
            className="btn-ghost px-1.5 py-1 text-muted hover:text-bad"
            onClick={() => confirm(`Delete monthly item “${item.label}”?`) && act(() => deleteRecurringAction(item.id))}
            aria-label={`Delete ${item.label}`}
          >
            <X size={15} />
          </button>
        </>
      )}
    </li>
  );
}

function AddItem({ onError }: { onError: (e: string | null) => void }) {
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<Kind>("EXPENSE");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  return (
    <form
      className="m-3 mt-1 flex flex-wrap items-center gap-2 rounded-[22px] bg-card-2/70 p-2 lg:m-4 lg:mt-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!label.trim() || !amount) return onError("Enter a name and amount.");
        start(async () => {
          const res = await addRecurringAction({ kind, label, amount: Number(amount) });
          if (res.ok) {
            setLabel("");
            setAmount("");
            onError(null);
          } else onError(res.error);
        });
      }}
    >
      <select className="input w-auto py-1.5" value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="Type">
        <option value="EXPENSE">Expense</option>
        <option value="INCOME">Income</option>
      </select>
      <input className="input min-w-32 flex-1 py-1.5" placeholder="Name (e.g. SIP)" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Name" />
      <input
        className="input num w-28 py-1.5"
        placeholder="₹ Amount"
        inputMode="numeric"
        value={amount}
        onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
        aria-label="Amount"
      />
      <button className="btn-primary py-1.5" disabled={pending}><Plus size={15} /> {pending ? "Adding…" : "Add"}</button>
    </form>
  );
}
