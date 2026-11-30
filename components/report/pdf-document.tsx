import React from "react";
import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
  Font,
  Image,
} from "@react-pdf/renderer";
import type { ReportSnapshot } from "@/lib/report/types";
import { formatMoney } from "@/lib/format";

function isNodeEnv(): boolean {
  return typeof process !== "undefined" && Boolean(process.versions?.node);
}

function getFontPath(filename: string): string {
  if (isNodeEnv()) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const path = require("path");
      return path.join(process.cwd(), "public/fonts", filename);
    } catch {
      return `/fonts/${filename}`;
    }
  }
  return `/fonts/${filename}`;
}

let cachedBrandIcon: string | null = null;

export async function preloadPdfAssets(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    registerFonts();
    const [iconRes] = await Promise.all([
      fetch("/brand/icon-mark.png").catch(() => null),
      Font.load({ fontFamily: "Plus Jakarta Sans" }).catch(() => null),
    ]);
    if (iconRes && iconRes.ok) {
      const blob = await iconRes.blob();
      cachedBrandIcon = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => resolve("/brand/icon-mark.png");
        reader.readAsDataURL(blob);
      });
    }
  } catch {
    // Ignore preload error
  }
}

export function getBrandIconPath(): string {
  if (cachedBrandIcon) return cachedBrandIcon;
  if (isNodeEnv()) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const path = require("path");
      return path.join(process.cwd(), "public/brand/icon-mark.png");
    } catch {
      return "/brand/icon-mark.png";
    }
  }
  return "/brand/icon-mark.png";
}

let fontsRegistered = false;
export function registerFonts() {
  if (fontsRegistered) return;
  fontsRegistered = true;
  try {
    Font.register({
      family: "Plus Jakarta Sans",
      fonts: [
        { src: getFontPath("PlusJakartaSans-Regular.ttf"), fontWeight: "normal" },
        { src: getFontPath("PlusJakartaSans-SemiBold.ttf"), fontWeight: 600 },
        { src: getFontPath("PlusJakartaSans-Bold.ttf"), fontWeight: "bold" },
      ],
    });
  } catch (err) {
    console.error("Font registration error:", err);
  }
}

registerFonts();

export function getTotalValueFontSize(formattedAmount: string): number {
  const len = formattedAmount.length;
  if (len <= 10) return 12;
  if (len <= 13) return 10;
  if (len <= 16) return 8.5;
  return 7.5;
}

