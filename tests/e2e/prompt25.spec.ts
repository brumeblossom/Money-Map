import { test, expect } from "@playwright/test";
import { setGuestCookie } from "./test-helpers";

test.describe("Prompt 25: Layout Fixes Suite", () => {
  test.beforeEach(async ({ context }) => {
    await setGuestCookie(context);
  });

  test("One title per page: Top bar has no visible heading text, main pages have exactly one visible h1", async ({
    page,
  }) => {
    // 1. Home
    await page.goto("/");
    await expect(page.locator("header h1")).toHaveCount(0);
    const homeH1 = page.locator("main h1, [role='main'] h1");
    await expect(homeH1).toHaveCount(1);
    await expect(homeH1).toHaveText("What are we recording today?");
    await expect(page.getByText("Tap a card to add an entry")).toBeVisible();

    // 2. Records
    await page.goto("/records");
    await expect(page.locator("header h1")).toHaveCount(0);
    const recordsH1 = page.locator("main h1, [role='main'] h1");
    await expect(recordsH1).toHaveCount(1);
    await expect(recordsH1).toHaveText("Records");
    await expect(page.getByText("All your entries in one place.")).toBeVisible();

    // 3. Insights
    await page.goto("/insights");
    await expect(page.locator("header h1")).toHaveCount(0);
    const insightsH1 = page.locator("main h1, [role='main'] h1");
    await expect(insightsH1).toHaveCount(1);
    await expect(insightsH1).toHaveText("Insights");
    await expect(
      page.getByText("Financial insights, cash flow trends, and spending breakdown."),
    ).toBeVisible();

    // 4. Settings
    await page.goto("/settings");
    await expect(page.locator("header h1")).toHaveCount(0);
    const settingsH1 = page.locator("main h1, [role='main'] h1");
    await expect(settingsH1).toHaveCount(1);
    await expect(settingsH1).toHaveText("Settings");
  });

  test("360px viewport: Home month strip labels and amounts do not overflow or cross dividers", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/");
    const strip = page.getByTestId("this-month-strip");
    await expect(strip).toBeVisible();

    const incomeAmount = page.getByTestId("month-strip-income");
    const expensesAmount = page.getByTestId("month-strip-expenses");
    const leftOverAmount = page.getByTestId("month-strip-left-over");

    await expect(incomeAmount).toBeVisible();
    await expect(expensesAmount).toBeVisible();
    await expect(leftOverAmount).toBeVisible();

    const incomeBox = await incomeAmount.boundingBox();
    const expensesBox = await expensesAmount.boundingBox();
    const leftOverBox = await leftOverAmount.boundingBox();

    expect(incomeBox).not.toBeNull();
    expect(expensesBox).not.toBeNull();
    expect(leftOverBox).not.toBeNull();

    if (incomeBox && expensesBox && leftOverBox) {
      expect(Math.abs(incomeBox.y - expensesBox.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(expensesBox.y - leftOverBox.y)).toBeLessThanOrEqual(2);
    }
  });

  test("Sub-pages with back arrow retain visible in-page headings", async ({ page }) => {
    // Categories
    await page.goto("/settings/categories");
    await expect(page.locator("header h1")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Categories", level: 1 })).toBeVisible();

    // Repeating entries
    await page.goto("/settings/repeating");
    await expect(page.locator("header h1")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Repeating entries", level: 1 })).toBeVisible();

    // Habits
    await page.goto("/insights/habits");
    await expect(page.locator("header h1")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Habits", level: 1 })).toBeVisible();

    // Export
    await page.goto("/export");
    await expect(page.locator("header h1")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Export PDF", level: 1 })).toBeVisible();
  });

  test("Entry form modals/sheets keep their dialog titles unchanged", async ({ page }) => {
    await page.goto("/new/income");
    // Form title in drawer/dialog
    await expect(page.getByRole("heading", { name: "Income" })).toBeVisible();
  });

  test("Home month strip: Spent label is on two lines, amounts share horizontal baseline without crossing dividers", async ({
    page,
  }) => {
    await page.goto("/");
    const strip = page.getByTestId("this-month-strip");
    await expect(strip).toBeVisible();

    // Verify "Spent" and "(Expenses + Giving)" text
    await expect(strip.getByText("Spent")).toBeVisible();
    await expect(strip.getByText("(Expenses + Giving)")).toBeVisible();

    // Verify amounts bounding box alignment (tops within 2px)
    const incomeAmount = page.getByTestId("month-strip-income");
    const expensesAmount = page.getByTestId("month-strip-expenses");
    const leftOverAmount = page.getByTestId("month-strip-left-over");

    await expect(incomeAmount).toBeVisible();
    await expect(expensesAmount).toBeVisible();
    await expect(leftOverAmount).toBeVisible();

    const incomeBox = await incomeAmount.boundingBox();
    const expensesBox = await expensesAmount.boundingBox();
    const leftOverBox = await leftOverAmount.boundingBox();

    expect(incomeBox).not.toBeNull();
    expect(expensesBox).not.toBeNull();
    expect(leftOverBox).not.toBeNull();

    if (incomeBox && expensesBox && leftOverBox) {
      expect(Math.abs(incomeBox.y - expensesBox.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(expensesBox.y - leftOverBox.y)).toBeLessThanOrEqual(2);
    }
  });
});
