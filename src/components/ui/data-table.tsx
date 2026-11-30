"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { EmptyState, ErrorState, Skeleton } from "./states";

export type Column<Row> = {
  key: string;
  header: string;
  cell: (row: Row) => React.ReactNode;
  /** Return a value to make the column sortable. */
  sortValue?: (row: Row) => string | number;
  className?: string;
};

/**
 * Today's queue table (admin/queue-screen.tsx) as one reusable piece: search, sort, filter chips,
 * row selection with a bulk bar, 25 per page, and empty/loading/error slots. Stacks into cards below md.
 */
export function DataTable<Row>({
  rows,
  columns,
  rowKey,
  label,
  search,
  filters,
  bulkActions,
  pageSize = 25,
  loading = false,
  error = false,
  onRetry,
  empty,
  rowLabel,
  canSelect,
  initialQuery = "",
  initialFilter,
  defaultSort,
  onRowOpen,
  toolbar,
  rowClassName,
}: {
  rows: Row[];
  columns: Column<Row>[];
  rowKey: (row: Row) => string;
  /** Accessible name for the table. */
  label: string;
  search?: { placeholder: string; text: (row: Row) => string };
  filters?: { label: string; test: (row: Row) => boolean }[];
  bulkActions?: (selected: Row[], clear: () => void) => React.ReactNode;
  pageSize?: number;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  empty?: { title: string; body?: string; action?: React.ReactNode };
  /** Names the row for its checkbox ("Select Grade 7 worksheet"). */
  rowLabel?: (row: Row) => string;
  /** Rows that may not be bulk-selected keep a disabled checkbox. */
  canSelect?: (row: Row) => boolean;
  initialQuery?: string;
  /** Label of the filter chip that starts on. */
  initialFilter?: string;
  defaultSort?: { key: string; dir: 1 | -1 };
  /** Clicking the row (outside its links and controls) opens it. */
  onRowOpen?: (row: Row) => void;
  /** Extra controls at the end of the toolbar row. A function gets the rows the search and chips leave visible. */
  toolbar?: React.ReactNode | ((visible: Row[]) => React.ReactNode);
  rowClassName?: (row: Row) => string | undefined;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<number | null>(() => {
    const index = filters?.findIndex((item) => item.label === initialFilter) ?? -1;
    return index >= 0 ? index : null;
  });
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(defaultSort ?? null);
  const selectable = (row: Row) => (canSelect ? canSelect(row) : true);
  const checkboxLabel = (row: Row) => (rowLabel ? `Select ${rowLabel(row)}` : "Select row");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const visible = useMemo(() => {
    let out = rows;
    const needle = query.trim().toLowerCase();
    if (needle && search) out = out.filter((row) => search.text(row).toLowerCase().includes(needle));
    if (filter !== null && filters?.[filter]) out = out.filter(filters[filter].test);
    if (sort) {
      const column = columns.find((c) => c.key === sort.key);
      if (column?.sortValue) {
        const value = column.sortValue;
        out = [...out].sort((a, b) => {
          const x = value(a);
          const y = value(b);
          return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
        });
      }
    }
    return out;
  }, [rows, query, search, filter, filters, sort, columns]);

  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const current = Math.min(page, pages - 1);
  const pageRows = visible.slice(current * pageSize, current * pageSize + pageSize);
  const selectedRows = rows.filter((row) => selected.has(rowKey(row)) && selectable(row));
  const selectableOnPage = pageRows.filter(selectable);
  const allOnPage = selectableOnPage.length > 0 && selectableOnPage.every((row) => selected.has(rowKey(row)));

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  function togglePage() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const row of selectableOnPage) {
        if (allOnPage) next.delete(rowKey(row));
        else next.add(rowKey(row));
      }
      return next;
    });
  }
  const clear = () => setSelected(new Set());

  if (error) return <ErrorState onRetry={onRetry} />;

  return (
    <div className="min-w-0">
      {search || filters || toolbar ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {search ? (
            <input
              className="h-9 w-full min-w-0 rounded-control border border-line bg-panel px-3 text-14 hover:border-ink/25 focus:border-ink/40 focus-visible:outline-none sm:w-auto sm:max-w-xs sm:flex-1"
              type="search"
              placeholder={search.placeholder}
              aria-label={search.placeholder}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
            />
          ) : null}
          {filters?.map((item, index) => (
            <button
              key={item.label}
              type="button"
              aria-pressed={filter === index}
              onClick={() => {
                setFilter(filter === index ? null : index);
                setPage(0);
              }}
              className={cn(
                "h-8 rounded-full border px-3 text-13 transition-colors",
                filter === index ? "border-ink bg-primary text-primary-ink" : "border-line bg-panel text-secondary hover:text-ink",
              )}
            >
              {item.label} <span className="tabular-nums">{rows.filter(item.test).length}</span>
            </button>
          ))}
          {typeof toolbar === "function" ? toolbar(visible) : toolbar}
        </div>
      ) : null}

      {bulkActions && selectedRows.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-panel bg-primary px-4 py-2 text-13 text-primary-ink" role="region" aria-label="Bulk actions">
          <span className="tabular-nums">{selectedRows.length} selected</span>
          {bulkActions(selectedRows, clear)}
          <button type="button" className="ml-auto underline underline-offset-2" onClick={clear}>
            Clear
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-2 rounded-panel bg-panel p-4 shadow-resting">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
        </div>
      ) : visible.length === 0 ? (
        <EmptyState title={query || filter !== null ? "Nothing matches" : (empty?.title ?? "Nothing here yet")} body={query || filter !== null ? "Try a different search or filter." : empty?.body} action={query || filter !== null ? undefined : empty?.action} />
      ) : (
        <>
          <ul className="divide-y divide-line rounded-panel bg-panel shadow-resting md:hidden" aria-label={label}>
            {pageRows.map((row) => (
              <li key={rowKey(row)} className="flex items-start gap-3 px-4 py-3.5">
                {bulkActions ? (
                  <input className="mt-1" type="checkbox" aria-label={checkboxLabel(row)} disabled={!selectable(row)} checked={selected.has(rowKey(row)) && selectable(row)} onChange={() => toggle(rowKey(row))} />
                ) : null}
                <dl className="grid min-w-0 flex-1 gap-1 text-14">
                  {columns.map((column) => (
                    <div key={column.key} className="flex min-w-0 justify-between gap-3">
                      <dt className="text-12 text-muted">{column.header}</dt>
                      <dd className="min-w-0 text-right">{column.cell(row)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-panel bg-panel shadow-resting md:block">
            <table className="w-full text-left text-14" aria-label={label}>
              <thead className="text-12 text-muted">
                <tr>
                  {bulkActions ? (
                    <th className="w-10 px-4 py-3">
                      <input type="checkbox" aria-label="Select all on this page" disabled={selectableOnPage.length === 0} checked={allOnPage} onChange={togglePage} />
                    </th>
                  ) : null}
                  {columns.map((column) => {
                    const sorted = sort?.key === column.key ? sort.dir : 0;
                    return (
                      <th key={column.key} className={cn("px-4 py-3 font-medium", column.className)} aria-sort={sorted === 1 ? "ascending" : sorted === -1 ? "descending" : undefined}>
                        {column.sortValue ? (
                          <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => setSort({ key: column.key, dir: sorted === 1 ? -1 : 1 })}>
                            {column.header}
                            <span aria-hidden>{sorted === 1 ? "↑" : sorted === -1 ? "↓" : ""}</span>
                          </button>
                        ) : (
                          column.header
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr
                    key={rowKey(row)}
                    className={cn(
                      "border-t border-line transition-shadow hover:relative hover:z-10 hover:shadow-hover",
                      selected.has(rowKey(row)) && "bg-soft/50",
                      onRowOpen && "cursor-pointer",
                      rowClassName?.(row),
                    )}
                    onClick={
                      onRowOpen
                        ? (event) => {
                            if ((event.target as HTMLElement).closest("a, button, input, select, label, textarea")) return;
                            onRowOpen(row);
                          }
                        : undefined
                    }
                  >
                    {bulkActions ? (
                      <td className="px-4 py-3.5">
                        <input type="checkbox" aria-label={checkboxLabel(row)} disabled={!selectable(row)} checked={selected.has(rowKey(row)) && selectable(row)} onChange={() => toggle(rowKey(row))} />
                      </td>
                    ) : null}
                    {columns.map((column) => (
                      <td key={column.key} className={cn("px-4 py-3.5", column.className)}>
                        {column.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 ? (
            <div className="mt-3 flex items-center justify-between text-12 text-muted">
              <span className="tabular-nums">
                {current * pageSize + 1}–{Math.min(visible.length, (current + 1) * pageSize)} of {visible.length}
              </span>
              <span className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Previous page">
                  ‹
                </Button>
                <Button variant="secondary" size="sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} aria-label="Next page">
                  ›
                </Button>
              </span>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
