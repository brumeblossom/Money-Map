import * as React from "react";
import { PlatformsPageView } from "@/components/platforms-page-view";

export const instant = false;

export default function PlatformsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="py-6 text-center text-xs text-muted-foreground">
          Loading platforms...
        </div>
      }
    >
      <PlatformsPageView />
    </React.Suspense>
  );
}
