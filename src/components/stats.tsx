"use client";
import { useId } from "react";
import {
  IndianRupee,
  DollarSign,
  Euro,
  PoundSterling,
  MousePointerClick,
  Send,
  Users,
  TrendingUp,
  ShoppingCart,
  Wallet,
  Percent,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";

export type StatKind =
  | "money"
  | "send"
  | "conversion"
  | "users"
  | "lift"
  | "cart"
  | "spend"
  | "roi";

export type Stat = {
  name: string;
  value: string;
  change?: number;
  points?: number[];
  kind?: StatKind;
};

const STAT_ACCENTS = ["#c2412d", "#2f6b4f", "#355785", "#b47412"] as const;
const CURRENCY_ICONS = {
  INR: IndianRupee,
  USD: DollarSign,
  EUR: Euro,
  GBP: PoundSterling,
} as const;

function resolveStatIcon(kind: StatKind | undefined, index: number, currency: string) {
  const MoneyIcon =
    CURRENCY_ICONS[currency as keyof typeof CURRENCY_ICONS] ?? IndianRupee;
  if (kind) {
    return {
      money: MoneyIcon,
      send: Send,
      conversion: MousePointerClick,
      users: Users,
      lift: TrendingUp,
      cart: ShoppingCart,
      spend: Wallet,
      roi: Percent,
    }[kind];
  }
  return [MoneyIcon, Send, MousePointerClick, Users][index % 4];
}

export function Stats({
  stats,
  currency = "INR",
}: {
  stats: Stat[];
  currency?: string;
}) {
  const gradientPrefix = useId();
  return (
    <div className="stats">
      {stats.map(({ name, value, change, points, kind }, i) => {
        const color = STAT_ACCENTS[i % STAT_ACCENTS.length],
          Icon = resolveStatIcon(kind, i, currency),
          isNegative = change !== undefined && change < 0,
          DeltaIcon = isNegative ? ArrowDownRight : ArrowUpRight,
          gradientId = `${gradientPrefix}-${i}`;

        const data = points?.length ? points : [0, 0],
          min = Math.min(...data),
          range = Math.max(...data) - min || 1;

        const path = data
          .map(
            (v, j) =>
              `${(100 * j) / (data.length - 1 || 1)},${34 - ((v - min) * 30) / range}`,
          )
          .join(" ");

        return (
          <div className="panel stat" key={name}>
            <div className="stat-top">
              <span>{name}</span>
              <span
                className="stat-icon"
                style={{ background: color + "18", color }}
              >
                <Icon />
              </span>
            </div>
            <strong>{value}</strong>
            {change != null && (
              <span
                className="stat-delta"
                style={
                  isNegative
                    ? { background: "#fef2f2", color: "#b42318" }
                    : { background: "#e6f3ec", color: "#21573f" }
                }
              >
                <DeltaIcon className="!size-3.5" />
                {Math.abs(change).toFixed(1)}%
              </span>
            )}
            {points && (
              <svg
                viewBox="0 0 100 40"
                preserveAspectRatio="none"
                className="spark"
              >
                <defs>
                  <linearGradient id={gradientId} x2="0" y2="1">
                    <stop stopColor={color} stopOpacity=".22" />
                    <stop offset="1" stopColor={color} stopOpacity="0" />
                  </linearGradient>
                </defs>
                <polygon
                  points={`0,40 ${path} 100,40`}
                  fill={`url(#${gradientId})`}
                />
                <polyline
                  points={path}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </div>
        );
      })}
    </div>
  );
}
