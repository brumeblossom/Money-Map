import {
  db,
  type MoneyMapDatabase,
  type SyncableTable,
  type CategoryRow,
  type EntryRow,
  type LoanRow,
  type LoanPaymentRow,
  type RecurringRuleRow,
  type ProfileRow,
} from "@/lib/db/dexie";
import { getCurrentUserId, setCurrentUserId } from "@/lib/repo/user";
import { createClient as createBrowserSupabaseClient } from "@/lib/supabase/client";
import { mergeGuestCategories } from "./category-merge";
import { cleanupDuplicateCategories } from "@/lib/repo/seed";

export * from "./rate-limit";
export * from "./category-merge";

export type SyncState = "synced" | "syncing" | "offline" | "error";

export interface SyncStatusInfo {
  status: SyncState;
  outboxCount: number;
  label: string;
}

// Global state for sync engine
let currentStatus: SyncState = "synced";
let syncErrorLabel: string | null = null;
let isRunning = false;
let queuedRerun = false;
let retryAttempt = 0;
let backoffTimer: ReturnType<typeof setTimeout> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let isInitialized = false;
let activeCleanupSync: (() => void) | null = null;

export function getSyncErrorLabel(): string | null {
  return syncErrorLabel;
}

export function setSyncErrorLabel(label: string | null): void {
  syncErrorLabel = label;
}

export function stopSync(): void {
  if (activeCleanupSync) {
    try {
      activeCleanupSync();
    } catch {}
    activeCleanupSync = null;
  }
  isInitialized = false;
}

function withTimeout<T>(promise: Promise<T>, ms = 3000): Promise<T | void> {
  let timeoutId: ReturnType<typeof setTimeout>;
  const timeoutPromise = new Promise<void>((resolve) => {
    timeoutId = setTimeout(resolve, ms);
  });
  return Promise.race([
    promise.then((res) => {
      clearTimeout(timeoutId);
      return res;
    }),
    timeoutPromise,
  ]).catch((err) => {
    clearTimeout(timeoutId);
    console.warn("Operation timed out or failed:", err);
  });
}

/**
 * Shared local session clean-up function.
 * Clears cookies, service worker page caches, every Dexie table, moneymap_* storage, and active user ID.
 * Each step is wrapped with a 3-second timeout so it never freezes.
 */
export async function clearLocalSession(
  database: MoneyMapDatabase = db,
): Promise<void> {
  // 1. Clear mock, session and app cookies
  if (typeof document !== "undefined") {
    const cookiesToClear = [
      "moneymap_guest",
      "mm_guest",
      "moneymap_mock_user",
      "moneymap_has_session",
      "moneymap_is_admin",
    ];
    for (const name of cookiesToClear) {
      document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
    }
    // Also clear any sb-* cookies
    document.cookie.split(";").forEach((cookie) => {
      const eqPos = cookie.indexOf("=");
      const name = eqPos > -1 ? cookie.slice(0, eqPos).trim() : cookie.trim();
      if (name.startsWith("sb-")) {
        document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
      }
    });
  }

  // 2. Clear moneymap_* storage and Supabase auth keys from localStorage & sessionStorage
  if (typeof window !== "undefined") {
    try {
      const localKeysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith("moneymap") || key.startsWith("sb-") || key.includes("supabase"))) {
          localKeysToRemove.push(key);
        }
      }
      localKeysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {}

    try {
      const sessionKeysToRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key && (key.startsWith("moneymap") || key.startsWith("sb-") || key.includes("supabase"))) {
          sessionKeysToRemove.push(key);
        }
      }
      sessionKeysToRemove.forEach((k) => sessionStorage.removeItem(k));
    } catch {}
  }

  // 3. Clear service worker HTML caches (wrapped in 3s timeout)
  if (typeof caches !== "undefined") {
    await withTimeout(
      Promise.all([
        caches.delete("pages-html-cache"),
        caches.delete("pages-rsc-cache"),
      ]),
      3000,
    );
  }

  // 4. Clear every Dexie table (wrapped in 3s timeout)
  const clearPromises: Promise<unknown>[] = [
    database.entries.clear(),
    database.categories.clear(),
    database.loans.clear(),
    database.loan_payments.clear(),
    database.recurring_rules.clear(),
    database.profiles.clear(),
    database.outbox.clear(),
    database.meta.clear(),
  ];

  if (database.sync_rejections) {
    clearPromises.push(database.sync_rejections.clear());
  }
  if (database.settings) {
    clearPromises.push(database.settings.clear());
  }

  await withTimeout(Promise.all(clearPromises), 3000);

  setSyncErrorLabel(null);
  setSyncStatus("synced");

  // 5. Reset active user ID
  setCurrentUserId(null);
}

