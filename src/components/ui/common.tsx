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

export function Table<T>({
  items,
  columns,
  search,
  size = 12,
}: {
  items: T[];
  columns: Record<string, (t: T) => ReactNode>;
  search?: (t: T) => string;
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
      const sortFn = columns[sortColumn];
      return filtered.toSorted(
        (a, b) =>
          String(sortFn(a)).localeCompare(String(sortFn(b)), undefined, {
            numeric: true,
          }) * (descending ? -1 : 1),
      );
    }
    return filtered;
  }, [items, debouncedQuery, search, sortColumn, descending, columns]);

  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(rows.length / size) - 1),
  );

  return (
    <>
      {search && (
        <div className="search mb-4">
          <Search className="text-[#8c8277]" />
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
      <div className="overflow-auto rounded-xl border border-[#ece5db]">
        <table>
          <thead>
            <tr>
              {Object.keys(columns).map((col) => (
                <th key={col}>
                  {items.length &&
                  ["string", "number"].includes(
                    typeof columns[col](items[0]),
                  ) ? (
                    <button
                      className="inline-flex items-center gap-1.5 uppercase tracking-wider hover:text-[#1c1917]"
                      onClick={() => {
                        setDescending(sortColumn === col && !descending);
                        setSortColumn(col);
                      }}
                    >
                      {col} <ArrowUpDown className="inline size-3" />
                    </button>
                  ) : (
                    col
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows
              .slice(currentPage * size, currentPage * size + size)
              .map((item, i) => (
                <tr key={i}>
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
