import { ArrowDownLeft, ArrowUpRight, PiggyBank, ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/session";
import { listRecurring } from "@/lib/ledger";
import { formatINR, summarize } from "@/lib/finance";
import { MonthlyItems } from "@/components/monthly-items";
import { BufferForm } from "@/components/buffer-form";
import { Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function MonthlyPage() {
  const user = await requireUser();
  const items = await listRecurring(user.id);
  const s = summarize(
    items
      .filter((i) => i.active)
      .map((i) => ({ ...i, status: i.kind === "INCOME" ? ("EXPECTED" as const) : ("UNPAID" as const) })),
    user.buffer,
  );

  return (
    <div className="space-y-5 2xl:space-y-6">
      <div>
        <p className="eyebrow">Recurring</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl 2xl:text-5xl">Monthly items</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
          Things that repeat every month. They are used to forecast future months automatically. You can also tell the
          chat “my monthly expenses are rent 17k, food 25k…”.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 2xl:gap-5">
        <Stat label="Monthly income" value={formatINR(s.totalIncome)} tone="good" icon={<ArrowDownLeft size={17} />} />
        <Stat label="Monthly expenses" value={formatINR(s.totalExpenses)} tone="warn" icon={<ArrowUpRight size={17} />} />
        <Stat
          label={`Needed (incl. ${formatINR(s.buffer)} buffer)`}
          value={formatINR(s.totalNeeded)}
          icon={<ShieldCheck size={17} />}
        />
        <Stat
          label="Left each month"
          value={formatINR(s.balance)}
          tone={s.balance < 0 ? "bad" : "good"}
          icon={<PiggyBank size={17} />}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-12 2xl:gap-5">
        <div className="min-w-0 lg:col-span-8">
          <MonthlyItems
            items={items.map((i) => ({
              id: i.id,
              kind: i.kind,
              label: i.label,
              amount: i.amount,
              category: i.category,
              active: i.active,
            }))}
          />
        </div>
        <div className="lg:col-span-4">
          <BufferForm buffer={user.buffer} />
        </div>
      </div>
    </div>
  );
}
