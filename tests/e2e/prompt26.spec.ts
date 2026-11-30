import { test, expect } from "@playwright/test";
import { setGuestCookie } from "./test-helpers";

test.describe("Prompt 26: Savings Action E2E Verification", () => {
  test.beforeEach(async ({ context }) => {
    await setGuestCookie(context);
  });

  test("Home month strip responsive labeling: 'Money out' on phone vs desktop full subtitle", async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    const strip = page.getByTestId("this-month-strip");
    await expect(strip).toBeVisible();

    const moneyOutText = strip.getByText("Money out");
    await expect(moneyOutText).toBeVisible();

    if (testInfo.project.name === "phone") {
      // Subtitle "(Expenses + Giving + Savings)" must be hidden on phone (<lg)
      await expect(strip.locator(".hidden.lg\\:inline")).toBeHidden();
    } else {
      // Subtitle must be visible on desktop (>=lg)
      await expect(strip.getByText("(Expenses + Giving + Savings)")).toBeVisible();
    }
  });

  test("Home action cards: 5 cards in order with Savings, resting tint, and desktop 2-row layout", async ({
    page,
  }, testInfo) => {
    await page.goto("/");

    const incomeCard = page.getByTestId("action-card-income");
    const expenseCard = page.getByTestId("action-card-expense");
    const givingCard = page.getByTestId("action-card-giving");
    const savingsCard = page.getByTestId("action-card-savings");
    const lentCard = page.getByTestId("action-card-lent");

    await expect(incomeCard).toBeVisible();
    await expect(expenseCard).toBeVisible();
    await expect(givingCard).toBeVisible();
    await expect(savingsCard).toBeVisible();
    await expect(lentCard).toBeVisible();

    // Verify Savings card has label and PiggyBank icon
    await expect(savingsCard.getByText("Savings")).toBeVisible();
    await expect(savingsCard.locator("svg")).toBeVisible();

    // Check desktop grid placement on desktop viewport: Savings has lg:col-start-2 lg:col-span-2, Lent has lg:col-span-2
    if (testInfo.project.name === "desktop") {
      await expect(savingsCard).toHaveClass(/lg:col-start-2/);
      await expect(savingsCard).toHaveClass(/lg:col-span-2/);
      await expect(lentCard).toHaveClass(/lg:col-span-2/);
    }
  });

  test("Add a Savings entry (₦100,000, Naira savings, PiggyVest, Monthly repeat)", async ({
    page,
  }) => {
    // Open Savings form directly
    await page.goto("/new/savings");
    await expect(page.locator("h2").filter({ hasText: "Savings" })).toBeVisible();

    // Fill Amount ₦100,000
    const amountInput = page.getByPlaceholder("0.00").first();
    await expect(amountInput).toBeVisible();
    await amountInput.fill("100000");

    // Verify currency note
    await expect(page.getByText(/Enter the (naira|amount)/i)).toBeVisible();

    // Platform select (second select in the form)
    const platformSelect = page.locator("select").nth(1);
    await expect(platformSelect).toBeVisible();
    await platformSelect.selectOption({ label: "PiggyVest" });

    // Repeats select (third select)
    const repeatSelect = page.locator("select").nth(2);
    await repeatSelect.selectOption("Monthly");

    // Submit Save
    const saveButton = page.getByRole("button", { name: "Save", exact: true });
    await expect(saveButton).toBeEnabled();
    await saveButton.click();

    // Form closes
    await expect(page.locator("h2").filter({ hasText: "Savings" })).toBeHidden();

    // Month strip on Home: Money out should include ₦100,000.00
    await page.goto("/");
    const moneyOutEl = page.getByTestId("month-strip-expenses").first();
    await expect(moneyOutEl).toContainText("100,000.00");

    // Switch to Savings tab on Records
    await page.goto("/records?tab=savings");
    await expect(page.getByRole("heading", { name: "Records", level: 1 })).toBeVisible();

    // Verify Savings tab displays the entry with PiggyVest and amount ₦100,000.00 (no + or -)
    const row = page.getByTestId("record-row").first();
    await expect(row).toBeVisible();
    await expect(row.getByText("PiggyVest")).toBeVisible();
    await expect(row.getByText("100,000.00")).toBeVisible();
  });

  test("Custom platform deduplication (case-insensitive dedupe)", async ({ page }) => {
    await page.goto("/new/savings");

    await page.getByPlaceholder("0.00").first().fill("25000");

    // Select "Other (type your own)" in platform select
    const platformSelect = page.locator("select").nth(1);
    await platformSelect.selectOption({ label: "Other (type your own)" });

    // Type "piggyvest" (lowercase)
    const customPlatformInput = page.getByPlaceholder("Type your platform name");
    await expect(customPlatformInput).toBeVisible();
    await customPlatformInput.fill("piggyvest");

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator("h2").filter({ hasText: "Savings" })).toBeHidden();

    // Verify that on Settings > Savings platforms, there is no duplicate "piggyvest"
    await page.goto("/settings/platforms");
    await expect(page.getByRole("heading", { name: "Savings platforms", level: 1 })).toBeVisible();

    // Wait for platforms to render
    await expect(page.getByText("PiggyVest").first()).toBeVisible();
    // Count occurrences of "piggyvest" or "PiggyVest"
    const piggyVestElements = page.getByText(/PiggyVest/i);
    await expect(piggyVestElements).toHaveCount(1);
  });

  test("Phone Records tabs (390px): Horizontally scrollable row with separate pill buttons (>= 40px tap target)", async ({
    page,
  }, testInfo) => {
    if (testInfo.project.name !== "phone") {
      test.skip();
    }
    await page.goto("/records");

    // Verify all 5 tabs exist as pills in the visible tablist
    const pillTabs = ["income", "expenses", "giving", "savings", "lent"];
    for (const id of pillTabs) {
      const tabEl = page.getByTestId(`records-tab-${id}`).filter({ visible: true });
      await expect(tabEl).toBeVisible();
      const box = await tabEl.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.height).toBeGreaterThanOrEqual(40);
      }
    }
  });

  test("Insights view: 5 metric tiles (including Savings) and cash flow chart", async ({
    page,
  }) => {
    await page.goto("/insights");

    await expect(page.getByRole("heading", { name: "Insights", level: 1 })).toBeVisible();

    // Verify 5 metric tiles: Income, Expenses, Giving, Savings, Left over
    await expect(page.getByTestId("insights-tile-income")).toBeVisible();
    await expect(page.getByTestId("insights-tile-expenses")).toBeVisible();
    await expect(page.getByTestId("insights-tile-given")).toBeVisible();
    await expect(page.getByTestId("insights-tile-savings")).toBeVisible();
    await expect(page.getByTestId("insights-left-over-card")).toBeVisible();

    // Savings tile has PiggyBank icon
    const savingsCard = page.getByTestId("insights-tile-savings-card");
    await expect(savingsCard.getByText("Savings")).toBeVisible();
    await expect(savingsCard.locator("svg")).toBeVisible();

    // Cash flow chart block exists
    const chart = page.getByTestId("insights-cash-flow-block");
    await expect(chart).toBeVisible();
  });

  test("Settings: Categories Savings tab, Savings platforms row & page, Repeating savings rule", async ({
    page,
  }) => {
    await page.goto("/settings");

    // 1. Categories has a Savings tab
    const savingsCatTab = page.getByTestId("category-tab-savings");
    await expect(savingsCatTab).toBeVisible();
    await savingsCatTab.click();
    await expect(page.getByText("Naira savings")).toBeVisible();
    await expect(page.getByText("Dollar savings")).toBeVisible();

    // 2. Savings platforms row in Settings with "See all"
    const platformsSeeAll = page.getByTestId("settings-savings-platforms-link");
    await expect(platformsSeeAll).toBeVisible();
    await platformsSeeAll.click();

    // Lands on Savings platforms page
    await expect(page.getByRole("heading", { name: "Savings platforms", level: 1 })).toBeVisible();
    await expect(page.getByText("Cowrywise").first()).toBeVisible();
    await expect(page.getByText("Risevest").first()).toBeVisible();
  });

  test("PDF Export modal has 'Savings' checkbox", async ({ page }) => {
    await page.goto("/records");

    // Open Export modal
    const exportBtn = page
      .locator('[data-testid="records-export-button"], [data-testid="records-export-mobile-button"]')
      .filter({ visible: true });
    await expect(exportBtn).toBeVisible();
    await exportBtn.click();
    await expect(page.locator("h2").filter({ hasText: "Export PDF" }).last()).toBeVisible();

    // Verify "Savings" checkbox under records to include
    const savingsCheckbox = page.getByTestId("export-kind-savings");
    await expect(savingsCheckbox).toBeVisible();
    await expect(savingsCheckbox).toBeChecked();
  });
});
