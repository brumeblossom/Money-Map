"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { useLiveQuery } from "dexie-react-hooks";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Heart,
  HandCoins,
  PiggyBank,
  TrendingUp,
  TrendingDown,
  Lightbulb,
  Plus,
  ArrowRight,
  Calendar,
  FileDown,
} from "lucide-react";
import { db, type CategoryRow } from "@/lib/db/dexie";
import { useEntries, useCategories, useLoans, useLoanPayments } from "@/lib/repo/hooks";
import {
  type PeriodPreset,
  getPeriodPreset,
  computeDashboardData,
  diffInDays,
  savingsBreakdown,
} from "@/lib/calc";
import { formatMoney, formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/date-field";
import { EntryModal } from "@/components/entry-modal";
import { ExportModal } from "@/components/export-modal";
import { FitAmount } from "@/components/fit-amount";
import { cn } from "@/lib/utils";
import { useCurrentUrl, createReturnUrl } from "@/lib/navigation";

const CategoryDonutChart = dynamic(
  () =>
    import("@/components/category-donut-chart").then(
      (mod) => mod.CategoryDonutChart,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground animate-pulse">
        Loading chart...
      </div>
    ),
  },
);

const CashFlowChart = dynamic(
  () =>
    import("@/components/cash-flow-chart").then((mod) => mod.CashFlowChart),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground animate-pulse">
        Loading chart...
      </div>
    ),
  },
);

