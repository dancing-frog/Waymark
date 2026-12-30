"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { LayoutGrid } from "lucide-react";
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
import { channels, type Channel, type Step, type Journey, uid } from "@/lib/model";
import {
  check,
  types,
  triggers,
  conditions,
  needsValue,
  channelConditions,
  resolveStepChannel,
  triggered,
} from "@/lib/journeys";
import { useWorkspace } from "./context";
import { Panel, Action, Select } from "./ui/common";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/dialog";
import { Body, Message } from "./templates";
import { Clock } from "./clock";

const SEND_STEP_CHANNELS: Record<string, Channel> = {
  "Send WhatsApp": "WhatsApp",
  "Send email": "Email",
  "Send SMS": "SMS",
};

function autoLayoutSteps(steps: Step[]): Step[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const root = steps.find((step) => triggers.includes(step.type)) ?? steps[0];
  if (!root) return steps;
  const depth = new Map<string, number>();
  const queue: string[] = [root.id];
  depth.set(root.id, 0);
  while (queue.length) {
    const currentId = queue.shift()!;
    const current = byId.get(currentId);
    const currentDepth = depth.get(currentId) ?? 0;
    if (!current) continue;
    for (const targetId of [current.next, current.no]) {
      if (!targetId || !byId.has(targetId)) continue;
      if ((depth.get(targetId) ?? -1) < currentDepth + 1) {
        depth.set(targetId, currentDepth + 1);
        queue.push(targetId);
      }
    }
  }
  const maxDepth = Math.max(0, ...depth.values());
  for (const step of steps) {
    if (!depth.has(step.id)) depth.set(step.id, maxDepth + 1);
  }
  const layers = new Map<number, Step[]>();
  for (const step of steps) {
    const level = depth.get(step.id) ?? 0;
    const list = layers.get(level);
    if (list) list.push(step);
    else layers.set(level, [step]);
  }
  const positions = new Map<string, { x: number; y: number }>();
  for (const [level, layer] of layers) {
    const width = (layer.length - 1) * 280;
    layer.forEach((step, idx) => {
      positions.set(step.id, {
        x: Math.round(320 - width / 2 + idx * 280),
        y: level * 124,
      });
    });
  }
  return steps.map((step) => ({
    ...step,
    ...(positions.get(step.id) ?? { x: step.x, y: step.y }),
  }));
}

export default function Journeys({ id }: { id?: string }) {
  const { db, save } = useWorkspace(),
    router = useRouter(),
    [deleteTarget, setDeleteTarget] = useState<Journey | null>(null),
    w = db.workflows.find((x) => x.id === id);

  const enrollmentsByWorkflow = useMemo(() => {
    const counts = new Map<string, number>();
    for (const enrollment of db.enrollments)
      counts.set(
        enrollment.workflow,
        (counts.get(enrollment.workflow) ?? 0) + 1,
      );
    return counts;
  }, [db.enrollments]);

  if (w) return <Editor workflow={w} />;

  return (
    <>
      <div className="row between">
        <div>
          <h1>Automations</h1>
          <p className="text-xs mt-1">
            Event-driven lifecycle flows with versioned canvas graphs and fresh
            eligibility gates
          </p>
        </div>
        <Button
          onClick={async () => {
            const flowId = uid();
            if (
              await save("workflow", {
                id: flowId,
                name: "New journey",
                active: false,
                steps: [
                  {
                    id: "1",
                    type: "Customer registered",
                    value: "",
                    x: 100,
                    y: 20,
                    next: "2",
                    no: "",
                  },
                  {
                    id: "2",
                    type: "Exit",
                    value: "",
                    x: 100,
                    y: 280,
                    next: "",
                    no: "",
                  },
                ],
              })
            )
              router.push("/dashboard/automations/" + flowId);
          }}
        >
          New journey
        </Button>
      </div>
      <Clock />
      <div className="tiles">
        {db.workflows.map((flow) => (
          <Panel
            key={flow.id}
            title={flow.name}
            extra={
              <span
                className={flow.active ? "badge badge-olive" : "badge badge-neutral"}
              >
                {flow.active ? "Active" : "Draft"}
              </span>
            }
          >
            <p className="mono text-xs">
              v{flow.versions.length} · {flow.versions.at(-1)?.length} nodes ·{" "}
              {enrollmentsByWorkflow.get(flow.id) ?? 0} enrollments
            </p>
            <div className="row mt-4 pt-3 border-t border-[#efe9df]">
              <Action to={"/dashboard/automations/" + flow.id}>
                Open canvas
              </Action>
              <button
                className="link text-xs"
                onClick={() =>
                  save("workflow", {
                    name: flow.name + " copy",
                    id: uid(),
                    active: false,
                    steps: flow.versions.at(-1),
                  })
                }
              >
                Duplicate
              </button>
              {!flow.active && !(enrollmentsByWorkflow.get(flow.id) ?? 0) && (
                <button
                  className="link text-xs !text-[#b42318] ml-auto"
                  onClick={() => setDeleteTarget(flow)}
                >
                  Delete
                </button>
              )}
            </div>
          </Panel>
        ))}
      </div>
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete journey?"
        description={
          deleteTarget
            ? `Permanently delete inactive journey "${deleteTarget.name}".`
            : ""
        }
        confirmLabel="Delete"
        variant="danger"
        onConfirm={async () => {
          if (deleteTarget)
            await save("deleteWorkflow", deleteTarget.id, "Journey deleted");
        }}
      />
    </>
  );
}

