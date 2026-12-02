import { describe, expect, it } from "vitest";
import { buildTrend, formatINR, missingRecurring, projectMonth, summarize, toggledStatus, type Recurring, type Tx } from "./finance";
import { addMonths, currentMonth, isMonth } from "./month";

const E = (label: string, amount: number, status: Tx["status"]): Tx => ({ kind: "EXPENSE", label, amount, status });
const I = (label: string, amount: number, status: Tx["status"]): Tx => ({ kind: "INCOME", label, amount, status });

// The November example from the user's ChatGPT conversation.
const november: Tx[] = [
  I("Salary", 85767, "RECEIVED"),
  I("Expected repayment", 23000, "OPTIONAL"),
  E("Shaun – repayment", 8600, "PAID"),
  E("Sister – repayment", 4000, "PAID"),
  E("Shaun – food", 860, "PAID"),
  E("Avaan – shipping", 193, "PAID"),
  E("Sharon Verma", 1000, "PAID"),
  E("Rent", 17000, "UNPAID"),
  E("Sister – phone", 10000, "UNPAID"),
  E("Return flight", 7000, "UNPAID"),
  E("SIP", 2000, "UNPAID"),
  E("LIC", 5000, "UNPAID"),
  E("Insurance add-on", 14300, "UNPAID"),
  E("YouTube", 149, "UNPAID"),
  E("OpenAI", 399, "UNPAID"),
  E("Netflix", 199, "UNPAID"),
];

describe("summarize (November example)", () => {
  const s = summarize(november, 5000);
  it("matches the hand-checked totals", () => {
    expect(s.earned).toBe(85767);
    expect(s.paid).toBe(14653);
    expect(s.unpaid).toBe(56047); // ChatGPT said 66,047 — that was an addition mistake
    expect(s.totalExpenses).toBe(70700);
    expect(s.balance).toBe(15067);
    expect(s.balanceWithOptional).toBe(38067);
    expect(s.optionalIncome).toBe(23000);
  });
  it("adds the ₹5,000 buffer to what is still needed", () => {
    expect(s.needed).toBe(56047 + 5000);
    expect(s.cashInHand).toBe(85767 - 14653);
    expect(s.balanceAfterBuffer).toBe(10067);
    expect(s.shortfall).toBe(0);
  });
  it("reports a shortfall when cash does not cover unpaid + buffer", () => {
    const t = summarize([I("Salary", 10000, "RECEIVED"), E("Rent", 9000, "UNPAID")], 5000);
    expect(t.shortfall).toBe(4000);
  });
});

describe("projectMonth (next month forecast)", () => {
  const recurring: Recurring[] = [
    { id: "sal", kind: "INCOME", label: "Salary", amount: 85767, active: true },
    ...(
      [
        ["Rent", 17000],
        ["Food", 25000],
        ["SIP", 2000],
        ["LIC", 5000],
        ["YouTube", 149],
        ["OpenAI", 399],
        ["Netflix", 199],
        ["Phone recharge", 3500],
        ["Travel to work", 1500],
        ["Avaan shipping", 2500],
      ] as const
    ).map(([label, amount], i) => ({ id: `r${i}`, kind: "EXPENSE" as const, label, amount, active: true })),
    { id: "old", kind: "EXPENSE", label: "Gym", amount: 999, active: false },
  ];

  it("uses recurring items for future months", () => {
    const rows = projectMonth("2026-12", "2026-11", [], recurring);
    const s = summarize(rows, 5000);
    expect(s.totalExpenses).toBe(57247);
    expect(s.balance).toBe(28520);
    expect(s.needed).toBe(62247);
  });

  it("does not double count items already entered for that month", () => {
    const rows = projectMonth("2026-12", "2026-11", [E("rent", 18000, "PAID")], recurring);
    expect(rows.filter((r) => r.label.toLowerCase() === "rent")).toHaveLength(1);
    expect(summarize(rows, 5000).totalExpenses).toBe(57247 + 1000);
  });

  it("does not add recurring items to the current month", () => {
    expect(projectMonth("2026-11", "2026-11", november, recurring)).toHaveLength(november.length);
  });

  it("lists recurring items missing from a month", () => {
    const missing = missingRecurring([E("Rent", 17000, "UNPAID")], recurring);
    expect(missing.map((m) => m.label)).not.toContain("Rent");
    expect(missing.map((m) => m.label)).not.toContain("Gym");
    expect(missing).toHaveLength(10);
  });
});

