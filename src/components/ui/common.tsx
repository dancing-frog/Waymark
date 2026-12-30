"use client";
import Link from "next/link";
import { useState, useEffect, useMemo, type ReactNode } from "react";
import { Search, ChevronLeft, ChevronRight, ArrowUpDown } from "lucide-react";
import { Button } from "./button";

const SEARCH_DEBOUNCE_MS = 160;

export function Logo({ inverted = false }: { inverted?: boolean }) {
  return (
    <Link
      href="/"
      className={inverted ? "logo logo-inverted" : "logo"}
    >
      <svg
        width="32"
        height="32"
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
      >
        <rect
          width="36"
          height="36"
          rx="10"
          fill={inverted ? "#C2412D" : "#161412"}
        />
        <path
          d="M9 11.5H20.5L27 18L20.5 24.5H9L14.5 18L9 11.5Z"
          fill={inverted ? "#FFFDF9" : "#E86A50"}
        />
        <circle
          cx="11.5"
          cy="18"
          r="2.4"
          fill={inverted ? "#F8C3B4" : "#FFFDF9"}
        />
      </svg>
      Waymark
    </Link>
  );
}

export function Action({
  to,
  children,
  secondary = false,
}: {
  to: string;
  children: ReactNode;
  secondary?: boolean;
}) {
  return (
    <Button asChild variant={secondary ? "outline" : "default"}>
      <Link href={to}>{children}</Link>
    </Button>
  );
}

export function Panel({
  title,
  children,
  extra,
  className = "",
}: {
  title?: ReactNode;
  children: ReactNode;
  extra?: ReactNode;
  className?: string;
}) {
  return (
    <section className={className ? `panel ${className}` : "panel"}>
      {title && (
        <div className="panel-header">
          <h2>{title}</h2>
          {extra}
        </div>
      )}
      {children}
    </section>
  );
}

export function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}

type SortPrimitive = string | number | null | undefined;

function compareSortValues(
  a: SortPrimitive,
  b: SortPrimitive,
  descending: boolean,
) {
  const aMissing = a === null || a === undefined || a === "";
  const bMissing = b === null || b === undefined || b === "";
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  const order =
    typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b), undefined, { numeric: true });
  return order * (descending ? -1 : 1);
}

export function Table<T>({
  items,
  columns,
  search,
  sortBy,
  rowKey,
  size = 12,
}: {
  items: T[];
  columns: Record<string, (t: T) => ReactNode>;
  search?: (t: T) => string;
  sortBy?: Partial<Record<string, (t: T) => SortPrimitive>>;
  rowKey?: (t: T, index: number) => string;
  size?: number;
}) {
  const [query, setQuery] = useState(""),
    [debouncedQuery, setDebouncedQuery] = useState(""),
    [page, setPage] = useState(0),
    [sortColumn, setSortColumn] = useState(""),
    [descending, setDescending] = useState(false);

  useEffect(() => {
    const timer = setTimeout(
      () => setDebouncedQuery(query),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [query]);

  const rows = useMemo(() => {
    const queryLower = debouncedQuery.toLowerCase();
    const filtered = items.filter(
      (item) =>
        !queryLower || search?.(item).toLowerCase().includes(queryLower),
    );
    if (sortColumn && columns[sortColumn]) {
      const explicitSort = sortBy?.[sortColumn];
      const fallbackRender = columns[sortColumn];
      return filtered.toSorted((a, b) => {
        const av = explicitSort
          ? explicitSort(a)
          : (fallbackRender(a) as SortPrimitive);
        const bv = explicitSort
          ? explicitSort(b)
          : (fallbackRender(b) as SortPrimitive);
        return compareSortValues(av, bv, descending);
      });
    }
    return filtered;
  }, [items, debouncedQuery, search, sortColumn, descending, columns, sortBy]);

  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(rows.length / size) - 1),
  );

  return (
    <>
      {search && (
        <div className="search mb-4">
          <Search className="text-[var(--color-muted)]" />
          <input
            aria-label="Search table"
            placeholder="Filter records…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
        </div>
      )}
      <div className="overflow-auto rounded-xl border border-[var(--border-subtle)]">
        <table>
          <thead>
            <tr>
              {Object.keys(columns).map((col) => {
                const isSortable =
                  Boolean(sortBy?.[col]) ||
                  (items.length > 0 &&
                    ["string", "number"].includes(
                      typeof columns[col](items[0]),
                    ));
                const isActive = sortColumn === col;
                return (
                  <th
                    key={col}
                    aria-sort={
                      isActive
                        ? descending
                          ? "descending"
                          : "ascending"
                        : undefined
                    }
                  >
                    {isSortable ? (
                      <button
                        className={
                          "inline-flex items-center gap-1.5 uppercase tracking-wider hover:text-[var(--color-ink)]" +
                          (isActive ? " text-[var(--color-primary)]" : "")
                        }
                        onClick={() => {
                          setDescending(isActive && !descending);
                          setSortColumn(col);
                        }}
                      >
                        {col} <ArrowUpDown className="inline size-3" />
                      </button>
                    ) : (
                      col
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows
              .slice(currentPage * size, currentPage * size + size)
              .map((item, i) => (
                <tr key={rowKey ? rowKey(item, i) : i}>
                  {Object.entries(columns).map(([col, renderCell]) => (
                    <td key={col}>{renderCell(item)}</td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!rows.length ? (
        <p className="p-8 text-center">No matching records to display.</p>
      ) : (
        rows.length > size && (
          <div className="row mt-4 justify-end">
            <small className="mono">
              {currentPage * size + 1}–
              {Math.min(rows.length, (currentPage + 1) * size)} of{" "}
              {rows.length}
            </small>
            <Button
              variant="outline"
              aria-label="Previous page"
              disabled={!currentPage}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              aria-label="Next page"
              disabled={(currentPage + 1) * size >= rows.length}
              onClick={() => setPage(currentPage + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )
      )}
    </>
  );
}
