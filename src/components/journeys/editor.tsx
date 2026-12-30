"use client";
import { useMemo, useState } from "react";
import { GitCompareArrows, LayoutGrid } from "lucide-react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  type Node,
  type Edge,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { channels, type Step, type Journey, uid } from "@/lib/model";
import {
  check,
  types,
  triggers,
  conditions,
  needsValue,
  channelConditions,
  resolveStepChannel,
  triggered,
  journeyTelemetry,
  diffJourneyVersions,
} from "@/lib/journeys";
import { useWorkspace } from "../context";
import { Panel, Select } from "../ui/common";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/dialog";
import { useUnsavedGuard } from "../ui/use-unsaved-guard";
import { Body, Message } from "../templates";
import { Clock } from "../clock";
import { autoLayoutSteps, SEND_STEP_CHANNELS } from "./layout";

export function JourneyEditor({ workflow: w }: { workflow: Journey }) {
  const { db, save, people, notify } = useWorkspace(),
    [name, setName] = useState(w.name),
    [steps, setSteps] = useState(w.versions.at(-1)!),
    [pinnedVersion, setPinnedVersion] = useState<number | null>(null),
    [selected, setSelected] = useState(steps[0].id),
    [type, setType] = useState(types[0]),
    [customer, setCustomer] = useState(""),
    [customerQuery, setCustomerQuery] = useState(""),
    [showActivateDialog, setShowActivateDialog] = useState(false),
    [showBatchDialog, setShowBatchDialog] = useState(false),
    [showDiff, setShowDiff] = useState(false),
    [diffFrom, setDiffFrom] = useState(() =>
      Math.max(0, w.versions.length - 2),
    ),
    [diffTo, setDiffTo] = useState<"draft" | number>(() =>
      w.versions.length > 1 ? w.versions.length - 1 : "draft",
    ),
    [flowInstance, setFlowInstance] = useState<ReactFlowInstance | null>(null),
    s = steps.find((x) => x.id === selected);

  const isDirty =
    name !== w.name ||
    JSON.stringify(steps) !== JSON.stringify(w.versions.at(-1));
  useUnsavedGuard(isDirty);

  const activeTelemetryVersion = pinnedVersion
    ? Math.min(pinnedVersion, w.versions.length)
    : w.versions.length;
  const telemetry = useMemo(
    () => journeyTelemetry(db, w, activeTelemetryVersion),
    [db, w, activeTelemetryVersion],
  );

  const versionDiff = useMemo(() => {
    const baseSteps = w.versions[Math.min(diffFrom, w.versions.length - 1)] ?? [];
    const targetSteps =
      diffTo === "draft"
        ? steps
        : (w.versions[Math.min(diffTo, w.versions.length - 1)] ?? steps);
    return {
      baseSteps,
      targetSteps,
      diff: diffJourneyVersions(baseSteps, targetSteps),
    };
  }, [w.versions, diffFrom, diffTo, steps]);

  const productNameById = useMemo(
    () => new Map(db.products.map((prod) => [prod.id, prod.name])),
    [db.products],
  );

  const nodes: Node[] = steps.map((x) => {
      const stat = telemetry[x.id];
      const isSend = Boolean(SEND_STEP_CHANNELS[x.type]);
      const isCond = conditions.includes(x.type);
      const displayVal =
        x.type === "Product back in stock"
          ? x.value === "*"
            ? "Any restocked SKU"
            : (productNameById.get(x.value) ?? x.value)
          : x.value;
      return {
        id: x.id,
        position: { x: x.x, y: x.y },
        style: {
          width: 244,
          borderRadius: 12,
          padding: "10px 12px",
          border:
            x.id === selected
              ? "1.5px solid var(--color-primary)"
              : "1px solid var(--input-border)",
          background:
            x.id === selected
              ? "var(--color-primary-soft)"
              : "var(--color-surface)",
          boxShadow:
            x.id === selected
              ? "0 0 0 3px rgba(194, 65, 45, 0.16)"
              : "0 4px 12px -6px rgba(22, 20, 18, 0.12)",
        },
        data: {
          label: (
            <div className="text-left">
              <b className="text-[var(--color-ink)] block">{x.type}</b>
              {displayVal && (
                <p className="text-[11px] mt-1 mono truncate">
                  {displayVal.slice(0, 34)}
                </p>
              )}
              {stat && stat.entered > 0 && (
                <div className="mt-2 pt-1.5 border-t border-[var(--border-subtle)] flex flex-wrap gap-1.5 text-[10px] mono">
                  <span className="px-1.5 py-0.5 rounded bg-[var(--badge-neutral-bg)] text-[var(--badge-neutral-ink)]">
                    In {stat.entered}
                  </span>
                  {isCond && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--badge-olive-bg)] text-[var(--badge-olive-ink)]">
                      Y {stat.yes} / N {stat.no}
                    </span>
                  )}
                  {isSend && (
                    <>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--badge-olive-bg)] text-[var(--badge-olive-ink)]">
                        Deliv {stat.delivered} · Conv {stat.converted}
                      </span>
                      {stat.skipped > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--badge-ochre-bg)] text-[var(--badge-ochre-ink)]">
                          Skip {stat.skipped}
                          {stat.topSkipReason
                            ? ` (${stat.topSkipReason.reason})`
                            : ""}
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          ),
        },
      };
    }),
    edges: Edge[] = steps.flatMap((x) =>
      [x.next, x.no]
        .map((target, i) => ({
          id: x.id + ":" + i,
          source: x.id,
          target,
          label: conditions.includes(x.type) ? (i ? "No" : "Yes") : "",
          style: { stroke: i ? "#c2412d" : "#2f6b4f", strokeWidth: 2 },
          type: "smoothstep",
        }))
        .filter((e) => e.target),
    );

  function patch(v: Partial<Step>) {
    setSteps(steps.map((x) => (x === s ? { ...x, ...v } : x)));
  }

  function addNode(t: string, x = 0, y = steps.length * 65) {
    const nodeId = uid();
    setSteps([
      ...steps,
      { id: nodeId, type: t, x, y, next: "", no: "", value: "" },
    ]);
    setSelected(nodeId);
  }

  async function store(active: boolean) {
    try {
      if (active) {
        check(steps, db);
        setShowActivateDialog(true);
        return;
      }
      if (
        await save(
          "workflow",
          { name, id: w.id, active: false, steps },
          w.active ? "Journey deactivated" : "Version saved",
        )
      )
        setPinnedVersion(null);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Validation failed");
    }
  }

  const trigger = w.versions.at(-1)!.find((x) => triggers.includes(x.type));
  const eligible = useMemo(
    () =>
      w.active && trigger
        ? people.filter((p) => triggered(db, p, trigger))
        : [],
    [w.active, trigger, people, db],
  );
  const filteredEligible = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    return eligible
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q),
      )
      .slice(0, 50);
  }, [eligible, customerQuery]);
  const peopleById = useMemo(
    () => new Map(people.map((person) => [person.id, person])),
    [people],
  );

  const sendChannel = s ? SEND_STEP_CHANNELS[s.type] : undefined;

  return (
    <>
      <div className="row between">
        <input
          aria-label="Name"
          className="font-semibold text-base w-full max-w-sm"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="row">
          {isDirty && (
            <span className="badge badge-ochre">Unsaved changes</span>
          )}
          <Button variant="outline" onClick={() => store(false)}>
            {w.active ? "Deactivate" : "Save draft"}
          </Button>
          <Button onClick={() => store(true)}>Validate & activate</Button>
        </div>
      </div>

      <Panel>
        <div className="row items-end mb-4">
          <Select
            label="Node type"
            value={type}
            options={types}
            onChange={setType}
          />
          <Button
            draggable
            onDragStart={(e) => e.dataTransfer.setData("text/plain", type)}
            onClick={() => addNode(type)}
          >
            Add node
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setSteps((prev) => autoLayoutSteps(prev));
              requestAnimationFrame(() => flowInstance?.fitView());
            }}
          >
            <LayoutGrid />
            Auto-layout
          </Button>
          <select
            aria-label="View version"
            value={String(activeTelemetryVersion - 1)}
            onChange={(e) => {
              const idx = Number(e.target.value);
              setPinnedVersion(idx === w.versions.length - 1 ? null : idx + 1);
              setSteps(w.versions[idx]);
            }}
          >
            {w.versions.map((_, i) => (
              <option key={i} value={i}>
                Version {i + 1}
                {i === w.versions.length - 1 ? " (latest)" : ""}
              </option>
            ))}
          </select>
          <Button
            variant={showDiff ? "default" : "outline"}
            onClick={() => setShowDiff((open) => !open)}
          >
            <GitCompareArrows />
            Version diff
          </Button>
        </div>

        {showDiff && (
          <div className="surface-warm p-4 mb-4 stack !gap-3">
            <div className="row between">
              <div className="row">
                <label className="row !gap-2">
                  <span className="text-xs">From</span>
                  <select
                    aria-label="Diff base version"
                    value={String(Math.min(diffFrom, w.versions.length - 1))}
                    onChange={(e) => setDiffFrom(Number(e.target.value))}
                  >
                    {w.versions.map((_, i) => (
                      <option key={i} value={i}>
                        v{i + 1}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="row !gap-2">
                  <span className="text-xs">To</span>
                  <select
                    aria-label="Diff target version"
                    value={String(diffTo)}
                    onChange={(e) =>
                      setDiffTo(
                        e.target.value === "draft"
                          ? "draft"
                          : Number(e.target.value),
                      )
                    }
                  >
                    {w.versions.map((_, i) => (
                      <option key={i} value={i}>
                        v{i + 1}
                      </option>
                    ))}
                    <option value="draft">Current canvas</option>
                  </select>
                </label>
              </div>
              <div className="row !gap-2">
                <span className="badge badge-olive mono">
                  +{versionDiff.diff.added.length} added
                </span>
                <span className="badge badge-danger mono">
                  −{versionDiff.diff.removed.length} removed
                </span>
                <span className="badge badge-ochre mono">
                  ~{versionDiff.diff.modified.length} modified
                </span>
                {versionDiff.diff.movedCount > 0 && (
                  <span className="badge badge-neutral mono">
                    {versionDiff.diff.movedCount} repositioned
                  </span>
                )}
              </div>
            </div>
            {!versionDiff.diff.added.length &&
            !versionDiff.diff.removed.length &&
            !versionDiff.diff.modified.length ? (
              <p className="text-xs">
                No structural or copy changes between these versions
                {versionDiff.diff.movedCount
                  ? ` (${versionDiff.diff.movedCount} node position updates only).`
                  : "."}
              </p>
            ) : (
              <div className="stack !gap-2 text-xs">
                {versionDiff.diff.added.map((step) => (
                  <div
                    key={"add:" + step.id}
                    className="rounded-lg px-3 py-2 border border-[var(--badge-olive-border)] bg-[var(--badge-olive-bg)] text-[var(--badge-olive-ink)]"
                  >
                    <b>+ Added</b> · {step.type}
                    {step.value ? ` (${step.value.slice(0, 50)})` : ""}
                  </div>
                ))}
                {versionDiff.diff.removed.map((step) => (
                  <div
                    key={"rem:" + step.id}
                    className="rounded-lg px-3 py-2 border border-[var(--badge-danger-border)] bg-[var(--badge-danger-bg)] text-[var(--badge-danger-ink)]"
                  >
                    <b>− Removed</b> · {step.type}
                    {step.value ? ` (${step.value.slice(0, 50)})` : ""}
                  </div>
                ))}
                {versionDiff.diff.modified.map((item) => (
                  <div
                    key={"mod:" + item.id}
                    className="rounded-lg px-3 py-2 border border-[var(--badge-ochre-border)] bg-[var(--badge-ochre-bg)] text-[var(--badge-ochre-ink)]"
                  >
                    <b>~ Modified</b> · {item.type}:{" "}
                    {item.changes
                      .map(
                        (ch) =>
                          `${ch.field}: "${ch.before || "—"}" → "${ch.after || "—"}"`,
                      )
                      .join(" · ")}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="h-[490px] bg-[var(--surface-warm)] rounded-xl border border-[var(--color-border)] overflow-hidden">
          <ReactFlow
            fitView
            onInit={setFlowInstance}
            nodes={nodes}
            edges={edges}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const t = e.dataTransfer.getData("text/plain");
              if (types.includes(t)) {
                const pos = flowInstance?.screenToFlowPosition({
                  x: e.clientX,
                  y: e.clientY,
                });
                addNode(
                  t,
                  pos?.x ?? e.nativeEvent.offsetX,
                  pos?.y ?? e.nativeEvent.offsetY,
                );
              }
            }}
            onNodeClick={(_, n) => setSelected(n.id)}
            onNodesChange={(changes) => {
              if (
                !changes.getByType("position").length &&
                !changes.getByType("remove").length
              )
                return;
              const updated = changes.applyTo(nodes);
              setSteps(
                steps
                  .filter((x) => updated.some((n) => n.id === x.id))
                  .map((x) => ({
                    ...x,
                    ...updated.find((n) => n.id === x.id)?.position,
                  })),
              );
            }}
            onEdgesChange={(changes) => {
              if (!changes.getByType("remove").length) return;
              const updated = changes.applyTo(edges);
              setSteps(
                steps.map((x) => ({
                  ...x,
                  next: updated.find((e) => e.id === x.id + ":0")?.target ?? "",
                  no: updated.find((e) => e.id === x.id + ":1")?.target ?? "",
                })),
              );
            }}
            onConnect={({ source, target }) =>
              setSteps(
                steps.map((x) =>
                  x.id === source
                    ? {
                        ...x,
                        [x.next && conditions.includes(x.type) ? "no" : "next"]:
                          target,
                      }
                    : x,
                ),
              )
            }
          >
            <Controls />
            <MiniMap pannable zoomable />
            <Background color="var(--input-border)" gap={18} />
          </ReactFlow>
        </div>

        <p className="my-3 text-xs">
          Drag nodes to position. Connect bottom to top. First branch is Yes
          (olive), second is No (terracotta).
        </p>

        {s && (
          <div className="stack surface-warm p-4">
            {telemetry[s.id] && telemetry[s.id].entered > 0 && (
              <div className="metric-grid">
                <div className="metric-cell">
                  <span>Node entered (v{activeTelemetryVersion})</span>
                  <b>{telemetry[s.id].entered}</b>
                </div>
                {conditions.includes(s.type) && (
                  <div className="metric-cell">
                    <span>Yes / No branch</span>
                    <b>
                      {telemetry[s.id].yes} / {telemetry[s.id].no}
                    </b>
                  </div>
                )}
                {SEND_STEP_CHANNELS[s.type] && (
                  <>
                    <div className="metric-cell">
                      <span>Delivered / Sent</span>
                      <b>
                        {telemetry[s.id].delivered} / {telemetry[s.id].sent}
                      </b>
                    </div>
                    <div className="metric-cell">
                      <span>Converted</span>
                      <b>{telemetry[s.id].converted}</b>
                    </div>
                    <div className="metric-cell">
                      <span>Skipped</span>
                      <b>
                        {telemetry[s.id].skipped}
                        {telemetry[s.id].topSkipReason
                          ? ` · ${telemetry[s.id].topSkipReason!.reason}`
                          : ""}
                      </b>
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="row items-end">
              <Select
                label="Selected node"
                options={types}
                value={s.type}
                onChange={(nextType) =>
                  patch({ type: nextType, value: "", no: "" })
                }
              />
              {s.type !== "Exit" &&
                (conditions.includes(s.type)
                  ? (["next", "no"] as const)
                  : (["next"] as const)
                ).map((k) => (
                  <label key={k}>
                    {k}
                    <select
                      value={s[k]}
                      onChange={(e) => patch({ [k]: e.target.value })}
                    >
                      <option value="">Not connected</option>
                      {steps.map((x, i) => (
                        <option value={x.id} key={x.id}>
                          {i + 1}. {x.type}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              <Button
                variant="danger"
                onClick={() =>
                  setSteps(
                    steps
                      .filter((x) => x !== s)
                      .map((x) => ({
                        ...x,
                        next: x.next === s.id ? "" : x.next,
                        no: x.no === s.id ? "" : x.no,
                      })),
                  )
                }
              >
                Delete node
              </Button>
            </div>
            {(channelConditions as readonly string[]).includes(s.type) && (
              <Select
                label="Channel"
                options={channels}
                value={resolveStepChannel(s.value)}
                onChange={(channel) => patch({ value: channel })}
              />
            )}
            {needsValue.includes(s.type) &&
              (sendChannel ? (
                <div className="cols">
                  <Body
                    title={`Message · ${s.type}`}
                    value={s.value}
                    onChange={(val) => patch({ value: val })}
                  />
                  <Message channel={sendChannel} body={s.value} />
                </div>
              ) : (
                <label>
                  Configuration · {s.type}{" "}
                  {s.type === "Assign variant"
                    ? "(A or B)"
                    : s.type === "Branch"
                      ? "(tag)"
                      : s.type === "Wait until"
                        ? "(ISO timestamp)"
                        : s.type === "Product back in stock"
                          ? "(event tag)"
                          : ""}
                  {s.type.includes("segment") ? (
                    <select
                      value={s.value}
                      onChange={(e) => patch({ value: e.target.value })}
                    >
                      <option value="">Select segment</option>
                      {db.segments.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  ) : s.type === "Product back in stock" ? (
                    <div className="row">
                      <select
                        aria-label="Restocked SKU"
                        value={
                          s.value === "*" || productNameById.has(s.value)
                            ? s.value
                            : ""
                        }
                        onChange={(e) => patch({ value: e.target.value })}
                      >
                        <option value="">Custom tag…</option>
                        <option value="*">Any recently restocked SKU</option>
                        {db.products.map((prod) => (
                          <option key={prod.id} value={prod.id}>
                            {prod.name} (
                            {(prod.stock ?? 0) === 0
                              ? "Out of stock"
                              : `${prod.stock} in stock`}
                            {prod.restockedAt ? " · Restocked" : ""})
                          </option>
                        ))}
                      </select>
                      {s.value !== "*" && !productNameById.has(s.value) && (
                        <input
                          aria-label="Back-in-stock tag"
                          placeholder="Or enter legacy tag…"
                          value={s.value}
                          onChange={(e) => patch({ value: e.target.value })}
                        />
                      )}
                    </div>
                  ) : (
                    <input
                      value={s.value}
                      onChange={(e) => patch({ value: e.target.value })}
                    />
                  )}
                </label>
              ))}
          </div>
        )}
      </Panel>

      <Panel title={`Execution preview · v${w.versions.length}`}>
        <div className="row">
          <span className="badge badge-neutral mono">
            {eligible.length} trigger matches
          </span>
          <input
            aria-label="Filter matching customers"
            placeholder="Filter matching shoppers…"
            className="max-w-52"
            value={customerQuery}
            onChange={(e) => setCustomerQuery(e.target.value)}
            disabled={!w.active || !eligible.length}
          />
          <select
            aria-label="Enroll customer"
            value={customer}
            onChange={(e) => setCustomer(e.target.value)}
          >
            <option value="">
              Select a customer
              {eligible.length > 50
                ? ` (showing ${filteredEligible.length} of ${eligible.length})`
                : ""}
            </option>
            {filteredEligible.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.email}
              </option>
            ))}
          </select>
          <Button
            disabled={!w.active || !customer}
            onClick={() => save("enroll", { workflow: w.id, customer })}
          >
            Simulate journey
          </Button>
          <Button
            variant="outline"
            disabled={!w.active || !eligible.length}
            onClick={() => setShowBatchDialog(true)}
          >
            Enroll matching batch
          </Button>
        </div>
        {!w.active && (
          <p className="mt-3 text-xs">
            Activate a valid version to enroll a customer.
          </p>
        )}
        <div className="stack mt-4 !gap-2">
          {db.enrollments
            .filter((e) => e.workflow === w.id)
            .map((e) => (
              <div
                className="surface-warm p-3.5 text-xs mono text-[var(--color-ink)]"
                key={e.id}
              >
                v{e.version} · {peopleById.get(e.customer)?.name} ·{" "}
                {e.log.join(" → ")} · {e.done ? "Finished" : "Waiting"}
              </div>
            ))}
        </div>
      </Panel>
      <Clock />
      <ConfirmDialog
        open={showActivateDialog}
        onOpenChange={setShowActivateDialog}
        title="Activate journey?"
        description="Approve this journey version for simulated enrollments. Existing enrollments stay pinned to their original version."
        confirmLabel="Confirm & activate"
        onConfirm={async () => {
          if (
            await save(
              "workflow",
              { name, id: w.id, active: true, steps },
              "Journey activated",
            )
          )
            setPinnedVersion(null);
        }}
      />
      <ConfirmDialog
        open={showBatchDialog}
        onOpenChange={setShowBatchDialog}
        title="Enroll matching batch?"
        description={`Enroll up to ${Math.min(25, eligible.length)} new matching shoppers into "${name}" (v${w.versions.length}) and run due steps.`}
        confirmLabel="Enroll batch"
        onConfirm={async () => {
          await save("enroll", { workflow: w.id }, "Batch enrolled");
        }}
      />
    </>
  );
}
