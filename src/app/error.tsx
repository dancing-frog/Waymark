"use client";
import { useEffect } from "react";
import { Logo, Action } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[waymark-ui]", error);
  }, [error]);

  return (
    <main className="min-h-dvh flex items-center justify-center px-6 py-16">
      <div className="panel stack max-w-md w-full">
        <Logo />
        <h1>Something went wrong</h1>
        <p className="text-sm">
          Waymark encountered an unexpected error while rendering this page. You
          can retry or reopen the demo workspace.
        </p>
        {error.digest && (
          <p className="mono text-xs">Reference: {error.digest}</p>
        )}
        <div className="row pt-2">
          <Button onClick={reset}>Try again</Button>
          <Action to="/demo" secondary>
            Open Demo
          </Action>
        </div>
      </div>
    </main>
  );
}
