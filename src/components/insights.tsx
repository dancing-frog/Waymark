"use client";
import { useState } from "react";
import Link from "next/link";
import { health, evidence } from "@/lib/insights";
import { useWorkspace } from "./context";
import { Panel, Action, Table, Select } from "./ui/common";
import { Button } from "./ui/button";

function priorityBadge(priority: string) {
  if (priority === "High") return "badge";
  if (priority === "Medium") return "badge badge-ochre";
  return "badge badge-olive";
}

function healthBadge(status: string) {
  if (status === "Within limits") return "badge badge-olive";
  if (status === "Opt-out or suppression") return "badge badge-danger";
  return "badge badge-ochre";
}

export function Insights() {
  const { db, people, when, save, groq, api, notify } = useWorkspace(),
    [view, setView] = useState("Open"),
    [summary, showSummary] = useState(""),
    items = evidence(db, people),
    rows = items.filter((i) => (db.insights[i.title] || "Open") === view);

  return (
    <>
      <div className="row between">
        <div>
          <h1>AI insights</h1>
          <p className="text-xs mt-1">
            Evidence-backed test hypotheses and contact fatigue telemetry
          </p>
        </div>
        <Select
          label="Status"
          value={view}
          options={["Open", "Saved", "Dismissed", "Investigated"]}
          onChange={setView}
        />
      </div>
      <Panel
        title={groq ? "Groq analysis" : "Mock AI · Rules-based observations"}
      >
        <div className="stack">
          <p className="text-sm">
            Evidence uses simulated records. Recommendations are hypotheses for
            testing.
          </p>
          {groq && (
            <div>
              <Button
                onClick={async () => {
                  try {
                    const result = (await api("ai/insights", {
                      brief: items.map((x) => x.metric).join("; "),
                    })) as { summary: string; action: string };
                    showSummary(result.summary + " " + result.action);
                  } catch {
                    notify("Unable to summarize evidence");
                  }
                }}
              >
                Summarize evidence
              </Button>
            </div>
          )}
          {summary && <p className="surface-accent p-4 text-sm">{summary}</p>}
        </div>
      </Panel>
      <div className="tiles">
        {!rows.length && <p>No insights in this view.</p>}
        {rows.map((i) => (
          <Panel
            key={i.title}
            title={i.title}
            extra={<span className={priorityBadge(i.priority)}>{i.priority}</span>}
          >
            <div className="stack">
              <div className="surface-warm p-3.5">
                <b className="mono text-sm block">{i.metric}</b>
                <p className="text-xs mt-1">
                  {i.segment} · {i.action}
                </p>
              </div>
              <p className="text-xs">
                <b>Hypothesis:</b> {i.hypothesis}
              </p>
              {i.campaign && (
                <Link
                  className="link text-xs"
                  href={"/dashboard/campaigns/" + i.campaign}
                >
                  Inspect campaign:{" "}
                  {db.campaigns.find((c) => c.id === i.campaign)?.name} →
                </Link>
              )}
              <div className="row">
                <Action
                  to={"/dashboard/copilot?goal=" + encodeURIComponent(i.action)}
                >
                  Create campaign
                </Action>
                <Action
                  secondary
                  to={
                    "/dashboard/campaigns/new?segment=" +
                    (db.segments.find((x) => x.name === i.segment)?.id ?? "") +
                    "&hypothesis=" +
                    encodeURIComponent(i.hypothesis)
                  }
                >
                  Experiment
                </Action>
              </div>
              <div className="row pt-2 border-t border-[#efe9df]">
                {Object.entries({
                  Saved: "Save",
                  Dismissed: "Dismiss",
                  Investigated: "Investigated",
                  Open: "Reopen",
                })
                  .filter(
                    ([v]) => v !== view && !(v === "Open" && view === "Open"),
                  )
                  .map(([status, label]) => (
                    <button
                      className="link text-xs"
                      key={status}
                      onClick={() =>
                        save("insight", { title: i.title, status })
                      }
                    >
                      {label}
                    </button>
                  ))}
              </div>
            </div>
          </Panel>
        ))}
      </div>
      <Panel title="Customer engagement health">
        <p className="mb-4 text-xs">
          Rolling cap: {db.settings.cap} sends / 7 days. Flag{" "}
          {db.settings.fatigue} consecutive unopened messages in 30 days,
          declining reads, overlapping campaigns and recent opt-outs.
        </p>
        <Table
          items={people}
          search={(c) => c.name + health(db, c)[0]}
          columns={{
            Customer: (c) => (
              <Link className="link" href={"/dashboard/customers/" + c.id}>
                {c.name}
              </Link>
            ),
            Status: (c) => {
              const label = health(db, c)[0];
              return <span className={healthBadge(label)}>{label}</span>;
            },
            "7 days": (c) => c.week,
            "30 days": (c) => c.month,
            Engaged: (c) => when(c.interaction?.at),
            Recommendation: (c) => health(db, c)[1],
          }}
        />
      </Panel>
    </>
  );
}