export function getSingleAmountFontSize(formattedAmount: string): number {
  const len = formattedAmount.length;
  if (len <= 12) return 26;
  if (len <= 15) return 22;
  if (len <= 18) return 19;
  return 16;
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 36,
    paddingBottom: 48,
    paddingHorizontal: 36,
    fontSize: 9,
    fontFamily: "Plus Jakarta Sans",
    color: "#17191C",
    backgroundColor: "#ffffff",
  },
  header: {
    marginBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: "#E3E2E8",
    borderBottomStyle: "solid",
    paddingBottom: 12,
  },
  headerTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  headerIcon: {
    width: 36,
    height: 36,
    objectFit: "contain",
  },
  logoContainer: {
    flexDirection: "row",
    alignItems: "center",
  },
  title: {
    fontSize: 18,
    fontFamily: "Plus Jakarta Sans",
    fontWeight: "bold",
    color: "#17191C",
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 10,
    color: "#5E636B",
    marginTop: 4,
  },
  totalsGrid: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 20,
  },
  totalCard: {
    flex: 1,
    backgroundColor: "#F7F6FC",
    paddingVertical: 7,
    paddingHorizontal: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#E3E2E8",
    borderStyle: "solid",
  },
  totalLabel: {
    fontSize: 7.5,
    fontFamily: "Plus Jakarta Sans",
    fontWeight: "bold",
    color: "#5E636B",
    textTransform: "uppercase",
    marginBottom: 4,
  },
  totalValue: {
    fontSize: 12,
    fontFamily: "Plus Jakarta Sans",
    fontWeight: "bold",
    color: "#17191C",
  },
  totalValueIncome: {
    color: "#1F8A63",
  },
  totalValueExpense: {
    color: "#C2412D",
  },
  totalValueSavings: {
    color: "#B03A82",
  },
  sectionTitle: {
    fontSize: 12,
    fontFamily: "Plus Jakarta Sans",
    fontWeight: "bold",
    color: "#0f172a",
    marginBottom: 8,
    marginTop: 12,
  },
  table: {
    width: "100%",
    marginBottom: 16,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
    borderBottomStyle: "solid",
    paddingVertical: 5,
    alignItems: "center",
  },
  tableHeaderRow: {
    backgroundColor: "#f8fafc",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    borderTopStyle: "solid",
    borderBottomWidth: 1,
    borderBottomColor: "#cbd5e1",
    borderBottomStyle: "solid",
    paddingVertical: 6,
  },
  th: {
    fontFamily: "Plus Jakarta Sans",
    fontWeight: "bold",
    fontSize: 8,
    color: "#475569",
    textTransform: "uppercase",
  },
  td: {
    fontSize: 8.5,
    color: "#1e293b",
  },
  colDate: { width: "16%" },
  colAction: { width: "16%" },
  colCategory: { width: "20%" },
  colDescription: { width: "30%" },
  colAmount: { width: "18%", textAlign: "right" },
  colBorrower: { width: "24%" },
  colLent: { width: "19%", textAlign: "right" },
  colReceived: { width: "19%", textAlign: "right" },
  colBalance: { width: "19%", textAlign: "right" },
  colDue: { width: "19%", textAlign: "right" },
  categoriesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 16,
  },
  categoryBadge: {
    flexDirection: "row",
    backgroundColor: "#f1f5f9",
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
    alignItems: "center",
    gap: 4,
  },
  categoryName: {
    fontFamily: "Plus Jakarta Sans",
    fontWeight: "bold",
    fontSize: 8,
    color: "#334155",
  },
  categoryAmount: {
    fontSize: 8,
    color: "#64748b",
  },
  singleAmountBox: {
    backgroundColor: "#f8fafc",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderStyle: "solid",
    padding: 16,
    alignItems: "center",
    marginBottom: 20,
  },
  singleAmount: {
    fontSize: 26,
    fontFamily: "Plus Jakarta Sans",
    fontWeight: "bold",
    color: "#0f172a",
    marginVertical: 4,
  },
  detailsList: {
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    borderTopStyle: "solid",
  },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
    borderBottomStyle: "solid",
  },
  detailLabel: {
    color: "#64748b",
    fontFamily: "Plus Jakarta Sans",
    fontWeight: "bold",
    fontSize: 9,
  },
  detailValue: {
    color: "#0f172a",
    fontSize: 9,
  },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 36,
    right: 36,
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    borderTopStyle: "solid",
    paddingTop: 8,
    fontSize: 8,
    color: "#94a3b8",
  },
});

export interface ReportPdfProps {
  snapshot: ReportSnapshot;
}