function Editor({ workflow: w }: { workflow: Journey }) {
  const { db, save, people, notify } = useWorkspace(),
    [name, setName] = useState(w.name),
    [steps, setSteps] = useState(w.versions.at(-1)!),
    [selected, setSelected] = useState(steps[0].id),
    [type, setType] = useState(types[0]),
    [customer, setCustomer] = useState(""),
    [customerQuery, setCustomerQuery] = useState(""),
    [showActivateDialog, setShowActivateDialog] = useState(false),
    [showBatchDialog, setShowBatchDialog] = useState(false),
    [flowInstance, setFlowInstance] = useState<ReactFlowInstance | null>(null),
    s = steps.find((x) => x.id === selected);

  const nodes: Node[] = steps.map((x) => ({
      id: x.id,
      position: { x: x.x, y: x.y },
      style: {
        width: 220,
        borderRadius: 12,
        padding: "10px 12px",
        border:
          x.id === selected ? "1.5px solid #c2412d" : "1px solid #d7cdc0",
        background: x.id === selected ? "#fdeee9" : "#fffdf9",
        boxShadow:
          x.id === selected
            ? "0 0 0 3px rgba(194, 65, 45, 0.16)"
            : "0 4px 12px -6px rgba(22, 20, 18, 0.12)",
      },
      data: {
        label: (
          <>
            <b className="text-[#1c1917] block">{x.type}</b>
            {x.value && (
              <p className="text-[11px] mt-1 mono">{x.value.slice(0, 30)}</p>
            )}
          </>
        ),
      },
    })),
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
      await save(
        "workflow",
        { name, id: w.id, active: false, steps },
        w.active ? "Journey deactivated" : "Version saved",
      );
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
            defaultValue=""
            onChange={(e) => setSteps(w.versions[Number(e.target.value)])}
          >
            <option disabled value="">
              Version history (v{w.versions.length})
            </option>
            {w.versions.map((_, i) => (
              <option key={i} value={i}>
                Version {i + 1}
              </option>
            ))}
          </select>
        </div>

        <div className="h-[490px] bg-[#f6f1e9] rounded-xl border border-[#e3dbd0] overflow-hidden">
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
            <Background color="#cdc3b5" gap={18} />
          </ReactFlow>
        </div>

        <p className="my-3 text-xs">
          Drag nodes to position. Connect bottom to top. First branch is Yes
          (olive), second is No (terracotta).
        </p>

        {s && (
          <div className="stack surface-warm p-4">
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
                className="surface-warm p-3.5 text-xs mono text-[#1c1917]"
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
          await save(
            "workflow",
            { name, id: w.id, active: true, steps },
            "Journey activated",
          );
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
