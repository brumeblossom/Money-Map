import { describe, it, expect } from "vitest";
import { savingsBreakdown } from "@/lib/calc";

describe("savingsBreakdown", () => {
  const period = { start: "2026-10-01", end: "2026-10-31" };

  it("calculates rate correctly and handles zero income", () => {
    const entries = [
      {
        category_id: "c1",
        kind: "income" as const,
        amount_minor: 20000000, // ₦200,000.00
        occurred_on: "2026-10-10",
        counterparty: "Employer",
        deleted_at: null,
      },
      {
        category_id: "c2",
        kind: "savings" as const,
        amount_minor: 5000000, // ₦50,000.00
        occurred_on: "2026-10-12",
        counterparty: "PiggyVest",
        deleted_at: null,
      },
    ];

    const result = savingsBreakdown(entries, period, "platform");
    expect(result.totalIncomeMinor).toBe(20000000);
    expect(result.totalSavingsMinor).toBe(5000000);
    expect(result.savingsRate).toBe(25); // 25%

    // No income -> savingsRate is null
    const noIncomeEntries = entries.filter((e) => e.kind === "savings");
    const resultNoIncome = savingsBreakdown(noIncomeEntries, period, "platform");
    expect(resultNoIncome.savingsRate).toBeNull();
  });

  it("determines most used platform with tie rule (larger amount wins)", () => {
    const entries = [
      {
        category_id: "c1",
        kind: "savings" as const,
        amount_minor: 1000000, // ₦10,000.00
        occurred_on: "2026-10-05",
        counterparty: "Cowrywise",
        deleted_at: null,
      },
      {
        category_id: "c1",
        kind: "savings" as const,
        amount_minor: 2000000, // ₦20,000.00
        occurred_on: "2026-10-06",
        counterparty: "Cowrywise",
        deleted_at: null,
      },
      {
        category_id: "c1",
        kind: "savings" as const,
        amount_minor: 3000000, // ₦30,000.00
        occurred_on: "2026-10-07",
        counterparty: "PiggyVest",
        deleted_at: null,
      },
      {
        category_id: "c1",
        kind: "savings" as const,
        amount_minor: 4000000, // ₦40,000.00
        occurred_on: "2026-10-08",
        counterparty: "PiggyVest",
        deleted_at: null,
      },
    ];

    // Both Cowrywise and PiggyVest have 2 entries each.
    // PiggyVest has 70,000 total vs Cowrywise 30,000. PiggyVest wins the tie!
    const result = savingsBreakdown(entries, period, "platform");
    expect(result.mostUsed).toEqual({
      name: "PiggyVest",
      count: 2,
      totalCount: 4,
    });
  });

  it("handles entries with no platform as 'No platform'", () => {
    const entries = [
      {
        category_id: "c1",
        kind: "savings" as const,
        amount_minor: 500000,
        occurred_on: "2026-10-05",
        counterparty: null,
        deleted_at: null,
      },
    ];

    const result = savingsBreakdown(entries, period, "platform");
    expect(result.mostUsed).toEqual({
      name: "No platform",
      count: 1,
      totalCount: 1,
    });
  });

  it("groups platforms ignoring case and spaces and uses category name when matched", () => {
    const categories = [
      {
        id: "p1",
        name: "PiggyVest",
        scope: "savings_platform" as const,
        deleted_at: null,
      },
    ];

    const entries = [
      {
        category_id: "c1",
        kind: "savings" as const,
        amount_minor: 100000,
        occurred_on: "2026-10-01",
        counterparty: "piggy vest",
        deleted_at: null,
      },
      {
        category_id: "c1",
        kind: "savings" as const,
        amount_minor: 200000,
        occurred_on: "2026-10-02",
        counterparty: "PIGGYVEST",
        deleted_at: null,
      },
      {
        category_id: "c1",
        kind: "savings" as const,
        amount_minor: 300000,
        occurred_on: "2026-10-03",
        counterparty: "  Piggy   Vest  ",
        deleted_at: null,
      },
    ];

    const result = savingsBreakdown(entries, period, "platform", categories);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].name).toBe("PiggyVest"); // official category casing
    expect(result.rows[0].count).toBe(3);
    expect(result.rows[0].amount_minor).toBe(600000);
    expect(result.rows[0].percent).toBe(100);
  });

  it("groups top 5 and combines remaining into Other", () => {
    const entries = [
      { category_id: "c1", kind: "savings" as const, amount_minor: 6000, occurred_on: "2026-10-01", counterparty: "P1", deleted_at: null },
      { category_id: "c1", kind: "savings" as const, amount_minor: 5000, occurred_on: "2026-10-01", counterparty: "P2", deleted_at: null },
      { category_id: "c1", kind: "savings" as const, amount_minor: 4000, occurred_on: "2026-10-01", counterparty: "P3", deleted_at: null },
      { category_id: "c1", kind: "savings" as const, amount_minor: 3000, occurred_on: "2026-10-01", counterparty: "P4", deleted_at: null },
      { category_id: "c1", kind: "savings" as const, amount_minor: 2000, occurred_on: "2026-10-01", counterparty: "P5", deleted_at: null },
      { category_id: "c1", kind: "savings" as const, amount_minor: 1000, occurred_on: "2026-10-01", counterparty: "P6", deleted_at: null },
      { category_id: "c1", kind: "savings" as const, amount_minor: 500, occurred_on: "2026-10-01", counterparty: "P7", deleted_at: null },
    ];

    const result = savingsBreakdown(entries, period, "platform");
    expect(result.rows).toHaveLength(6); // top 5 + Other
    expect(result.rows[0].name).toBe("P1");
    expect(result.rows[4].name).toBe("P5");
    expect(result.rows[5].name).toBe("Other");
    expect(result.rows[5].count).toBe(2);
    expect(result.rows[5].amount_minor).toBe(1500);
  });
});
