"use client";
import { Tooltip } from "radix-ui";
import type { ReactNode } from "react";

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={180} skipDelayDuration={120}>
      {children}
    </Tooltip.Provider>
  );
}

export function InfoTooltip({
  content,
  children,
}: {
  content: ReactNode;
  children: ReactNode;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          sideOffset={6}
          className="z-50 max-w-xs rounded-lg border border-[#352f29] bg-[#161412] px-3 py-2 text-xs leading-relaxed text-[#faf6f0] shadow-xl"
        >
          {content}
          <Tooltip.Arrow className="fill-[#161412]" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
