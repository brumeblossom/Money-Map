"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export interface FitAmountProps extends React.HTMLAttributes<HTMLDivElement> {
  amount: string;
  maxSize?: number;
  minSize?: number;
  className?: string;
  containerClassName?: string;
  "data-testid"?: string;
}

export function FitAmount({
  amount,
  maxSize = 24,
  minSize = 12,
  className,
  containerClassName,
  "data-testid": testId,
  ...rest
}: FitAmountProps) {
  const [fontSize, setFontSize] = React.useState<number>(maxSize);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const textRef = React.useRef<HTMLSpanElement>(null);

  const adjustSize = React.useCallback(() => {
    const text = textRef.current;
    const container = containerRef.current;
    if (!text || !container) return;

    const targetWidth = container.clientWidth;
    if (targetWidth <= 0) return;

    let size = maxSize;
    text.style.fontSize = `${size}px`;

    // Step down 1px until scrollWidth <= clientWidth, stopping at minSize
    while (text.scrollWidth > container.clientWidth && size > minSize) {
      size -= 1;
      text.style.fontSize = `${size}px`;
    }

    setFontSize(size);
  }, [maxSize, minSize]);

  useIsomorphicLayoutEffect(() => {
    adjustSize();

    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => {
      adjustSize();
    });

    observer.observe(container);

    return () => {
      observer.disconnect();
    };
  }, [amount, adjustSize]);

  React.useEffect(() => {
    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        adjustSize();
      }).catch(() => {});
    }
  }, [adjustSize]);

  return (
    <div
      ref={containerRef}
      className={cn("w-full min-w-0 overflow-hidden", containerClassName)}
      {...rest}
    >
      <span
        ref={textRef}
        title={amount}
        data-testid={testId}
        style={{ fontSize: `${fontSize}px` }}
        className={cn(
          "block whitespace-nowrap overflow-hidden tabular-nums",
          className,
        )}
      >
        {amount}
      </span>
    </div>
  );
}
