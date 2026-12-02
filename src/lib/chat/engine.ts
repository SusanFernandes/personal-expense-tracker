// Chat → AI model (Groq) → tool calls → ledger. The model never does the maths: it only
// calls tools, and all totals come from src/lib/finance.ts.
//
// The prompt is kept small on purpose (Groq's free plan allows ~8k tokens per minute),
// and rows are referred to by short codes (C1, N2, M3) that the server maps back to
// database ids. Every edit/delete must also name the item, and the server rejects the
// call if the name doesn't match the row — so the model can't delete the wrong thing.

import { generateText, isStepCount, tool, type LanguageModel, type ModelMessage } from "ai";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { formatINR, normLabel, summarize, type Summary } from "@/lib/finance";
import {
  addRecurringToMonth,
  addTransaction,
  deleteRecurring,
  deleteTransaction,
  getMonthView,
  LedgerError,
  listRecurring,
  setBuffer,
  updateTransaction,
  upsertRecurring,
  type Change,
} from "@/lib/ledger";
import { addMonths, currentMonth, isMonth, monthLabel, todayISO } from "@/lib/month";

export type Snapshot = { month: string; label: string; summary: Summary };
export type MessageMeta = { items: Change[]; snapshots: Snapshot[] };

const KIND = z.enum(["INCOME", "EXPENSE"]);
const STATUS = z.enum(["PAID", "UNPAID", "RECEIVED", "EXPECTED", "OPTIONAL"]);
const MONTH = z.string().describe("YYYY-MM");
const REF = z.string().describe("Row code from the lists, e.g. C3");
const NAME = z.string().describe("The item's name as shown in the list (used to double-check the code)");

type RefTarget = { type: "tx" | "rec"; id: string; label: string; month?: string };
type RefMap = Map<string, RefTarget>;

/** Loose check that the name the model gave matches the row's real label. */
export function labelMatches(rowLabel: string, said: string): boolean {
  const clean = (s: string) => normLabel(s).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const a = clean(rowLabel);
  const b = clean(said);
  if (!b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const words = (s: string) => s.split(" ").filter((w) => w.length >= 3);
  const wa = words(a);
  return words(b).some((w) => wa.some((x) => x.startsWith(w) || w.startsWith(x)));
}

function shortSummary(s: Summary): string {
  return `earned ${s.earned}, expected income ${s.expectedIncome}, optional income ${s.optionalIncome} (not counted), paid ${s.paid}, unpaid ${s.unpaid}, total expenses ${s.totalExpenses}, still needed incl. buffer ${s.needed}, balance ${s.balance}, balance incl. optional ${s.balanceWithOptional}`;
}

async function buildSystemPrompt(userId: string, refs: RefMap) {
  const cur = currentMonth();
  const next = addMonths(cur, 1);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { buffer: true, name: true } });
  const [curView, nextView, recurring] = await Promise.all([
    getMonthView(userId, cur, user.buffer),
    getMonthView(userId, next, user.buffer),
    listRecurring(userId),
  ]);

  const curRows = curView.rows
    .filter((r) => r.id)
    .map((r, i) => {
      const code = `C${i + 1}`;
      refs.set(code, { type: "tx", id: r.id!, label: r.label, month: cur });
      return `${code} | ${r.kind} | ${r.label} | ${r.amount} | ${r.status}`;
    });
  const nextRows = nextView.rows
    .filter((r) => r.id)
    .map((r, i) => {
      const code = `N${i + 1}`;
      refs.set(code, { type: "tx", id: r.id!, label: r.label, month: next });
      return `${code} | ${r.kind} | ${r.label} | ${r.amount} | ${r.status}`;
    });
  const recRows = recurring.map((r, i) => {
    const code = `M${i + 1}`;
    refs.set(code, { type: "rec", id: r.id, label: r.label });
    return `${code} | ${r.kind} | ${r.label} | ${r.amount}${r.active ? "" : " | paused"}`;
  });

  return `You are Kharcha, a bookkeeping assistant in an expense-tracker app${user.name ? ` for ${user.name}` : ""}. The user types income/expenses casually; you keep records correct by CALLING TOOLS, then reply briefly.
Today ${todayISO()}. Current month ${cur}. Next month ${next}. Rupees: "23k"=23000, "1.2L"=120000.

STATUS: EXPENSE = PAID | UNPAID (to pay/planned) | OPTIONAL (maybe, not counted). INCOME = RECEIVED | EXPECTED | OPTIONAL (may not come, not counted). Defaults: expense UNPAID; income RECEIVED this month, EXPECTED later.

RULES
1. New items → add_entries (month = ${cur} unless the user names another month).
2. "paid X", "got X", corrections, removals → update_entry / delete_entries on the CURRENT month row (codes C…) unless the user names another month. Never add a duplicate of an existing row — update it.
3. Things that repeat monthly, or "next month my expenses will be…" → set_monthly_items ONLY. Do NOT add entries for future months for these: the app forecasts future months from monthly items automatically. When you set monthly items and there is no monthly Salary, also add Salary as a monthly INCOME item using this month's salary.
4. If an amount is missing but the item exists this month or as a monthly item, reuse that amount — don't ask.
5. Use the exact code AND name from the lists. If a tool returns an error, fix it or ask; never guess.
6. "What if I buy…" → what_if (saves nothing). Other months → get_month.
7. Ask one short question only when truly ambiguous.

REPLY: Never add numbers yourself — only quote numbers from tools or below. The app shows tables and totals, so no tables; 1–3 short sentences or bullets with the key figure (₹ with Indian commas, e.g. ₹85,767). Only say money is tight if shortfall > 0 or balance is below the buffer. Keep names the user used (e.g. "Sister – phone").

CURRENT DATA (live from the database — the user may have ticked items paid/unpaid or edited them on the website since earlier messages; always trust these lists over the chat history):
Buffer: ${user.buffer}
${cur} rows:
${curRows.join("\n") || "(none)"}
${cur} totals: ${shortSummary(curView.summary)}
${next} saved rows (forecast also includes monthly items):
${nextRows.join("\n") || "(none)"}
${next} forecast totals: ${shortSummary(nextView.summary)}
Monthly items:
${recRows.join("\n") || "(none)"}`;
}

