export const DATE_RANGES = [
  "Today",
  "Last 7 days",
  "Last 30 days",
  "Last 90 days",
  "Custom range",
] as const;

export const DEFAULT_DATE_RANGE = "Last 30 days";

export const ANALYTICS_FILTER_KEYS = [
  "campaign",
  "segment",
  "channel",
  "objective",
  "variant",
] as const;

export type AnalyticsQueryState = {
  range: string;
  start: string;
  end: string;
  filters: Record<string, string>;
};

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function parseAnalyticsParams(
  params: URLSearchParams,
  defaultStart: string,
  defaultEnd: string,
): AnalyticsQueryState {
  const rawRange = params.get("range");
  const range =
    rawRange && (DATE_RANGES as readonly string[]).includes(rawRange)
      ? rawRange
      : DEFAULT_DATE_RANGE;

  const rawStart = params.get("from");
  const rawEnd = params.get("to");
  const start =
    rawStart && ISO_DATE_PATTERN.test(rawStart) ? rawStart : defaultStart;
  const end = rawEnd && ISO_DATE_PATTERN.test(rawEnd) ? rawEnd : defaultEnd;

  const filters: Record<string, string> = {};
  for (const key of ANALYTICS_FILTER_KEYS) {
    const value = params.get(key)?.trim();
    if (value) filters[key] = value;
  }

  return { range, start, end, filters };
}

export function buildAnalyticsQuery(
  pathname: string,
  state: AnalyticsQueryState,
): string {
  const params = new URLSearchParams();

  if (
    state.range !== DEFAULT_DATE_RANGE &&
    (DATE_RANGES as readonly string[]).includes(state.range)
  ) {
    params.set("range", state.range);
  }

  if (state.range === "Custom range") {
    if (ISO_DATE_PATTERN.test(state.start)) params.set("from", state.start);
    if (ISO_DATE_PATTERN.test(state.end)) params.set("to", state.end);
  }

  for (const key of ANALYTICS_FILTER_KEYS) {
    const value = state.filters[key]?.trim();
    if (value) params.set(key, value);
  }

  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
