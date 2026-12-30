"use client";
import { useMemo, useState } from "react";
import { Clock3, Play, FastForward, Pause } from "lucide-react";
import { useWorkspace } from "./context";
import { Button } from "./ui/button";
import { Panel, Table, Action } from "./ui/common";
import { ConfirmDialog } from "./ui/dialog";
import type { Campaign } from "@/lib/model";

export function Clock() {
  const { db, when, save } = useWorkspace(),
    [hours, setHours] = useState(24);
  const { pendingCount, failedCount } = useMemo(() => {
    let pending = 0,
      failed = 0;
    for (const job of db.jobs) {
      if (job.status === "Pending") pending++;
      else if (job.status === "Failed") failed++;
    }
    return { pendingCount: pending, failedCount: failed };
  }, [db.jobs]);

  return (
    <Panel
      className="clock-panel"
      title={
        <span className="row">
          <Clock3 className="text-[#c2412d]" />
          <span className="mono text-[15px] font-semibold">
            Virtual time · {when(db.now, true)}
          </span>
        </span>
      }
      extra={
        <span className={pendingCount ? "badge" : "badge badge-neutral"}>
          {pendingCount} pending
        </span>
      }
    >
      <div className="row">
        <Button
          disabled={db.paused}
          onClick={() => save("simulate", {}, "Due batch processed")}
        >
          <Play />
          Run due jobs
        </Button>
        <input
          className="w-20 mono"
          type="number"
          min={1}
          aria-label="Hours"
          value={hours}
          onChange={(e) => setHours(+e.target.value)}
        />
        <Button
          disabled={db.paused || hours <= 0}
          variant="outline"
          onClick={() => save("simulate", { hours }, "Clock advanced")}
        >
          <FastForward />
          Advance {hours}h
        </Button>
        <Button
          variant="outline"
          onClick={() => save("simulate", { paused: !db.paused })}
        >
          <Pause />
          {db.paused ? "Resume" : "Pause"} simulation
        </Button>
      </div>
      {pendingCount > 50 && (
        <p className="mt-3 text-xs">
          Each run processes up to 50 jobs. Run due batches until 0 pending
          before advancing time past an observation window.
        </p>
      )}
      <details className="mt-4 pt-3 border-t border-[#ebe3d6]">
        <summary>
          Job history · {failedCount} failed
        </summary>
        <div className="mt-3">
          <Table
            items={[...db.jobs].reverse()}
            columns={{
              Due: (j) => when(j.due, true),
              Status: (j) => j.status,
              Attempts: (j) => j.attempts,
              Error: (j) => j.error || "—",
              Job: (j) => j.key,
            }}
          />
        </div>
      </details>
    </Panel>
  );
}

export function Execution({ c }: { c: Campaign }) {
  const { db, when, save, people, cash } = useWorkspace();
  const [pendingAction, setPendingAction] = useState<{
    status: string;
    label: string;
  } | null>(null);
  const rows = useMemo(
    () => db.recipients.filter((r) => r.campaign === c.id),
    [db.recipients, c.id],
  );
  const events = useMemo(
    () => db.events.filter((e) => e.campaign === c.id),
    [db.events, c.id],
  );
  const names = useMemo(
    () => new Map(people.map((p) => [p.id, p.name])),
    [people],
  );
  const lastEventByCustomer = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of events) map.set(ev.customer, ev.kind);
    return map;
  }, [events]);

  return (
    <>
      <div className="row">
        {Object.entries({
          Paused: "Pause",
          Running: "Resume",
          Cancelled: "Cancel",
          Archived: "Archive",
        })
          .filter(([status]) =>
            status === "Paused"
              ? ["Running", "Scheduled"].includes(c.status)
              : status === "Running"
                ? c.status === "Paused"
                : status === "Cancelled"
                  ? ["Running", "Scheduled", "Paused"].includes(c.status)
                  : ["Completed", "Cancelled"].includes(c.status),
          )
          .map(([status, label]) => (
            <Button
              key={status}
              variant={status === "Cancelled" ? "danger" : "outline"}
              onClick={() => setPendingAction({ status, label })}
            >
              {label}
            </Button>
          ))}
        {c.experiment && (
          <Action to={"/dashboard/experiments/" + c.id}>
            Experiment results
          </Action>
        )}
      </div>
      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        title={pendingAction ? `${pendingAction.label} campaign?` : ""}
        description={
          pendingAction?.status === "Cancelled"
            ? "Pending and claimed jobs for this campaign will be cancelled and will not send."
            : `Update "${c.name}" to ${pendingAction?.status ?? ""}.`
        }
        confirmLabel={
          pendingAction?.status === "Cancelled"
            ? "Cancel campaign"
            : (pendingAction?.label ?? "Confirm")
        }
        cancelLabel={pendingAction?.status === "Cancelled" ? "Keep" : "Cancel"}
        variant={pendingAction?.status === "Cancelled" ? "danger" : "default"}
        onConfirm={async () => {
          if (pendingAction)
            await save("transition", {
              campaign: c.id,
              status: pendingAction.status,
            });
        }}
      />
      <Clock />
      <Panel title="Simulated recipients">
        <Table
          items={rows}
          rowKey={(r) => r.id}
          search={(r) => names.get(r.customer) ?? ""}
          sortBy={{
            Customer: (r) => names.get(r.customer) ?? "",
            Arm: (r) => r.arm,
            Outcome: (r) =>
              r.reason ||
              (r.arm === "Control"
                ? "Holdout"
                : (lastEventByCustomer.get(r.customer) ?? "")),
            Cost: (r) => r.cost,
          }}
          columns={{
            Customer: (r) => names.get(r.customer),
            Arm: (r) => r.arm,
            Outcome: (r) =>
              r.reason ||
              (r.arm === "Control"
                ? "Holdout"
                : lastEventByCustomer.get(r.customer)),
            Cost: (r) => cash(r.cost),
            Message: (r) => r.message,
          }}
        />
      </Panel>
      <Panel title="Event timeline">
        <Table
          items={[...events].reverse()}
          rowKey={(e) => e.id}
          sortBy={{
            Time: (e) => e.at,
            Customer: (e) => names.get(e.customer) ?? "",
            Event: (e) => e.kind,
          }}
          columns={{
            Time: (e) => when(e.at, true),
            Customer: (e) => names.get(e.customer),
            Event: (e) => e.kind,
            "Interaction ID": (e) => e.id,
          }}
        />
      </Panel>
    </>
  );
}
