"use client";
import { useMemo } from "react";
import Link from "next/link";
import { experiment, outcomes, pct } from "@/lib/experiments";
import { useWorkspace } from "./context";
import { Panel, Action, Table } from "./ui/common";
import { InfoTooltip } from "./ui/tooltip";
import { Clock } from "./clock";

function statusTone(status: string) {
  if (status === "Completed") return "badge badge-olive";
  if (status === "Inconclusive") return "badge badge-ochre";
  if (status === "Cancelled") return "badge badge-danger";
  return "badge";
}

function IntervalBar({
  lower,
  upper,
  lift,
}: {
  lower: number;
  upper: number;
  lift: number;
}) {
  const maxAbs = Math.max(0.05, Math.abs(lower), Math.abs(upper));
  const toPct = (v: number) => ((v + maxAbs) / (2 * maxAbs)) * 100;
  const left = Math.max(0, Math.min(100, toPct(lower)));
  const right = Math.max(0, Math.min(100, toPct(upper)));
  const point = Math.max(0, Math.min(100, toPct(lift)));
  const tone =
    lower > 0 ? "#2f6b4f" : upper < 0 ? "#b42318" : "#b47412";

  const label = `95% CI: ${pct(lower)} to ${pct(upper)} (point: ${pct(lift)})`;

  return (
    <InfoTooltip content={label}>
      <div
        tabIndex={0}
        role="img"
        aria-label={label}
        className="relative h-4 w-28 rounded bg-[var(--stepper-bg)] cursor-help focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
      >
        <div
          className="absolute top-0 bottom-0 w-px bg-[var(--color-muted)] opacity-60"
          style={{ left: "50%" }}
        />
        <div
          className="absolute top-1.5 h-1 rounded-full"
          style={{
            left: `${left}%`,
            width: `${Math.max(2, right - left)}%`,
            backgroundColor: tone,
          }}
        />
        <div
          className="absolute top-1 size-2 -translate-x-1/2 rounded-full"
          style={{ left: `${point}%`, backgroundColor: tone }}
        />
      </div>
    </InfoTooltip>
  );
}

