"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CategoriesSettings } from "@/components/categories-settings";
import { useReturnTo } from "@/lib/navigation";

export function PlatformsPageView() {
  const defaultUrl = "/settings";
  const returnTo = useReturnTo(defaultUrl);

  return (
    <div className="space-y-6">
      {/* Header with back navigation */}
      <div className="flex items-center gap-2">
        <Link
          href={returnTo}
          replace
          data-testid="platforms-back-btn"
          aria-label="Back to Settings"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer -ml-2"
        >
          <ArrowLeft className="size-5" />
        </Link>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Savings platforms
          </h1>
          <p className="text-xs text-muted-foreground">
            Manage, reorder, and customize platforms for savings.
          </p>
        </div>
      </div>

      {/* Platforms manager without limit */}
      <CategoriesSettings scope="savings_platform" itemTypeLabel="platform" />
    </div>
  );
}
