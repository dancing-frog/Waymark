import {
  IndianRupee,
  MousePointerClick,
  Send,
  Users,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";

export type Stat = {
  name: string;
  value: string;
  change?: number;
  points?: number[];
};

const STAT_ACCENTS = ["#c2412d", "#2f6b4f", "#355785", "#b47412"] as const;
const STAT_ICONS = [IndianRupee, Send, MousePointerClick, Users] as const;

export function Stats({ stats }: { stats: Stat[] }) {
  return (
    <div className="stats">
      {stats.map(({ name, value, change, points }, i) => {
        const color = STAT_ACCENTS[i % STAT_ACCENTS.length],
          Icon = STAT_ICONS[i % STAT_ICONS.length],
          isNegative = change !== undefined && change < 0,
          DeltaIcon = isNegative ? ArrowDownRight : ArrowUpRight;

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
                  <linearGradient id={`waymarkSpark${i}`} x2="0" y2="1">
                    <stop stopColor={color} stopOpacity=".22" />
                    <stop offset="1" stopColor={color} stopOpacity="0" />
                  </linearGradient>
                </defs>
                <polygon
                  points={`0,40 ${path} 100,40`}
                  fill={`url(#waymarkSpark${i})`}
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