// Subscribers for status updates
const statusListeners = new Set<(status: SyncState) => void>();

export function getSyncStatus(): SyncState {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return "offline";
  }
  return currentStatus;
}

function setSyncStatus(status: SyncState): void {
  currentStatus = status;
  for (const listener of statusListeners) {
    try {
      listener(status);
    } catch (e) {
      console.error("Error in sync status listener", e);
    }
  }
}

export function subscribeSyncStatus(listener: (status: SyncState) => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

const BACKOFF_DELAYS = [5000, 15000, 60000, 300000];

function getBackoffDelay(attempt: number): number {
  if (attempt >= BACKOFF_DELAYS.length) {
    return BACKOFF_DELAYS[BACKOFF_DELAYS.length - 1]; // 5 minutes
  }
  return BACKOFF_DELAYS[attempt];
}

/**
 * Schedule a debounced sync cycle after local writes (PRD Section 8: 2 s debounced).
 */
export function scheduleDebouncedSync(delayMs = 2000, database: MoneyMapDatabase = db): void {
  if (typeof window === "undefined") return;

  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }

  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    run(database).catch((err) => {
      console.error("Debounced sync error:", err);
    });
  }, delayMs);
}

/**
 * Step 1: Push outbox rows to POST /api/sync/push (PRD Section 8)
 * Reads up to 500 items, sends current rows, and removes applied/skipped/rejected items.
 */
