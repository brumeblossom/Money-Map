import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  syncableTableSchema,
  syncCategoryRowSchema,
  syncEntryRowSchema,
  syncLoanRowSchema,
  syncLoanPaymentRowSchema,
  syncRecurringRuleRowSchema,
  syncProfileRowSchema,
  type SyncableTableName,
} from "@/lib/schemas";
import { checkSyncRateLimit } from "@/lib/sync/rate-limit";
import { z } from "zod";

// Upsert tables in foreign key dependency order
const TABLE_ORDER: SyncableTableName[] = [
  "profiles",
  "categories",
  "loans",
  "entries",
  "loan_payments",
  "recurring_rules",
];

// Schema for each table row
const TABLE_ROW_SCHEMAS: Record<SyncableTableName, z.ZodTypeAny> = {
  categories: syncCategoryRowSchema,
  entries: syncEntryRowSchema,
  loans: syncLoanRowSchema,
  loan_payments: syncLoanPaymentRowSchema,
  recurring_rules: syncRecurringRuleRowSchema,
  profiles: syncProfileRowSchema,
};

// Envelope schema: validates only the request structure, not individual rows
const syncPushEnvelopeSchema = z.object({
  changes: z
    .array(
      z.object({
        table: syncableTableSchema,
        row: z.record(z.string(), z.unknown()),
      }),
    )
    .max(500, "Maximum 500 changes per push"),
});

