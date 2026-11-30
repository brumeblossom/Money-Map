import { test, expect } from "@playwright/test";
import { setGuestCookie } from "./test-helpers";

test.describe("Prompt 26b: Savings Tab Filter, FitAmount, Insights Bento Layout & Savings Breakdown", () => {
  test.beforeEach(async ({ context }) => {
    await setGuestCookie(context);
  });

  test("1. Records: Each tab shows ONLY its own kind and categories; Savings total = savings only", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await page.waitForFunction("Boolean(window.__db)");

    // Seed one of each kind (income, expense, giving, savings) + 1 loan + categories
    await page.evaluate(`
      (async () => {
        const now = new Date().toISOString();
        const today = now.slice(0, 10);

        await window.__db.entries.clear();
        await window.__db.loans.clear();
        await window.__db.categories.clear();

        await window.__db.categories.bulkAdd([
          { id: "cat-inc-1", name: "Salary", scope: "income", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "cat-exp-1", name: "Groceries", scope: "expense", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "cat-giv-1", name: "Charity", scope: "giving", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "cat-sav-1", name: "Target Savings", scope: "savings", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "cat-plat-1", name: "PiggyVest", scope: "savings_platform", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "cat-lent-1", name: "Personal loan", scope: "lent", is_default: false, created_at: now, updated_at: now, deleted_at: null },
        ]);

        await window.__db.entries.bulkAdd([
          {
            id: "e-inc-1",
            kind: "income",
            amount_minor: 50000000,
            category_id: "cat-inc-1",
            occurred_on: today,
            counterparty: "Company",
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
          {
            id: "e-exp-1",
            kind: "expense",
            amount_minor: 15000000,
            category_id: "cat-exp-1",
            occurred_on: today,
            counterparty: "Supermarket",
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
          {
            id: "e-giv-1",
            kind: "giving",
            amount_minor: 2000000,
            category_id: "cat-giv-1",
            occurred_on: today,
            counterparty: "Friend",
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
          {
            id: "e-sav-1",
            kind: "savings",
            amount_minor: 7500000,
            category_id: "cat-sav-1",
            counterparty: "PiggyVest",
            occurred_on: today,
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
        ]);

        await window.__db.loans.add({
          id: "l-1",
          counterparty: "Ada",
          principal_minor: 10000000,
          category_id: "cat-lent-1",
          started_on: today,
          due_on: today,
          plan: "one_payment",
          interest_type: "none",
          interest_value: 0,
          remind: true,
          created_at: now,
          updated_at: now,
          deleted_at: null,
        });
      })()
    `);

    // 1. Income Tab
    await page.goto("/records?tab=income");
    const incRows = page.locator('[data-testid="record-row"]');
    await expect(incRows).toHaveCount(1);
    await expect(incRows.first()).toHaveAttribute("data-entry-kind", "income");
    const incCatSelect = page.locator('select[aria-label="Filter by category"]:visible');
    await expect(incCatSelect).toContainText("Salary");
    const incCatOptions = await incCatSelect.innerText();
    expect(incCatOptions).not.toContain("Target Savings");

    // 2. Expenses Tab
    await page.goto("/records?tab=expenses");
    const expRows = page.locator('[data-testid="record-row"]');
    await expect(expRows).toHaveCount(1);
    await expect(expRows.first()).toHaveAttribute("data-entry-kind", "expense");

    // 3. Giving Tab
    await page.goto("/records?tab=giving");
    const givRows = page.locator('[data-testid="record-row"]');
    await expect(givRows).toHaveCount(1);
    await expect(givRows.first()).toHaveAttribute("data-entry-kind", "giving");

    // 4. Savings Tab
    await page.goto("/records?tab=savings");
    const savRows = page.locator('[data-testid="record-row"]');
    await expect(savRows).toHaveCount(1);
    await expect(savRows.first()).toHaveAttribute("data-entry-kind", "savings");

    // Summary card on Savings tab must show TOTAL SAVED and ₦75,000.00 only!
    const summaryAmount = page.getByTestId("records-summary-amount");
    await expect(summaryAmount).toContainText("75,000.00");
    await expect(summaryAmount).not.toContainText("670,000"); // not total of everything

    // Category filter on Savings tab must show Target Savings, NOT Groceries or Salary
    const savCatSelect = page.locator('select[aria-label="Filter by category"]:visible');
    await expect(savCatSelect).toContainText("Target Savings");
    const savCatOptions = await savCatSelect.innerText();
    expect(savCatOptions).not.toContain("Salary");
    expect(savCatOptions).not.toContain("Groceries");

    // 5. Empty savings test
    await page.evaluate(`
      (async () => {
        await window.__db.entries.delete("e-sav-1");
      })()
    `);
    await page.goto("/records?tab=savings");
    await expect(page.getByTestId("records-summary-amount")).toContainText("0.00");
    await expect(page.locator('[data-testid="record-row"]')).toHaveCount(0);
  });

  test("2. FitAmount: Large numbers (₦250M, ₦112.5M, ₦12.5M) never overflow cards", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await page.waitForFunction("Boolean(window.__db)");

    // Seed huge entries
    await page.evaluate(`
      (async () => {
        const now = new Date().toISOString();
        const today = now.slice(0, 10);

        await window.__db.entries.clear();
        await window.__db.entries.bulkAdd([
          {
            id: "huge-1",
            kind: "income",
            amount_minor: 25000000000,
            occurred_on: today,
            counterparty: "MegaCorp",
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
          {
            id: "huge-2",
            kind: "expense",
            amount_minor: 11250000000,
            occurred_on: today,
            counterparty: "Vendor",
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
          {
            id: "huge-3",
            kind: "savings",
            amount_minor: 1250000000,
            occurred_on: today,
            counterparty: "Vault",
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
        ]);
      })()
    `);

    const checkFit = async () => {
      return await page.evaluate(`
        (() => {
          const fitElements = Array.from(document.querySelectorAll('[data-fit-amount="true"]'));
          return fitElements.every((el) => {
            const container = el.parentElement;
            if (!container) return true;
            return el.scrollWidth <= container.clientWidth + 1;
          });
        })()
      `);
    };

    // Test on Home page at 360, 390, 1024, 1280
    for (const width of [360, 390, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/");
      await page.waitForLoadState("domcontentloaded");
      const fits = await checkFit();
      expect(fits).toBe(true);
    }

    // Test on Insights page at 360, 390, 1024, 1280
    for (const width of [360, 390, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/insights");
      await page.waitForLoadState("domcontentloaded");
      const fits = await checkFit();
      expect(fits).toBe(true);
    }
  });

  test("3. Insights layout: Bento grid at 1280px and full-width Lent card at 390px", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await page.waitForFunction("Boolean(window.__db)");

    // Seed data
    await page.evaluate(`
      (async () => {
        const now = new Date().toISOString();
        const today = now.slice(0, 10);

        await window.__db.entries.clear();
        await window.__db.loans.clear();
        await window.__db.categories.clear();

        await window.__db.categories.bulkAdd([
          { id: "c-inc", name: "Salary", scope: "income", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "c-exp", name: "Office", scope: "expense", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "c-sav", name: "Vault", scope: "savings", is_default: false, created_at: now, updated_at: now, deleted_at: null },
        ]);

        await window.__db.entries.bulkAdd([
          { id: "e1", kind: "income", amount_minor: 10000000, category_id: "c-inc", occurred_on: today, created_at: now, updated_at: now, deleted_at: null },
          { id: "e2", kind: "expense", amount_minor: 4000000, category_id: "c-exp", occurred_on: today, created_at: now, updated_at: now, deleted_at: null },
          { id: "e3", kind: "savings", amount_minor: 2000000, category_id: "c-sav", counterparty: "PiggyVest", occurred_on: today, created_at: now, updated_at: now, deleted_at: null },
        ]);

        await window.__db.loans.add({
          id: "l1",
          counterparty: "Sam",
          principal_minor: 5000000,
          started_on: today,
          due_on: today,
          plan: "one_payment",
          interest_type: "none",
          interest_value: 0,
          remind: false,
          created_at: now,
          updated_at: now,
          deleted_at: null,
        });
      })()
    `);

    await page.goto("/insights");

    if (testInfo.project.name === "desktop") {
      const leftOverCard = page.getByTestId("insights-left-over-card");
      const incomeCard = page.getByTestId("insights-tile-income-card");
      const expCard = page.getByTestId("insights-tile-expenses-card");
      const givingCard = page.getByTestId("insights-tile-given-card");
      const savCard = page.getByTestId("insights-tile-savings-card");
      const owedCard = page.getByTestId("insights-tile-owed-card");

      const leftOverBox = await leftOverCard.boundingBox();
      const incomeBox = await incomeCard.boundingBox();
      const expBox = await expCard.boundingBox();
      const givingBox = await givingCard.boundingBox();
      const savBox = await savCard.boundingBox();
      const owedBox = await owedCard.boundingBox();

      expect(leftOverBox).toBeTruthy();
      expect(incomeBox).toBeTruthy();
      expect(savBox).toBeTruthy();

      if (leftOverBox && incomeBox && expBox && givingBox && savBox && owedBox) {
        // Left over card is wider than any of the 5 smaller cards
        expect(leftOverBox.width).toBeGreaterThan(incomeBox.width * 1.5);

        // Row 1: Income, Expenses, Giving share approximately same y
        expect(Math.abs(incomeBox.y - expBox.y)).toBeLessThanOrEqual(3);
        expect(Math.abs(expBox.y - givingBox.y)).toBeLessThanOrEqual(3);

        // Row 2: Savings and Owed share approximately same y, and are below Row 1
        expect(Math.abs(savBox.y - owedBox.y)).toBeLessThanOrEqual(3);
        expect(savBox.y).toBeGreaterThan(incomeBox.y + 40);

        // Left over card height spans approximately both rows
        expect(leftOverBox.height).toBeGreaterThan(incomeBox.height * 1.5);
      }

      // Check Smart tip vs Spending card alignment within 2px on desktop
      const spendingCard = page.getByTestId("insights-spending-by-category-block");
      const smartTipCard = page.getByTestId("insights-smart-tip-card");
      const spendingBox = await spendingCard.boundingBox();
      const smartTipBox = await smartTipCard.boundingBox();

      if (spendingBox && smartTipBox) {
        const spendingBottom = spendingBox.y + spendingBox.height;
        const smartTipBottom = smartTipBox.y + smartTipBox.height;
        expect(Math.abs(spendingBottom - smartTipBottom)).toBeLessThanOrEqual(2);
      }
    } else {
      // Phone 390px project
      const phoneLeftOverBox = await page.getByTestId("insights-left-over-card").boundingBox();
      const phoneOwedBox = await page.getByTestId("insights-tile-owed-card").boundingBox();

      if (phoneLeftOverBox && phoneOwedBox) {
        // Money I lent card is full width lining up with Left over card
        expect(Math.abs(phoneOwedBox.x - phoneLeftOverBox.x)).toBeLessThanOrEqual(3);
        expect(Math.abs(phoneOwedBox.width - phoneLeftOverBox.width)).toBeLessThanOrEqual(3);
      }
    }
  });

  test("4. Savings card on Insights: Rate, Most used, switch to By category, and empty state", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await page.waitForFunction("Boolean(window.__db)");

    // Seed 3 savings entries on 2 platforms
    await page.evaluate(`
      (async () => {
        const now = new Date().toISOString();
        const today = now.slice(0, 10);

        await window.__db.entries.clear();
        await window.__db.categories.clear();

        await window.__db.categories.bulkAdd([
          { id: "c-inc", name: "Salary", scope: "income", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "c-sav-1", name: "Emergency fund", scope: "savings", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "c-sav-2", name: "Investments", scope: "savings", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "c-plat-1", name: "PiggyVest", scope: "savings_platform", is_default: false, created_at: now, updated_at: now, deleted_at: null },
          { id: "c-plat-2", name: "Cowrywise", scope: "savings_platform", is_default: false, created_at: now, updated_at: now, deleted_at: null },
        ]);

        await window.__db.entries.bulkAdd([
          {
            id: "e-inc",
            kind: "income",
            amount_minor: 20000000,
            category_id: "c-inc",
            occurred_on: today,
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
          {
            id: "s1",
            kind: "savings",
            amount_minor: 4000000,
            category_id: "c-sav-1",
            counterparty: "PiggyVest",
            occurred_on: today,
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
          {
            id: "s2",
            kind: "savings",
            amount_minor: 2000000,
            category_id: "c-sav-1",
            counterparty: "piggyvest",
            occurred_on: today,
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
          {
            id: "s3",
            kind: "savings",
            amount_minor: 4000000,
            category_id: "c-sav-2",
            counterparty: "Cowrywise",
            occurred_on: today,
            created_at: now,
            updated_at: now,
            deleted_at: null,
          },
        ]);
      })()
    `);

    await page.goto("/insights");
    const savingsBlock = page.getByTestId("insights-savings-block");
    await expect(savingsBlock).toBeVisible();

    // Total = ₦100,000.00, Income = ₦200,000.00 -> Rate = 50%
    await expect(savingsBlock.getByText("50%", { exact: true })).toBeVisible();
    await expect(savingsBlock.getByText("of your income")).toBeVisible();

    // Most used = PiggyVest (2 of 3 entries)
    await expect(savingsBlock.getByText("PiggyVest", { exact: true }).first()).toBeVisible();
    await expect(savingsBlock.getByText("2 of 3 entries")).toBeVisible();

    // Segmented switch: By platform | By category
    const byCategoryBtn = savingsBlock.getByRole("button", { name: "By category" });
    await expect(byCategoryBtn).toBeVisible();
    await byCategoryBtn.click();

    // Should now show categories: Emergency fund & Investments
    await expect(savingsBlock.getByText("Emergency fund", { exact: true })).toBeVisible();
    await expect(savingsBlock.getByText("Investments", { exact: true })).toBeVisible();

    // Empty state test
    await page.evaluate(`
      (async () => {
        await window.__db.entries.clear();
      })()
    `);
    await page.goto("/insights");
    const emptyBlock = page.getByTestId("insights-savings-block");
    await expect(emptyBlock.getByText("No savings this period")).toBeVisible();
    await expect(emptyBlock.getByRole("button", { name: "Add savings" })).toBeVisible();
  });
});
