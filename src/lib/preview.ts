// Illustrative series for the public Waymark showcase. Live workspace views compute from the event ledger.
const series = [
  [5, 7, 6, 11, 9, 13, 12, 16, 15, 19, 18, 22, 21, 25, 24, 28, 27, 33],
  [6, 5, 9, 8, 12, 11, 14, 13, 17, 16, 18, 21, 20, 24, 23, 26, 29, 31],
  [4, 6, 9, 8, 10, 14, 13, 15, 14, 18, 17, 20, 22, 21, 24, 26, 25, 29],
  [7, 9, 8, 12, 14, 13, 16, 18, 17, 20, 19, 23, 22, 25, 24, 27, 28, 30],
];

const DAYS_PER_MONTH = 30;

export function tourStats(days: number) {
  const scale = (v: number) =>
    Math.round((v * days) / DAYS_PER_MONTH).toLocaleString("en-IN");
  return [
    "Total revenue",
    "Messages sent",
    "Conversion rate",
    "Active customers",
  ].map((name, i) => ({
    name,
    value: [
      "₹" + scale(1642900),
      scale(19420),
      "5.34%",
      Math.round(
        1628 * Math.min(1, Math.sqrt(days / DAYS_PER_MONTH)),
      ).toLocaleString("en-IN"),
    ][i],
    change: [21.4, 9.8, 11.2, 16.5][i],
    points: series[i].slice(-Math.min(18, days + 3)),
  }));
}