export function Experiments({ id }: { id?: string }) {
  const { db, cash } = useWorkspace();
  const rows = useMemo(() => {
    const idx = outcomes(db);
    return db.campaigns
      .filter((c) => c.experiment)
      .map((c) => ({ c, ...experiment(db, c, idx) }));
  }, [db]);
  const row = rows.find((x) => x.c.id === id);

  if (!row)
    return (
      <>
        <div className="row between">
          <div>
            <h1>Experiments</h1>
            <p className="text-xs mt-1">
              Randomized holdout comparisons, SRM checks, and Wilson / Welch
              confidence intervals
            </p>
          </div>
          <Action to="/dashboard/campaigns/new">New experiment</Action>
        </div>
        <Panel title="Controlled campaigns">
          <Table
            items={rows}
            rowKey={(r) => r.c.id}
            search={(r) => r.c.name + " " + r.status}
            sortBy={{
              Campaign: (r) => r.c.name,
              Status: (r) => r.status,
              Treatment: (r) => r.t.n,
              Control: (r) => r.control.n,
              Lift: (r) => r.delta?.lift ?? null,
              "Incremental revenue": (r) => r.delta?.revenue ?? null,
            }}
            columns={{
              Campaign: (r) => (
                <Link
                  className="link"
                  href={"/dashboard/experiments/" + r.c.id}
                >
                  {r.c.name}
                </Link>
              ),
              Status: (r) => (
                <span className={statusTone(r.status)}>{r.status}</span>
              ),
              Treatment: (r) => r.t.n,
              Control: (r) => r.control.n,
              Lift: (r) => pct(r.delta?.lift ?? null),
              "Incremental revenue": (r) =>
                r.delta ? cash(r.delta.revenue) : "—",
            }}
          />
        </Panel>
        <Clock />
      </>
    );

  const { arms, c, status, delta, ab, srm, sequential, t } = row;
  return (
    <>
      <div className="row between">
        <div>
          <h1>{c.name}</h1>
          <p className="text-xs mt-1">
            {c.channel} · {c.objective} · {c.window}-day observation window
          </p>
        </div>
        <div className="row">
          <Action secondary to={"/dashboard/campaigns/" + c.id}>
            Campaign execution
          </Action>
          <span className={statusTone(status)}>{status}</span>
        </div>
      </div>
      <Panel title={c.hypothesis}>
        <div className="stack">
          <div className="row">
            <span className="badge badge-neutral">Primary: {c.metric}</span>
            <span className="badge badge-neutral">
              Secondary: {c.secondary}
            </span>
            <span className="badge badge-ochre">Guardrail: {c.guardrail}</span>
            <span className="badge badge-neutral mono">
              Window: {c.window} days
            </span>
            <span className="badge mono">
              Split: {c.control}% control / {c.split}% A /{" "}
              {100 - c.control - c.split}% B
            </span>
            {srm && (
              <InfoTooltip
                content={`Observed split: ${srm.actual.map((v) => v.toFixed(1) + "%").join(" / ")} · chi² = ${srm.chiSquare.toFixed(2)}, p = ${srm.pValue.toFixed(3)}`}
              >
                <span
                  tabIndex={0}
                  className={
                    (srm.mismatch
                      ? "badge badge-danger mono"
                      : "badge badge-olive mono") +
                    " cursor-help focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
                  }
                >
                  {srm.mismatch
                    ? `SRM warning (p=${srm.pValue.toFixed(3)})`
                    : `SRM OK (p=${srm.pValue.toFixed(2)})`}
                </span>
              </InfoTooltip>
            )}
            {sequential && (
              <InfoTooltip
                content={`O'Brien–Fleming sequential check at ${(sequential.informationFraction * 100).toFixed(0)}% window progress: |z| = ${Math.abs(sequential.zStat).toFixed(2)}, boundary = ${sequential.zBoundary.toFixed(2)} (spent α = ${sequential.alphaSpent.toFixed(4)}).`}
              >
                <span
                  tabIndex={0}
                  className={
                    (sequential.status === "peeking-risk"
                      ? "badge badge-danger mono"
                      : sequential.status === "early-stop-supported"
                        ? "badge badge-olive mono"
                        : sequential.status === "collecting"
                          ? "badge badge-ochre mono"
                          : "badge badge-neutral mono") +
                    " cursor-help focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
                  }
                >
                  {sequential.status === "peeking-risk"
                    ? `Peeking risk (|z|=${Math.abs(sequential.zStat).toFixed(2)} < ${sequential.zBoundary.toFixed(2)})`
                    : sequential.status === "early-stop-supported"
                      ? `OBF crossed (|z|=${Math.abs(sequential.zStat).toFixed(2)})`
                      : sequential.status === "collecting"
                        ? `Interim ${(sequential.informationFraction * 100).toFixed(0)}% · OBF z≥${sequential.zBoundary.toFixed(2)}`
                        : `Window closed · |z|=${Math.abs(sequential.zStat).toFixed(2)}`}
                </span>
              </InfoTooltip>
            )}
          </div>
          {sequential?.status === "peeking-risk" && (
            <div className="surface-accent p-3.5 text-xs text-[var(--color-danger)] font-medium">
              Peeking warning: the fixed-horizon 95% test looks significant (|z|
              = {Math.abs(sequential.zStat).toFixed(2)} ≥ 1.96), but at{" "}
              {(sequential.informationFraction * 100).toFixed(0)}% of the
              observation window ({sequential.remainingHours}h remaining) the
              O&apos;Brien–Fleming boundary requires |z| ≥{" "}
              {sequential.zBoundary.toFixed(2)} (α ={" "}
              {sequential.alphaSpent.toFixed(4)}). Keep the experiment running
              until the window closes.
            </div>
          )}
          {sequential?.status === "collecting" && (
            <p className="text-xs surface-warm px-3.5 py-2.5">
              Interim readout at{" "}
              {(sequential.informationFraction * 100).toFixed(0)}% of the{" "}
              {c.window}-day window ({sequential.remainingHours}h remaining).
              Under O&apos;Brien–Fleming alpha-spending, early stopping requires
              |z| ≥ {sequential.zBoundary.toFixed(2)} (current |z| ={" "}
              {Math.abs(sequential.zStat).toFixed(2)}).
            </p>
          )}
          {srm?.mismatch && (
            <p className="text-xs text-[var(--color-danger)] font-medium">
              Sample Ratio Mismatch detected: observed arm proportions (
              {srm.actual.map((v) => v.toFixed(1) + "%").join(" / ")}) deviate
              significantly from configured split ({srm.expected.join(" / ")}%).
            </p>
          )}
          <div className="cols">
            <div className="surface-warm p-4">
              <span className="mono text-[11px] uppercase tracking-wider text-[var(--color-muted)] block mb-1.5">
                Variant A
              </span>
              <p className="text-sm text-[var(--color-ink)]">{c.a}</p>
            </div>
            <div className="surface-accent p-4">
              <span className="mono text-[11px] uppercase tracking-wider text-[var(--badge-ink)] block mb-1.5">
                Variant B
              </span>
              <p className="text-sm text-[var(--color-ink)]">{c.b}</p>
            </div>
          </div>
        </div>
      </Panel>
      <Panel title="Assignment and outcomes">
        <Table
          items={arms}
          rowKey={(r) => r.arm}
          columns={{
            Arm: (r) => r.arm,
            Assigned: (r) => r.n,
            Delivered: (r) => r.delivered,
            Purchasers: (r) => r.purchasers,
            Conversion: (r) => pct(r.rate),
            "95% CI": (r) => r.ci?.map(pct).join(" – ") ?? "—",
            "Net / assigned": (r) => (r.rpc === null ? "—" : cash(r.rpc)),
            "RPC 95% CI": (r) =>
              r.rpcCi ? `${cash(r.rpcCi[0])} – ${cash(r.rpcCi[1])}` : "—",
            "Contribution / assigned": (r) =>
              r.contribution === null ? "—" : cash(r.contribution),
            "Opt-out": (r) => pct(r.unsub),
            Overlap: (r) => r.overlap,
          }}
        />
      </Panel>
      <Panel title="Estimated incrementality vs. control">
        <Table
          items={arms.slice(1)}
          rowKey={(r) => r.arm}
          columns={{
            Arm: (r) => r.arm,
            "Absolute lift": (r) => pct(r.delta?.lift ?? null),
            "95% interval": (r) =>
              r.delta ? (
                <IntervalBar
                  lower={r.delta.lower}
                  upper={r.delta.upper}
                  lift={r.delta.lift}
                />
              ) : (
                "—"
              ),
            "95% difference interval": (r) =>
              r.delta ? pct(r.delta.lower) + " to " + pct(r.delta.upper) : "—",
            "Relative lift": (r) => pct(r.delta?.relative ?? null),
            Orders: (r) => r.delta?.orders.toFixed(1) ?? "—",
            Revenue: (r) => (r.delta ? cash(r.delta.revenue) : "—"),
            Contribution: (r) => (r.delta ? cash(r.delta.profit) : "—"),
            ROI: (r) => pct(r.delta?.roi ?? null),
          }}
        />
        <p className="mt-4 text-xs">
          Analysis follows original assignment, including failed delivery.
          Overlap counts customers exposed to other campaigns. Aim for at least
          100 per arm and plan sample size for a meaningful effect. Small
          samples, open windows or intervals spanning zero are insufficient
          evidence of a conversion improvement. Intervals are exploratory and
          unadjusted for multiple comparisons.
        </p>
      </Panel>
      <Panel title="Variant B vs. Variant A (head-to-head)">
        {ab ? (
          <div className="stack">
            <div className="metric-grid">
              <div className="metric-cell">
                <span>Conversion lift (B − A)</span>
                <b>{pct(ab.lift)}</b>
              </div>
              <div className="metric-cell">
                <span>95% Newcombe interval</span>
                <b>
                  {pct(ab.lower)} to {pct(ab.upper)}
                </b>
              </div>
              <div className="metric-cell">
                <span>RPC delta (B − A)</span>
                <b>{cash(ab.rpcDelta)}</b>
              </div>
              <div className="metric-cell">
                <span>RPC 95% Welch CI</span>
                <b>
                  {ab.rpcLower !== null && ab.rpcUpper !== null
                    ? `${cash(ab.rpcLower)} to ${cash(ab.rpcUpper)}`
                    : "—"}
                </b>
              </div>
              <div className="metric-cell">
                <span>Contribution / shopper (B − A)</span>
                <b>{cash(ab.contributionDelta)}</b>
              </div>
            </div>
            <div className="row">
              <span className="text-xs">Conversion difference vs. zero:</span>
              <IntervalBar lower={ab.lower} upper={ab.upper} lift={ab.lift} />
            </div>
          </div>
        ) : (
          <p className="text-xs">
            Need assigned shoppers in both Variant A and Variant B to compare
            variants head-to-head.
          </p>
        )}
      </Panel>
      <Panel title="Treatment economics">
        <div className="metric-grid mb-4">
          {Object.entries({
            "Gross sales": t.gross,
            Discounts: t.discount,
            Refunds: t.refund,
            "Net revenue": t.revenue,
            "Cost of goods": t.cogs,
            Messaging: t.messaging,
            "Estimated AI": t.ai,
            "Campaign investment": t.investment,
          }).map(([k, v]) => (
            <div key={k} className="metric-cell">
              <span>{k}</span>
              <b>{cash(v)}</b>
            </div>
          ))}
        </div>
        <p className="text-xs">
          Break-even incremental conversion: {pct(delta?.breakEven ?? null)} ·
          COGS assumed at {db.settings.cogs}% of net revenue. ROI divides
          incremental contribution by messaging and AI spend. Discounts already
          reduce net sales.
        </p>
      </Panel>
      <Clock />
    </>
  );
}