export async function push(
  database: MoneyMapDatabase = db,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<{ applied: string[]; skipped: string[]; rejected: string[] }> {
  const userId = getCurrentUserId();
  if (!userId) {
    return { applied: [], skipped: [], rejected: [] };
  }

  let totalApplied: string[] = [];
  let totalSkipped: string[] = [];
  let totalRejected: string[] = [];

  // Loop until outbox is empty
  while (true) {
    const outboxItems = await database.outbox.orderBy("seq").limit(500).toArray();
    if (outboxItems.length === 0) break;

    // Deduplicate by (table, row_id) and build changes array
    const seen = new Set<string>();
    const changes: { table: SyncableTable; row: Record<string, unknown> }[] = [];
    const missingSeqs: number[] = [];

    for (const item of outboxItems) {
      const key = `${item.table}:${item.row_id}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const tableRef = database.table(item.table);
      const row = (await tableRef.get(item.row_id)) as Record<string, unknown> | undefined;

      if (!row) {
        if (item.seq !== undefined) missingSeqs.push(item.seq);
        continue;
      }

      changes.push({
        table: item.table,
        row: {
          ...row,
          user_id: userId,
        },
      });
    }

    // Clean up any missing outbox items
    if (missingSeqs.length > 0) {
      await database.outbox.bulkDelete(missingSeqs);
    }

    if (changes.length === 0) {
      break;
    }

    const res = await fetchFn("/api/sync/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ changes }),
    });

    if (!res.ok) {
      // On 422 or any server error: keep items in outbox, set error state, retry with backoff
      throw new Error(`Sync push failed with status ${res.status}`);
    }

    const result = (await res.json()) as {
      applied?: string[];
      skipped?: string[];
      rejected?: string[];
    };

    const appliedIds = result.applied ?? [];
    const skippedIds = result.skipped ?? [];
    const rejectedIds = result.rejected ?? [];

    totalApplied = [...totalApplied, ...appliedIds];
    totalSkipped = [...totalSkipped, ...skippedIds];
    totalRejected = [...totalRejected, ...rejectedIds];

    // Record rejected rows in sync_rejections store and set error state
    if (rejectedIds.length > 0 && database.sync_rejections) {
      for (const rejId of rejectedIds) {
        const change = changes.find(
          (c) =>
            (c.row as { id?: string; user_id?: string }).id === rejId ||
            (c.row as { user_id?: string }).user_id === rejId,
        );
        try {
          await database.sync_rejections.add({
            row_id: rejId,
            table: change?.table ?? "unknown",
            reason: "Schema validation or server rejection",
            time: new Date().toISOString(),
          });
        } catch (e) {
          console.error("Failed to record sync rejection:", e);
        }
      }
      setSyncErrorLabel("Some changes couldn't sync");
      setSyncStatus("error");
    }

    // Never bulk-delete a whole batch. Remove only ids in applied, skipped, or rejected.
    const resolvedIds = new Set([...appliedIds, ...skippedIds, ...rejectedIds]);

    const seqsToDelete = outboxItems
      .filter((item) => resolvedIds.has(item.row_id) && item.seq !== undefined)
      .map((item) => item.seq as number);

    if (seqsToDelete.length > 0) {
      await database.outbox.bulkDelete(seqsToDelete);
    }

    // If batch was smaller than 500 or outbox is drained, stop
    if (outboxItems.length < 500) break;
  }

  return { applied: totalApplied, skipped: totalSkipped, rejected: totalRejected };
}

/**
 * Step 2: Pull rows from GET /api/sync/pull?since=<meta.last_pull_at> (PRD Section 8)
 * Loops while has_more is true; keeps whichever copy has the later updated_at;
 * saves server_time as the new last_pull_at.
 */
export async function pull(
  database: MoneyMapDatabase = db,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<void> {
  const userId = getCurrentUserId();
  if (!userId) return;

  const lastPullMeta = await database.meta.get("last_pull_at");
  let since = (lastPullMeta?.value as string) || "";

  while (true) {
    const url = since
      ? `/api/sync/pull?since=${encodeURIComponent(since)}`
      : "/api/sync/pull";

    const res = await fetchFn(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });

    if (!res.ok) {
      throw new Error(`Sync pull failed with status ${res.status}`);
    }

    const data = (await res.json()) as {
      rows: {
        categories: CategoryRow[];
        entries: EntryRow[];
        loans: LoanRow[];
        loan_payments: LoanPaymentRow[];
        recurring_rules: RecurringRuleRow[];
        profiles: ProfileRow[];
      };
      server_time: string;
      has_more: boolean;
    };

    // 1. Guest category merge: merge default categories with matching slug
    if (data.rows.categories && data.rows.categories.length > 0) {
      await mergeGuestCategories(data.rows.categories, database);
    }

    // 2. Apply rows using last-write-wins on updated_at
    const tables: SyncableTable[] = [
      "profiles",
      "categories",
      "loans",
      "entries",
      "loan_payments",
      "recurring_rules",
    ];

    for (const tableName of tables) {
      const incomingRows = data.rows[tableName] ?? [];
      const tableRef = database.table(tableName);

      for (const row of incomingRows as Record<string, unknown>[]) {
        const idKey = tableName === "profiles" ? "user_id" : "id";
        const key = row[idKey] as string;
        if (!key) continue;

        const localRow = (await tableRef.get(key)) as Record<string, unknown> | undefined;

        if (!localRow) {
          await tableRef.put(row);
        } else {
          const incomingTime = new Date(row.updated_at as string).getTime();
          const localTime = new Date(localRow.updated_at as string).getTime();

          // Keep whichever copy has the later updated_at
          if (incomingTime >= localTime) {
            await tableRef.put(row);
          }
        }
      }
    }

    // Save server_time as the new last_pull_at
    await database.meta.put({
      key: "last_pull_at",
      value: data.server_time,
    });

    if (!data.has_more) {
      break;
    }

    since = data.server_time;
  }

  // Ensure duplicate categories are cleaned up after pull
  await cleanupDuplicateCategories(database);
}

/**
 * One-time recovery for lost rows (runs once per signed-in user per device, after the first successful pull).
 * Re-adds to the outbox every local row in entries, categories, loans, loan_payments, recurring_rules, and profile
 * whose updated_at is on or after 2026-11-29T00:00:00Z, then runs sync.
 * Marked done in Dexie settings with key "resync_2026_11_30" + user id. Guests are skipped.
 */
export async function recoverLostRows(
  database: MoneyMapDatabase = db,
  userId: string | null = getCurrentUserId(),
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<number> {
  if (!userId) return 0;

  const resyncKey = `resync_2026_11_30${userId}`;

  // Check if already completed in settings or meta
  const metaDone = await database.meta.get(resyncKey);
  const settingsDone = database.settings ? await database.settings.get(resyncKey) : null;
  if (metaDone || settingsDone) {
    return 0;
  }

  const CUTOFF = new Date("2026-11-29T00:00:00Z").getTime();
  const outboxItemsToAdd: { table: SyncableTable; row_id: string }[] = [];

  // 1. entries
  const entries = await database.entries.toArray();
  for (const e of entries) {
    if (e.updated_at && new Date(e.updated_at).getTime() >= CUTOFF) {
      outboxItemsToAdd.push({ table: "entries", row_id: e.id });
    }
  }

  // 2. categories
  const categories = await database.categories.toArray();
  for (const c of categories) {
    if (c.updated_at && new Date(c.updated_at).getTime() >= CUTOFF) {
      outboxItemsToAdd.push({ table: "categories", row_id: c.id });
    }
  }

  // 3. loans
  const loans = await database.loans.toArray();
  for (const l of loans) {
    if (l.updated_at && new Date(l.updated_at).getTime() >= CUTOFF) {
      outboxItemsToAdd.push({ table: "loans", row_id: l.id });
    }
  }

  // 4. loan_payments
  const payments = await database.loan_payments.toArray();
  for (const p of payments) {
    if (p.updated_at && new Date(p.updated_at).getTime() >= CUTOFF) {
      outboxItemsToAdd.push({ table: "loan_payments", row_id: p.id });
    }
  }

  // 5. recurring_rules
  const rules = await database.recurring_rules.toArray();
  for (const r of rules) {
    if (r.updated_at && new Date(r.updated_at).getTime() >= CUTOFF) {
      outboxItemsToAdd.push({ table: "recurring_rules", row_id: r.id });
    }
  }

  // 6. profile
  const profile = await database.profiles.get(userId);
  if (profile && profile.updated_at && new Date(profile.updated_at).getTime() >= CUTOFF) {
    outboxItemsToAdd.push({ table: "profiles", row_id: profile.user_id });
  }

  if (outboxItemsToAdd.length > 0) {
    // Avoid duplicate rows already in outbox
    const existingOutbox = await database.outbox.toArray();
    const existingSet = new Set(existingOutbox.map((o) => `${o.table}:${o.row_id}`));
    const toAdd = outboxItemsToAdd.filter((item) => !existingSet.has(`${item.table}:${item.row_id}`));
    if (toAdd.length > 0) {
      await database.outbox.bulkAdd(toAdd);
    }
  }

  // Mark done in Dexie settings and meta
  await database.meta.put({ key: resyncKey, value: true });
  if (database.settings) {
    await database.settings.put({ key: resyncKey, value: true });
  }

  // Push newly queued outbox items
  if (outboxItemsToAdd.length > 0) {
    await push(database, fetchFn);
  }

  return outboxItemsToAdd.length;
}

/**
 * Main sync cycle: push then pull (PRD Section 8).
 * Never runs two cycles at once.
 */
export async function run(
  database: MoneyMapDatabase = db,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<void> {
  // Only when signed in and online
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    setSyncStatus("offline");
    return;
  }

  const userId = getCurrentUserId();
  if (!userId) {
    // Guest mode: do not sync
    return;
  }

  // Concurrency guard: Never run two cycles at once
  if (isRunning) {
    queuedRerun = true;
    return;
  }

  isRunning = true;
  setSyncStatus("syncing");

  try {
    // 1. Push
    await push(database, fetchFn);

    // 2. Pull
    await pull(database, fetchFn);

    // 3. One-time recovery for lost rows after first successful pull
    await recoverLostRows(database, userId, fetchFn);

    // Success: reset backoff
    retryAttempt = 0;
    if (backoffTimer) {
      clearTimeout(backoffTimer);
      backoffTimer = null;
    }

    // Check if there are sync rejections
    const rejectionCount = database.sync_rejections ? await database.sync_rejections.count() : 0;
    if (rejectionCount > 0) {
      setSyncErrorLabel("Some changes couldn't sync");
      setSyncStatus("error");
    } else {
      setSyncErrorLabel(null);
      setSyncStatus("synced");
    }
  } catch (error) {
    console.error("Sync cycle error:", error);
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncStatus("offline");
    } else {
      if (!syncErrorLabel) {
        setSyncErrorLabel("Couldn't sync, retrying");
      }
      setSyncStatus("error");
    }

    // Network error backoff retry: 5 s, 15 s, 60 s, then every 5 min
    const delay = getBackoffDelay(retryAttempt);
    retryAttempt++;

    if (backoffTimer) clearTimeout(backoffTimer);
    backoffTimer = setTimeout(() => {
      backoffTimer = null;
      run(database, fetchFn).catch((e) => {
        console.error("Backoff retry failed:", e);
      });
    }, delay);
  } finally {
    isRunning = false;

    if (queuedRerun) {
      queuedRerun = false;
      setTimeout(() => {
        run(database, fetchFn).catch((e) => {
          console.error("Queued rerun failed:", e);
        });
      }, 0);
    }
  }
}

/**
 * Initialize sync listeners and background triggers (PRD Section 8)
 * - app start
 * - browser online event
 * - 2 s after local writes debounced (wired via repo)
 * - every 60 s while visible
 * - on visibilitychange
 */
export function initSync(database: MoneyMapDatabase = db): () => void {
  if (typeof window === "undefined" || isInitialized) {
    return () => {};
  }
  isInitialized = true;

  // 1. Online / Offline events
  const handleOnline = () => {
    retryAttempt = 0;
    if (backoffTimer) {
      clearTimeout(backoffTimer);
      backoffTimer = null;
    }
    run(database).catch((e) => console.error("Sync on online failed:", e));
  };

  const handleOffline = () => {
    setSyncStatus("offline");
  };

  window.addEventListener("online", handleOnline);
  window.addEventListener("offline", handleOffline);

  // 2. Visibility change event
  const handleVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      run(database).catch((e) => console.error("Sync on visibilitychange failed:", e));
    }
  };
  document.addEventListener("visibilitychange", handleVisibilityChange);

  // 3. 60 s interval while visible
  const intervalId = setInterval(() => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      run(database).catch((e) => console.error("Periodic sync failed:", e));
    }
  }, 60000);

  // 4. Initial run on app start if user is already signed in
  const supabase = createBrowserSupabaseClient();
  supabase.auth.getSession().then(({ data }) => {
    let userId = data?.session?.user?.id ?? null;
    if (!userId && typeof document !== "undefined") {
      const match = document.cookie.match(/moneymap_mock_user=([^;]+)/);
      if (match) userId = match[1];
    }
    if (userId) {
      setCurrentUserId(userId);
      run(database).catch((e) => console.error("Initial sync run failed:", e));
    }
  });

  const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user?.id) {
      setCurrentUserId(session.user.id);
      run(database).catch((e) => console.error("Auth change sync run failed:", e));
    } else {
      setCurrentUserId(null);
    }
  });

  const cleanup = () => {
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("offline", handleOffline);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    clearInterval(intervalId);
    authListener?.subscription.unsubscribe();
    isInitialized = false;
    if (activeCleanupSync === cleanup) {
      activeCleanupSync = null;
    }
  };
  activeCleanupSync = cleanup;
  return cleanup;
}

if (typeof window !== "undefined") {
  (window as unknown as { __sync?: { run: typeof run; push: typeof push; pull: typeof pull; recoverLostRows: typeof recoverLostRows } }).__sync = {
    run,
    push,
    pull,
    recoverLostRows,
  };
}

/**
 * Sign out: final push if online, then clear Dexie, go to /welcome (PRD Section 8).
 */
export async function signOut(
  database: MoneyMapDatabase = db,
  router?: { push: (url: string) => void },
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<void> {
  // 1. Run one last push if online
  if (typeof navigator !== "undefined" && navigator.onLine) {
    try {
      await withTimeout(push(database, fetchFn), 3000);
    } catch (e) {
      console.warn("Final push on sign out warning:", e);
    }
  }

  // 2. Sign out of Supabase auth
  try {
    const supabase = createBrowserSupabaseClient();
    await withTimeout(supabase.auth.signOut(), 3000);
  } catch (e) {
    console.error("Supabase signOut error:", e);
  }

  // 3. Clear local session
  await clearLocalSession(database);

  // 4. Full page navigation to "/" so landing page renders cleanly
  if (router) {
    router.push("/");
  }
  if (typeof window !== "undefined") {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/";
  }
}

/**
 * Sign out of all devices (Prompt 15b Item 6: supabase.auth.signOut({ scope: 'global' }))
 */
export async function signOutAllDevices(
  database: MoneyMapDatabase = db,
  router?: { push: (url: string) => void },
): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.onLine) {
    try {
      await withTimeout(push(database), 3000);
    } catch (e) {
      console.error("Push error before global sign out:", e);
    }
  }

  try {
    const supabase = createBrowserSupabaseClient();
    await withTimeout(supabase.auth.signOut({ scope: "global" }), 3000);
  } catch (e) {
    console.error("Supabase global signOut error:", e);
  }

  await clearLocalSession(database);

  if (router) {
    router.push("/");
  }
  if (typeof window !== "undefined") {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/";
  }
}

