"use client";
import { useEffect } from "react";
import { Action, Panel } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[waymark-dashboard]", error);
  }, [error]);

  return (
    <Panel title="Unable to render this view">
      <div className="stack">
        <p className="text-sm">
          An unexpected error occurred in this workspace panel. Your saved data
          is intact.
        </p>
        {error.digest && (
          <p className="mono text-xs">Reference: {error.digest}</p>
        )}
        <div className="row">
          <Button onClick={reset}>Retry view</Button>
          <Action to="/dashboard" secondary>
            Return to Overview
          </Action>
        </div>
      </div>
    </Panel>
  );
}
