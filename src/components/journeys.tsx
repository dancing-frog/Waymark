"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { type Journey, uid } from "@/lib/model";
import { useWorkspace } from "./context";
import { Panel, Action } from "./ui/common";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/dialog";
import { Clock } from "./clock";
import { JourneyEditor } from "./journeys/editor";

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

  if (w) return <JourneyEditor workflow={w} />;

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
                className={
                  flow.active ? "badge badge-olive" : "badge badge-neutral"
                }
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
