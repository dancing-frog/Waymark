"use client";
import { Clock, Execution } from "./clock";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import {
  type Draft,
  type Campaign,
  channels,
  objectives,
  draft,
  uid,
  emptyRule,
  day,
} from "@/lib/model";
import { suggestions, tones, languages, checkOffer } from "@/lib/templates";
import { useWorkspace } from "./context";
import { Panel, Select, Table, Action } from "./ui/common";
import { Button } from "./ui/button";
import { Body, Message } from "./templates";
import { Rules, Preview, grouped } from "./segments";
import { Create } from "./shell";

function campaignStatusBadge(status: Campaign["status"]) {
  if (status === "Completed") return "badge badge-olive";
  if (status === "Running") return "badge";
  if (status === "Scheduled" || status === "Paused")
    return "badge badge-ochre";
  if (status === "Cancelled") return "badge badge-danger";
  return "badge badge-neutral";
}

export function Campaigns({ id }: { id?: string }) {
  const { db, when, save } = useWorkspace(),
    c = db.campaigns.find((x) => x.id === id),
    router = useRouter();

  const recipientCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const recipient of db.recipients)
      counts.set(
        recipient.campaign,
        (counts.get(recipient.campaign) ?? 0) + 1,
      );
    return counts;
  }, [db.recipients]);

  async function duplicate(campaign: Campaign) {
    const copyId = uid();
    if (
      await save("draft", {
        ...campaign,
        id: copyId,
        start: 0,
        name: campaign.name + " copy",
      })
    )
      router.push("/dashboard/campaigns/" + copyId);
  }

  if (id === "new" || c?.status === "Draft") return <Builder initial={c} />;
  if (id)
    return c ? (
      <>
        <div className="row between">
          <div>
            <h1>{c.name}</h1>
            <p className="text-xs mt-1">
              {c.channel} · {c.objective} · {when(c.start, true)}
            </p>
          </div>
          <Button variant="outline" onClick={() => duplicate(c)}>
            Duplicate
          </Button>
        </div>
        <Panel
          title={c.status}
          extra={<span className={campaignStatusBadge(c.status)}>{c.status}</span>}
        >
          <div className="cols">
            <Message d={c} channel={c.channel} body={c.a} />
            {c.experiment && <Message d={c} channel={c.channel} body={c.b} />}
          </div>
        </Panel>
        <Execution c={c} />
      </>
    ) : (
      <p>Campaign not found</p>
    );

  return (
    <>
      <div className="row between">
        <div>
          <h1>Campaigns</h1>
          <p className="text-xs mt-1">
            Draft, schedule, and inspect controlled outreach simulations
          </p>
        </div>
        <Create />
      </div>
      <Clock />
      <Panel>
        <Table
          items={db.campaigns}
          search={(x) => x.name + x.channel + x.objective + x.status}
          columns={{
            Campaign: (x) => (
              <Link className="link" href={"/dashboard/campaigns/" + x.id}>
                {x.name}
              </Link>
            ),
            Status: (x) => (
              <span className={campaignStatusBadge(x.status)}>{x.status}</span>
            ),
            Channel: (x) => x.channel,
            Objective: (x) => x.objective,
            Schedule: (x) => when(x.start, true),
            Recipients: (x) => recipientCounts.get(x.id) ?? 0,
            Action: (x) => (
              <button className="link text-xs" onClick={() => duplicate(x)}>
                Duplicate
              </button>
            ),
          }}
        />
      </Panel>
    </>
  );
}

const STEPS = [
  "Objective",
  "Audience",
  "Content",
  "Experiment",
  "Schedule",
  "Review",
];