describe("helpers", () => {
  it("formats rupees in Indian style", () => {
    expect(formatINR(85767)).toBe("₹85,767");
    expect(formatINR(123456)).toBe("₹1,23,456");
    expect(formatINR(-10933)).toBe("−₹10,933");
  });
  it("handles months", () => {
    expect(addMonths("2026-11", 1)).toBe("2026-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(isMonth("2026-13")).toBe(false);
    expect(currentMonth(new Date("2026-11-30T20:00:00Z"))).toBe("2026-12"); // already Dec 1 in India
  });
});

describe("paid / unpaid toggle", () => {
  it("flips expenses between paid and unpaid", () => {
    expect(toggledStatus("EXPENSE", "UNPAID")).toBe("PAID");
    expect(toggledStatus("EXPENSE", "PAID")).toBe("UNPAID");
    expect(toggledStatus("EXPENSE", "OPTIONAL")).toBe("PAID");
  });
  it("flips income between received and expected", () => {
    expect(toggledStatus("INCOME", "EXPECTED")).toBe("RECEIVED");
    expect(toggledStatus("INCOME", "RECEIVED")).toBe("EXPECTED");
    expect(toggledStatus("INCOME", "OPTIONAL")).toBe("RECEIVED");
  });
  it("moves money between paid and still-needed when toggled", () => {
    const rows = [I("Salary", 85767, "RECEIVED"), E("Rent", 17000, "UNPAID"), E("SIP", 2000, "UNPAID")];
    const before = summarize(rows, 5000);
    const after = summarize(
      rows.map((r) => (r.label === "Rent" ? { ...r, status: toggledStatus(r.kind, r.status) } : r)),
      5000,
    );
    expect(before.paid).toBe(0);
    expect(after.paid).toBe(17000);
    expect(after.unpaid).toBe(2000);
    expect(after.needed).toBe(2000 + 5000);
    expect(after.cashInHand).toBe(85767 - 17000);
    expect(after.balance).toBe(before.balance); // paying a planned bill doesn't change what's left
  });
  it("counts optional money once it is marked received", () => {
    const rows = [I("Salary", 85767, "RECEIVED"), I("Repayment", 23000, "OPTIONAL")];
    expect(summarize(rows, 5000).earned).toBe(85767);
    const after = rows.map((r) => (r.label === "Repayment" ? { ...r, status: toggledStatus(r.kind, r.status) } : r));
    expect(summarize(after, 5000).earned).toBe(108767);
  });
});

describe("monthly trend", () => {
  const months = ["2026-09", "2026-10", "2026-11", "2026-12"];
  const txs = [
    { ...I("Salary", 85767, "RECEIVED"), month: "2026-09" },
    { ...E("Rent", 17000, "PAID"), month: "2026-09" },
    // nothing in October
    { ...I("Salary", 85767, "RECEIVED"), month: "2026-11" },
    { ...E("Rent", 17000, "UNPAID"), month: "2026-11" },
  ];
  const recurring: Recurring[] = [
    { id: "s", kind: "INCOME", label: "Salary", amount: 85767, active: true },
    { id: "r", kind: "EXPENSE", label: "Rent", amount: 17000, active: true },
  ];
  const t = buildTrend(months, "2026-11", txs, recurring, 5000);

  it("gives totals for months with entries", () => {
    expect(t[0]).toMatchObject({ month: "2026-09", hasData: true, income: 85767, expenses: 17000, paid: 17000, left: 68767 });
    expect(t[2]).toMatchObject({ month: "2026-11", hasData: true, expenses: 17000, paid: 0 });
  });
  it("marks months with nothing entered as empty (no fake zeros)", () => {
    expect(t[1]).toEqual({
      month: "2026-10",
      hasData: false,
      isForecast: false,
      income: null,
      expenses: null,
      paid: null,
      left: null,
    });
  });
  it("forecasts next month from monthly items", () => {
    expect(t[3]).toMatchObject({ month: "2026-12", hasData: true, isForecast: true, income: 85767, expenses: 17000 });
  });
  it("a future month with no monthly items is empty", () => {
    expect(buildTrend(["2026-12"], "2026-11", [], [], 5000)[0].hasData).toBe(false);
  });
});
