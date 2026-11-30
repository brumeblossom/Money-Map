import { test, expect } from "@playwright/test";
import { setGuestCookie } from "./test-helpers";

test.describe("Prompt 26c: Home Action Cards Layout & Sync Resilience", () => {
  test.beforeEach(async ({ context }) => {
    await setGuestCookie(context);
  });

  test("1. Desktop Action Cards: Row 2 spans full width, edges align with Row 1, all 5 same height (1024px & 1280px)", async ({
    page,
  }) => {
    for (const width of [1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/");
      await page.waitForFunction("Boolean(window.__db)");

      const incomeCard = page.getByTestId("action-card-income");
      const givingCard = page.getByTestId("action-card-giving");
      const savingsCard = page.getByTestId("action-card-savings");
      const lentCard = page.getByTestId("action-card-lent");
      const expenseCard = page.getByTestId("action-card-expense");

      await expect(incomeCard).toBeVisible();
      await expect(givingCard).toBeVisible();
      await expect(savingsCard).toBeVisible();
      await expect(lentCard).toBeVisible();
      await expect(expenseCard).toBeVisible();

      // Check bounding boxes
      const incomeBox = await incomeCard.boundingBox();
      const givingBox = await givingCard.boundingBox();
      const savingsBox = await savingsCard.boundingBox();
      const lentBox = await lentCard.boundingBox();
      const expenseBox = await expenseCard.boundingBox();

      expect(incomeBox).not.toBeNull();
      expect(givingBox).not.toBeNull();
      expect(savingsBox).not.toBeNull();
      expect(lentBox).not.toBeNull();
      expect(expenseBox).not.toBeNull();

      if (incomeBox && givingBox && savingsBox && lentBox && expenseBox) {
        // Left edge of Savings lines up with left edge of Income within 1px
        expect(Math.abs(savingsBox.x - incomeBox.x)).toBeLessThanOrEqual(1.5);

        // Right edge of Money I lent lines up with right edge of Giving within 1px
        const lentRight = lentBox.x + lentBox.width;
        const givingRight = givingBox.x + givingBox.width;
        expect(Math.abs(lentRight - givingRight)).toBeLessThanOrEqual(1.5);

        // Same card height across all 5 cards within 1.5px
        const heights = [
          incomeBox.height,
          expenseBox.height,
          givingBox.height,
          savingsBox.height,
          lentBox.height,
        ];
        const minHeight = Math.min(...heights);
        const maxHeight = Math.max(...heights);
        expect(maxHeight - minHeight).toBeLessThanOrEqual(1.5);
      }
    }
  });

  test("2. Phone & Tablet Action Cards: Money I lent spans full width (360px & 390px)", async ({
    page,
  }) => {
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      await page.waitForFunction("Boolean(window.__db)");

      const givingCard = page.getByTestId("action-card-giving");
      const savingsCard = page.getByTestId("action-card-savings");
      const lentCard = page.getByTestId("action-card-lent");

      await expect(givingCard).toBeVisible();
      await expect(savingsCard).toBeVisible();
      await expect(lentCard).toBeVisible();

      const givingBox = await givingCard.boundingBox();
      const savingsBox = await savingsCard.boundingBox();
      const lentBox = await lentCard.boundingBox();

      expect(givingBox).not.toBeNull();
      expect(savingsBox).not.toBeNull();
      expect(lentBox).not.toBeNull();

      if (givingBox && savingsBox && lentBox) {
        // Left edge of Money I lent lines up with left edge of Giving within 1px
        expect(Math.abs(lentBox.x - givingBox.x)).toBeLessThanOrEqual(1.5);

        // Right edge of Money I lent lines up with right edge of Savings within 1px
        const lentRight = lentBox.x + lentBox.width;
        const savingsRight = savingsBox.x + savingsBox.width;
        expect(Math.abs(lentRight - savingsRight)).toBeLessThanOrEqual(1.5);

        // Lent card should span both columns (width is greater than Giving card)
        expect(lentBox.width).toBeGreaterThan(givingBox.width * 1.5);
      }
    }
  });

  test("3. Sync Resilience: Rejection records in sync_rejections and shows 'Some changes couldn't sync'", async ({
    page,
    context,
  }) => {
    // Set signed in cookie
    await context.addCookies([
      {
        name: "moneymap_mock_user",
        value: "test-user-sync-resilience",
        domain: "localhost",
        path: "/",
      },
    ]);

    await page.goto("/");
    await page.waitForFunction("Boolean(window.__db)");

    // Intercept push to simulate 1 valid row applied and 1 invalid row rejected
    await page.route("**/api/sync/push", async (route) => {
      const request = route.request();
      const postData = request.postData();
      const body = postData ? JSON.parse(postData) : {};
      const changes = body.changes || [];
      const applied = [];
      const rejected = [];
      for (const item of changes) {
        if (item.row && item.row.amount_minor > 0) {
          applied.push(item.row.id);
        } else if (item.row) {
          rejected.push(item.row.id);
        }
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ applied, skipped: [], rejected }),
      });
    });

    // Seed local outbox with 1 valid entry and 1 invalid entry
    await page.evaluate(`
      (async () => {
        const now = new Date().toISOString();
        const validId = "valid-entry-" + Date.now();
        const invalidId = "invalid-entry-" + Date.now();
        const catId = "cat-" + Date.now();

        await window.__db.categories.add({
          id: catId,
          name: "Test",
          scope: "expense",
          created_at: now,
          updated_at: now,
        });

        await window.__db.entries.bulkAdd([
          {
            id: validId,
            user_id: "test-user-sync-resilience",
            kind: "expense",
            amount_minor: 150000,
            category_id: catId,
            occurred_on: "2026-11-30",
            created_at: now,
            updated_at: now,
          },
          {
            id: invalidId,
            user_id: "test-user-sync-resilience",
            kind: "savings",
            amount_minor: -100,
            category_id: catId,
            occurred_on: "2026-11-30",
            created_at: now,
            updated_at: now,
          },
        ]);

        await window.__db.outbox.bulkAdd([
          { table: "entries", row_id: validId },
          { table: "entries", row_id: invalidId },
        ]);
      })()
    `);

    // Trigger sync
    await page.evaluate(`
      (async () => {
        if (window.__sync) {
          await window.__sync.run(window.__db);
        } else {
          window.dispatchEvent(new Event("online"));
        }
      })()
    `);

    // Status pill should now show "Some changes couldn't sync"
    const syncBadge = page.getByTestId("header-sync-badge");
    await expect(syncBadge).toBeVisible();
    await expect(syncBadge).toContainText("Some changes couldn't sync");

    // Check that sync_rejections recorded the row
    const rejectionCount = await page.evaluate(`
      (async () => {
        return window.__db.sync_rejections ? await window.__db.sync_rejections.count() : 0;
      })()
    `);
    expect(rejectionCount).toBe(1);
  });
});