export function Builder({ initial }: { initial?: Draft }) {
  const { db, save, when, groq, api, notify } = useWorkspace(),
    router = useRouter(),
    params = useSearchParams(),
    s = db.settings;

  const [d, set] = useState<Draft>(() => {
      if (initial) return initial;
      const seg = db.segments.find((x) => x.id === params.get("segment")),
        stage = params.get("stage");
      const initialDraft: Draft = {
        ...draft(s, uid()),
        hypothesis:
          params.get("hypothesis") ??
          "A personalized reminder increases purchases.",
        objective:
          seg?.name === "Abandoned cart customers" || (!seg && !stage)
            ? "Cart recovery"
            : "Customer retention",
        segment: seg?.id ?? "",
        rule:
          seg?.rule ??
          (stage
            ? { field: "Customer lifetime stage", op: "Equals", value: stage }
            : { field: "Cart value", op: "Greater than", value: "0" }),
      };
      return initialDraft.objective === "Cart recovery"
        ? initialDraft
        : {
            ...initialDraft,
            ...suggestions(initialDraft, s.tone, s.language),
            cta: "Explore collection",
          };
    }),
    [step, setStep] = useState(0),
    [tone, setTone] = useState(s.tone),
    [lang, setLang] = useState(s.language);

  const patch = (v: Partial<Draft>) => {
    if (
      v.objective &&
      v.objective !== d.objective &&
      !initial &&
      !d.segment &&
      !params.has("stage")
    ) {
      const changed = { ...d, ...v };
      const isCart = v.objective === "Cart recovery";
      set({
        ...changed,
        rule: isCart
          ? { field: "Cart value", op: "Greater than", value: "0" }
          : emptyRule(),
        cta: isCart ? "Return to cart" : "Explore collection",
        ...suggestions(changed, tone, lang),
      });
    } else set({ ...d, ...v });
  };

  const field = (
    key: keyof Draft,
    label: string,
    options?: readonly string[],
  ) => {
    const val = d[key],
      isNumber = typeof val === "number";
    return options ? (
      <Select
        label={label}
        options={options}
        value={String(val)}
        onChange={(v) => patch({ [key]: v })}
      />
    ) : (
      <label>
        {label}
        <input
          type={isNumber ? "number" : "text"}
          value={String(val)}
          onChange={(e) =>
            patch({ [key]: isNumber ? Number(e.target.value) : e.target.value })
          }
        />
      </label>
    );
  };

  async function saveDraftAndExit() {
    if (!confirm("Save this campaign as a draft? No messages will be sent."))
      return;
    if (await save("draft", d, "Draft saved"))
      router.push("/dashboard/campaigns");
  }

  return (
    <>
      <div className="row between">
        <div>
          <h1>
            {db.campaigns.some((c) => c.id === d.id)
              ? "Edit draft"
              : "Create campaign"}
          </h1>
          <p className="text-xs mt-1">
            Step {step + 1} of {STEPS.length} · {STEPS[step]}
          </p>
        </div>
        <div className="row">
          {initial && db.campaigns.some((c) => c.id === d.id) && (
            <Button
              variant="danger"
              onClick={async () => {
                if (
                  confirm("Cancel this draft?") &&
                  (await save("transition", {
                    campaign: d.id,
                    status: "Cancelled",
                  }))
                )
                  router.push("/dashboard/campaigns");
              }}
            >
              Cancel draft
            </Button>
          )}
          <Button variant="outline" onClick={saveDraftAndExit}>
            Save draft
          </Button>
        </div>
      </div>

      <div className="stepper">
        {STEPS.map((name, i) => (
          <Button
            variant={i === step ? "default" : "ghost"}
            key={name}
            onClick={() => setStep(i)}
          >
            {i + 1}. {name}
          </Button>
        ))}
      </div>

      <Panel title={STEPS[step]}>
        <div className="stack">
          {step === 0 && (
            <>
              {field("name", "Campaign name")}
              {field("description", "Description")}
              <div className="cols">
                {field("objective", "Business objective", objectives)}
                {field("channel", "Marketing channel", channels)}
              </div>
              <div>
                <Action secondary to="/dashboard/copilot">
                  Start with AI Copilot
                </Action>
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <label>
                Existing segment
                <select
                  value={d.segment}
                  onChange={(e) =>
                    patch({
                      segment: e.target.value,
                      rule:
                        db.segments.find((t) => t.id === e.target.value)
                          ?.rule ?? emptyRule(),
                    })
                  }
                >
                  <option value="">Custom rules</option>
                  {db.segments.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <Rules
                rule={grouped(d.rule)}
                set={(rule) => patch({ rule, segment: "" })}
              />
              <div className="row">
                <Button
                  variant="outline"
                  onClick={async () => {
                    const name = prompt("New segment name"),
                      segId = uid();
                    if (
                      name &&
                      (await save("segment", { name, id: segId, rule: d.rule }))
                    )
                      patch({ segment: segId });
                  }}
                >
                  Save as new segment
                </Button>
              </div>
              <details className="surface-warm p-3.5">
                <summary>Exclude segments ({d.exclude.length})</summary>
                <div className="stack mt-3 !gap-2">
                  {db.segments.map((x) => (
                    <label key={x.id} className="row">
                      <input
                        type="checkbox"
                        checked={d.exclude.includes(x.id)}
                        onChange={(e) =>
                          patch({
                            exclude: e.target.checked
                              ? [...d.exclude, x.id]
                              : d.exclude.filter((exId) => exId !== x.id),
                          })
                        }
                      />
                      {x.name}
                    </label>
                  ))}
                </div>
              </details>
            </>
          )}
          {step === 2 && (
            <>
              <label>
                Message template
                <select
                  value=""
                  onChange={(e) =>
                    patch({
                      a:
                        db.templates.find((x) => x.id === e.target.value)
                          ?.body ?? d.a,
                    })
                  }
                >
                  <option value="">Custom message</option>
                  {db.templates
                    .filter((x) => x.channel === d.channel)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                </select>
              </label>
              <div className="row items-end surface-warm p-4">
                <Select
                  label="Tone"
                  value={tone}
                  options={tones}
                  onChange={setTone}
                />
                <Select
                  label="Language"
                  value={lang}
                  options={languages}
                  onChange={setLang}
                />
                <Button
                  onClick={async () => {
                    try {
                      patch(
                        groq
                          ? ((await api("ai/content", {
                              brief: JSON.stringify({
                                objective: d.objective,
                                channel: d.channel,
                                discount: d.discount,
                                tone,
                                lang,
                              }),
                            })) as Pick<Draft, "a" | "b">)
                          : suggestions(d, tone, lang),
                      );
                    } catch {
                      notify("Content generation failed");
                    }
                  }}
                >
                  Generate variants
                </Button>
              </div>
              <Body
                value={d.a}
                title="Variant A"
                onChange={(a) => patch({ a })}
              />
              <div className="cols">
                {field("cta", "Call to action")}
                {field("discount", `Discount % · maximum ${s.discount}%`)}
              </div>
              <Message d={d} body={d.a} channel={d.channel} />
            </>
          )}
          {step === 3 && (
            <>
              <label className="row surface-warm p-3.5">
                <input
                  type="checkbox"
                  checked={d.experiment}
                  onChange={(e) => patch({ experiment: e.target.checked })}
                />
                A/B test with a no-message control
              </label>
              {d.experiment && (
                <>
                  {field("hypothesis", "Hypothesis")}
                  <Body
                    title="Variant B"
                    value={d.b}
                    onChange={(b) => patch({ b })}
                  />
                  <div className="row items-end surface-warm p-4">
                    {field("control", "Control %")}
                    {field("split", "Variant A %")}
                    <span className="badge mono mb-2">
                      Variant B: {100 - d.control - d.split}%
                    </span>
                  </div>
                  <div className="cols">
                    {field("metric", "Primary metric", [
                      "Conversion rate",
                      "Revenue per customer",
                      "Contribution per customer",
                    ])}
                    {field("secondary", "Secondary metric")}
                    {field("guardrail", "Guardrail metrics")}
                    {field("window", "Observation window (days)")}
                  </div>
                </>
              )}
            </>
          )}
          {step === 4 && (
            <>
              <p className="surface-warm p-3.5 mono text-xs">
                Virtual clock · {when(db.now, true)} ({s.zone}). Clear the date
                to run immediately.
              </p>
              <div className="cols">
                {field(
                  "zone",
                  "Timezone",
                  Array.from(
                    new Set([
                      s.zone,
                      "UTC",
                      ...Intl.supportedValuesOf("timeZone"),
                    ]),
                  ),
                )}
                <label>
                  Schedule simulation
                  <input
                    type="datetime-local"
                    value={
                      d.start
                        ? formatInTimeZone(
                            d.start,
                            d.zone,
                            "yyyy-MM-dd'T'HH:mm",
                          )
                        : ""
                    }
                    onChange={(e) =>
                      patch({
                        start: e.target.value
                          ? fromZonedTime(e.target.value, d.zone).getTime()
                          : 0,
                      })
                    }
                  />
                </label>
              </div>
              <div className="cols">
                {field("quiet", "Quiet from (hour)")}
                {field("wake", "Until (hour)")}
              </div>
              <p className="text-xs">Workspace quiet hours always apply.</p>
            </>
          )}
          {step === 5 && (
            <>
              <div className="surface-warm p-4 stack !gap-2">
                <h2>
                  {d.name || "Untitled"} · {d.channel}
                </h2>
                <p className="text-sm">
                  {d.objective} · {d.discount}% discount ·{" "}
                  {d.experiment
                    ? `Control ${d.control}% / A ${d.split}% / B ${100 - d.control - d.split}%`
                    : "No experiment"}
                </p>
                {d.discount > 0 && (
                  <p className="text-xs">
                    Offer: {d.discount}% off a simulated purchase following a
                    click
                    {d.experiment
                      ? " in variant B only. A has no discount."
                      : "."}
                  </p>
                )}
                <p className="mono text-xs">
                  Start {when(d.start || db.now, true)} · Outcome window ends{" "}
                  {when((d.start || db.now) + d.window * day, true)} · {s.zone}
                </p>
              </div>
              <div className="cols">
                <Message d={d} body={d.a} channel={d.channel} />
                {d.experiment && (
                  <Message d={d} body={d.b} channel={d.channel} />
                )}
              </div>
              <p className="text-xs">
                Approval required. Eligibility is checked again at dispatch. All
                outcomes are simulated.
              </p>
            </>
          )}
        </div>
      </Panel>

      {[1, 5].includes(step) && (
        <Preview channel={d.channel} rule={d.rule} d={d} />
      )}

      <div className="row between">
        <Button
          variant="outline"
          disabled={!step}
          onClick={() => setStep(step - 1)}
        >
          Back
        </Button>
        {step < 5 ? (
          <Button onClick={() => setStep(step + 1)}>Next</Button>
        ) : (
          <div className="row">
            <Button variant="outline" onClick={saveDraftAndExit}>
              Confirm draft
            </Button>
            <Button
              onClick={async () => {
                try {
                  checkOffer(d);
                } catch (e) {
                  notify((e as Error).message);
                  return;
                }
                if (
                  confirm(
                    "Approve and run this simulated campaign? No real messages will be sent.",
                  ) &&
                  (await save("launch", d, "Simulation approved"))
                )
                  router.push("/dashboard/campaigns/" + d.id);
              }}
            >
              {d.start > db.now ? "Approve and schedule" : "Run simulation"}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
