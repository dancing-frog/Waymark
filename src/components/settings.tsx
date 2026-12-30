"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Download, SlidersHorizontal, Upload } from "lucide-react";
import {
  attributionModels,
  channels,
  type Settings as Options,
  type Store,
} from "@/lib/model";
import { parseSnapshot } from "@/lib/storage";
import {
  SCENARIO_PRESETS,
  applyScenarioPreset,
  type ScenarioPreset,
} from "@/lib/scenarios";
import { tones, languages } from "@/lib/templates";
import { authClient } from "@/lib/auth-client";
import { useWorkspace } from "./context";
import { Panel, Action, Select } from "./ui/common";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/dialog";
import { useUnsavedGuard } from "./ui/use-unsaved-guard";
import { Clock } from "./clock";

function presetMatchesSettings(
  current: Options,
  preset: ScenarioPreset,
): boolean {
  return (Object.entries(preset.patch) as [keyof Options, unknown][]).every(
    ([key, value]) => {
      if (key === "cost" && value && typeof value === "object") {
        const target = value as Record<string, number>;
        return channels.every((ch) => current.cost[ch] === target[ch]);
      }
      return current[key] === value;
    },
  );
}

export function Settings() {
  const { db } = useWorkspace();
  return <SettingsForm key={`${db.workspace}:${db.revision}`} />;
}

