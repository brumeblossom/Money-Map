"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "cn";
import { formatMoney } from "@/lib/format";
import type { LucideIcon } from "lucide-react";

export interface ActionCardProps {
  label: "Income" | "Expenses" | "Giving" | "Savings" | "Money I lent" | "Money in" | "Money out";
  amountMinor: number;
  currency?: string;
  icon: LucideIcon;
  href: string;
  recordsHref?: string;
  onClick?: () => void;
  className?: string;
  badge?: string;
  "data-testid"?: string;
}

export function ActionCard({
  label,
  amountMinor,
  currency = "NGN",
  icon: Icon,
  href,
  recordsHref,
  onClick,
  className,
  badge,
  "data-testid": testId,
}: ActionCardProps) {
  const router = useRouter();
  const isIncome = label === "Income" || label === "Money in";
  const isExpenses = label === "Expenses" || label === "Money out";
  const isGiving = label === "Giving";
  const isSavings = label === "Savings";

  const colorStyles = isIncome
    ? "border-money-income/35 bg-money-income/[0.07] dark:bg-money-income/[0.12] dark:border-money-income/40 hover:border-money-income/60 hover:bg-money-income/[0.11] dark:hover:bg-money-income/[0.18] hover:shadow-[0_10px_24px_-8px_var(--color-money-income)]/45 text-money-income"
    : isExpenses
      ? "border-money-expense/35 bg-money-expense/[0.07] dark:bg-money-expense/[0.12] dark:border-money-expense/40 hover:border-money-expense/60 hover:bg-money-expense/[0.11] dark:hover:bg-money-expense/[0.18] hover:shadow-[0_10px_24px_-8px_var(--color-money-expense)]/45 text-money-expense-text"
      : isGiving
        ? "border-money-giving/35 bg-money-giving/[0.07] dark:bg-money-giving/[0.12] dark:border-money-giving/40 hover:border-money-giving/60 hover:bg-money-giving/[0.11] dark:hover:bg-money-giving/[0.18] hover:shadow-[0_10px_24px_-8px_var(--color-money-giving)]/45 text-money-giving-text"
        : isSavings
          ? "border-money-savings/35 bg-money-savings/[0.07] dark:bg-money-savings/[0.12] dark:border-money-savings/40 hover:border-money-savings/60 hover:bg-money-savings/[0.11] dark:hover:bg-money-savings/[0.18] hover:shadow-[0_10px_24px_-8px_var(--color-money-savings)]/45 text-money-savings-text"
          : "border-money-lent/35 bg-money-lent/[0.07] dark:bg-money-lent/[0.12] dark:border-money-lent/40 hover:border-money-lent/60 hover:bg-money-lent/[0.11] dark:hover:bg-money-lent/[0.18] hover:shadow-[0_10px_24px_-8px_var(--color-money-lent)]/45 text-money-lent-text";

  const iconBgStyles = isIncome
    ? "bg-money-income/16 text-money-income"
    : isExpenses
      ? "bg-money-expense/16 text-money-expense-text"
      : isGiving
        ? "bg-money-giving/16 text-money-giving-text"
        : isSavings
          ? "bg-money-savings/16 text-money-savings-text"
          : "bg-money-lent/16 text-money-lent-text";

  const formattedAmount = formatMoney(amountMinor, currency);

  // Responsive font size that scales down gracefully for long amounts like ₦999,999,999.99
  const amountFontSizeClass =
    formattedAmount.length >= 15
      ? "text-xs sm:text-sm lg:text-[13px] xl:text-base"
      : formattedAmount.length >= 12
        ? "text-sm sm:text-base lg:text-sm xl:text-lg"
        : "text-base sm:text-lg lg:text-lg xl:text-xl";

  return (
    <div
      data-testid={testId}
      className={cn(
        "@container group relative flex min-h-[130px] h-full min-w-0 flex-col justify-between rounded-2xl border p-3.5 sm:p-4 shadow-xs transition-all duration-200 ease-out sm:hover:-translate-y-0.5 motion-reduce:transform-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 active:scale-[0.98] overflow-hidden",
        colorStyles,
        className,
      )}
    >
      {/* Primary Card Click Area */}
      <Link
        href={href}
        onClick={(e) => {
          if (onClick) {
            e.preventDefault();
            onClick();
          }
        }}
        aria-label={`${label}, ${formattedAmount}`}
        className="absolute inset-0 z-0"
      />

      {/* Card Header (Z-10) */}
      <div className="relative z-10 flex items-center justify-between pointer-events-none">
        <div
          className={cn(
            "flex size-10 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105 shrink-0",
            iconBgStyles,
          )}
        >
          <Icon className="size-5" />
        </div>
        <div className="flex items-center gap-1.5 pointer-events-auto">
          {recordsHref && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.push(recordsHref);
              }}
              className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-foreground/80 hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer"
              title={`View ${label} records`}
              aria-label={`View ${label} records`}
            >
              Records
            </button>
          )}
          {badge && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0">
              {badge}
            </span>
          )}
        </div>
      </div>

      {/* Card Content (Z-10) */}
      <div className="relative z-10 mt-3 flex flex-col min-w-0 pointer-events-none">
        <span className="text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground truncate">
          {label}
        </span>
        <span
          data-testid="action-card-amount"
          className={cn(
            "font-bold tracking-tight text-foreground tabular-nums min-w-0 whitespace-nowrap",
            amountFontSizeClass,
          )}
        >
          {formattedAmount}
        </span>
      </div>
    </div>
  );
}
