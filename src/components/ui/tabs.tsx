"use client";

import { useId, useRef } from "react";
import { cn } from "@/lib/cn";
import { Badge } from "./badge";

export type TabItem<K extends string> = { key: K; label: string; count?: number; urgent?: boolean };

/**
 * Today's Library tab look (panel fill and soft shadow on the selected tab), as one piece.
 * Left and right arrows move between tabs, Home and End go to the first and last, as the ARIA tabs pattern expects.
 * `children` is what the selected tab shows: one panel, named by that tab.
 */
export function Tabs<K extends string>({ label, tabs, value, onChange, className, children }: { label: string; tabs: TabItem<K>[]; value: K; onChange: (key: K) => void; className?: string; children: React.ReactNode }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const tabId = (key: K) => `${id}-tab-${key}`;
  const panelId = `${id}-panel`;
  function show(index: number) {
    const next = (index + tabs.length) % tabs.length;
    onChange(tabs[next].key);
    refs.current[next]?.focus();
  }
  return (
    <>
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
              id={tabId(tab.key)}
              aria-controls={panelId}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(tab.key)}
              onKeyDown={(event) => {
                const to = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
                if (to === null) return;
                event.preventDefault();
                show(to);
              }}
              className={cn("inline-flex min-h-9 items-center gap-2 rounded-control px-3 text-sm", selected ? "bg-panel font-medium shadow-sm" : "text-secondary hover:text-ink")}
            >
              {tab.label}
              {tab.count !== undefined ? <Badge tone={tab.urgent && tab.count > 0 ? "count" : "neutral"}>{tab.count}</Badge> : null}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={tabId(value)}>
        {children}
      </div>
    </>
  );
}
