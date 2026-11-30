"use client";

import { useRef } from "react";
import { cn } from "@/lib/cn";
import { Badge } from "./badge";

export type TabItem<K extends string> = { key: K; label: string; count?: number; urgent?: boolean };

/**
 * Today's Library tab look (panel fill and soft shadow on the selected tab), as one piece.
 * Left and right arrows move between tabs, as the ARIA tabs pattern expects.
 */
export function Tabs<K extends string>({ label, tabs, value, onChange, className }: { label: string; tabs: TabItem<K>[]; value: K; onChange: (key: K) => void; className?: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  function move(from: number, step: number) {
    const next = (from + step + tabs.length) % tabs.length;
    onChange(tabs[next].key);
    refs.current[next]?.focus();
  }
  return (
    <div className={cn("mb-4 flex flex-wrap gap-2", className)} role="tablist" aria-label={label}>
      {tabs.map((tab, index) => {
        const selected = tab.key === value;
        return (
          <button
            key={tab.key}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") {
                event.preventDefault();
                move(index, 1);
              }
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                move(index, -1);
              }
            }}
            className={cn("inline-flex min-h-9 items-center gap-2 rounded-control px-3 text-sm", selected ? "bg-panel font-medium shadow-sm" : "text-secondary hover:text-ink")}
          >
            {tab.label}
            {tab.count !== undefined ? <Badge tone={tab.urgent && tab.count > 0 ? "count" : "neutral"}>{tab.count}</Badge> : null}
          </button>
        );
      })}
    </div>
  );
}