const emptySubscribe = () => () => {};
function useIsMounted() {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

export function InsightsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentUrl = useCurrentUrl();

  // Period switcher state
  const periodParam = searchParams?.get("period") as PeriodPreset | null;
  const [selectedPreset, setSelectedPreset] = React.useState<PeriodPreset>(() => {
    if (periodParam && ["thisMonth", "last3Months", "last6Months", "last12Months", "custom"].includes(periodParam)) {
      return periodParam;
    }
    return "thisMonth";
  });

  const isMounted = useIsMounted();

  const today = React.useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [customRange, setCustomRange] = React.useState<{ start: string; end: string }>(() => {
    const s = searchParams?.get("start");
    const e = searchParams?.get("end");
    if (s && e) {
      return { start: s, end: e };
    }
    const currentMonth = getPeriodPreset("thisMonth", today);
    return { start: currentMonth.start, end: currentMonth.end };
  });

  // Keep URL in sync with period presets so back button / page refresh restores filters
  const handlePresetChange = (preset: PeriodPreset) => {
    setSelectedPreset(preset);
    const params = new URLSearchParams(searchParams?.toString() || "");
    if (preset === "thisMonth") {
      params.delete("period");
    } else {
      params.set("period", preset);
    }
    if (preset !== "custom") {
      params.delete("start");
      params.delete("end");
    } else {
      params.set("start", customRange.start);
      params.set("end", customRange.end);
    }
    const qs = params.toString();
    router.replace(`/insights${qs ? `?${qs}` : ""}`);
  };

  const handleCustomDateChange = (key: "start" | "end", dateStr: string) => {
    const next = { ...customRange, [key]: dateStr };
    setCustomRange(next);
    if (selectedPreset === "custom") {
      const params = new URLSearchParams(searchParams?.toString() || "");
      params.set("period", "custom");
      params.set("start", next.start);
      params.set("end", next.end);
      router.replace(`/insights?${params.toString()}`);
    }
  };

  // Compute active date period range
  const activePeriod = React.useMemo(() => {
    if (selectedPreset === "custom") {
      return customRange;
    }
    return getPeriodPreset(selectedPreset, today);
  }, [selectedPreset, customRange, today]);

  // Live queries
  const rawEntries = useEntries();
  const rawCategories = useCategories();
  const rawLoans = useLoans();
  const rawPayments = useLoanPayments();

  const entries = React.useMemo(() => rawEntries ?? [], [rawEntries]);
  const categories = React.useMemo(() => rawCategories ?? [], [rawCategories]);
  const loans = React.useMemo(() => rawLoans ?? [], [rawLoans]);
  const loanPayments = React.useMemo(() => rawPayments ?? [], [rawPayments]);

  const profile = useLiveQuery(async () => {
    const profiles = await db.profiles.toArray();
    return profiles[0] ?? null;
  });

  const currency = profile?.currency || "NGN";
  const [isExportModalOpen, setIsExportModalOpen] = React.useState(false);

  const handleExportPdf = () => {
    setIsExportModalOpen(true);
  };

  // Category map for rapid lookup
  const categoryMap = React.useMemo(() => {
    const map = new Map<string, CategoryRow>();
    for (const c of categories) {
      map.set(c.id, c);
    }
    return map;
  }, [categories]);

  // Compute all dashboard metrics pure
  const dashboardData = React.useMemo(() => {
    return computeDashboardData({
      entries,
      categories,
      loans,
      loanPayments,
      period: activePeriod,
      today,
      currency,
    });
  }, [entries, categories, loans, loanPayments, activePeriod, today, currency]);

  const {
    totals,
    leftOverChange,
    totalOwed,
    activeLoans,
    spendingByCategory,
    cashFlowSeries,
    smartTipText,
    recentEntries,
  } = dashboardData;

  // Add Entry Modal state
  const [isAddModalOpen, setIsAddModalOpen] = React.useState(false);
  const [addModalAction, setAddModalAction] = React.useState<"income" | "expense" | "giving" | "savings" | "lent">("income");

  const handleOpenAdd = (action: "income" | "expense" | "giving" | "savings" | "lent" = "income") => {
    setAddModalAction(action);
    setIsAddModalOpen(true);
  };

  // Savings Breakdown State (By platform vs By category)
  const savingsByParam = searchParams?.get("savingsBy");
  const [internalSavingsBy, setInternalSavingsBy] = React.useState<"platform" | "category">("platform");
  const savingsBy: "platform" | "category" =
    savingsByParam === "category" || savingsByParam === "platform"
      ? savingsByParam
      : internalSavingsBy;

  const handleSavingsByChange = (val: "platform" | "category") => {
    setInternalSavingsBy(val);
    const params = new URLSearchParams(searchParams?.toString() || "");
    if (val === "category") {
      params.set("savingsBy", "category");
    } else {
      params.delete("savingsBy");
    }
    const qs = params.toString();
    router.replace(`/insights${qs ? `?${qs}` : ""}`);
  };

  const savingsData = React.useMemo(() => {
    return savingsBreakdown(entries, activePeriod, savingsBy, categories);
  }, [entries, activePeriod, savingsBy, categories]);

  // Donut slice click handler -> navigate to records filtered
  const handleCategoryClick = (catId: string) => {
    const recordsPeriod = selectedPreset === "custom" ? "custom" : selectedPreset;
    const params = new URLSearchParams();
    params.set("tab", "expenses");
    if (catId !== "other") {
      params.set("category", catId);
    }
    if (recordsPeriod !== "thisMonth") {
      params.set("period", recordsPeriod);
    }
    router.push(`/records?${params.toString()}`);
  };

  // Screen reader text summaries
  const categorySrSummary = React.useMemo(() => {
    if (spendingByCategory.items.length === 0) {
      return "No expense entries recorded in this period.";
    }
    const details = spendingByCategory.items
      .map((item) => `${item.name} ${item.percent}% (${formatMoney(item.amount_minor, currency)})`)
      .join(", ");
    return `Spending by category summary: Total expenses ${formatMoney(spendingByCategory.total_minor, currency)}. Breakdown: ${details}.`;
  }, [spendingByCategory, currency]);

  const cashFlowSrSummary = React.useMemo(() => {
    return `Income versus Expenses summary: Total income ${formatMoney(totals.moneyIn, currency)}, Total direct expenses ${formatMoney(totals.expenses, currency)}, Total given ${formatMoney(totals.giving, currency)}, Total saved ${formatMoney(totals.savings, currency)}.`;
  }, [totals, currency]);

  const savingsSrSummary = React.useMemo(() => {
    if (savingsData.totalSavingsMinor === 0) {
      return "No savings entries recorded in this period.";
    }
    const rateText =
      savingsData.savingsRate !== null
        ? `Savings rate ${savingsData.savingsRate}% of income.`
        : "No income this period.";
    const mostUsedText = savingsData.mostUsed
      ? `Most used platform ${savingsData.mostUsed.name}.`
      : "";
    const rowsText = savingsData.rows
      .map(
        (r) =>
          `${r.name}: ${formatMoney(r.amount_minor, currency)}, ${r.percent}%, ${r.count} ${r.count === 1 ? "entry" : "entries"}`,
      )
      .join(". ");
    return `Savings: ${formatMoney(savingsData.totalSavingsMinor, currency)}. ${rateText} ${mostUsedText} ${rowsText}`;
  }, [savingsData, currency]);

  return (
    <div className="space-y-6 pb-20">
      {/* Page Title & Period Switcher */}
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Insights
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Financial insights, cash flow trends, and spending breakdown.
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={handleExportPdf}
            className="hidden sm:inline-flex items-center gap-2 rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
          >
            <FileDown className="size-4" />
            Export PDF
          </Button>
        </div>

        {/* Period Preset Pills */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div
              className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none"
              role="tablist"
              aria-label="Select insight time period"
            >
              {(
                [
                  { id: "thisMonth", label: "This month" },
                  { id: "last3Months", label: "3 months" },
                  { id: "last6Months", label: "6 months" },
                  { id: "last12Months", label: "12 months" },
                  { id: "custom", label: "Custom" },
                ] as const
              ).map((preset) => {
                const active = selectedPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handlePresetChange(preset.id)}
                    className={cn(
                      "rounded-xl px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer",
                      active
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={handleExportPdf}
              aria-label="Export PDF"
              className="sm:hidden size-9 rounded-xl shrink-0 cursor-pointer"
            >
              <FileDown className="size-4" />
            </Button>
          </div>

          {/* Custom Date Pickers */}
          {selectedPreset === "custom" && (
            <div
              className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-4 sm:flex-row sm:items-center animate-in fade-in-50"
              data-testid="custom-date-pickers"
            >
              <div className="flex-1">
                <DateField
                  id="custom-start-date"
                  label="From"
                  value={customRange.start}
                  onChange={(d) => handleCustomDateChange("start", d)}
                />
              </div>
              <div className="flex-1">
                <DateField
                  id="custom-end-date"
                  label="To"
                  value={customRange.end}
                  onChange={(d) => handleCustomDateChange("end", d)}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* 1. Totals Grid: Bento on desktop (xl), centered on lg, 2 cols on mobile */}
      {/* ================================================================= */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-6 xl:grid-cols-[minmax(0,2fr)_repeat(6,minmax(0,0.5fr))] xl:grid-rows-2 items-stretch">
          {/* Left over card */}
          <div
            data-testid="insights-left-over-card"
            className="col-span-2 lg:col-span-6 xl:col-start-1 xl:col-end-2 xl:row-span-2 xl:h-full relative flex flex-col justify-between overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-br from-card via-card to-muted/30 p-5 shadow-xs sm:p-6"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Left over
                </span>
                <span className="text-[11px] font-medium text-muted-foreground">
                  {formatDate(activePeriod.start)} to {formatDate(activePeriod.end)}
                </span>
              </div>

              <div className="mt-3">
                <FitAmount
                  data-testid="insights-left-over"
                  amount={formatMoney(totals.leftOver, currency)}
                  maxSize={44}
                  minSize={24}
                  className={cn(
                    "font-extrabold tracking-tight tabular-nums",
                    totals.leftOver >= 0
                      ? "text-money-income"
                      : "text-money-expense-text",
                  )}
                />
              </div>

              {/* Change vs last period badge */}
              <div className="mt-3 flex items-center gap-2">
                <div
                  data-testid="insights-left-over-change"
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    leftOverChange === "New"
                      ? "border border-border/80 bg-muted/60 text-muted-foreground"
                      : leftOverChange > 0
                        ? "border border-money-income/20 bg-secondary text-money-income"
                        : leftOverChange < 0
                          ? "border border-money-expense/20 bg-money-expense/15 text-money-expense-text"
                          : "border border-border/80 bg-muted/60 text-muted-foreground",
                  )}
                >
                  {leftOverChange === "New" ? (
                    <span>New</span>
                  ) : leftOverChange > 0 ? (
                    <>
                      <TrendingUp className="size-3" />
                      <span>+{leftOverChange}%</span>
                    </>
                  ) : leftOverChange < 0 ? (
                    <>
                      <TrendingDown className="size-3" />
                      <span>{leftOverChange}%</span>
                    </>
                  ) : (
                    <span>0%</span>
                  )}
                  <span className="text-muted-foreground font-normal">vs last period</span>
                </div>
              </div>
            </div>

            {/* Bottom 2-column line: Income and Money out (only on lg and up) */}
            <div className="hidden lg:flex flex-col mt-auto pt-4">
              <div className="border-t border-border/40 pt-3 grid grid-cols-2 gap-2">
                <div className="min-w-0">
                  <span className="block text-[12px] text-muted-foreground truncate">Income</span>
                  <FitAmount
                    amount={formatMoney(totals.moneyIn, currency)}
                    maxSize={14}
                    minSize={11}
                    className="font-semibold text-foreground"
                  />
                </div>
                <div className="min-w-0">
                  <span className="block text-[12px] text-muted-foreground truncate">Money out</span>
                  <FitAmount
                    amount={formatMoney(totals.moneyOut, currency)}
                    maxSize={14}
                    minSize={11}
                    className="font-semibold text-foreground"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Tile 1: Income */}
          <div
            data-testid="insights-tile-income-card"
            className="col-span-1 lg:col-span-2 xl:col-start-2 xl:col-span-2 xl:row-start-1 group flex flex-col justify-between rounded-2xl border border-border/60 bg-card p-4 shadow-xs transition-all hover:border-money-income/30 h-full min-w-0"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Income
              </span>
              <div className="rounded-full bg-secondary p-2 text-money-income shrink-0">
                <ArrowDownLeft className="size-4" />
              </div>
            </div>
            <div className="mt-3">
              <FitAmount
                data-testid="insights-tile-income"
                amount={formatMoney(totals.moneyIn, currency)}
                maxSize={20}
                minSize={12}
                className="font-bold tracking-tight text-foreground tabular-nums"
              />
            </div>
          </div>

          {/* Tile 2: Expenses */}
          <div
            data-testid="insights-tile-expenses-card"
            className="col-span-1 lg:col-span-2 xl:col-start-4 xl:col-span-2 xl:row-start-1 group flex flex-col justify-between rounded-2xl border border-border/60 bg-card p-4 shadow-xs transition-all hover:border-money-expense/30 h-full min-w-0"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Expenses
              </span>
              <div className="rounded-full bg-money-expense/15 p-2 text-money-expense-text shrink-0">
                <ArrowUpRight className="size-4" />
              </div>
            </div>
            <div className="mt-3">
              <FitAmount
                data-testid="insights-tile-expenses"
                amount={formatMoney(totals.expenses, currency)}
                maxSize={20}
                minSize={12}
                className="font-bold tracking-tight text-foreground tabular-nums"
              />
            </div>
          </div>

          {/* Tile 3: Giving */}
          <div
            data-testid="insights-tile-given-card"
            className="col-span-1 lg:col-span-2 xl:col-start-6 xl:col-span-2 xl:row-start-1 group flex flex-col justify-between rounded-2xl border border-border/60 bg-card p-4 shadow-xs transition-all hover:border-money-giving/30 h-full min-w-0"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Giving
              </span>
              <div className="rounded-full bg-money-giving/20 p-2 text-money-giving-text shrink-0">
                <Heart className="size-4" />
              </div>
            </div>
            <div className="mt-3">
              <FitAmount
                data-testid="insights-tile-given"
                amount={formatMoney(totals.giving, currency)}
                maxSize={20}
                minSize={12}
                className="font-bold tracking-tight text-foreground tabular-nums"
              />
            </div>
          </div>

          {/* Tile 4: Savings */}
          <div
            data-testid="insights-tile-savings-card"
            className="col-span-1 lg:col-start-2 lg:col-span-2 xl:col-start-2 xl:col-span-3 xl:row-start-2 group flex flex-col justify-between rounded-2xl border border-border/60 bg-card p-4 shadow-xs transition-all hover:border-money-savings/30 h-full min-w-0"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Savings
              </span>
              <div className="rounded-full bg-money-savings/15 p-2 text-money-savings-text shrink-0">
                <PiggyBank className="size-4" />
              </div>
            </div>
            <div className="mt-3">
              <FitAmount
                data-testid="insights-tile-savings"
                amount={formatMoney(totals.savings, currency)}
                maxSize={20}
                minSize={12}
                className="font-bold tracking-tight text-foreground tabular-nums"
              />
            </div>
          </div>

          {/* Tile 5: Money I lent */}
          <div
            data-testid="insights-tile-owed-card"
            className="col-span-2 lg:col-span-2 xl:col-start-5 xl:col-span-3 xl:row-start-2 group flex flex-col justify-between rounded-2xl border border-border/60 bg-card p-4 shadow-xs transition-all hover:border-money-lent/30 h-full min-w-0"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Money I lent
              </span>
              <div className="rounded-full bg-money-lent/15 p-2 text-money-lent-text shrink-0">
                <HandCoins className="size-4" />
              </div>
            </div>
            <div className="mt-3">
              <FitAmount
                data-testid="insights-tile-owed"
                amount={formatMoney(totalOwed, currency)}
                maxSize={20}
                minSize={12}
                className="font-bold tracking-tight text-foreground tabular-nums"
              />
            </div>
          </div>
        </div>

      {/* Main Responsive Grid: 1 column on mobile, 2 columns on desktop (>=1024px) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 items-stretch">
        {/* ================================================================= */}
        {/* 2. Spending by category: Left column on desktop (order-1)         */}
        {/* ================================================================= */}
        <div
          data-testid="insights-spending-by-category-block"
          className="col-span-1 order-1 lg:order-1 flex flex-col rounded-2xl border border-border/60 bg-card p-5 shadow-xs sm:p-6"
        >
          <div className="flex items-center justify-between border-b border-border/40 pb-3">
            <div>
              <h2 className="text-base font-bold text-foreground sm:text-lg">
                Spending by category
              </h2>
              <p className="text-xs text-muted-foreground">
                Top 5 expense categories plus Other
              </p>
            </div>
            <div className="flex items-center gap-3">
              {spendingByCategory.total_minor > 0 && (
                <span className="hidden text-xs font-semibold text-muted-foreground tabular-nums sm:inline">
                  {formatMoney(spendingByCategory.total_minor, currency)} total
                </span>
              )}
              <Link
                href={createReturnUrl(
                  selectedPreset !== "thisMonth"
                    ? `/insights/habits?period=${selectedPreset}`
                    : "/insights/habits",
                  currentUrl,
                )}
                data-testid="see-habits-link"
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary transition-colors hover:underline"
              >
                See habits
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Screen reader text summary */}
          <div className="sr-only" aria-live="polite">
            {categorySrSummary}
          </div>

          {spendingByCategory.items.length === 0 ? (
            <div
              data-testid="spending-empty-state"
              className="flex flex-1 flex-col items-center justify-center py-10 text-center"
            >
              <div className="rounded-full bg-muted/60 p-3 text-muted-foreground">
                <ArrowUpRight className="size-6" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">
                No expense entries this period
              </p>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                Add an expense to see your category breakdown and spending share.
              </p>
              <Button
                type="button"
                onClick={() => handleOpenAdd("expense")}
                data-testid="add-first-entry-button"
                className="mt-4 gap-1.5 rounded-full"
                size="sm"
              >
                <Plus className="size-4" />
                Add your first entry
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-6 pt-4">
              {/* Donut Chart */}
              <div
                className="relative h-56 w-full"
                data-testid="category-donut-chart"
                aria-hidden="true"
              >
                {isMounted ? (
                  <CategoryDonutChart
                    items={spendingByCategory.items}
                    currency={currency}
                    onCategoryClick={handleCategoryClick}
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    Loading chart...
                  </div>
                )}
              </div>

              {/* Ranked list underneath */}
              <div className="space-y-2" data-testid="category-ranked-list">
                {spendingByCategory.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleCategoryClick(item.id)}
                    data-testid={`category-row-${item.id}`}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted/50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="size-3 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="text-xs font-medium text-foreground sm:text-sm">
                        {item.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                        {item.percent}%
                      </span>
                      <span className="text-xs font-semibold text-foreground tabular-nums sm:text-sm">
                        {formatMoney(item.amount_minor, currency)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ================================================================= */}
        {/* Right column on desktop (Income vs Expenses + Smart tip)          */}
        {/* On mobile (<lg): contents lets children participate with orders   */}
        {/* ================================================================= */}
        <div className="contents lg:flex lg:flex-col lg:gap-6 lg:h-full lg:col-span-1 lg:order-1">
          {/* 3. Income vs Expenses grouped bars (order-2 on mobile) */}
          <div
            data-testid="insights-cash-flow-block"
            className="order-2 lg:order-none flex flex-col rounded-2xl border border-border/60 bg-card p-5 shadow-xs sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-border/40 pb-3">
              <div>
                <h2 className="text-base font-bold text-foreground sm:text-lg">
                  Income vs Expenses
                </h2>
                <p className="text-xs text-muted-foreground">
                  {diffInDays(activePeriod.start, activePeriod.end) <= 21
                    ? "Daily comparison"
                    : "Monthly cash flow overview"}
                </p>
              </div>
            </div>

            {/* Screen reader text summary */}
            <div className="sr-only" aria-live="polite">
              {cashFlowSrSummary}
            </div>

            {totals.moneyIn === 0 && totals.expenses === 0 ? (
              <div
                data-testid="cash-flow-empty-state"
                className="flex flex-1 flex-col items-center justify-center py-10 text-center"
              >
                <div className="rounded-full bg-muted/60 p-3 text-muted-foreground">
                  <TrendingUp className="size-6" />
                </div>
                <p className="mt-3 text-sm font-semibold text-foreground">
                  No income or expenses to compare yet
                </p>
                <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                  Record income or expenses to visualize your cash flow balance over time.
                </p>
                <Button
                  type="button"
                  onClick={() => handleOpenAdd("income")}
                  data-testid="add-first-entry-button"
                  className="mt-4 gap-1.5 rounded-full"
                  size="sm"
                >
                  <Plus className="size-4" />
                  Add your first entry
                </Button>
              </div>
            ) : (
              <div
                className="mt-4 h-64 w-full pt-2"
                data-testid="income-vs-expenses-chart"
                aria-hidden="true"
              >
                {isMounted ? (
                  <CashFlowChart data={cashFlowSeries} currency={currency} />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    Loading chart...
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 4. Smart tip card (order-5 on mobile, flex-1 on desktop so column bottom lines up) */}
          <div
            data-testid="insights-smart-tip-card"
            className="order-5 lg:order-none flex lg:flex-1 flex-col justify-center rounded-2xl border border-border/60 bg-card p-5 shadow-xs sm:p-6"
          >
            <div className="flex items-center gap-2 text-primary">
              <div className="rounded-full bg-secondary p-2 text-primary">
                <Lightbulb className="size-5" />
              </div>
              <span className="text-xs font-bold uppercase tracking-wider">
                Smart tip
              </span>
            </div>

            <div className="my-4">
              <p
                data-testid="insights-smart-tip-sentence"
                className="text-base font-semibold leading-relaxed text-foreground sm:text-lg"
              >
                {smartTipText}
              </p>
            </div>

            <div className="pt-2 text-[11px] text-muted-foreground">
              Computed on this device from your spending patterns
            </div>
          </div>
        </div>

        {/* ================================================================= */}
        {/* 5. NEW Savings Card: Left column below charts (order-4)            */}
        {/* ================================================================= */}
        <div
          data-testid="insights-savings-block"
          className="col-span-1 order-3 lg:order-2 flex flex-col rounded-2xl border border-border/60 bg-card p-5 shadow-xs sm:p-6"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border/40 pb-3">
            <div>
              <h2 className="text-base font-bold text-foreground sm:text-lg">
                Savings
              </h2>
              <p className="text-xs text-muted-foreground">
                Where your savings went this period
              </p>
            </div>
            <div className="text-right">
              <span className="text-xs font-semibold text-muted-foreground tabular-nums sm:text-sm">
                {formatMoney(savingsData.totalSavingsMinor, currency)} total
              </span>
            </div>
          </div>

          {/* Screen reader text summary */}
          <div className="sr-only" aria-live="polite">
            {savingsSrSummary}
          </div>

          {savingsData.totalSavingsMinor === 0 ? (
            /* Empty state when there are no savings in the period */
            <div
              data-testid="savings-empty-state"
              className="flex flex-1 flex-col items-center justify-center py-10 text-center"
            >
              <div className="rounded-full bg-muted/60 p-3 text-muted-foreground">
                <PiggyBank className="size-6" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">
                No savings this period
              </p>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                Record your savings and investments to track where your money grows.
              </p>
              <Button
                type="button"
                onClick={() => handleOpenAdd("savings")}
                data-testid="add-first-entry-button"
                className="mt-4 gap-1.5 rounded-full"
                size="sm"
              >
                <Plus className="size-4" />
                Add savings
              </Button>
            </div>
          ) : (
            <div className="flex flex-col">
              {/* Two stat tiles side by side under the header */}
              <div className="mt-5 grid grid-cols-2 gap-4">
                {/* Tile 1: Savings Rate */}
                <div className="p-4 rounded-xl border border-money-savings/20 bg-money-savings/[0.07] flex flex-col justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-money-savings-text/80">
                    SAVINGS RATE
                  </span>
                  <div className="mt-1.5">
                    <span className="text-[22px] font-bold text-money-savings-text leading-tight block">
                      {savingsData.savingsRate !== null ? `${savingsData.savingsRate}%` : "–"}
                    </span>
                    <span className="text-xs text-muted-foreground block mt-0.5">
                      {savingsData.savingsRate !== null ? "of your income" : "No income this period"}
                    </span>
                  </div>
                </div>

                {/* Tile 2: Most Used */}
                <div className="p-4 rounded-xl border border-money-savings/20 bg-money-savings/[0.07] flex flex-col justify-between min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-money-savings-text/80">
                    MOST USED
                  </span>
                  <div className="mt-1.5 min-w-0">
                    <span
                      title={savingsData.mostUsed?.name}
                      className="text-[22px] font-bold text-foreground leading-tight block truncate"
                    >
                      {savingsData.mostUsed?.name || "–"}
                    </span>
                    <span className="text-xs text-muted-foreground block mt-0.5 truncate">
                      {savingsData.mostUsed?.count ?? 0} of {savingsData.totalSavingsEntries} entries
                    </span>
                  </div>
                </div>
              </div>

              {/* Segmented switch: By platform | By category */}
              <div className="mt-6 flex justify-start">
                <div className="inline-flex rounded-xl bg-muted/60 p-1 border border-border/40 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => handleSavingsByChange("platform")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 transition-colors cursor-pointer",
                      savingsBy === "platform"
                        ? "bg-card text-money-savings-text shadow-xs font-bold"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    By platform
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSavingsByChange("category")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 transition-colors cursor-pointer",
                      savingsBy === "category"
                        ? "bg-card text-money-savings-text shadow-xs font-bold"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    By category
                  </button>
                </div>
              </div>

              {/* Bar list: top 5 + Other */}
              <div className="mt-5 flex flex-col gap-5">
                {savingsData.rows.map((row) => {
                  const widthPercent =
                    savingsData.maxRowAmountMinor > 0
                      ? Math.min(100, Math.max(3, (row.amount_minor / savingsData.maxRowAmountMinor) * 100))
                      : 0;

                  return (
                    <div key={row.name} className="flex flex-col">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-1.5 min-w-0 truncate pr-2">
                          <span className="text-sm font-semibold text-foreground truncate">
                            {row.name}
                          </span>
                          <span className="text-xs text-muted-foreground shrink-0">
                            {row.count} {row.count === 1 ? "entry" : "entries"}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-semibold tabular-nums text-foreground whitespace-nowrap">
                            {formatMoney(row.amount_minor, currency)}
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                            {row.percent}%
                          </span>
                        </div>
                      </div>

                      {/* 8px rounded track with plum fill */}
                      <div className="h-2 w-full rounded-full bg-muted overflow-hidden mt-1.5">
                        <div
                          className="h-full rounded-full bg-money-savings transition-all duration-300"
                          style={{ width: `${widthPercent}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* ================================================================= */}
        {/* 6. Money I lent block: Right column below charts (order-5)        */}
        {/* ================================================================= */}
        <div
          data-testid="insights-lent-block"
          className="col-span-1 order-4 lg:order-2 flex flex-col rounded-2xl border border-border/60 bg-card p-5 shadow-xs sm:p-6"
        >
          <div className="flex items-center justify-between border-b border-border/40 pb-3">
            <div>
              <h2 className="text-base font-bold text-foreground sm:text-lg">
                Money I lent
              </h2>
              <p className="text-xs text-muted-foreground">
                Active loans and expected repayment countdowns
              </p>
            </div>
            <div className="text-right">
              <span
                data-testid="insights-lent-total"
                className="text-sm font-bold text-foreground tabular-nums sm:text-base"
              >
                {formatMoney(totalOwed, currency)}
              </span>
              <p className="text-[11px] text-muted-foreground">Total owed</p>
            </div>
          </div>

          {activeLoans.length === 0 ? (
            <div
              data-testid="lent-empty-state"
              className="flex flex-1 flex-col items-center justify-center py-10 text-center"
            >
              <div className="rounded-full bg-muted/60 p-3 text-muted-foreground">
                <HandCoins className="size-6" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">
                No active loans right now
              </p>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                Track money you lent with repayment dates, reminders, and progress.
              </p>
              <Button
                type="button"
                onClick={() => handleOpenAdd("lent")}
                data-testid="add-first-entry-button"
                className="mt-4 gap-1.5 rounded-full"
                size="sm"
              >
                <Plus className="size-4" />
                Add your first entry
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-border/40 pt-1" data-testid="active-loans-list">
              {activeLoans.map((item) => {
                const { loan, total, balance, status, progressPercent, nextDate, countdown } = item;
                return (
                  <Link
                    key={loan.id}
                    href={createReturnUrl(`/lent/${loan.id}`, currentUrl)}
                    data-testid={`active-loan-${loan.id}`}
                    className="group block py-3.5 transition-colors first:pt-3 last:pb-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-foreground group-hover:text-primary">
                          {loan.counterparty}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                            status === "Overdue" && "bg-destructive/15 text-destructive",
                            status === "Due soon" && "bg-money-giving/20 text-money-giving-text",
                            status === "Active" && "bg-secondary text-secondary-foreground",
                          )}
                        >
                          {status}
                        </span>
                      </div>
                      <span className="text-sm font-bold text-foreground tabular-nums">
                        {formatMoney(balance, currency)} left
                      </span>
                    </div>

                    {/* Progress Bar */}
                    <div className="mt-2.5">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-300"
                          style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>
                          {progressPercent}% of {formatMoney(total, currency)}
                        </span>
                        {nextDate && (
                          <span className="flex items-center gap-1 font-medium">
                            <Calendar className="size-3" />
                            {formatDate(nextDate)} · {countdown}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* ================================================================= */}
        {/* 7. Recent entries: Full width at the bottom (order-7)             */}
        {/* ================================================================= */}
        <div
          data-testid="insights-recent-entries-block"
          className="col-span-1 lg:col-span-2 order-6 lg:order-3 flex flex-col rounded-2xl border border-border/60 bg-card p-5 shadow-xs sm:p-6"
        >
          <div className="flex items-center justify-between border-b border-border/40 pb-3">
            <div>
              <h2 className="text-base font-bold text-foreground sm:text-lg">
                Recent entries
              </h2>
              <p className="text-xs text-muted-foreground">
                Last entries in this period
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              <Link href={`/records?period=${selectedPreset}`}>
                See all
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>

          {recentEntries.length === 0 ? (
            <div
              data-testid="recent-entries-empty-state"
              className="flex flex-1 flex-col items-center justify-center py-10 text-center"
            >
              <div className="rounded-full bg-muted/60 p-3 text-muted-foreground">
                <Calendar className="size-6" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">
                No entries in this period
              </p>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                Add your income, expenses, gifts, or savings to see your recent transactions.
              </p>
              <Button
                type="button"
                onClick={() => handleOpenAdd("income")}
                data-testid="add-first-entry-button"
                className="mt-4 gap-1.5 rounded-full"
                size="sm"
              >
                <Plus className="size-4" />
                Add your first entry
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-border/40 pt-1" data-testid="recent-entries-list">
              {recentEntries.map((entry) => {
                const cat = categoryMap.get(entry.category_id);
                const isIncome = entry.kind === "income";
                const isSavings = entry.kind === "savings";
                const isGiving = entry.kind === "giving";
                return (
                  <Link
                    key={entry.id}
                    href={createReturnUrl(`/records/${entry.id}`, currentUrl)}
                    data-testid={`recent-entry-${entry.id}`}
                    className="flex items-center justify-between py-3 transition-colors hover:bg-muted/30 px-1 rounded-xl"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          "rounded-full p-2 text-xs shrink-0",
                          isIncome
                            ? "bg-secondary text-money-income"
                            : isSavings
                              ? "bg-money-savings/15 text-money-savings-text"
                              : isGiving
                                ? "bg-money-giving/20 text-money-giving-text"
                                : "bg-money-expense/15 text-money-expense-text",
                        )}
                      >
                        {isIncome ? (
                          <ArrowDownLeft className="size-4" />
                        ) : isSavings ? (
                          <PiggyBank className="size-4" />
                        ) : isGiving ? (
                          <Heart className="size-4" />
                        ) : (
                          <ArrowUpRight className="size-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">
                          {cat?.name || "Entry"}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {formatDate(entry.occurred_on)}
                          {entry.counterparty ? ` · ${entry.counterparty}` : ""}
                          {entry.description && !entry.counterparty ? ` · ${entry.description}` : ""}
                        </p>
                      </div>
                    </div>

                    <span
                      className={cn(
                        "shrink-0 whitespace-nowrap ml-2 text-sm font-bold tabular-nums",
                        isIncome
                          ? "text-money-income"
                          : isSavings
                            ? "text-money-savings-text"
                            : isGiving
                              ? "text-money-giving-text"
                              : "text-money-expense-text",
                      )}
                    >
                      {isSavings
                        ? formatMoney(entry.amount_minor, currency)
                        : `${isIncome ? "+" : "-"}${formatMoney(entry.amount_minor, currency)}`}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Add Entry Modal */}
      <EntryModal
        open={isAddModalOpen}
        onOpenChange={setIsAddModalOpen}
        action={addModalAction}
        currency={currency}
      />

      {/* Export PDF Modal pre-selected with insights period */}
      <ExportModal
        open={isExportModalOpen}
        onOpenChange={setIsExportModalOpen}
        initialPreset={
          selectedPreset === "thisMonth"
            ? "this_month"
            : selectedPreset === "last3Months"
              ? "last_3_months"
              : selectedPreset === "custom"
                ? "custom"
                : "this_month"
        }
        initialCustomRange={selectedPreset === "custom" ? customRange : undefined}
        currency={currency}
      />
    </div>
  );
}
