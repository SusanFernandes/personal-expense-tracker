"use client";

import { useState, useTransition } from "react";
import { setBufferAction } from "@/app/(app)/actions";

export function BufferForm({ buffer }: { buffer: number }) {
  const [value, setValue] = useState(String(buffer));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <form
      className="card space-y-4 p-5 lg:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await setBufferAction(Number(value || 0));
          setMsg(res.ok ? "Saved" : res.error);
        });
      }}
    >
      <div>
        <h2 className="text-base font-semibold">Safety buffer</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          A cushion for surprise costs. It&apos;s added on top of what you still need to pay each month, so you never
          plan down to zero.
        </p>
      </div>
      <div className="flex gap-2">
        <input
          className="input num"
          inputMode="numeric"
          value={value}
          onChange={(e) => {
            setValue(e.target.value.replace(/[^\d]/g, ""));
            setMsg(null);
          }}
          aria-label="Buffer amount"
        />
        <button className="btn-primary" disabled={pending}>
          Save
        </button>
      </div>
      {msg && <p className="text-xs text-muted">{msg}</p>}
    </form>
  );
}