function SettingsForm() {
  const router = useRouter();
  const { db, role, save, demo, groq, api, notify } = useWorkspace(),
    [s, setSettings] = useState(db.settings),
    [showResetDialog, setShowResetDialog] = useState(false),
    [pendingImport, setPendingImport] = useState<Store | null>(null),
    fileInputRef = useRef<HTMLInputElement>(null),
    [memberships, setMemberships] = useState<
      { workspace: string; name: string }[]
    >([]);

  const isDirty = JSON.stringify(s) !== JSON.stringify(db.settings);
  useUnsavedGuard(isDirty);

  function exportWorkspace() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(db, null, 2)], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `waymark-${db.settings.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function onImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const parsed = parseSnapshot(JSON.parse(await file.text()));
      setPendingImport(parsed);
    } catch {
      notify("Invalid Waymark workspace JSON file.");
    }
  }

  useEffect(() => {
    if (!demo)
      api("memberships")
        .then((x) => setMemberships(x as typeof memberships))
        .catch(() => notify("Cannot load memberships"));
  }, [demo, api, notify]);

  function field(k: keyof Options, label: string, options?: readonly string[]) {
    const v = s[k];
    return options ? (
      <Select
        label={label}
        value={String(v)}
        options={options}
        onChange={(x) => setSettings({ ...s, [k]: x })}
      />
    ) : (
      <label>
        {label}
        <input
          value={String(v)}
          type={typeof v === "number" ? "number" : "text"}
          onChange={(e) =>
            setSettings({
              ...s,
              [k]:
                typeof v === "number" ? Number(e.target.value) : e.target.value,
            })
          }
        />
      </label>
    );
  }

  return (
    <>
      <div className="row between">
        <div>
          <h1>Settings</h1>
          <p className="text-xs mt-1">
            Configure brand identity, delivery guardrails, and economic model
            assumptions
          </p>
        </div>
        <div className="row">
          {isDirty && <span className="badge badge-ochre">Unsaved changes</span>}
          <span className="badge mono">{role}</span>
        </div>
      </div>

      <Panel title="Workspace & providers">
        <div className="stack">
          <div className="row">
            <span className="badge badge-neutral">
              {demo ? "Demo · IndexedDB" : "Neon PostgreSQL · Neon Auth"}
            </span>
            <span className="badge badge-neutral">
              {groq ? "Groq configured" : "Mock AI"}
            </span>
            <span className="badge">Simulated messaging only</span>
          </div>
          {demo ? (
            <div>
              <Action secondary to="/login">
                Sign in
              </Action>
            </div>
          ) : (
            <div className="row">
              <select
                aria-label="Switch workspace"
                value={db.workspace}
                onChange={(e) => {
                  sessionStorage.setItem("workspace", e.target.value);
                  location.reload();
                }}
              >
                {memberships.map((x) => (
                  <option value={x.workspace} key={x.workspace}>
                    {x.name}
                  </option>
                ))}
              </select>
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    const result = await authClient.signOut();
                    if (result.error) throw result.error;
                  } catch {
                    notify("Sign out failed. Please retry.");
                    return;
                  }
                  sessionStorage.removeItem("workspace");
                  router.push("/login");
                }}
              >
                Sign out
              </Button>
            </div>
          )}
        </div>
      </Panel>

      <Panel title="Brand">
        <div className="cols">
          {field("name", "Workspace name")}
          {field("brand", "Brand identity")}
          {field("currency", "Display currency (no conversion)", [
            "INR",
            "USD",
            "EUR",
            "GBP",
          ])}
          {field("zone", "Timezone", [
            ...new Set([s.zone, "UTC", ...Intl.supportedValuesOf("timeZone")]),
          ])}
          {field("language", "Language", languages)}
          {field("tone", "Tone", tones)}
        </div>
      </Panel>

      <Panel title="Campaign policy">
        <div className="cols">
          {field("discount", "Maximum discount (%)")}
          {field("cap", "Seven-day frequency cap")}
          {field("quiet", "Quiet hours from (0–23)")}
          {field("wake", "Until (0–23)")}
          {field("control", "Default holdout (%)")}
          {field("window", "Click attribution window (days)")}
          {field("model", "Attribution model", attributionModels)}
          {field("fatigue", "Unopened message threshold")}
        </div>
        <label className="row mt-4 surface-warm p-3.5">
          <input
            type="checkbox"
            checked={s.deferQuiet}
            onChange={() =>
              setSettings({ ...s, deferQuiet: !s.deferQuiet })
            }
          />
          Defer campaign sends during quiet hours until wake time (instead of
          skipping)
        </label>
        <label className="row mt-3 surface-warm p-3.5">
          <input
            type="checkbox"
            checked={s.approval}
            onChange={() => setSettings({ ...s, approval: !s.approval })}
          />
          Require owner or administrator approval
        </label>
        <div className="row mt-4">
          <span className="text-xs font-semibold text-[var(--color-muted)]">
            Allowed with consent:
          </span>
          {channels.map((ch) => (
            <label className="row" key={ch}>
              <input
                type="checkbox"
                checked={s.allow.includes(ch)}
                onChange={(e) =>
                  setSettings({
                    ...s,
                    allow: e.target.checked
                      ? [...s.allow, ch]
                      : s.allow.filter((x) => x !== ch),
                  })
                }
              />
              {ch}
            </label>
          ))}
        </div>
      </Panel>

      <Panel
        title={
          <span className="row">
            <SlidersHorizontal className="text-[var(--color-primary)]" />
            What-If scenario presets
          </span>
        }
      >
        <p className="mb-4 text-xs">
          Load a curated set of engagement, margin, and fatigue assumptions to
          stress-test campaign ROI. Presets stage locally until you click Save
          settings.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {SCENARIO_PRESETS.map((preset) => {
            const active = presetMatchesSettings(s, preset);
            return (
              <button
                key={preset.id}
                type="button"
                className={
                  "surface-warm p-4 text-left transition cursor-pointer hover:border-[var(--color-primary)]" +
                  (active ? " !border-[var(--color-primary)]" : "")
                }
                onClick={() => {
                  setSettings((current) =>
                    applyScenarioPreset(current, preset.id),
                  );
                  notify(
                    `Loaded "${preset.name}" — click Save settings to apply`,
                  );
                }}
              >
                <div className="row between mb-1.5">
                  <b className="text-sm text-[var(--color-ink)]">
                    {preset.name}
                  </b>
                  {active && <span className="badge badge-olive">Active</span>}
                </div>
                <p className="text-xs leading-relaxed">{preset.summary}</p>
              </button>
            );
          })}
        </div>
      </Panel>

      <Panel title="Simulation assumptions">
        <p className="mb-4 text-xs">
          All costs and purchase values are in minor units. These are fictional
          assumptions, not provider prices.
        </p>
        <div className="cols">
          {channels.map((ch) => (
            <label key={ch}>
              {ch} per send
              <input
                type="number"
                value={s.cost[ch]}
                onChange={(e) =>
                  setSettings({
                    ...s,
                    cost: { ...s.cost, [ch]: +e.target.value },
                  })
                }
              />
            </label>
          ))}
          {field("ai", "Estimated AI cost per campaign")}
          {field("cogs", "Cost of goods (% of net)")}
          {field("average", "Average purchase value")}
          {field("delivery", "Delivery probability (%)")}
          {field("read", "Read if delivered (%)")}
          {field("click", "Click if read (%)")}
          {field("purchase", "Purchase if clicked (%)")}
          {field("unsubscribe", "Unsubscribe if read (%)")}
          {field("baseline", "Baseline purchase probability (%)")}
          {field("effect", "Treatment effect (percentage points)")}
        </div>
      </Panel>

      <Panel title="RFM scoring">
        <div className="stack">
          {field("rfm", "Analysis window (days)")}
          {s.thresholds.map((t, i) => (
            <div key={i} className="surface-warm p-3.5">
              <span className="text-xs font-semibold text-[var(--color-muted)]">
                {
                  [
                    "Recency (days)",
                    "Frequency (orders)",
                    "Monetary (major units)",
                  ][i]
                }
              </span>
              <div className="row mt-2">
                {t.map((v, j) => (
                  <input
                    type="number"
                    key={j}
                    className="w-24 mono"
                    aria-label={`Threshold ${i + 1}.${j + 1}`}
                    value={v}
                    onChange={(e) => {
                      const thresholds = structuredClone(s.thresholds);
                      thresholds[i][j] = +e.target.value;
                      setSettings({ ...s, thresholds });
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <div className="row">
        <Button
          disabled={!["OWNER", "ADMIN"].includes(role)}
          onClick={() => save("settings", s, "Settings saved")}
        >
          Save settings
        </Button>
        {isDirty && (
          <>
            <Button variant="ghost" onClick={() => setSettings(db.settings)}>
              Discard changes
            </Button>
            <span className="badge badge-ochre">Unsaved changes</span>
          </>
        )}
      </div>

      <Clock />

      {demo && (
        <>
          <Panel title="Demo snapshots">
            <div className="row between">
              <p className="text-xs">
                Export or restore a complete fictional workspace JSON snapshot
                to share scenarios across browsers.
              </p>
              <div className="row">
                <Button variant="outline" onClick={exportWorkspace}>
                  <Download />
                  Export JSON
                </Button>
                <Button
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload />
                  Import JSON
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={onImportFile}
                />
              </div>
            </div>
          </Panel>
          <Panel
            title="Danger zone"
            className="border-[var(--badge-danger-border)] bg-[var(--badge-danger-bg)]"
          >
            <div className="row between">
              <p className="text-xs">
                Restore the seeded Loom & Kiln fixtures and discard all local
                IndexedDB changes.
              </p>
              <Button variant="danger" onClick={() => setShowResetDialog(true)}>
                Reset demo workspace
              </Button>
            </div>
          </Panel>
          <ConfirmDialog
            open={showResetDialog}
            onOpenChange={setShowResetDialog}
            title="Reset demo workspace?"
            description="All local campaigns, segments, journeys, and customer changes in IndexedDB will be discarded and replaced with seeded fixtures."
            confirmLabel="Confirm reset"
            variant="danger"
            onConfirm={async () => {
              if (await save("reset", undefined, "Workspace reset"))
                router.push("/demo");
            }}
          />
          <ConfirmDialog
            open={pendingImport !== null}
            onOpenChange={(open) => {
              if (!open) setPendingImport(null);
            }}
            title="Import workspace snapshot?"
            description={
              pendingImport
                ? `Replace the local demo workspace with "${pendingImport.settings.name}" (${pendingImport.customers.length} customers, ${pendingImport.campaigns.length} campaigns).`
                : ""
            }
            confirmLabel="Import snapshot"
            onConfirm={async () => {
              if (pendingImport) {
                await save(
                  "importSnapshot",
                  pendingImport,
                  "Workspace imported",
                );
                setPendingImport(null);
              }
            }}
          />
        </>
      )}
    </>
  );
}
