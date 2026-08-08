"use client";

import type { ReactNode } from "react";
import { MessageCircle } from "lucide-react";

type HaloTopProps = {
  /** Secondary line under the brand (room title, admin label, etc.). */
  subtitle?: ReactNode;
  /** Optional monospace access / room-id pill. */
  accessKey?: string;
  onAccessKeyClick?: () => void;
  /** Right-side icon / action controls. */
  actions?: ReactNode;
  /** Show live status pulse. Defaults to true. */
  showStatus?: boolean;
  className?: string;
  /** Outer fixed shell max-width utility, e.g. max-w-6xl for admin matrix. */
  shellClassName?: string;
};

export default function HaloTop({
  subtitle,
  accessKey,
  onAccessKeyClick,
  actions,
  showStatus = true,
  className = "",
  shellClassName = "max-w-3xl",
}: HaloTopProps) {
  return (
    <header
      className={`no-print fixed top-4 left-1/2 z-50 w-[92%] -translate-x-1/2 ${shellClassName}`}
    >
      <div
        className={`halo-top flex items-center justify-between gap-3 ${className}`}
      >
        <div className="flex min-w-0 items-center gap-3">
          {showStatus && (
            <span className="status-dot shrink-0" aria-hidden title="Live" />
          )}
          <span className="brand-mark !h-9 !w-9 shrink-0" aria-hidden>
            <MessageCircle className="size-4" strokeWidth={2.25} />
          </span>
          <div className="min-w-0">
            <p className="font-display truncate text-lg tracking-tight text-ink sm:text-xl">
              Anonymous
            </p>
            {subtitle ? (
              <div className="truncate text-xs text-muted">{subtitle}</div>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2">
          {accessKey ? (
            <button
              type="button"
              className="access-pill"
              onClick={onAccessKeyClick}
              title="Room ID"
            >
              <span className="opacity-60">#</span>
              {accessKey}
            </button>
          ) : null}
          {actions}
        </div>
      </div>
    </header>
  );
}
