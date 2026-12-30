"use client";
import {
  AreaChart,
  Area,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
  ResponsiveContainer,
  Legend,
  BarChart,
  Bar,
} from "recharts";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { day } from "@/lib/model";

const CHART_COLORS = ["#c2412d", "#2f6b4f", "#355785", "#b47412"];

export function Chart({
  data,
  keys,
  area = false,
}: {
  data: object[];
  keys: string[];
  area?: boolean;
}) {
  const grid = (
    <>
      <CartesianGrid
        vertical={false}
        stroke="var(--border-subtle)"
        strokeDasharray="4 4"
      />
      <XAxis
        dataKey="name"
        tickLine={false}
        axisLine={false}
        minTickGap={20}
        tick={{ fill: "var(--color-muted)", fontSize: 11 }}
      />
      <YAxis
        width={62}
        tickFormatter={(v) =>
          Intl.NumberFormat("en", { notation: "compact" }).format(v)
        }
        axisLine={false}
        tickLine={false}
        tick={{ fill: "var(--color-muted)", fontSize: 11 }}
      />
      <Tooltip
        contentStyle={{
          backgroundColor: "var(--color-surface)",
          borderColor: "var(--color-border)",
          color: "var(--color-ink)",
          borderRadius: 10,
          boxShadow: "0 8px 24px -10px rgba(0, 0, 0, 0.28)",
        }}
      />
      <Legend />
    </>
  );

  return (
    <div className="text-xs h-64">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        {area ? (
          <AreaChart data={data}>
            {grid}
            {keys.map((k, i) => (
              <Area
                isAnimationActive={false}
                type="monotone"
                dataKey={k}
                key={k}
                strokeWidth={2.4}
                fillOpacity={0.12}
                stroke={CHART_COLORS[i]}
                fill={CHART_COLORS[i]}
              />
            ))}
          </AreaChart>
        ) : (
          <BarChart data={data}>
            {grid}
            {keys.map((k, i) => (
              <Bar
                dataKey={k}
                key={k}
                fill={CHART_COLORS[i]}
                radius={[6, 6, 0, 0]}
              />
            ))}
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function downloadCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const formatCell = (v: unknown) => {
    const s = String(v ?? "");
    return (
      '"' +
      (typeof v === "string" && /^[=+@-]/.test(s) ? "'" : "") +
      s.replaceAll('"', '""') +
      '"'
    );
  };
  const url = URL.createObjectURL(
      new Blob(
        [
          [Object.keys(rows[0]), ...rows.map((r) => Object.values(r))]
            .map((row) => row.map(formatCell).join(","))
            .join("\n"),
        ],
        { type: "text/csv" },
      ),
    ),
    anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "waymark-simulation.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}

export function formatLocalDate(at: number, zone: string) {
  return formatInTimeZone(at, zone, "yyyy-MM-dd");
}

export function resolveDateRange(
  now: number,
  zone: string,
  range: string,
  start: string,
  end: string,
) {
  const custom = range === "Custom range";
  const to =
    fromZonedTime(custom ? end : formatLocalDate(now, zone), zone).getTime() +
    day;
  const from = custom
    ? fromZonedTime(start, zone).getTime()
    : to - (parseInt(range.split(" ")[1]) || 1) * day;
  return { custom, from, to, valid: from < to && to - from <= 366 * day };
}