function makeTools(userId: string, refs: RefMap, changes: Change[], touched: Set<string>) {
  const safe = async <T>(fn: () => Promise<T>) => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof LedgerError) return { error: e.message };
      throw e;
    }
  };
  const record = (c: Change) => {
    changes.push(c);
    if (c.entity === "transaction") {
      if ("after" in c) touched.add(c.after.month);
      if ("before" in c) touched.add(c.before.month);
    } else {
      touched.add("*");
    }
    return c.summary;
  };
  const resolve = (ref: string, name: string, type: "tx" | "rec"): RefTarget => {
    const t = refs.get(ref.trim().toUpperCase());
    if (!t || t.type !== type) {
      throw new LedgerError(`Unknown ${type === "tx" ? "entry" : "monthly item"} code ${ref}. Use a code from the lists.`);
    }
    if (!labelMatches(t.label, name)) {
      throw new LedgerError(`Code ${ref} is "${t.label}", not "${name}". Nothing changed — use the right code.`);
    }
    return t;
  };

  return {
    add_entries: tool({
      description: "Add income/expense entries.",
      inputSchema: z.object({
        entries: z
          .array(
            z.object({
              month: MONTH,
              kind: KIND,
              label: z.string().describe("Short name, e.g. Rent"),
              amount: z.number(),
              status: STATUS,
              category: z.string().optional(),
            }),
          )
          .min(1),
      }),
      execute: ({ entries }) =>
        safe(async () => {
          const done: string[] = [];
          for (const e of entries) done.push(record(await addTransaction(userId, e)));
          return { ok: true, done };
        }),
    }),

    update_entry: tool({
      description: "Change an entry: status, amount, name, month, kind or category.",
      inputSchema: z.object({
        ref: REF,
        name: NAME,
        status: STATUS.optional(),
        amount: z.number().optional(),
        newName: z.string().optional(),
        month: MONTH.optional(),
        kind: KIND.optional(),
        category: z.string().optional(),
      }),
      execute: ({ ref, name, newName, ...patch }) =>
        safe(async () => {
          const t = resolve(ref, name, "tx");
          return { ok: true, done: record(await updateTransaction(userId, t.id, { ...patch, label: newName })) };
        }),
    }),

    delete_entries: tool({
      description: "Delete entries.",
      inputSchema: z.object({ items: z.array(z.object({ ref: REF, name: NAME })).min(1) }),
      execute: ({ items }) =>
        safe(async () => {
          const targets = items.map((i) => resolve(i.ref, i.name, "tx")); // validate all first
          const done: string[] = [];
          for (const t of targets) done.push(record(await deleteTransaction(userId, t.id)));
          return { ok: true, done };
        }),
    }),

    set_monthly_items: tool({
      description: "Add or update monthly (recurring) items, matched by name. Used to forecast future months.",
      inputSchema: z.object({
        items: z.array(z.object({ kind: KIND, label: z.string(), amount: z.number(), category: z.string().optional() })).min(1),
      }),
      execute: ({ items }) =>
        safe(async () => {
          const done: string[] = [];
          for (const i of items) done.push(record(await upsertRecurring(userId, { ...i, active: true })));
          return { ok: true, done };
        }),
    }),

    remove_monthly_items: tool({
      description: "Delete monthly items.",
      inputSchema: z.object({ items: z.array(z.object({ ref: REF, name: NAME })).min(1) }),
      execute: ({ items }) =>
        safe(async () => {
          const targets = items.map((i) => resolve(i.ref, i.name, "rec"));
          const done: string[] = [];
          for (const t of targets) done.push(record(await deleteRecurring(userId, t.id)));
          return { ok: true, done };
        }),
    }),

    add_monthly_items_to_month: tool({
      description: "Copy monthly items missing from a month into it as UNPAID/EXPECTED entries. Only when the user asks.",
      inputSchema: z.object({ month: MONTH }),
      execute: ({ month }) =>
        safe(async () => {
          const cs = await addRecurringToMonth(userId, month);
          cs.forEach(record);
          return { ok: true, added: cs.length };
        }),
    }),

    set_buffer: tool({
      description: "Set the monthly safety buffer in rupees.",
      inputSchema: z.object({ amount: z.number() }),
      execute: ({ amount }) => safe(async () => ({ ok: true, done: record(await setBuffer(userId, amount)) })),
    }),

    get_month: tool({
      description: "Rows (with codes) and totals for any month.",
      inputSchema: z.object({ month: MONTH }),
      execute: ({ month }) =>
        safe(async () => {
          if (!isMonth(month)) throw new LedgerError("Use YYYY-MM");
          const v = await getMonthView(userId, month);
          const tag = `G${month.replace("-", "")}_`;
          const rows = v.rows.map((r, i) => {
            if (!r.id) return `(monthly forecast) | ${r.kind} | ${r.label} | ${r.amount} | ${r.status}`;
            const code = `${tag}${i + 1}`;
            refs.set(code, { type: "tx", id: r.id, label: r.label, month });
            return `${code} | ${r.kind} | ${r.label} | ${r.amount} | ${r.status}`;
          });
          return { month, rows, totals: shortSummary(v.summary) };
        }),
    }),

    what_if: tool({
      description: "Totals for a month as if extra items were added. Saves nothing.",
      inputSchema: z.object({
        month: MONTH,
        extra: z.array(z.object({ kind: KIND, label: z.string(), amount: z.number() })).min(1),
        countOptionalIncome: z.boolean().optional().describe("Treat OPTIONAL income as received"),
      }),
      execute: ({ month, extra, countOptionalIncome }) =>
        safe(async () => {
          if (!isMonth(month)) throw new LedgerError("Use YYYY-MM");
          const v = await getMonthView(userId, month);
          const rows = v.rows.map((r) =>
            countOptionalIncome && r.kind === "INCOME" && r.status === "OPTIONAL" ? { ...r, status: "RECEIVED" as const } : r,
          );
          const after = summarize(
            [
              ...rows,
              ...extra.map((e) => ({
                kind: e.kind,
                label: e.label,
                amount: e.amount,
                status: e.kind === "INCOME" ? ("EXPECTED" as const) : ("UNPAID" as const),
              })),
            ],
            v.summary.buffer,
          );
          return {
            before: { balance: v.summary.balance, balanceInclOptional: v.summary.balanceWithOptional },
            after: {
              balance: after.balance,
              balanceAfterBuffer: after.balanceAfterBuffer,
              shortfall: after.shortfall,
              stillNeededInclBuffer: after.needed,
            },
          };
        }),
    }),
  };
}