export function ReportPdfDocument({ snapshot }: ReportPdfProps) {
  if (snapshot.type === "single_entry") {
    return (
      <Document>
        <Page size="A4" style={styles.page}>
          <View style={styles.header}>
            <View style={styles.headerTop}>
              <View>
                <View style={styles.logoContainer}>
                  <Text style={styles.title}>Moneyrails</Text>
                </View>
                <Text style={styles.subtitle}>{snapshot.displayDate}</Text>
              </View>
              <Image src={getBrandIconPath()} style={styles.headerIcon} />
            </View>
          </View>

          <View style={styles.singleAmountBox}>
            <Text style={styles.totalLabel}>{snapshot.action.toUpperCase()}</Text>
            <Text
              style={[
                styles.singleAmount,
                snapshot.action === "Savings" ? { color: "#B03A82" } : {},
                {
                  fontSize: getSingleAmountFontSize(
                    formatMoney(snapshot.amount, snapshot.currency),
                  ),
                },
              ]}
              wrap={false}
            >
              {formatMoney(snapshot.amount, snapshot.currency)}
            </Text>
            <Text style={{ fontSize: 9, color: "#64748b" }}>{snapshot.category}</Text>
          </View>

          <View style={styles.detailsList}>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Action</Text>
              <Text style={styles.detailValue}>{snapshot.action}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Category</Text>
              <Text style={styles.detailValue}>{snapshot.category}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Date</Text>
              <Text style={styles.detailValue}>{snapshot.displayDate}</Text>
            </View>
            {snapshot.counterparty ? (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>
                  {snapshot.action === "Savings"
                    ? "Platform"
                    : snapshot.action === "Income"
                      ? "Source"
                      : "Recipient"}
                </Text>
                <Text style={styles.detailValue}>{snapshot.counterparty}</Text>
              </View>
            ) : null}
            {snapshot.description ? (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Description</Text>
                <Text style={styles.detailValue}>{snapshot.description}</Text>
              </View>
            ) : null}
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Repeats</Text>
              <Text style={styles.detailValue}>{snapshot.repeats}</Text>
            </View>
          </View>

          <View style={styles.footer} fixed>
            <Text>Made with Moneyrails</Text>
            <Text
              render={({ pageNumber, totalPages }) =>
                `Page ${pageNumber} of ${totalPages}`
              }
            />
          </View>
        </Page>
      </Document>
    );
  }

  if (snapshot.type === "single_loan") {
    return (
      <Document>
        <Page size="A4" style={styles.page}>
          <View style={styles.header}>
            <View style={styles.headerTop}>
              <View>
                <View style={styles.logoContainer}>
                  <Text style={styles.title}>Moneyrails</Text>
                </View>
                <Text style={styles.subtitle}>Loan to {snapshot.borrower}</Text>
              </View>
              <Image src={getBrandIconPath()} style={styles.headerIcon} />
            </View>
          </View>

          <View style={styles.totalsGrid}>
            <View style={styles.totalCard}>
              <Text style={styles.totalLabel}>AMOUNT LENT</Text>
              <Text
                style={[
                  styles.totalValue,
                  {
                    fontSize: getTotalValueFontSize(
                      formatMoney(snapshot.amountLent, snapshot.currency),
                    ),
                  },
                ]}
                wrap={false}
              >
                {formatMoney(snapshot.amountLent, snapshot.currency)}
              </Text>
            </View>
            <View style={styles.totalCard}>
              <Text style={styles.totalLabel}>RECEIVED SO FAR</Text>
              <Text
                style={[
                  styles.totalValue,
                  styles.totalValueIncome,
                  {
                    fontSize: getTotalValueFontSize(
                      formatMoney(snapshot.receivedSoFar, snapshot.currency),
                    ),
                  },
                ]}
                wrap={false}
              >
                {formatMoney(snapshot.receivedSoFar, snapshot.currency)}
              </Text>
            </View>
            <View style={styles.totalCard}>
              <Text style={styles.totalLabel}>BALANCE LEFT</Text>
              <Text
                style={[
                  styles.totalValue,
                  snapshot.balanceLeft > 0 ? styles.totalValueExpense : styles.totalValueIncome,
                  {
                    fontSize: getTotalValueFontSize(
                      formatMoney(snapshot.balanceLeft, snapshot.currency),
                    ),
                  },
                ]}
                wrap={false}
              >
                {formatMoney(snapshot.balanceLeft, snapshot.currency)}
              </Text>
            </View>
          </View>

          <View style={styles.detailsList}>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Borrower</Text>
              <Text style={styles.detailValue}>{snapshot.borrower}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Interest</Text>
              <Text style={styles.detailValue}>{snapshot.interest}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Expected back by</Text>
              <Text style={styles.detailValue}>{snapshot.expectedBackBy}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Status</Text>
              <Text style={styles.detailValue}>{snapshot.status}</Text>
            </View>
          </View>

          {snapshot.payments.length > 0 && (
            <View style={{ marginTop: 16 }}>
              <Text style={styles.sectionTitle} minPresenceAhead={140}>Repayments</Text>
              <View style={styles.table}>
                <View style={[styles.tableRow, styles.tableHeaderRow]} fixed>
                  <Text style={[styles.th, { width: "30%" }]}>Date</Text>
                  <Text style={[styles.th, { width: "40%" }]}>Note</Text>
                  <Text style={[styles.th, { width: "30%", textAlign: "right" }]}>Amount</Text>
                </View>
                {snapshot.payments.map((p) => (
                  <View key={p.id} style={styles.tableRow} wrap={false}>
                    <Text style={[styles.td, { width: "30%" }]}>{p.date}</Text>
                    <Text style={[styles.td, { width: "40%" }]}>{p.note || "—"}</Text>
                    <Text
                      style={[
                        styles.td,
                        { width: "30%", textAlign: "right", fontFamily: "Plus Jakarta Sans", fontWeight: "bold" },
                      ]}
                    >
                      +{formatMoney(p.amount, snapshot.currency)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          <View style={styles.footer} fixed>
            <Text>Made with Moneyrails</Text>
            <Text
              render={({ pageNumber, totalPages }) =>
                `Page ${pageNumber} of ${totalPages}`
              }
            />
          </View>
        </Page>
      </Document>
    );
  }

  // Period report
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        {/* Header - No user name as per Rule 13 */}
        <View style={styles.header}>
          <View style={styles.headerTop}>
            <View>
              <View style={styles.logoContainer}>
                <Text style={styles.title}>Moneyrails report</Text>
              </View>
              <Text style={styles.subtitle}>{snapshot.periodLabel}</Text>
            </View>
            <Image src={getBrandIconPath()} style={styles.headerIcon} />
          </View>
        </View>

        {/* Totals - 2 rows of 3 cards */}
        <View style={[styles.totalsGrid, { marginBottom: 8 }]}>
          <View style={styles.totalCard}>
            <Text style={styles.totalLabel}>INCOME</Text>
            <Text
              style={[
                styles.totalValue,
                styles.totalValueIncome,
                {
                  fontSize: getTotalValueFontSize(
                    formatMoney(snapshot.totals.income, snapshot.currency),
                  ),
                },
              ]}
              wrap={false}
            >
              {formatMoney(snapshot.totals.income, snapshot.currency)}
            </Text>
          </View>
          <View style={styles.totalCard}>
            <Text style={styles.totalLabel}>EXPENSES</Text>
            <Text
              style={[
                styles.totalValue,
                styles.totalValueExpense,
                {
                  fontSize: getTotalValueFontSize(
                    formatMoney(snapshot.totals.expenses, snapshot.currency),
                  ),
                },
              ]}
              wrap={false}
            >
              {formatMoney(snapshot.totals.expenses, snapshot.currency)}
            </Text>
          </View>
          <View style={styles.totalCard}>
            <Text style={styles.totalLabel}>GIVING</Text>
            <Text
              style={[
                styles.totalValue,
                {
                  fontSize: getTotalValueFontSize(
                    formatMoney(snapshot.totals.giving, snapshot.currency),
                  ),
                },
              ]}
              wrap={false}
            >
              {formatMoney(snapshot.totals.giving, snapshot.currency)}
            </Text>
          </View>
        </View>

        <View style={styles.totalsGrid}>
          <View style={styles.totalCard}>
            <Text style={styles.totalLabel}>SAVINGS</Text>
            <Text
              style={[
                styles.totalValue,
                styles.totalValueSavings,
                {
                  fontSize: getTotalValueFontSize(
                    formatMoney(snapshot.totals.savings ?? 0, snapshot.currency),
                  ),
                },
              ]}
              wrap={false}
            >
              {formatMoney(snapshot.totals.savings ?? 0, snapshot.currency)}
            </Text>
          </View>
          <View style={styles.totalCard}>
            <Text style={styles.totalLabel}>LEFT OVER</Text>
            <Text
              style={[
                styles.totalValue,
                {
                  fontSize: getTotalValueFontSize(
                    formatMoney(snapshot.totals.leftOver, snapshot.currency),
                  ),
                },
              ]}
              wrap={false}
            >
              {formatMoney(snapshot.totals.leftOver, snapshot.currency)}
            </Text>
          </View>
          <View style={styles.totalCard}>
            <Text style={styles.totalLabel}>MONEY I LENT</Text>
            <Text
              style={[
                styles.totalValue,
                {
                  fontSize: getTotalValueFontSize(
                    formatMoney(snapshot.totals.lentBalance, snapshot.currency),
                  ),
                },
              ]}
              wrap={false}
            >
              {formatMoney(snapshot.totals.lentBalance, snapshot.currency)}
            </Text>
          </View>
        </View>

        {/* Category Breakdown */}
        {snapshot.categories.filter((c) => c.action !== "savings").length > 0 && (
          <View style={{ marginBottom: 12 }}>
            <Text style={styles.sectionTitle} minPresenceAhead={60}>
              {snapshot.categories.some((c) => c.action === "savings")
                ? "Spending Categories"
                : "Category Breakdown"}
            </Text>
            <View style={styles.categoriesGrid}>
              {snapshot.categories
                .filter((c) => c.action !== "savings")
                .map((c, i) => (
                  <View key={i} style={styles.categoryBadge} wrap={false}>
                    <Text style={styles.categoryName}>{c.name}:</Text>
                    <Text style={styles.categoryAmount}>
                      {formatMoney(c.amount, snapshot.currency)} ({c.percentage}%)
                    </Text>
                  </View>
                ))}
            </View>
          </View>
        )}

        {/* Savings Categories Breakdown */}
        {snapshot.categories.filter((c) => c.action === "savings").length > 0 && (
          <View style={{ marginBottom: 12 }}>
            <Text style={styles.sectionTitle} minPresenceAhead={60}>Savings Categories</Text>
            <View style={styles.categoriesGrid}>
              {snapshot.categories
                .filter((c) => c.action === "savings")
                .map((c, i) => (
                  <View key={i} style={styles.categoryBadge} wrap={false}>
                    <Text style={styles.categoryName}>{c.name}:</Text>
                    <Text style={styles.categoryAmount}>
                      {formatMoney(c.amount, snapshot.currency)} ({c.percentage}%)
                    </Text>
                  </View>
                ))}
            </View>
          </View>
        )}

        {/* Entries Table */}
        {snapshot.entries.length > 0 && (
          <View>
            <Text style={styles.sectionTitle} minPresenceAhead={140}>Entries</Text>
            <View style={styles.table}>
              <View style={[styles.tableRow, styles.tableHeaderRow]} fixed>
                <Text style={[styles.th, styles.colDate]}>Date</Text>
                <Text style={[styles.th, styles.colAction]}>Action</Text>
                <Text style={[styles.th, styles.colCategory]}>Category</Text>
                <Text style={[styles.th, styles.colDescription]}>Description</Text>
                <Text style={[styles.th, styles.colAmount]}>Amount</Text>
              </View>
              {snapshot.entries.map((entry) => (
                <View key={entry.id} style={styles.tableRow} wrap={false}>
                  <Text style={[styles.td, styles.colDate]}>{entry.displayDate}</Text>
                  <Text style={[styles.td, styles.colAction]}>{entry.action}</Text>
                  <Text style={[styles.td, styles.colCategory]}>{entry.category}</Text>
                  <Text style={[styles.td, styles.colDescription]}>
                    {entry.description}
                  </Text>
                  <Text
                    style={[
                      styles.td,
                      styles.colAmount,
                      entry.action === "Savings"
                        ? { color: "#B03A82", fontFamily: "Plus Jakarta Sans", fontWeight: "bold" }
                        : entry.action === "Income"
                          ? { color: "#1F8A63", fontFamily: "Plus Jakarta Sans", fontWeight: "bold" }
                          : { color: "#C2412D", fontFamily: "Plus Jakarta Sans", fontWeight: "bold" },
                    ]}
                  >
                    {formatMoney(entry.amount, snapshot.currency)}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Loans Table */}
        {snapshot.loans.length > 0 && (
          <View style={{ marginTop: 10 }}>
            <Text style={styles.sectionTitle} minPresenceAhead={140}>Money I Lent</Text>
            <View style={styles.table}>
              <View style={[styles.tableRow, styles.tableHeaderRow]} fixed>
                <Text style={[styles.th, styles.colBorrower]}>Borrower</Text>
                <Text style={[styles.th, styles.colLent]}>Amount Lent</Text>
                <Text style={[styles.th, styles.colReceived]}>Received</Text>
                <Text style={[styles.th, styles.colBalance]}>Balance</Text>
                <Text style={[styles.th, styles.colDue]}>Expected By</Text>
              </View>
              {snapshot.loans.map((loan) => (
                <View key={loan.id} style={styles.tableRow} wrap={false}>
                  <Text style={[styles.td, styles.colBorrower]}>{loan.borrower}</Text>
                  <Text style={[styles.td, styles.colLent]}>
                    {formatMoney(loan.amountLent, snapshot.currency)}
                  </Text>
                  <Text style={[styles.td, styles.colReceived]}>
                    {formatMoney(loan.received, snapshot.currency)}
                  </Text>
                  <Text
                    style={[
                      styles.td,
                      styles.colBalance,
                      { fontFamily: "Plus Jakarta Sans", fontWeight: "bold" },
                    ]}
                  >
                    {formatMoney(loan.balance, snapshot.currency)}
                  </Text>
                  <Text style={[styles.td, styles.colDue]}>{loan.expectedBackBy}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Running Footer on Every Page */}
        <View style={styles.footer} fixed>
          <Text>Made with Moneyrails</Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `Page ${pageNumber} of ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
}
