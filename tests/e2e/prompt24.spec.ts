import { test, expect } from "@playwright/test";
import { setGuestCookie } from "./test-helpers";

test.describe("Prompt 24: 8 Fixes Suite", () => {
  test.beforeEach(async ({ context }) => {
    await setGuestCookie(context);
  });

  test("Insights in-page heading says 'Insights' and header has no visible text", async ({ page }) => {
    await page.goto("/insights");
    // Verify top bar has no visible page title
    await expect(page.locator("header h1")).toHaveCount(0);
    // Verify page heading
    await expect(
      page.getByRole("heading", { name: "Insights", level: 1 }),
    ).toBeVisible();
    // Verify subtitle is preserved
    await expect(
      page.getByText(
        "Financial insights, cash flow trends, and spending breakdown.",
      ),
    ).toBeVisible();
    // Check no visible "Dashboard" heading remains on Insights
    await expect(page.getByText("Dashboard")).toHaveCount(0);
  });

  test("Phone header shows no logo and no title text; desktop sidebar keeps logo", async ({
    page,
    viewport,
  }) => {
    await page.goto("/");
    if (viewport && viewport.width < 1024) {
      // Phone header: check top bar has no visible title text and no BrandLogoMark
      await expect(page.locator("header h1")).toHaveCount(0);
      await expect(page.locator("header .lg\\:hidden img")).toHaveCount(0);
      await expect(
        page.locator("header [data-testid='brand-logo']"),
      ).toHaveCount(0);
    } else {
      // Desktop: sidebar has logo
      await expect(
        page.locator("aside [data-testid='brand-logo']"),
      ).toBeVisible();
    }
  });

  test("Home Money I lent card has no 'Owed' badge", async ({ page }) => {
    await page.goto("/");
    // Money I lent card should be visible
    const lentCard = page.locator('[data-testid="action-card-lent"]');
    await expect(lentCard).toBeVisible();
    // Verify badge="Owed" is NOT in the card
    await expect(lentCard.getByText("Owed")).toHaveCount(0);
  });

  test("Due loan alert: X button dismisses it at once; tapping alert opens loan and hides on return", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    // Set clock to 2026-10-22
    await page.clock.setSystemTime(new Date("2026-10-22T10:00:00Z"));
    await page.goto("/");
    await page.waitForFunction(
      () => Boolean((window as unknown as { __db?: unknown }).__db),
    );

    // Seed 2 due loans
    await page.evaluate(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const win = window as any;
      await win.__db.loans.clear();
      await win.__db.loan_payments.clear();
      await win.__db.meta.clear();

      const now = new Date().toISOString();
      await win.__db.loans.put({
        id: "loan-dismiss-x",
        counterparty: "Emeka",
        principal_minor: 1000000,
        category_id: null,
        started_on: "2026-10-01",
        due_on: "2026-10-23",
        plan: "one_payment",
        instalment_minor: null,
        interest_type: "none",
        interest_value: 0,
        remind: true,
        description: null,
        created_at: now,
        updated_at: now,
        deleted_at: null,
      });

      await win.__db.loans.put({
        id: "loan-dismiss-tap",
        counterparty: "Amara",
        principal_minor: 2000000,
        category_id: null,
        started_on: "2026-10-01",
        due_on: "2026-10-24",
        plan: "one_payment",
        instalment_minor: null,
        interest_type: "none",
        interest_value: 0,
        remind: true,
        description: null,
        created_at: now,
        updated_at: now,
        deleted_at: null,
      });
    });

    await page.reload();
    await expect(page.locator('[data-testid="due-loan-loan-dismiss-x"]')).toBeVisible();
    await expect(page.locator('[data-testid="due-loan-loan-dismiss-tap"]')).toBeVisible();

    // 1. Click X button on Emeka's loan
    const emekaCard = page.locator('[data-testid="due-loan-loan-dismiss-x"]');
    const dismissBtn = emekaCard.getByRole("button", { name: "Dismiss" });
    await expect(dismissBtn).toBeVisible();
    await dismissBtn.click();

    // Toast "Alert dismissed"
    await expect(page.getByText("Alert dismissed")).toBeVisible();
    // Emeka card disappears immediately
    await expect(page.locator('[data-testid="due-loan-loan-dismiss-x"]')).toHaveCount(0);

    // Reload page: Emeka card remains hidden
    await page.reload();
    await expect(page.locator('[data-testid="due-loan-loan-dismiss-x"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="due-loan-loan-dismiss-tap"]')).toBeVisible();

    // 2. Click Amara's card to view loan
    const amaraCard = page.locator('[data-testid="due-loan-loan-dismiss-tap"]');
    await amaraCard.click();

    // Loan detail page opens
    await page.waitForURL(/\/lent\/loan-dismiss-tap/);
    await expect(page.getByText("Amara")).toBeVisible();

    // Navigate back to Home
    await page.goto("/");
    // Alert is gone!
    await expect(page.locator('[data-testid="due-loan-loan-dismiss-tap"]')).toHaveCount(0);
  });

  test("Bulk delete: select multiple income entries and delete them", async ({
    page,
    viewport,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await page.waitForFunction(
      () => Boolean((window as unknown as { __db?: unknown }).__db),
    );

    // Seed 3 income entries
    await page.evaluate(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const win = window as any;
      await win.__db.entries.clear();
      const now = new Date().toISOString();
      const today = now.slice(0, 10);
      await win.__db.categories.bulkAdd([
        {
          id: "cat-income-bulk",
          name: "Consulting",
          scope: "income",
          is_default: false,
          created_at: now,
          updated_at: now,
          deleted_at: null,
        },
      ]);
      await win.__db.entries.bulkAdd([
        {
          id: "entry-bulk-1",
          kind: "income",
          amount_minor: 1000000,
          category_id: "cat-income-bulk",
          occurred_on: today,
          counterparty: "Client A",
          created_at: now,
          updated_at: now,
          deleted_at: null,
        },
        {
          id: "entry-bulk-2",
          kind: "income",
          amount_minor: 2000000,
          category_id: "cat-income-bulk",
          occurred_on: today,
          counterparty: "Client B",
          created_at: now,
          updated_at: now,
          deleted_at: null,
        },
        {
          id: "entry-bulk-3",
          kind: "income",
          amount_minor: 3000000,
          category_id: "cat-income-bulk",
          occurred_on: today,
          counterparty: "Client C",
          created_at: now,
          updated_at: now,
          deleted_at: null,
        },
      ]);
    });

    await page.goto("/records?tab=income");
    await page.waitForSelector('[data-testid="record-row"]');

    // Select all 3 entries using desktop checkboxes or Select all
    if (viewport && viewport.width >= 1024) {
      const checkboxes = page.locator('[data-testid="record-checkbox"]');
      await checkboxes.nth(0).click();
      await checkboxes.nth(1).click();
      await checkboxes.nth(2).click();
    } else {
      // Long press first row or use selection mode
      await page.locator('[data-testid="record-row"]').nth(0).dispatchEvent("touchstart", {
        touches: [{ identifier: 0, clientX: 100, clientY: 200 }],
      });
      await page.waitForTimeout(600);
      await page.locator('[data-testid="record-row"]').nth(0).dispatchEvent("touchend", {
        changedTouches: [{ identifier: 0, clientX: 100, clientY: 200 }],
      });
      // Then select all using selection bar
      await page.locator('[data-testid="selection-bar"]').getByRole("button", { name: "Select all" }).click();
    }

    // Floating selection bar is visible
    const selectionBar = page.locator('[data-testid="selection-bar"]');
    await expect(selectionBar).toBeVisible();
    await expect(selectionBar).toContainText("3 selected");

    // Click Delete in selection bar
    await selectionBar.getByRole("button", { name: "Delete" }).click();

    // Confirmation dialog appears
    await expect(page.getByText("Delete 3 entries?")).toBeVisible();
    await expect(page.getByText("This can't be undone.")).toBeVisible();

    // Confirm deletion
    await page.getByRole("button", { name: "Delete" }).last().click();

    // Toast "3 entries deleted"
    await expect(page.getByText("3 entries deleted")).toBeVisible();
    // Rows are gone
    await expect(page.locator('[data-testid="record-row"]')).toHaveCount(0);
  });

  test("Bulk delete loans on Records > Lent tab", async ({ page, viewport }) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await page.waitForFunction(
      () => Boolean((window as unknown as { __db?: unknown }).__db),
    );

    // Seed 2 loans with payments
    await page.evaluate(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const win = window as any;
      await win.__db.loans.clear();
      await win.__db.loan_payments.clear();

      const now = new Date().toISOString();
      await win.__db.loans.bulkAdd([
        {
          id: "loan-bulk-1",
          counterparty: "Tunde",
          principal_minor: 5000000,
          category_id: null,
          started_on: "2026-10-01",
          due_on: "2026-11-01",
          plan: "one_payment",
          instalment_minor: null,
          interest_type: "none",
          interest_value: 0,
          remind: true,
          created_at: now,
          updated_at: now,
          deleted_at: null,
        },
        {
          id: "loan-bulk-2",
          counterparty: "Kemi",
          principal_minor: 8000000,
          category_id: null,
          started_on: "2026-10-01",
          due_on: "2026-11-01",
          plan: "one_payment",
          instalment_minor: null,
          interest_type: "none",
          interest_value: 0,
          remind: true,
          created_at: now,
          updated_at: now,
          deleted_at: null,
        },
      ]);
      await win.__db.loan_payments.bulkAdd([
        {
          id: "pay-bulk-1",
          loan_id: "loan-bulk-1",
          amount_minor: 1000000,
          paid_on: "2026-10-05",
          created_at: now,
          updated_at: now,
          deleted_at: null,
        },
      ]);
    });

    await page.goto("/records?tab=lent");
    await page.waitForSelector('[data-testid="loan-row"]');

    if (viewport && viewport.width >= 1024) {
      const checkboxes = page.locator('[data-testid="record-checkbox"]');
      await checkboxes.nth(0).click();
      await checkboxes.nth(1).click();
    } else {
      // Long press first loan
      await page.locator('[data-testid="loan-row"]').nth(0).dispatchEvent("touchstart", {
        touches: [{ identifier: 0, clientX: 100, clientY: 200 }],
      });
      await page.waitForTimeout(600);
      await page.locator('[data-testid="loan-row"]').nth(0).dispatchEvent("touchend", {
        changedTouches: [{ identifier: 0, clientX: 100, clientY: 200 }],
      });
      await page.locator('[data-testid="selection-bar"]').getByRole("button", { name: "Select all" }).click();
    }

    const selectionBar = page.locator('[data-testid="selection-bar"]');
    await expect(selectionBar).toBeVisible();
    await expect(selectionBar).toContainText("2 selected");

    // Click Delete in selection bar
    await selectionBar.getByRole("button", { name: "Delete" }).click();

    // Confirmation dialog
    await expect(page.getByText("Delete 2 loans?")).toBeVisible();
    await expect(
      page.getByText("Their repayments will be deleted too. This can't be undone."),
    ).toBeVisible();

    // Confirm deletion
    await page.getByRole("button", { name: "Delete" }).last().click();

    // Toast "2 loans deleted"
    await expect(page.getByText("2 loans deleted")).toBeVisible();
    await expect(page.locator('[data-testid="loan-row"]')).toHaveCount(0);
  });

  test("Other (type your own) shows hint and deduplicates existing category names", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/new/income");

    // Select "Other (type your own)" in category picker
    await page.locator("#category-select").selectOption("__other__");

    // Verify hint appears under input
    await expect(
      page.getByText("We'll save this to your categories."),
    ).toBeVisible();

    // Enter amount and type "Salary" (which already exists as default income category)
    await page.getByPlaceholder("0.00").first().fill("50000");

    const customInput = page.locator("#category-select-custom");
    await customInput.fill("  salary  ");

    // Save
    await page.getByRole("button", { name: "Save" }).click();
    await page.waitForURL(/\/(records|\?|$)/);

    // Verify that a new duplicate category was NOT created in Dexie
    const salaryCategoriesCount = await page.evaluate(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const win = window as any;
      const cats = await win.__db.categories
        .where("scope")
        .equals("income")
        .filter((c: { name: string; deleted_at: unknown }) => c.deleted_at === null && c.name.toLowerCase() === "salary")
        .toArray();
      return cats.length;
    });

    expect(salaryCategoriesCount).toBe(1);
  });

  test("Service worker: navigation cache rules in app/sw.ts reject redirects and auth pages", async () => {
    // Read app/sw.ts and verify navigation caching constraints from prompt 24:
    // a) status 200, NOT redirected, reqUrl.pathname === respUrl.pathname
    // b) never cache /welcome or /auth/*
    // c) cache versioning (CACHE_VERSION) and purge on activate
    const fs = await import("fs");
    const swContent = fs.readFileSync("app/sw.ts", "utf-8");
    expect(swContent).toContain("response.status !== 200");
    expect(swContent).toContain("response.redirected");
    expect(swContent).toContain("reqUrl.pathname !== respUrl.pathname");
    expect(swContent).toContain('reqUrl.pathname === "/welcome"');
    expect(swContent).toContain('reqUrl.pathname.startsWith("/auth/")');
    expect(swContent).toContain("CACHE_VERSION");
    expect(swContent).toContain("caches.delete(key)");
  });
});
