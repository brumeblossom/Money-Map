import { describe, it, expect, beforeEach } from "vitest";
import "fake-indexeddb/auto";
import { MoneyMapDatabase } from "@/lib/db/dexie";
import {
  createEntry,
  updateEntry,
  softDeleteEntry,
  restoreEntry,
  getEntry,
  listEntries,
  createLoan,
  softDeleteLoan,
  restoreLoan,
  getLoan,
  createLoanPayment,
  softDeleteLoanPayment,
  restoreLoanPayment,
  createCategory,
  softDeleteCategory,
  createRecurringRule,
  softDeleteRecurringRule,
  createProfile,
  getProfile,
  seedDefaultCategories,
  DEFAULT_CATEGORIES,
  setCurrentUserId,
  toSlug,
  claimGuestData,
  isGuestBannerDismissed,
  dismissGuestBanner,
} from "@/lib/repo";

describe("Local Data Layer (Dexie Repository & Outbox)", () => {
  let testDb: MoneyMapDatabase;

  beforeEach(async () => {
    // Unique in-memory database for each test
    testDb = new MoneyMapDatabase(`test-moneymap-${crypto.randomUUID()}`);
    setCurrentUserId("test-user-id");
  });

  it("create adds a row and exactly one outbox item in the same transaction", async () => {
    const entry = await createEntry(
      {
        kind: "income",
        amount_minor: 15000000,
        category_id: crypto.randomUUID(),
        occurred_on: "2026-10-20",
        counterparty: "Acme Corp",
        description: "Monthly salary",
      },
      testDb,
    );

    // Verify row was created
    expect(entry.id).toBeDefined();
    expect(entry.amount_minor).toBe(15000000);
    expect(entry.deleted_at).toBeNull();
    expect(entry.created_at).toBeDefined();
    expect(entry.updated_at).toBeDefined();

    const storedEntry = await testDb.entries.get(entry.id);
    expect(storedEntry).toBeDefined();
    expect(storedEntry?.counterparty).toBe("Acme Corp");

    // Verify exactly one outbox item was appended
    const outboxItems = await testDb.outbox.toArray();
    expect(outboxItems).toHaveLength(1);
    expect(outboxItems[0].table).toBe("entries");
    expect(outboxItems[0].row_id).toBe(entry.id);
  });

  it("softDelete sets deleted_at and adds an outbox item", async () => {
    const entry = await createEntry(
      {
        kind: "expense",
        amount_minor: 250000,
        category_id: crypto.randomUUID(),
        occurred_on: "2026-10-20",
        description: "Lunch",
      },
      testDb,
    );

    // Outbox has 1 item from create
    expect(await testDb.outbox.count()).toBe(1);

    // Soft delete
    await softDeleteEntry(entry.id, testDb);

    // Outbox merges repeated changes per record, keeping only the latest (1 item)
    const outboxItems = await testDb.outbox.toArray();
    expect(outboxItems).toHaveLength(1);
    expect(outboxItems[0].table).toBe("entries");
    expect(outboxItems[0].row_id).toBe(entry.id);

    // Row in DB has deleted_at set
    const rawRow = await testDb.entries.get(entry.id);
    expect(rawRow?.deleted_at).not.toBeNull();
    expect(typeof rawRow?.deleted_at).toBe("string");

    // getEntry returns undefined for soft-deleted entry
    const active = await getEntry(entry.id, testDb);
    expect(active).toBeUndefined();

    // listEntries excludes soft-deleted by default
    const activeList = await listEntries(undefined, testDb);
    expect(activeList.find((e) => e.id === entry.id)).toBeUndefined();

    // Restore entry (outbox keeps latest change per record -> 1 item)
    await restoreEntry(entry.id, testDb);
    expect(await testDb.outbox.count()).toBe(1);
    const restoredEntry = await getEntry(entry.id, testDb);
    expect(restoredEntry).toBeDefined();
    expect(restoredEntry?.deleted_at).toBeNull();
  });

  it("handles loan and loan payments create & soft delete with outbox tracking", async () => {
    const loan = await createLoan(
      {
        counterparty: "Emeka",
        principal_minor: 10000000,
        category_id: crypto.randomUUID(),
        started_on: "2026-10-20",
        due_on: "2026-11-20",
      },
      testDb,
    );

    expect(loan.id).toBeDefined();
    expect(loan.counterparty).toBe("Emeka");

    const payment = await createLoanPayment(
      {
        loan_id: loan.id,
        amount_minor: 2500000,
        paid_on: "2026-10-25",
        note: "First payment",
      },
      testDb,
    );

    expect(payment.id).toBeDefined();

    // Outbox has 2 items: loan and payment
    expect(await testDb.outbox.count()).toBe(2);

    // Soft delete loan: outbox keeps latest change per record (2 items total: loan + payment)
    await softDeleteLoan(loan.id, testDb);
    expect(await getLoan(loan.id, testDb)).toBeUndefined();
    expect(await testDb.outbox.count()).toBe(2);

    // Soft delete payment: outbox keeps latest change per record (2 items total)
    await softDeleteLoanPayment(payment.id, testDb);
    expect(await testDb.outbox.count()).toBe(2);

    // Restore payment: outbox keeps latest change per record (2 items total)
    await restoreLoanPayment(payment.id, testDb);
    expect(await testDb.outbox.count()).toBe(2);
    const restoredPayment = await testDb.loan_payments.get(payment.id);
    expect(restoredPayment?.deleted_at).toBeNull();

    // Restore loan: outbox keeps latest change per record (2 items total)
    await restoreLoan(loan.id, testDb);
    expect(await testDb.outbox.count()).toBe(2);
    const restoredLoan = await getLoan(loan.id, testDb);
    expect(restoredLoan).toBeDefined();
    expect(restoredLoan?.deleted_at).toBeNull();
  });

  it("assigns user_id from current-user getter (null for guests)", async () => {
    // Guest
    setCurrentUserId(null);
    const guestCat = await createCategory(
      {
        scope: "expense",
        name: "Guest Category",
      },
      testDb,
    );
    expect(guestCat.user_id).toBe("");

    // Authenticated user
    const testUserId = "user-uuid-12345";
    setCurrentUserId(testUserId);

    const userCat = await createCategory(
      {
        scope: "expense",
        name: "User Category",
      },
      testDb,
    );
    expect(userCat.user_id).toBe(testUserId);
  });

  it("seedDefaultCategories inserts all scopes and runs twice without duplicates (idempotent)", async () => {
    // First run
    const firstSeed = await seedDefaultCategories(testDb);

    const expectedTotalCount =
      DEFAULT_CATEGORIES.income.length +
      DEFAULT_CATEGORIES.expense.length +
      DEFAULT_CATEGORIES.giving.length +
      DEFAULT_CATEGORIES.savings.length +
      DEFAULT_CATEGORIES.savings_platform.length +
      DEFAULT_CATEGORIES.lent.length;

    expect(firstSeed).toHaveLength(expectedTotalCount);

    const storedCategoriesCount = await testDb.categories.count();
    expect(storedCategoriesCount).toBe(expectedTotalCount);

    // Check specific attributes
    const foodCat = await testDb.categories
      .filter((cat) => cat.slug === "food")
      .first();
    expect(foodCat).toBeDefined();
    expect(foodCat?.is_default).toBe(true);
    expect(foodCat?.scope).toBe("expense");
    expect(foodCat?.name).toBe("Food");

    // Second run: must be idempotent and insert 0 duplicates
    const secondSeed = await seedDefaultCategories(testDb);
    expect(secondSeed).toHaveLength(0);

    const countAfterSecondSeed = await testDb.categories.count();
    expect(countAfterSecondSeed).toBe(expectedTotalCount);
  });

  it("updates an entry and records an outbox item", async () => {
    const entry = await createEntry(
      {
        kind: "income",
        amount_minor: 100000,
        category_id: crypto.randomUUID(),
        occurred_on: "2026-10-20",
      },
      testDb,
    );

    const updated = await updateEntry(
      entry.id,
      { amount_minor: 120000, description: "Bonus" },
      testDb,
    );

    expect(updated.amount_minor).toBe(120000);
    expect(updated.description).toBe("Bonus");
    // Outbox deduplicates by record: 1 item for entry
    expect(await testDb.outbox.count()).toBe(1);
  });

  it("handles category and recurring rule create and softDelete with outbox tracking", async () => {
    const cat = await createCategory(
      {
        scope: "expense",
        name: "Custom Category",
      },
      testDb,
    );
    expect(cat.id).toBeDefined();

    const rule = await createRecurringRule(
      {
        kind: "expense",
        frequency: "monthly",
        amount_minor: 50000,
        category_id: cat.id,
        next_due_on: "2026-11-01",
      },
      testDb,
    );
    expect(rule.id).toBeDefined();

    await softDeleteCategory(cat.id, testDb);
    await softDeleteRecurringRule(rule.id, testDb);

    // 2 outbox items total (1 for category, 1 for rule) after deduplication
    expect(await testDb.outbox.count()).toBe(2);
  });

  it("creates and retrieves user profile", async () => {
    const testUserId = "user-profile-test-123";
    const profile = await createProfile(
      {
        user_id: testUserId,
        display_name: "Chinedum",
        currency: "NGN",
      },
      testDb,
    );

    expect(profile.user_id).toBe(testUserId);
    expect(profile.display_name).toBe("Chinedum");

    const retrieved = await getProfile(testUserId, testDb);
    expect(retrieved?.display_name).toBe("Chinedum");
  });

  it("toSlug correctly formats category names to kebab-case", () => {
    expect(toSlug("Side gig / freelance")).toBe("side-gig-freelance");
    expect(toSlug("Light (electricity)")).toBe("light-electricity");
    expect(toSlug("Offering & seed")).toBe("offering-seed");
    expect(toSlug("Customer (credit sale)")).toBe("customer-credit-sale");
  });

  it("guest writes do not append to outbox until claimGuestData is called", async () => {
    setCurrentUserId(null); // Guest mode

    const entry1 = await createEntry(
      {
        kind: "income",
        amount_minor: 500000,
        category_id: crypto.randomUUID(),
        occurred_on: "2026-10-21",
        description: "Guest entry 1",
      },
      testDb,
    );

    const entry2 = await createEntry(
      {
        kind: "expense",
        amount_minor: 200000,
        category_id: crypto.randomUUID(),
        occurred_on: "2026-10-21",
        description: "Guest entry 2",
      },
      testDb,
    );

    // Guest writes should not be queued to outbox
    expect(await testDb.outbox.count()).toBe(0);

    // Rows should have empty/null user_id
    const row1 = await testDb.entries.get(entry1.id);
    const row2 = await testDb.entries.get(entry2.id);
    expect(row1?.user_id).toBe("");
    expect(row2?.user_id).toBe("");

    // Now sign in and claim guest data
    const newUserId = "signed-in-user-456";
    const claimedCount = await claimGuestData(newUserId, testDb);

    expect(claimedCount).toBe(2);

    // After claim, user_id should be updated
    const updatedRow1 = await testDb.entries.get(entry1.id);
    const updatedRow2 = await testDb.entries.get(entry2.id);
    expect(updatedRow1?.user_id).toBe(newUserId);
    expect(updatedRow2?.user_id).toBe(newUserId);

    // Outbox should now have 2 items queued for sync
    const outboxItems = await testDb.outbox.toArray();
    expect(outboxItems).toHaveLength(2);
    expect(outboxItems.map((o) => o.row_id)).toEqual(
      expect.arrayContaining([entry1.id, entry2.id]),
    );
  });

  it("handles guest banner dismissal state stored in Dexie meta for 7 days", async () => {
    expect(await isGuestBannerDismissed(testDb)).toBe(false);

    // Dismiss banner for 7 days
    await dismissGuestBanner(7, testDb);

    expect(await isGuestBannerDismissed(testDb)).toBe(true);

    const meta = await testDb.meta.get("guest_banner_dismissed_until");
    expect(meta).toBeDefined();
    expect(typeof meta?.value).toBe("string");
    expect(new Date(meta?.value as string).getTime()).toBeGreaterThan(Date.now());
  });
});


