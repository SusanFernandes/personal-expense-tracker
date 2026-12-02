// Integration test: runs the real chat engine + ledger against the database,
// with a fake model standing in for Grok (so no API key is needed).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { prisma } from "@/lib/db";
import { labelMatches, runChat } from "@/lib/chat/engine";
import { getMonthView, undoChanges, updateTransaction } from "@/lib/ledger";
import { addMonths, currentMonth } from "@/lib/month";

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};
let callN = 0;
const toolCall = (toolName: string, input: unknown) => ({
  content: [{ type: "tool-call" as const, toolCallId: `c${++callN}`, toolName, input: JSON.stringify(input) }],
  finishReason: { unified: "tool-calls" as const, raw: "tool_calls" },
  usage,
  warnings: [],
});
const say = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: "stop" },
  usage,
  warnings: [],
});

function model(steps: (() => Promise<unknown> | unknown)[]) {
  let i = 0;
  return new MockLanguageModelV4({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    doGenerate: (async () => steps[Math.min(i++, steps.length - 1)]()) as any,
  });
}

const cur = currentMonth();
const next = addMonths(cur, 1);
let userId = "";

beforeAll(async () => {
  const u = await prisma.user.create({ data: { name: "Test", username: `test_${Date.now()}` } });
  userId = u.id;
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

describe("chat engine", () => {
  let threadId = "";
  let firstAssistantId = "";

  it("adds entries from a casual message and saves the chat", async () => {
    const m = model([
      () =>
        toolCall("add_entries", {
          entries: [
            { month: cur, kind: "INCOME", label: "Salary", amount: 85767, status: "RECEIVED" },
            { month: cur, kind: "INCOME", label: "Expected repayment", amount: 23000, status: "OPTIONAL" },
            { month: cur, kind: "EXPENSE", label: "Shaun – repayment", amount: 8600, status: "PAID" },
            { month: cur, kind: "EXPENSE", label: "Rent", amount: 17000, status: "UNPAID" },
            { month: cur, kind: "EXPENSE", label: "Netflix", amount: 199, status: "UNPAID" },
          ],
        }),
      () => say("Saved 5 entries. You have **₹59,968** left after everything."),
    ]);
    const res = await runChat({ userId, userName: "Test", text: "salary 85767 got, rent 17k unpaid...", model: m });
    threadId = res.threadId;
    firstAssistantId = res.assistantMessage.id;

    expect(res.assistantMessage.content).toContain("Saved 5 entries");
    expect(res.assistantMessage.meta.items).toHaveLength(5);
    const snap = res.assistantMessage.meta.snapshots.find((s) => s.month === cur)!;
    expect(snap.summary.earned).toBe(85767);
    expect(snap.summary.paid).toBe(8600);
    expect(snap.summary.unpaid).toBe(17199);
    expect(snap.summary.balance).toBe(85767 - 8600 - 17199);
    expect(snap.summary.balanceWithOptional).toBe(85767 - 8600 - 17199 + 23000);
    expect(snap.summary.needed).toBe(17199 + 5000);

    // system prompt includes the date and current month
    const prompt = JSON.stringify(m.doGenerateCalls[0].prompt);
    expect(prompt).toContain(cur);

    const msgs = await prisma.chatMessage.findMany({ where: { threadId } });
    expect(msgs).toHaveLength(2);
  });

  it("updates an existing row (marks rent paid) using ids from the prompt", async () => {
    const rent = await prisma.transaction.findFirstOrThrow({ where: { userId, label: "Rent" } });
    const m = model([
      () => toolCall("update_entry", { ref: "C4", name: "Rent", status: "PAID" }),
      () => say("Marked rent as paid."),
    ]);
    const res = await runChat({ userId, userName: "Test", threadId, text: "paid rent", model: m });
    expect(res.threadId).toBe(threadId);
    const prompt = JSON.stringify(m.doGenerateCalls[0].prompt);
    expect(prompt).toContain("C4 | EXPENSE | Rent | 17000 | UNPAID"); // short row codes
    expect(prompt).not.toContain(rent.id); // long db ids are hidden from the model
    expect(prompt).toContain("salary 85767 got"); // and earlier history
    const v = await getMonthView(userId, cur);
    expect(v.summary.paid).toBe(8600 + 17000);
    expect(v.summary.unpaid).toBe(199);
    expect(res.assistantMessage.meta.items[0].summary).toContain("unpaid → paid");
  });

  it("returns tool errors to the model instead of crashing", async () => {
    const m = model([
      () => toolCall("update_entry", { ref: "C99", name: "xyz", status: "PAID" }),
      () => say("I couldn't find that entry."),
    ]);
    const res = await runChat({ userId, userName: "Test", threadId, text: "paid xyz", model: m });
    expect(res.assistantMessage.content).toContain("couldn't find");
    expect(res.assistantMessage.meta.items).toHaveLength(0);
    const secondCall = JSON.stringify(m.doGenerateCalls[1].prompt);
    expect(secondCall).toContain("Unknown entry code C99");
  });

  it("refuses to delete when the code and name don't match (wrong-row guard)", async () => {
    const m = model([
      () => toolCall("delete_entries", { items: [{ ref: "C5", name: "YouTube" }] }), // C5 is Netflix
      () => say("Couldn't find YouTube."),
    ]);
    const res = await runChat({ userId, userName: "Test", threadId, text: "remove youtube", model: m });
    expect(res.assistantMessage.meta.items).toHaveLength(0);
    expect(JSON.stringify(m.doGenerateCalls[1].prompt)).toContain('Code C5 is \\"Netflix\\", not \\"YouTube\\"');
    expect(await prisma.transaction.count({ where: { userId, label: "Netflix" } })).toBe(1);
  });

  it("saves monthly items and forecasts next month with buffer", async () => {
    const m = model([
      () =>
        toolCall("set_monthly_items", {
          items: [
            { kind: "INCOME", label: "Salary", amount: 85767 },
            { kind: "EXPENSE", label: "Rent", amount: 17000 },
            { kind: "EXPENSE", label: "Food", amount: 25000 },
            { kind: "EXPENSE", label: "SIP", amount: 2000 },
            { kind: "EXPENSE", label: "LIC", amount: 5000 },
            { kind: "EXPENSE", label: "YouTube", amount: 149 },
            { kind: "EXPENSE", label: "OpenAI", amount: 399 },
            { kind: "EXPENSE", label: "Netflix", amount: 199 },
            { kind: "EXPENSE", label: "Phone recharge", amount: 3500 },
            { kind: "EXPENSE", label: "Travel to work", amount: 1500 },
            { kind: "EXPENSE", label: "Avaan shipping", amount: 2500 },
          ],
        }),
      () => say("Saved your monthly items."),
    ]);
    await runChat({ userId, userName: "Test", threadId, text: "next month my expenses…", model: m });
    const v = await getMonthView(userId, next);
    expect(v.summary.totalExpenses).toBe(57247);
    expect(v.summary.totalIncome).toBe(85767);
    expect(v.summary.balance).toBe(28520);
    expect(v.summary.needed).toBe(57247 + 5000);
    // current month is NOT affected by monthly items
    const c = await getMonthView(userId, cur);
    expect(c.summary.totalExpenses).toBe(8600 + 17000 + 199);
  });

  it("upserts monthly items by name instead of duplicating", async () => {
    const m = model([
      () => toolCall("set_monthly_items", { items: [{ kind: "EXPENSE", label: "rent", amount: 18000 }] }),
      () => say("Rent is now 18k."),
    ]);
    await runChat({ userId, userName: "Test", threadId, text: "rent will be 18k from next month", model: m });
    const rents = await prisma.recurringItem.findMany({ where: { userId, label: { equals: "rent", mode: "insensitive" } } });
    expect(rents).toHaveLength(1);
    expect(rents[0].amount).toBe(18000);
  });

  it("what_if does not save anything", async () => {
    const before = await prisma.transaction.count({ where: { userId } });
    const m = model([
      () =>
        toolCall("what_if", {
          month: cur,
          extra: [{ kind: "EXPENSE", label: "Gold coin", amount: 16000 }],
          countOptionalIncome: true,
        }),
      () => say("You'd still have money left."),
    ]);
    const res = await runChat({ userId, userName: "Test", threadId, text: "what if gold 16k", model: m });
    expect(await prisma.transaction.count({ where: { userId } })).toBe(before);
    expect(res.assistantMessage.meta.items).toHaveLength(0);
    const toolResult = JSON.stringify(m.doGenerateCalls[1].prompt);
    // after = 85767 + 23000 (optional counted) - (8600 + 17000 + 199) - 16000
    expect(toolResult).toContain(String(85767 + 23000 - 25799 - 16000));
  });

  it("sees paid/unpaid ticks made on the website (not just via chat)", async () => {
    const netflix = await prisma.transaction.findFirstOrThrow({ where: { userId, label: "Netflix", month: cur } });
    await updateTransaction(userId, netflix.id, { status: "PAID" }); // user ticks it on the dashboard
    const m = model([() => say("Netflix is already paid.")]);
    await runChat({ userId, userName: "Test", threadId, text: "is netflix paid?", model: m });
    const prompt = JSON.stringify(m.doGenerateCalls[0].prompt);
    expect(prompt).toContain("Netflix | 199 | PAID");
    expect(prompt).toContain("always trust these lists over the chat history");
    const v = await getMonthView(userId, cur);
    expect(v.summary.paid).toBe(8600 + 17000 + 199);
    expect(v.summary.unpaid).toBe(0);
  });

  it("undo never overwrites a later website edit", async () => {
    const netflix = await prisma.transaction.findFirstOrThrow({ where: { userId, label: "Netflix", month: cur } });
    const m = model([
      () => toolCall("update_entry", { ref: "C5", name: "Netflix", status: "UNPAID" }),
      () => say("Marked Netflix unpaid."),
    ]);
    const res = await runChat({ userId, userName: "Test", threadId, text: "netflix not paid actually", model: m });
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: netflix.id } })).status).toBe("UNPAID");
    await updateTransaction(userId, netflix.id, { status: "PAID" }); // user ticks it again on the website
    const { skipped } = await undoChanges(userId, res.assistantMessage.meta.items);
    expect(skipped).toEqual(["Netflix"]);
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: netflix.id } })).status).toBe("PAID");
  });

  it("undo reverts every change from a message", async () => {
    const msg = await prisma.chatMessage.findUniqueOrThrow({ where: { id: firstAssistantId } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await undoChanges(userId, (msg.changes as any).items);
    const left = await prisma.transaction.findMany({ where: { userId, month: cur } });
    // Rent was created by the first message, so undo removes it even though it was later updated
    expect(left).toHaveLength(0);
  });

  it("cannot touch another user's entries", async () => {
    const other = await prisma.user.create({ data: { name: "Other", username: `other_${Date.now()}` } });
    try {
      const mine = await prisma.transaction.create({
        data: { userId, month: cur, kind: "EXPENSE", label: "Private", amount: 100, status: "UNPAID" },
      });
      const m = model([
        () => toolCall("delete_entries", { items: [{ ref: "C1", name: "Private" }] }),
        () => say("Not found."),
      ]);
      const res = await runChat({ userId: other.id, userName: "Other", text: "delete it", model: m });
      expect(res.assistantMessage.meta.items).toHaveLength(0);
      expect(await prisma.transaction.findUnique({ where: { id: mine.id } })).not.toBeNull();
      // and can't continue someone else's thread
      const res2 = await runChat({ userId: other.id, userName: "Other", threadId, text: "hi", model: model([() => say("hi")]) });
      expect(res2.threadId).not.toBe(threadId);
    } finally {
      await prisma.user.delete({ where: { id: other.id } });
    }
  });

  it("handles a model failure gracefully", async () => {
    const m = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("401 invalid api key");
      },
    });
    const res = await runChat({ userId, userName: "Test", threadId, text: "hello", model: m });
    expect(res.assistantMessage.content).toContain("key was rejected");
  });
});

describe("labelMatches", () => {
  it("accepts the same item written differently", () => {
    expect(labelMatches("Shaun – repayment", "shaun repayment")).toBe(true);
    expect(labelMatches("Phone recharge", "recharge")).toBe(true);
    expect(labelMatches("YouTube", "youtube premium")).toBe(true);
  });
  it("rejects a different item", () => {
    expect(labelMatches("Insurance add-on", "YouTube")).toBe(false);
    expect(labelMatches("Netflix", "rent")).toBe(false);
    expect(labelMatches("Netflix", "")).toBe(false);
  });
});
