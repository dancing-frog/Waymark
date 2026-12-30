import { type Store, type Campaign, type Recipient, net, day } from "./model";
import { group } from "./customers";

const WILSON_Z_95 = 1.96;
const POWER_Z_80 = 0.8416;
const MIN_CONCLUSIVE_ARM_SIZE = 100;
const MIN_SRM_SAMPLE_SIZE = 20;
const SRM_P_THRESHOLD = 0.01;

export const ratio = (n: number, d: number) => (d ? n / d : null);
export const pct = (n: number | null) =>
  n === null ? "—" : (100 * n).toFixed(2) + "%";

export function wilson(k: number, n: number) {
  if (!n) return null;
  const z = WILSON_Z_95,
    p = k / n,
    f = 1 + (z * z) / n,
    m = (p + (z * z) / (2 * n)) / f,
    w = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / f;
  return [Math.max(0, m - w), Math.min(1, m + w)];
}

function twoProportionMde(n1: number, n2: number, baselineRate: number) {
  if (n1 <= 0 || n2 <= 0 || baselineRate <= 0 || baselineRate >= 1) return null;
  const mde =
    (WILSON_Z_95 + POWER_Z_80) *
    Math.sqrt(baselineRate * (1 - baselineRate) * (1 / n1 + 1 / n2));
  return Math.min(1, mde);
}

export function planPower(
  eligibleCount: number,
  controlPct: number,
  splitPct: number,
  baselinePct: number,
) {
  const bPct = 100 - controlPct - splitPct;
  const validSplit = controlPct > 0 && splitPct > 0 && bPct > 0;
  const control = validSplit ? Math.round((eligibleCount * controlPct) / 100) : 0;
  const a = validSplit ? Math.round((eligibleCount * splitPct) / 100) : 0;
  const b = validSplit ? Math.max(0, eligibleCount - control - a) : 0;
  const treatment = a + b;
  const baselineRate = Math.min(0.99, Math.max(0.001, baselinePct / 100));
  const warnings: string[] = [];
  if (!validSplit) {
    warnings.push("Control, Variant A, and Variant B must each be above 0%.");
  } else {
    if (control < MIN_CONCLUSIVE_ARM_SIZE)
      warnings.push(
        `Control arm (~${control}) is below ${MIN_CONCLUSIVE_ARM_SIZE}; closed comparisons will be marked inconclusive.`,
      );
    if (treatment < MIN_CONCLUSIVE_ARM_SIZE)
      warnings.push(
        `Pooled treatment (~${treatment}) is below ${MIN_CONCLUSIVE_ARM_SIZE}.`,
      );
    else if (Math.min(a, b) < MIN_CONCLUSIVE_ARM_SIZE)
      warnings.push(
        `Smaller variant arm (~${Math.min(a, b)}) has limited power for head-to-head A vs. B detection.`,
      );
  }
  return {
    control,
    a,
    b,
    treatment,
    bPct,
    validSplit,
    mdeTreatmentVsControl: validSplit
      ? twoProportionMde(treatment, control, baselineRate)
      : null,
    mdeAvsB: validSplit ? twoProportionMde(a, b, baselineRate) : null,
    warnings,
  };
}

export function srmCheck(
  counts: readonly [number, number, number],
  expectedPcts: readonly [number, number, number],
) {
  const total = counts[0] + counts[1] + counts[2];
  if (
    total < MIN_SRM_SAMPLE_SIZE ||
    expectedPcts.some((pctVal) => pctVal <= 0)
  )
    return null;
  let chiSquare = 0;
  for (let i = 0; i < 3; i++) {
    const expected = (total * expectedPcts[i]) / 100;
    const diff = counts[i] - expected;
    chiSquare += (diff * diff) / expected;
  }
  // Exact survival function for chi-square with df = 2: P(X >= x) = exp(-x / 2).
  const pValue = Math.exp(-chiSquare / 2);
  return {
    chiSquare,
    pValue,
    mismatch: pValue < SRM_P_THRESHOLD,
    expected: expectedPcts,
    actual: [
      (counts[0] * 100) / total,
      (counts[1] * 100) / total,
      (counts[2] * 100) / total,
    ] as const,
  };
}

export function outcomes(db: Store) {
  return {
    orders: group(db.orders.filter((o) => !o.cancelled)),
    events: group(db.events),
    recipients: Map.groupBy(db.recipients, (r) => r.campaign),
  };
}

