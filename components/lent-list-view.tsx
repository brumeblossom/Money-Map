"use client";

import * as React from "react";
import Link from "next/link";
import { HandCoins, ChevronDown, ChevronRight, Pencil, Trash2, Calendar, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EditLoanModal } from "@/components/edit-loan-modal";
import { useLoans, useLoanPayments } from "@/lib/repo/hooks";
import { softDeleteLoan, restoreLoan, softDeleteLoanPayment, type LoanRow } from "@/lib/repo";
import { db } from "@/lib/db/dexie";
import {
  totalToGetBack,
  receivedSoFar,
  balanceLeft,
  loanStatus,
  loanProgress,
  nextExpectedDate,
  loanCountdown,
  type LoanStatus,
} from "@/lib/calc";
import { formatMoney, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useCurrentUrl, createReturnUrl } from "@/lib/navigation";

export interface LentListViewProps {
  currency?: string;
  searchQuery?: string;
  categoryId?: string;
  onAddClick?: () => void;
}

interface LoanItemWithMetrics {
  loan: LoanRow;
  total: number;
  received: number;
  balance: number;
  status: LoanStatus;
  progressPercent: number;
  nextDate: string | null;
  countdown: string;
}

export function LentListView({
  currency = "NGN",
  searchQuery = "",
  categoryId = "all",
}: LentListViewProps) {
  const currentUrl = useCurrentUrl();
  const rawLoans = useLoans();
  const rawPayments = useLoanPayments();
  const loans = React.useMemo(() => rawLoans ?? [], [rawLoans]);
  const allPayments = React.useMemo(() => rawPayments ?? [], [rawPayments]);

  const [isPaidOffExpanded, setIsPaidOffExpanded] = React.useState(false);
  const [loanToEdit, setLoanToEdit] = React.useState<LoanRow | null>(null);

  const today = React.useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Compute metrics for each loan
  const enrichedLoans: LoanItemWithMetrics[] = React.useMemo(() => {
    return loans.map((loan) => {
      const loanPayments = allPayments.filter((p) => p.loan_id === loan.id);
      const total = totalToGetBack(loan.principal_minor, loan.interest_type, loan.interest_value);
      const received = receivedSoFar(loanPayments);
      const balance = balanceLeft(total, received);
      const status = loanStatus(today, loan, loanPayments);
      const progress = loanProgress(total, received);
      const progressPercent = Math.min(100, Math.round(progress * 100));
      const nextDate = nextExpectedDate(loan, loanPayments);
      const countdown = loanCountdown(today, nextDate, status);

      return {
        loan,
        total,
        received,
        balance,
        status,
        progressPercent,
        nextDate,
        countdown,
      };
    });
  }, [loans, allPayments, today]);

  // Filter based on searchQuery and categoryId
  const filteredLoans = React.useMemo(() => {
    return enrichedLoans.filter((item) => {
      if (categoryId && categoryId !== "all" && item.loan.category_id !== categoryId) {
        return false;
      }
      if (searchQuery && searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const counterparty = (item.loan.counterparty || "").toLowerCase();
        const desc = (item.loan.description || "").toLowerCase();
        if (!counterparty.includes(q) && !desc.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [enrichedLoans, categoryId, searchQuery]);

  // Separate active loans from paid off loans
  const activeLoans = React.useMemo(() => {
    return filteredLoans.filter((item) => item.status !== "Paid off");
  }, [filteredLoans]);

  const paidOffLoans = React.useMemo(() => {
    return filteredLoans.filter((item) => item.status === "Paid off");
  }, [filteredLoans]);

  // Selection state
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [isSelectionMode, setIsSelectionMode] = React.useState<boolean>(false);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = React.useState<boolean>(false);
  const [isBulkDeleting, setIsBulkDeleting] = React.useState<boolean>(false);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setIsSelectionMode(next.size > 0);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredLoans.length) {
      setSelectedIds(new Set());
      setIsSelectionMode(false);
    } else {
      setSelectedIds(new Set(filteredLoans.map((item) => item.loan.id)));
      setIsSelectionMode(true);
    }
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setIsSelectionMode(false);
  };

  const executeBulkDeleteLoans = async () => {
    setIsBulkDeleting(true);
    try {
      const ids = Array.from(selectedIds);
      for (const loanId of ids) {
        const payments = await db.loan_payments.where("loan_id").equals(loanId).toArray();
        for (const p of payments) {
          await softDeleteLoanPayment(p.id);
        }
        await softDeleteLoan(loanId);
      }
      const count = ids.length;
      setSelectedIds(new Set());
      setIsSelectionMode(false);
      setShowBulkDeleteConfirm(false);
      toast(`${count} loans deleted`);
    } catch (err) {
      console.error("Bulk delete loans failed", err);
      toast("Failed to delete loans");
    } finally {
      setIsBulkDeleting(false);
    }
  };

  // Delete confirmation state
  const [loanToDelete, setLoanToDelete] = React.useState<LoanRow | null>(null);
  const [isDeletingLoan, setIsDeletingLoan] = React.useState(false);

  const handleDeleteLoan = (loan: LoanRow) => {
    setLoanToDelete(loan);
  };

  const confirmDeleteLoan = async () => {
    if (!loanToDelete) return;
    const loanId = loanToDelete.id;
    try {
      setIsDeletingLoan(true);
      await softDeleteLoan(loanId);
      setLoanToDelete(null);
      toast("Loan deleted", {
        duration: 5000,
        action: {
          label: "Undo",
          onClick: async () => {
            await restoreLoan(loanId);
          },
        },
      });
    } catch (err) {
      console.error("Failed to delete loan", err);
      toast("Failed to delete loan");
    } finally {
      setIsDeletingLoan(false);
    }
  };

  const handleEditLoan = (loan: LoanRow) => {
    setLoanToEdit(loan);
  };

  return (
    <div className="flex flex-col gap-6 py-2 pb-16">
      {/* Empty State */}
      {loans.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/60 bg-card/50 px-6 py-12 text-center shadow-xs">
          <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
            <HandCoins className="size-7" />
          </div>
          <h3 className="mt-4 text-base font-bold text-foreground">No loans recorded yet</h3>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Keep track of money you lend out to friends, family, or colleagues with instalment
            timelines and automated reminders.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Active Loans List */}
          {activeLoans.length > 0 ? (
            <div className="space-y-3">
              {activeLoans.map((item) => (
                <LentRowCard
                  key={item.loan.id}
                  item={item}
                  currency={currency}
                  isSelected={selectedIds.has(item.loan.id)}
                  isSelectionMode={isSelectionMode}
                  onToggleSelect={() => toggleSelect(item.loan.id)}
                  onStartSelect={() => {
                    setSelectedIds((prev) => new Set(prev).add(item.loan.id));
                    setIsSelectionMode(true);
                  }}
                  onEdit={() => handleEditLoan(item.loan)}
                  onDelete={() => handleDeleteLoan(item.loan)}
                  currentUrl={currentUrl}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-border/40 bg-card/30 p-6 text-center text-sm text-muted-foreground">
              No active loans. All recorded loans are fully paid off!
            </div>
          )}

          {/* Paid Off Section (Collapsible) */}
          {paidOffLoans.length > 0 && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setIsPaidOffExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between rounded-xl border border-border/40 bg-secondary/40 px-4 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-secondary/60 cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  {isPaidOffExpanded ? (
                    <ChevronDown className="size-4 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-4 text-muted-foreground" />
                  )}
                  <span>Paid off</span>
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-bold text-money-income">
                    {paidOffLoans.length}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground">
                  {isPaidOffExpanded ? "Hide" : "Show"}
                </span>
              </button>

              {isPaidOffExpanded && (
                <div className="mt-3 space-y-3 animate-in fade-in-0 duration-200">
                  {paidOffLoans.map((item) => (
                    <LentRowCard
                      key={item.loan.id}
                      item={item}
                      currency={currency}
                      isSelected={selectedIds.has(item.loan.id)}
                      isSelectionMode={isSelectionMode}
                      onToggleSelect={() => toggleSelect(item.loan.id)}
                      onStartSelect={() => {
                        setSelectedIds((prev) => new Set(prev).add(item.loan.id));
                        setIsSelectionMode(true);
                      }}
                      onEdit={() => handleEditLoan(item.loan)}
                      onDelete={() => handleDeleteLoan(item.loan)}
                      currentUrl={currentUrl}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Floating Selection Bar */}
      {selectedIds.size > 0 && (
        <div
          data-testid="selection-bar"
          className="fixed bottom-20 left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between rounded-2xl border border-primary/20 bg-primary px-4 py-3 text-primary-foreground shadow-2xl animate-in slide-in-from-bottom-4"
        >
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold">
              {selectedIds.size} selected
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="rounded-lg px-2.5 py-1 text-xs font-semibold text-primary-foreground/90 transition-colors hover:bg-primary-foreground/10 cursor-pointer"
            >
              {selectedIds.size === filteredLoans.length ? "Deselect all" : "Select all"}
            </button>
            <button
              type="button"
              onClick={() => setShowBulkDeleteConfirm(true)}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-primary-foreground/90 transition-colors hover:bg-destructive/20 hover:text-red-300 cursor-pointer"
            >
              <Trash2 className="size-3.5" />
              <span>Delete</span>
            </button>
            <button
              type="button"
              onClick={clearSelection}
              aria-label="Clear selection"
              className="rounded-full p-1 text-primary-foreground/90 hover:bg-primary-foreground/10 hover:text-primary-foreground cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Edit Loan Modal */}
      {loanToEdit && (
        <EditLoanModal
          open={!!loanToEdit}
          onClose={() => setLoanToEdit(null)}
          loan={loanToEdit}
          currency={currency}
        />
      )}

      {/* Delete Single Loan Confirmation Dialog */}
      {loanToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-border bg-background p-6 shadow-xl animate-in fade-in zoom-in-95">
            <h3 className="text-lg font-bold tracking-tight text-foreground">
              Delete loan?
            </h3>
            <p className="mt-2 text-sm text-muted-foreground">
              This loan and all its repayments will be removed. You can undo this within 5 seconds.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => setLoanToDelete(null)}
                disabled={isDeletingLoan}
                className="rounded-xl"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={confirmDeleteLoan}
                disabled={isDeletingLoan}
                className="rounded-xl"
              >
                {isDeletingLoan ? "Deleting..." : "Delete"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Loans Confirmation Dialog */}
      {showBulkDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-border bg-background p-6 shadow-xl animate-in fade-in zoom-in-95">
            <h3 className="text-lg font-bold tracking-tight text-foreground">
              Delete {selectedIds.size} loans?
            </h3>
            <p className="mt-2 text-sm text-muted-foreground">
              Their repayments will be deleted too. This can&apos;t be undone.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => setShowBulkDeleteConfirm(false)}
                disabled={isBulkDeleting}
                className="rounded-xl"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={executeBulkDeleteLoans}
                disabled={isBulkDeleting}
                className="rounded-xl"
              >
                {isBulkDeleting ? "Deleting..." : "Delete"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LentRowCard({
  item,
  currency,
  isSelected,
  isSelectionMode,
  onToggleSelect,
  onStartSelect,
  onEdit,
  onDelete,
  currentUrl,
}: {
  item: LoanItemWithMetrics;
  currency: string;
  isSelected: boolean;
  isSelectionMode: boolean;
  onToggleSelect: () => void;
  onStartSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  currentUrl: string;
}) {
  const { loan, total, received, balance, status, progressPercent, nextDate, countdown } = item;

  const touchStartRef = React.useRef<{ x: number; y: number; time: number } | null>(null);
  const longPressTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const didLongPressRef = React.useRef(false);

  const startLongPress = (x: number, y: number) => {
    touchStartRef.current = { x, y, time: Date.now() };
    didLongPressRef.current = false;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      didLongPressRef.current = true;
      if (typeof window !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate?.(40);
      }
      onStartSelect();
    }, 500);
  };

  const cancelLongPressOnMove = (x: number, y: number) => {
    if (!touchStartRef.current) return;
    const dx = x - touchStartRef.current.x;
    const dy = y - touchStartRef.current.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    startLongPress(touch.clientX, touch.clientY);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    cancelLongPressOnMove(touch.clientX, touch.clientY);
  };

  const handleTouchEnd = () => {
    clearLongPressTimer();
  };

  const handleCardClick = (e: React.MouseEvent) => {
    if (didLongPressRef.current) {
      e.preventDefault();
      setTimeout(() => {
        didLongPressRef.current = false;
      }, 50);
      return;
    }
    if (isSelectionMode) {
      e.preventDefault();
      onToggleSelect();
    }
  };

  return (
    <div
      data-testid="loan-row"
      data-loan-id={loan.id}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onClick={handleCardClick}
      className={cn(
        "group relative rounded-2xl border p-4.5 shadow-xs transition-all sm:p-5 select-none touch-pan-y",
        isSelected
          ? "border-primary/50 bg-primary/5"
          : "border-border/60 bg-card hover:border-border hover:shadow-sm",
      )}
    >
      <div className="flex items-start">
        {/* Checkbox (visible on desktop or in selection mode) */}
        <div
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggleSelect();
          }}
          className={cn(
            "mr-3.5 mt-1 shrink-0 items-center justify-center cursor-pointer",
            isSelectionMode ? "flex" : "hidden sm:flex",
          )}
        >
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => {}}
            data-testid="record-checkbox"
            aria-label={`Select loan ${loan.id}`}
            className="size-4 cursor-pointer rounded border-border text-primary accent-primary focus:ring-primary"
          />
        </div>

        <Link
          href={createReturnUrl(`/lent/${loan.id}`, currentUrl)}
          onClick={(e) => {
            if (isSelectionMode || didLongPressRef.current) {
              e.preventDefault();
            }
          }}
          className="block flex-1 min-w-0"
        >
          <div className="flex flex-col gap-3">
            {/* Top row: Borrower, Status badge, Balance left */}
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold tracking-tight text-foreground sm:text-lg">
                    {loan.counterparty}
                  </h3>
                  <span
                    data-testid="loan-status-badge"
                    className={cn(
                      "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider",
                      status === "Paid off" &&
                        "border-money-income/30 bg-secondary text-money-income",
                      status === "Due soon" &&
                        "border-money-giving/40 bg-money-giving/20 text-money-giving-text",
                      status === "Overdue" &&
                        "border-destructive/30 bg-destructive/15 text-destructive",
                      status === "Active" &&
                        "border-border bg-secondary text-secondary-foreground",
                    )}
                  >
                    {status}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {status === "Paid off" ? (
                    <span className="font-medium text-money-income">Paid off</span>
                  ) : nextDate ? (
                    <>
                      <Calendar className="size-3.5" />
                      <span>{formatDate(nextDate)}</span>
                      <span>•</span>
                      <span
                        className={cn(
                          "font-semibold",
                          status === "Overdue"
                            ? "text-destructive"
                            : status === "Due soon"
                              ? "text-money-giving-text"
                              : "text-foreground",
                        )}
                      >
                        {countdown}
                      </span>
                    </>
                  ) : (
                    <span>Due: {formatDate(loan.due_on)}</span>
                  )}
                </div>
              </div>

              <div className="text-right">
                <div className="text-xs text-muted-foreground">Balance left</div>
                <div className="text-base font-bold tracking-tight text-foreground sm:text-lg">
                  {formatMoney(balance, currency)}
                </div>
              </div>
            </div>

            {/* Progress Bar & Amount Summary */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{formatMoney(received, currency)} received</span>
                <span>{formatMoney(total, currency)} total</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-300",
                    status === "Paid off" ? "bg-money-income" : "bg-primary",
                  )}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          </div>
        </Link>
      </div>

      {/* Row Action Buttons: Edit and Delete */}
      <div className="mt-3 flex items-center justify-end gap-1 border-t border-border/40 pt-2.5 sm:mt-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
          aria-label="Edit loan"
          className="rounded-full text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <Pencil className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          aria-label="Delete loan"
          className="rounded-full text-muted-foreground hover:text-destructive cursor-pointer"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
