import type { EntryRow, CategoryRow } from "@/lib/db/dexie";
import type { DatePeriod } from "@/lib/calc";

export type SavingsBreakdownBy = "platform" | "category";

export interface SavingsBreakdownRow {
  name: string;
  count: number;
  amount_minor: number;
  percent: number;
}

export interface MostUsedPlatform {
  name: string;
  count: number;
  totalCount: number;
}

export interface SavingsBreakdownResult {
  totalSavingsMinor: number;
  totalIncomeMinor: number;
  savingsRate: number | null; // whole percentage e.g. 25, or null if income is 0
  totalSavingsEntries: number;
  mostUsed: MostUsedPlatform | null;
  rows: SavingsBreakdownRow[];
  maxRowAmountMinor: number;
}

/**
 * Normalizes a string by lowercasing and removing all whitespace.
 */
function normalizeKey(str: string): string {
  return str.toLowerCase().replace(/\s+/g, "");
}

/**
 * Computes savings metrics and breakdowns for a given period.
 */
export function savingsBreakdown(
  entries: Array<Pick<EntryRow, "category_id" | "kind" | "amount_minor" | "occurred_on" | "counterparty" | "deleted_at">>,
  period: DatePeriod,
  by: SavingsBreakdownBy = "platform",
  categories?: Array<Pick<CategoryRow, "id" | "name" | "scope" | "deleted_at">>,
): SavingsBreakdownResult {
  let totalIncomeMinor = 0;
  let totalSavingsMinor = 0;
  const periodSavingsEntries: Array<Pick<EntryRow, "category_id" | "kind" | "amount_minor" | "occurred_on" | "counterparty" | "deleted_at">> = [];

  for (const e of entries) {
    if (e.deleted_at !== null && e.deleted_at !== undefined) continue;
    if (e.occurred_on < period.start || e.occurred_on > period.end) continue;

    if (e.kind === "income") {
      totalIncomeMinor += e.amount_minor;
    } else if (e.kind === "savings") {
      totalSavingsMinor += e.amount_minor;
      periodSavingsEntries.push(e);
    }
  }

  const totalSavingsEntries = periodSavingsEntries.length;

  // Savings rate
  const savingsRate =
    totalIncomeMinor > 0
      ? Math.round((totalSavingsMinor / totalIncomeMinor) * 100)
      : null;

  // Build platform category lookup
  const platformCategories = (categories || []).filter(
    (c) => c.scope === "savings_platform" && !c.deleted_at,
  );
  const platformCatMap = new Map<string, string>();
  for (const cat of platformCategories) {
    platformCatMap.set(normalizeKey(cat.name), cat.name);
  }

  // Build category lookup
  const categoryMap = new Map<string, string>();
  for (const cat of categories || []) {
    if (!cat.deleted_at) {
      categoryMap.set(cat.id, cat.name);
    }
  }

  // 1. Compute MOST USED platform across all savings entries in this period
  // Entries with no platform count as "No platform"
  interface PlatformStats {
    displayName: string;
    count: number;
    amount_minor: number;
  }
  const platformGroups = new Map<string, PlatformStats>();

  for (const entry of periodSavingsEntries) {
    const raw = (entry.counterparty || "").trim();
    const key = raw ? normalizeKey(raw) : "__no_platform__";
    const displayName = raw
      ? platformCatMap.get(key) || raw
      : "No platform";

    const existing = platformGroups.get(key);
    if (existing) {
      existing.count += 1;
      existing.amount_minor += entry.amount_minor;
    } else {
      platformGroups.set(key, {
        displayName,
        count: 1,
        amount_minor: entry.amount_minor,
      });
    }
  }

  let mostUsed: MostUsedPlatform | null = null;
  if (totalSavingsEntries > 0 && platformGroups.size > 0) {
    const sortedPlatforms = Array.from(platformGroups.values()).sort((a, b) => {
      if (b.count !== a.count) {
        return b.count - a.count; // most entries first
      }
      return b.amount_minor - a.amount_minor; // tie: larger amount first
    });

    const topPlatform = sortedPlatforms[0];
    mostUsed = {
      name: topPlatform.displayName,
      count: topPlatform.count,
      totalCount: totalSavingsEntries,
    };
  }

  // 2. Compute rows (by platform or by category)
  interface GroupAccumulator {
    name: string;
    count: number;
    amount_minor: number;
  }
  const breakdownGroups = new Map<string, GroupAccumulator>();

  if (by === "platform") {
    for (const [key, val] of platformGroups.entries()) {
      breakdownGroups.set(key, {
        name: val.displayName,
        count: val.count,
        amount_minor: val.amount_minor,
      });
    }
  } else {
    // By category
    for (const entry of periodSavingsEntries) {
      const catId = entry.category_id;
      const catName = categoryMap.get(catId) || "Other";
      const key = catId || catName;

      const existing = breakdownGroups.get(key);
      if (existing) {
        existing.count += 1;
        existing.amount_minor += entry.amount_minor;
      } else {
        breakdownGroups.set(key, {
          name: catName,
          count: 1,
          amount_minor: entry.amount_minor,
        });
      }
    }
  }

  // Sort groups descending by amount_minor, tie: by count descending
  const sortedRows = Array.from(breakdownGroups.values()).sort((a, b) => {
    if (b.amount_minor !== a.amount_minor) {
      return b.amount_minor - a.amount_minor;
    }
    return b.count - a.count;
  });

  const top5 = sortedRows.slice(0, 5);
  const remaining = sortedRows.slice(5);

  const rows: SavingsBreakdownRow[] = top5.map((r) => ({
    name: r.name,
    count: r.count,
    amount_minor: r.amount_minor,
    percent: totalSavingsMinor > 0 ? Math.round((r.amount_minor / totalSavingsMinor) * 100) : 0,
  }));

  if (remaining.length > 0) {
    const otherAmount = remaining.reduce((acc, curr) => acc + curr.amount_minor, 0);
    const otherCount = remaining.reduce((acc, curr) => acc + curr.count, 0);
    rows.push({
      name: "Other",
      count: otherCount,
      amount_minor: otherAmount,
      percent: totalSavingsMinor > 0 ? Math.round((otherAmount / totalSavingsMinor) * 100) : 0,
    });
  }

  const maxRowAmountMinor = rows.length > 0
    ? Math.max(...rows.map((r) => r.amount_minor))
    : 0;

  return {
    totalSavingsMinor,
    totalIncomeMinor,
    savingsRate,
    totalSavingsEntries,
    mostUsed,
    rows,
    maxRowAmountMinor,
  };
}