export function experiment(
  db: Store,
  c: Campaign,
  index = outcomes(db),
  filter?: (r: Recipient) => boolean,
) {
  const assigned = (index.recipients.get(c.id) ?? []).filter(
      (r) => r.at <= db.now,
    ),
    rows = assigned.filter((r) => !filter || filter(r)),
    treated = assigned.filter((r) => r.arm !== "Control").length;
  function summarize(arm: string) {
    const members = rows.filter((r) =>
        arm === "Treatment" ? r.arm !== "Control" : r.arm === arm,
      ),
      n = members.length;
    let delivered = 0,
      purchasers = 0,
      gross = 0,
      refund = 0,
      discount = 0,
      unsub = 0,
      overlap = 0,
      messaging = 0,
      orderCount = 0;
    const customerRevenues: number[] = [];
    for (const r of members) {
      const within = ({ at }: { at: number }) =>
          at >= r.at && at < r.at + c.window * day && at <= db.now,
        events = index.events.get(r.customer)?.filter(within) ?? [],
        orders = index.orders.get(r.customer)?.filter(within) ?? [];
      if (events.some((e) => e.campaign === c.id && e.kind === "Delivered"))
        delivered++;
      if (events.some((e) => e.campaign === c.id && e.kind === "Unsubscribed"))
        unsub++;
      if (events.some((e) => e.campaign !== c.id && e.kind === "Sent"))
        overlap++;
      messaging += r.cost;
      if (orders.some((o) => net(o) > 0)) purchasers++;
      let customerNet = 0;
      for (const o of orders) {
        gross += o.gross;
        discount += o.discount;
        refund += o.refund;
        customerNet += net(o);
        orderCount++;
      }
      customerRevenues.push(customerNet);
    }
    const revenue = gross - discount - refund,
      cogs = Math.round((revenue * db.settings.cogs) / 100),
      ai = arm === "Control" ? 0 : Math.round((c.aiCost * n) / (treated || 1)),
      investment = messaging + ai,
      profit = revenue - cogs - investment,
      rpc = ratio(revenue, n);
    let rpcVariance = 0;
    if (n > 1 && rpc !== null) {
      let sumSq = 0;
      for (const rev of customerRevenues) {
        const diff = rev - rpc;
        sumSq += diff * diff;
      }
      rpcVariance = sumSq / (n - 1);
    }
    const rpcMargin = n > 1 ? WILSON_Z_95 * Math.sqrt(rpcVariance / n) : null;
    return {
      arm,
      n,
      delivered,
      purchasers,
      rate: ratio(purchasers, n),
      ci: wilson(purchasers, n),
      revenue,
      rpc,
      rpcVariance,
      rpcCi:
        rpc !== null && rpcMargin !== null
          ? ([rpc - rpcMargin, rpc + rpcMargin] as const)
          : null,
      gross,
      refund,
      discount,
      orderCount,
      cogs,
      ai,
      investment,
      profit,
      messaging,
      contribution: ratio(profit, n),
      unsub: ratio(unsub, n),
      overlap,
    };
  }
  const control = summarize("Control");
  function compareArms(
    targetArm: ReturnType<typeof summarize>,
    baselineArm: ReturnType<typeof summarize>,
  ) {
    if (!targetArm.n || !baselineArm.n) return null;
    const lift = targetArm.rate! - baselineArm.rate!,
      rpcDelta = targetArm.rpc! - baselineArm.rpc!,
      contributionDelta = targetArm.contribution! - baselineArm.contribution!,
      profit = contributionDelta * targetArm.n,
      revenue = rpcDelta * targetArm.n,
      lower =
        lift -
        Math.hypot(
          targetArm.rate! - targetArm.ci![0],
          baselineArm.ci![1] - baselineArm.rate!,
        ),
      upper =
        lift +
        Math.hypot(
          targetArm.ci![1] - targetArm.rate!,
          baselineArm.rate! - baselineArm.ci![0],
        ),
      welchSe =
        targetArm.n > 1 && baselineArm.n > 1
          ? Math.sqrt(
              targetArm.rpcVariance / targetArm.n +
                baselineArm.rpcVariance / baselineArm.n,
            )
          : null,
      rpcLower = welchSe !== null ? rpcDelta - WILSON_Z_95 * welchSe : null,
      rpcUpper = welchSe !== null ? rpcDelta + WILSON_Z_95 * welchSe : null;
    const netMargin = targetArm.revenue - targetArm.cogs;
    const breakEven =
      netMargin > 0 && targetArm.purchasers > 0
        ? ratio(
            targetArm.investment * targetArm.purchasers,
            netMargin * targetArm.n,
          )
        : null;
    return {
      lift,
      relative: ratio(lift, baselineArm.rate!),
      orders: lift * targetArm.n,
      revenue,
      rpcDelta,
      rpcLower,
      rpcUpper,
      contributionDelta,
      profit,
      roi: ratio(profit, targetArm.investment),
      lower,
      upper,
      breakEven,
    };
  }
  const a = summarize("A"),
    b = summarize("B"),
    t = summarize("Treatment"),
    delta = compareArms(t, control),
    ab = compareArms(b, a),
    srm = srmCheck(
      [control.n, a.n, b.n],
      [c.control, c.split, 100 - c.control - c.split],
    ),
    complete = c.status === "Completed" || c.status === "Archived",
    status =
      c.status === "Draft"
        ? "Draft"
        : c.status === "Cancelled"
          ? "Cancelled"
          : !complete
            ? "Running"
            : db.now < c.start + c.window * day
              ? "Collecting outcomes"
              : !delta ||
                  Math.min(control.n, t.n) < MIN_CONCLUSIVE_ARM_SIZE ||
                  (delta.lower <= 0 && delta.upper >= 0)
                ? "Inconclusive"
                : "Completed";
  return {
    status,
    control,
    t,
    delta,
    ab,
    srm,
    arms: [control, a, b, t].map((arm) => ({
      ...arm,
      delta: arm === control ? null : compareArms(arm, control),
    })),
  };
}
