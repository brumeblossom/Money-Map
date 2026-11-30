import { describe, it, expect, vi, beforeEach } from "vitest";
import "fake-indexeddb/auto";
import { NextRequest } from "next/server";
import { POST as pushHandler } from "@/app/api/sync/push/route";
import { MoneyMapDatabase, type SyncableTable } from "@/lib/db/dexie";
import {
  syncCategoryRowSchema,
  syncEntryRowSchema,
  syncRecurringRuleRowSchema,
  entryKindSchema,
  categoryScopeSchema,
} from "@/lib/schemas";
import type { Database } from "@/lib/db/database.types";
import {
  push,
  recoverLostRows,
  getSyncStatus,
  getSyncErrorLabel,
} from "@/lib/sync";
import { setCurrentUserId } from "@/lib/repo";

// Mock Supabase server client for push route tests
const mockGetUser = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    })),
  })),
}));

describe("Sync Resilience & Schema Completeness (Prompt 26c)", () => {
  const authedUser = { id: "user-resilience-uuid-123", email: "resilience@example.com" };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Server: Row-by-row validation & rejection handling", () => {
    it("applies valid rows and rejects invalid rows in a mixed batch without dropping anything", async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: authedUser }, error: null });

      const validEntryId1 = crypto.randomUUID();
      const validEntryId2 = crypto.randomUUID();
      const invalidEntryId = crypto.randomUUID();
      const catId = crypto.randomUUID();

      const req = new NextRequest("http://localhost:3000/api/sync/push", {
        method: "POST",
        body: JSON.stringify({
          changes: [
            {
              table: "entries",
              row: {
                id: validEntryId1,
                kind: "income",
                amount_minor: 500000,
                category_id: catId,
                occurred_on: "2026-11-30",
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
            },
            {
              table: "entries",
              row: {
                id: invalidEntryId,
                kind: "savings",
                amount_minor: -9999, // INVALID: negative amount violates .positive()
                category_id: catId,
                occurred_on: "2026-11-30",
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
            },
            {
              table: "entries",
              row: {
                id: validEntryId2,
                kind: "savings",
                amount_minor: 2500000,
                category_id: catId,
                occurred_on: "2026-11-30",
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
            },
          ],
        }),
        headers: { "Content-Type": "application/json" },
      });

      const res = await pushHandler(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.applied).toContain(validEntryId1);
      expect(json.applied).toContain(validEntryId2);
      expect(json.applied).toHaveLength(2);

      expect(json.rejected).toContain(invalidEntryId);
      expect(json.rejected).toHaveLength(1);

      expect(json.skipped).toHaveLength(0);
    });

    it("returns 422 only when request body itself is malformed or invalid envelope", async () => {
      mockGetUser.mockResolvedValue({ data: { user: authedUser }, error: null });

      // Malformed JSON
      const badJsonReq = new NextRequest("http://localhost:3000/api/sync/push", {
        method: "POST",
        body: "not-json",
      });
      const badJsonRes = await pushHandler(badJsonReq);
      expect(badJsonRes.status).toBe(422);

      // Missing changes array
      const badEnvelopeReq = new NextRequest("http://localhost:3000/api/sync/push", {
        method: "POST",
        body: JSON.stringify({ notChanges: [] }),
      });
      const badEnvelopeRes = await pushHandler(badEnvelopeReq);
      expect(badEnvelopeRes.status).toBe(422);
    });
  });

  describe("Schema Completeness: Every EntryKind and CategoryScope must pass sync schemas", () => {
    it("verifies every entry kind in Database types passes syncEntryRowSchema and syncRecurringRuleRowSchema", () => {
      type DbEntryKind = Database["public"]["Enums"]["entry_kind"];
      const expectedKinds: DbEntryKind[] = ["income", "expense", "giving", "savings"];

      // Verify Zod enum covers all expected kinds
      const zodKinds = entryKindSchema.options;
      for (const kind of expectedKinds) {
        expect(zodKinds).toContain(kind);
      }

      // Test each kind in sync schemas
      for (const kind of expectedKinds) {
        const entryRow = {
          id: crypto.randomUUID(),
          kind,
          amount_minor: 10000,
          category_id: crypto.randomUUID(),
          occurred_on: "2026-11-30",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const entryResult = syncEntryRowSchema.safeParse(entryRow);
        expect(
          entryResult.success,
          `syncEntryRowSchema failed for entry kind: "${kind}" with error: ${JSON.stringify(entryResult.error?.issues)}`,
        ).toBe(true);

        const ruleRow = {
          id: crypto.randomUUID(),
          kind,
          frequency: "monthly",
          amount_minor: 10000,
          category_id: crypto.randomUUID(),
          next_due_on: "2026-12-01",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const ruleResult = syncRecurringRuleRowSchema.safeParse(ruleRow);
        expect(
          ruleResult.success,
          `syncRecurringRuleRowSchema failed for rule kind: "${kind}" with error: ${JSON.stringify(ruleResult.error?.issues)}`,
        ).toBe(true);
      }
    });

    it("verifies every category scope in Database types passes syncCategoryRowSchema", () => {
      type DbCategoryScope = Database["public"]["Enums"]["category_scope"];
      const expectedScopes: DbCategoryScope[] = [
        "income",
        "expense",
        "giving",
        "lent",
        "savings",
        "savings_platform",
      ];

      // Verify Zod enum covers all expected scopes
      const zodScopes = categoryScopeSchema.options;
      for (const scope of expectedScopes) {
        expect(zodScopes).toContain(scope);
      }

      // Test each scope in syncCategoryRowSchema
      for (const scope of expectedScopes) {
        const catRow = {
          id: crypto.randomUUID(),
          scope,
          name: `Test ${scope}`,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const catResult = syncCategoryRowSchema.safeParse(catRow);
        expect(
          catResult.success,
          `syncCategoryRowSchema failed for scope: "${scope}" with error: ${JSON.stringify(catResult.error?.issues)}`,
        ).toBe(true);
      }
    });
  });

  describe("Client: Outbox protection, sync_rejections store and status pill label", () => {
    it("records rejected rows in sync_rejections, keeps local row, deletes only resolved outbox items, and sets error label", async () => {
      const db = new MoneyMapDatabase(`test-resilience-${Date.now()}`);
      setCurrentUserId("user-client-resilience");

      const validId = crypto.randomUUID();
      const invalidId = crypto.randomUUID();
      const catId = crypto.randomUUID();

      // Seed local entries
      await db.entries.bulkAdd([
        {
          id: validId,
          user_id: "user-client-resilience",
          kind: "income",
          amount_minor: 10000,
          category_id: catId,
          occurred_on: "2026-11-30",
          counterparty: null,
          description: null,
          recurring_rule_id: null,
          deleted_at: null,
          server_updated_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        {
          id: invalidId,
          user_id: "user-client-resilience",
          kind: "savings",
          amount_minor: 20000,
          category_id: catId,
          occurred_on: "2026-11-30",
          counterparty: null,
          description: null,
          recurring_rule_id: null,
          deleted_at: null,
          server_updated_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ]);

      // Add both to outbox
      await db.outbox.bulkAdd([
        { table: "entries", row_id: validId },
        { table: "entries", row_id: invalidId },
      ]);

      // Mock fetch returning valid applied and invalid rejected
      const mockFetch: typeof fetch = async () => {
        return new Response(
          JSON.stringify({
            applied: [validId],
            skipped: [],
            rejected: [invalidId],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };

      const result = await push(db, mockFetch);
      expect(result.applied).toEqual([validId]);
      expect(result.rejected).toEqual([invalidId]);

      // Outbox should be drained of resolved items (applied & rejected)
      const remainingOutbox = await db.outbox.toArray();
      expect(remainingOutbox).toHaveLength(0);

      // Local rejected row must still exist
      const localRejected = await db.entries.get(invalidId);
      expect(localRejected).toBeDefined();

      // sync_rejections store must record the rejected row
      const rejections = await db.sync_rejections.toArray();
      expect(rejections).toHaveLength(1);
      expect(rejections[0].row_id).toBe(invalidId);
      expect(rejections[0].table).toBe("entries");

      // Status pill label must be set to "Some changes couldn't sync"
      expect(getSyncStatus()).toBe("error");
      expect(getSyncErrorLabel()).toBe("Some changes couldn't sync");
    });

    it("keeps all outbox items on whole-request 422 error without bulk-deleting them", async () => {
      const db = new MoneyMapDatabase(`test-422-safety-${Date.now()}`);
      setCurrentUserId("user-client-422");

      const entryId = crypto.randomUUID();
      await db.entries.add({
        id: entryId,
        user_id: "user-client-422",
        kind: "expense",
        amount_minor: 5000,
        category_id: crypto.randomUUID(),
        occurred_on: "2026-11-30",
        counterparty: null,
        description: null,
        recurring_rule_id: null,
        deleted_at: null,
        server_updated_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

      await db.outbox.add({ table: "entries", row_id: entryId });

      // Mock fetch returning whole-request 422
      const mockFetch: typeof fetch = async () => {
        return new Response(JSON.stringify({ error: "invalid" }), {
          status: 422,
          headers: { "Content-Type": "application/json" },
        });
      };

      // Push throws on 422
      await expect(push(db, mockFetch)).rejects.toThrow("Sync push failed with status 422");

      // Verify outbox item was NOT deleted
      const outboxCount = await db.outbox.count();
      expect(outboxCount).toBe(1);
    });
  });

  describe("One-time recovery for lost rows", () => {
    it("re-adds local rows updated on or after 2026-11-29 to outbox and pushes once", async () => {
      const db = new MoneyMapDatabase(`test-recovery-${Date.now()}`);
      const userId = "user-recovery-456";
      setCurrentUserId(userId);

      const pushedBatches: { table: SyncableTable; row: Record<string, unknown> }[][] = [];

      const mockFetch: typeof fetch = async (_url, init) => {
        const body = JSON.parse(init?.body as string);
        pushedBatches.push(body.changes);
        return new Response(
          JSON.stringify({
            applied: body.changes.map((c: { row: { id?: string; user_id?: string } }) => c.row.id || c.row.user_id),
            skipped: [],
            rejected: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };

      // Create an old entry (before cutoff: 2026-11-28)
      const oldEntryId = crypto.randomUUID();
      await db.entries.add({
        id: oldEntryId,
        user_id: userId,
        kind: "income",
        amount_minor: 10000,
        category_id: crypto.randomUUID(),
        occurred_on: "2026-11-28",
        counterparty: null,
        description: null,
        recurring_rule_id: null,
        deleted_at: null,
        server_updated_at: "2026-11-28T10:00:00Z",
        created_at: "2026-11-28T10:00:00Z",
        updated_at: "2026-11-28T10:00:00Z",
      });

      // Create a recent entry (on or after cutoff: 2026-11-30)
      const recentEntryId = crypto.randomUUID();
      await db.entries.add({
        id: recentEntryId,
        user_id: userId,
        kind: "savings",
        amount_minor: 2500000,
        category_id: crypto.randomUUID(),
        occurred_on: "2026-11-30",
        counterparty: null,
        description: null,
        recurring_rule_id: null,
        deleted_at: null,
        server_updated_at: "2026-11-30T12:00:00Z",
        created_at: "2026-11-30T12:00:00Z",
        updated_at: "2026-11-30T12:00:00Z",
      });

      // Run recovery
      const recoveredCount = await recoverLostRows(db, userId, mockFetch);
      expect(recoveredCount).toBe(1);

      // Verify pushed changes contained only the recent entry
      expect(pushedBatches).toHaveLength(1);
      expect(pushedBatches[0][0].table).toBe("entries");
      expect(pushedBatches[0][0].row.id).toBe(recentEntryId);

      // Verify resync marker was recorded in settings & meta
      const resyncKey = `resync_2026_11_30${userId}`;
      const metaItem = await db.meta.get(resyncKey);
      expect(metaItem?.value).toBe(true);

      const settingItem = await db.settings.get(resyncKey);
      expect(settingItem?.value).toBe(true);

      // Second recovery call should do nothing
      const secondRun = await recoverLostRows(db, userId, mockFetch);
      expect(secondRun).toBe(0);
      expect(pushedBatches).toHaveLength(1);
    });

    it("skips recovery for guest users (userId = null)", async () => {
      const db = new MoneyMapDatabase(`test-recovery-guest-${Date.now()}`);
      setCurrentUserId(null);

      const recovered = await recoverLostRows(db, null);
      expect(recovered).toBe(0);
    });
  });
});