export async function POST(req: NextRequest) {
  // 1. Session Authentication (PRD section 7: 401 without a session)
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (!user || authError) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // 2. Rate Limiting (PRD section 7: 60 requests per minute per user -> 429)
  if (!checkSyncRateLimit(user.id)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  // 3. Request Body Parsing & Envelope Validation (422 only when body is not valid JSON or expected shape)
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "invalid", issues: [{ message: "Invalid JSON body" }] },
      { status: 422 },
    );
  }

  const envelopeParsed = syncPushEnvelopeSchema.safeParse(body);
  if (!envelopeParsed.success) {
    return NextResponse.json(
      { error: "invalid", issues: envelopeParsed.error.issues },
      { status: 422 },
    );
  }

  const { changes } = envelopeParsed.data;
  const applied: string[] = [];
  const skipped: string[] = [];
  const rejected: string[] = [];
  const validChanges: { table: SyncableTableName; row: Record<string, unknown> }[] = [];
  const remappedCategoryIds = new Map<string, string>();

  // Validate EACH change on its own instead of failing the whole batch
  for (const change of changes) {
    const table = change.table as SyncableTableName;
    const schema = TABLE_ROW_SCHEMAS[table];
    const rowId =
      (change.row.id as string) ||
      (change.row.user_id as string) ||
      user.id;

    if (!schema) {
      console.error(`Sync push rejected row: unknown table ${table} (id: ${rowId})`);
      rejected.push(rowId);
      continue;
    }

    const rowParsed = schema.safeParse(change.row);
    if (!rowParsed.success) {
      console.error(
        `Sync push rejected row in table ${table} (id: ${rowId}):`,
        rowParsed.error.message,
      );
      rejected.push(rowId);
      continue;
    }

    validChanges.push({
      table,
      row: rowParsed.data as Record<string, unknown>,
    });
  }

  if (validChanges.length === 0) {
    return NextResponse.json({ applied, skipped, rejected }, { status: 200 });
  }

  // 4. Process valid changes by table in dependency order (Last-write-wins by updated_at)
  for (const table of TABLE_ORDER) {
    const tableChanges = validChanges.filter((c) => c.table === table);
    if (tableChanges.length === 0) continue;

    // Fetch existing server copies for these rows
    const existingMap = new Map<string, { id?: string; user_id?: string; updated_at: string }>();

    if (table === "profiles") {
      const { data, error } = await supabase
        .from("profiles")
        .select("user_id, updated_at")
        .eq("user_id", user.id);

      if (!error && data) {
        for (const row of data) {
          existingMap.set(row.user_id, row);
        }
      }
    } else {
      const ids = tableChanges.map((c) => (c.row as { id: string }).id);
      const { data, error } = await supabase
        .from(table)
        .select("id, updated_at")
        .in("id", ids)
        .eq("user_id", user.id);

      if (!error && data) {
        for (const row of data as { id: string; updated_at: string }[]) {
          existingMap.set(row.id, row);
        }
      }
    }

    // For categories, fetch all user categories to merge duplicates and avoid unique constraint crashes
    let existingUserCategories: {
      id: string;
      scope: string;
      name: string;
      slug: string | null;
      updated_at: string;
      deleted_at: string | null;
    }[] = [];

    if (table === "categories") {
      const { data } = await supabase
        .from("categories")
        .select("id, scope, name, slug, updated_at, deleted_at")
        .eq("user_id", user.id);

      if (data) {
        existingUserCategories = data;
      }
    }

    // Determine applied vs skipped per row
    const toUpsert: Record<string, unknown>[] = [];

    for (const change of tableChanges) {
      // Re-point category_id if remapped
      if (remappedCategoryIds.size > 0 && "category_id" in change.row) {
        const oldCatId = (change.row as { category_id: string }).category_id;
        const remapped = remappedCategoryIds.get(oldCatId);
        if (remapped) {
          (change.row as { category_id: string }).category_id = remapped;
        }
      }

      const id =
        table === "profiles"
          ? user.id
          : (change.row as { id: string }).id;

      // Check category duplicate on server by (scope, slug || name)
      if (table === "categories") {
        const catRow = change.row as {
          id: string;
          scope: string;
          name: string;
          slug?: string | null;
          updated_at: string;
          deleted_at?: string | null;
        };

        const matchingServerCat = existingUserCategories.find(
          (c) =>
            c.id !== catRow.id &&
            c.scope === catRow.scope &&
            ((catRow.slug && c.slug === catRow.slug) ||
              c.name.trim().toLowerCase() === catRow.name.trim().toLowerCase()),
        );

        if (matchingServerCat) {
          remappedCategoryIds.set(catRow.id, matchingServerCat.id);
          applied.push(catRow.id);

          // If the incoming category was soft-deleted as part of deduplication,
          // do NOT delete the server's canonical category!
          if (!catRow.deleted_at) {
            const incomingTime = new Date(catRow.updated_at).getTime();
            const serverTime = new Date(matchingServerCat.updated_at).getTime();
            if (incomingTime > serverTime) {
              toUpsert.push({
                ...catRow,
                id: matchingServerCat.id,
                user_id: user.id,
              });
            }
          }
          continue;
        }
      }

      const incomingUpdatedAt = new Date(change.row.updated_at as string).getTime();
      const serverRow = existingMap.get(id);

      if (serverRow) {
        const serverUpdatedAt = new Date(serverRow.updated_at).getTime();
        // A row is skipped when the server copy has a later updated_at
        if (serverUpdatedAt > incomingUpdatedAt) {
          skipped.push(id);
          continue;
        }
      }

      applied.push(id);

      // Force user_id to the authenticated caller session
      const rowToUpsert = {
        ...change.row,
        user_id: user.id,
      };

      // Strip client-side transient fields if present
      delete (rowToUpsert as { server_updated_at?: string }).server_updated_at;

      toUpsert.push(rowToUpsert);
    }

    // Upsert into Supabase with individual fallback if batch fails
    if (toUpsert.length > 0) {
      if (table === "profiles") {
        const { error } = await supabase
          .from("profiles")
          .upsert(toUpsert as never[], { onConflict: "user_id" });

        if (error) {
          console.error(`Error upserting profiles batch, falling back:`, error);
          for (const row of toUpsert) {
            const { error: rowErr } = await supabase
              .from("profiles")
              .upsert(row as never, { onConflict: "user_id" });
            if (rowErr) {
              console.error(`Permanent sync rejection for profiles row:`, row, rowErr.message);
              if (!rejected.includes(user.id)) rejected.push(user.id);
              const appIdx = applied.indexOf(user.id);
              if (appIdx !== -1) applied.splice(appIdx, 1);
            }
          }
        }
      } else {
        const { error } = await supabase
          .from(table)
          .upsert(toUpsert as never[], { onConflict: "id" });

        if (error) {
          console.error(`Error upserting ${table} batch, falling back to per-row upsert:`, error.message);
          for (const row of toUpsert) {
            const rowId = (row as { id: string }).id;
            const rowToInsert = row;

            // If category unique constraint conflict on (user_id, scope, name)
            if (table === "categories") {
              const cat = row as {
                id: string;
                scope: "income" | "expense" | "giving" | "lent" | "savings" | "savings_platform";
                name: string;
              };
              const { data: conflictCat } = await supabase
                .from("categories")
                .select("id")
                .eq("user_id", user.id)
                .eq("scope", cat.scope)
                .ilike("name", cat.name.trim())
                .maybeSingle();

              if (conflictCat && conflictCat.id !== cat.id) {
                remappedCategoryIds.set(cat.id, conflictCat.id);
                if (!applied.includes(cat.id)) applied.push(cat.id);
                continue;
              }
            }

            const { error: rowErr } = await supabase
              .from(table)
              .upsert(rowToInsert as never, { onConflict: "id" });

            if (rowErr) {
              console.error(`Permanent sync rejection for ${table} row ${rowId}:`, rowErr.message);
              if (!rejected.includes(rowId)) rejected.push(rowId);
              const appIdx = applied.indexOf(rowId);
              if (appIdx !== -1) applied.splice(appIdx, 1);
            }
          }
        }
      }
    }
  }

  return NextResponse.json({ applied, skipped, rejected }, { status: 200 });
}

