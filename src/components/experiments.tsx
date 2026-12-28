"use client";
import Link from "next/link";
import { experiment, outcomes, pct } from "@/lib/experiments";
import { useWorkspace } from "./context";
import { Panel, Action, Table } from "./ui/common";
import { Clock } from "./clock";

function statusTone(status: string) {
  if (status === "Completed") return "badge badge-olive";
  if (status === "Inconclusive") return "badge badge-ochre";
  if (status === "Cancelled") return "badge badge-danger";
  return "badge";
}

export function Experiments({ id }: { id?: string }) {
  const { db, cash } = useWorkspace(),
    idx = outcomes(db),
    rows = db.campaigns
      .filter((c) => c.experiment)
      .map((c) => ({ c, ...experiment(db, c, idx) })),
    row = rows.find((x) => x.c.id === id);

  if (!row)
    return (
      <>
        <div className="row between">
          <div>
            <h1>Experiments</h1>
            <p className="text-xs mt-1">
              Randomized holdout comparisons and Wilson confidence intervals
            </p>
          </div>
          <Action to="/dashboard/campaigns/new">New experiment</Action>
        </div>
        <Panel title="Controlled campaigns">
          <Table
            items={rows}
            search={(r) => r.c.name}
            columns={{
              Campaign: (r) => (
                <Link
                  className="link"
                  href={"/dashboard/experiments/" + r.c.id}
                >
                  {r.c.name}
                </Link>
              ),
              Status: (r) => <span className={statusTone(r.status)}>{r.status}</span>,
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

  const { arms, c, status, delta, t } = row;
  return (
    <>
      <div className="row between">
        <h1>{c.name}</h1>
        <span className={statusTone(status)}>{status}</span>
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
          </div>
          <div className="cols">
            <div className="surface-warm p-4">
              <span className="mono text-[11px] uppercase tracking-wider text-[#6b6258] block mb-1.5">
                Variant A
              </span>
              <p className="text-sm text-[#1c1917]">{c.a}</p>
            </div>
            <div className="surface-accent p-4">
              <span className="mono text-[11px] uppercase tracking-wider text-[#9e2f1e] block mb-1.5">
                Variant B
              </span>
              <p className="text-sm text-[#1c1917]">{c.b}</p>
            </div>
          </div>
        </div>
      </Panel>
      <Panel title="Assignment and outcomes">
        <Table
          items={arms}
          columns={{
            Arm: (r) => r.arm,
            Assigned: (r) => r.n,
            Delivered: (r) => r.delivered,
            Purchasers: (r) => r.purchasers,
            Conversion: (r) => pct(r.rate),
            "95% CI": (r) => r.ci?.map(pct).join(" – ") ?? "—",
            "Net / assigned": (r) => (r.rpc === null ? "—" : cash(r.rpc)),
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
          columns={{
            Arm: (r) => r.arm,
            "Absolute lift": (r) => pct(r.delta?.lift ?? null),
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