function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { statusCode?: number })?.statusCode;
  if (status === 429 || /rate limit|429|tokens per minute|TPM/i.test(msg)) {
    return "The AI is busy right now (free plan limit). Please wait about a minute and send that again. Nothing was changed.";
  }
  if (status === 401 || /api key/i.test(msg)) {
    return "The AI key was rejected. Check GROQ_API_KEY in your environment variables. Nothing was changed.";
  }
  return `Sorry, I couldn't reach the AI (${msg.slice(0, 160)}). Nothing was changed.`;
}

export type ChatResult = {
  threadId: string;
  userMessage: { id: string; role: "user"; content: string; createdAt: Date };
  assistantMessage: { id: string; role: "assistant"; content: string; meta: MessageMeta; createdAt: Date };
};

export async function runChat(opts: {
  userId: string;
  userName: string | null;
  threadId?: string | null;
  text: string;
  model: LanguageModel;
}): Promise<ChatResult> {
  const text = opts.text.trim().slice(0, 4000);
  if (!text) throw new LedgerError("Message is empty");

  let thread = opts.threadId
    ? await prisma.chatThread.findFirst({ where: { id: opts.threadId, userId: opts.userId } })
    : null;
  if (!thread) {
    thread = await prisma.chatThread.create({
      data: { userId: opts.userId, title: text.replace(/\s+/g, " ").slice(0, 60) },
    });
  }

  // Short history keeps requests small; the current data is always in the system prompt.
  const history = await prisma.chatMessage.findMany({
    where: { threadId: thread.id },
    orderBy: { createdAt: "desc" },
    take: 8,
  });
  const messages: ModelMessage[] = history.reverse().map((m) => {
    if (m.role === "user") return { role: "user" as const, content: m.content.slice(0, 1500) };
    const meta = m.changes as MessageMeta | null;
    const note = meta?.items?.length
      ? `\n[${m.undone ? "user UNDID these changes" : "changes saved"}: ${meta.items
          .slice(0, 12)
          .map((c) => c.summary)
          .join("; ")}]`
      : "";
    return { role: "assistant" as const, content: m.content.slice(0, 500) + note };
  });
  messages.push({ role: "user", content: text });

  const userMessage = await prisma.chatMessage.create({
    data: { threadId: thread.id, role: "user", content: text },
  });

  const changes: Change[] = [];
  const touched = new Set<string>();
  const refs: RefMap = new Map();
  let reply: string;
  try {
    const system = await buildSystemPrompt(opts.userId, refs);
    const result = await generateText({
      model: opts.model,
      system,
      messages,
      tools: makeTools(opts.userId, refs, changes, touched),
      stopWhen: isStepCount(6),
      providerOptions: { groq: { reasoningEffort: "low" } },
      maxRetries: 2,
    });
    reply = result.text.trim();
    if (!reply) reply = changes.length ? "Done — updated your records." : "Okay.";
    if (process.env.CHAT_DEBUG) {
      const tok = (u: unknown): unknown =>
        typeof u === "object" && u !== null && "total" in u ? (u as { total: unknown }).total : u;
      console.log(
        `[chat] steps=${result.steps.length} ` +
          result.steps.map((st, i) => `#${i + 1} in=${tok(st.usage?.inputTokens)} out=${tok(st.usage?.outputTokens)}`).join(" "),
      );
    }
  } catch (err) {
    console.error("chat error", err);
    reply = changes.length
      ? "I saved some changes but then hit an error talking to the AI. Check the list below and send again for anything missing."
      : friendlyError(err);
  }

  // Snapshot of the months this message affected (shown as summary chips in the chat).
  const cur = currentMonth();
  const months = touched.has("*") || touched.size === 0 ? [cur, addMonths(cur, 1)] : [...touched].sort();
  const snapshots: Snapshot[] = changes.length
    ? await Promise.all(
        months.slice(0, 3).map(async (m) => ({
          month: m,
          label: monthLabel(m),
          summary: (await getMonthView(opts.userId, m)).summary,
        })),
      )
    : [];
  const meta: MessageMeta = { items: changes, snapshots };

  const assistant = await prisma.chatMessage.create({
    data: {
      threadId: thread.id,
      role: "assistant",
      content: reply,
      changes: meta as unknown as object,
    },
  });
  await prisma.chatThread.update({ where: { id: thread.id }, data: { updatedAt: new Date() } });

  return {
    threadId: thread.id,
    userMessage: { id: userMessage.id, role: "user", content: text, createdAt: userMessage.createdAt },
    assistantMessage: { id: assistant.id, role: "assistant", content: reply, meta, createdAt: assistant.createdAt },
  };
}

export { formatINR };
