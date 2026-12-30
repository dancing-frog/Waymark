import { describe, it, expect } from "vitest";
import { z } from "zod";
import { seed } from "../src/lib/seed";
import { profiles, preference } from "../src/lib/customers";
import { matches, exclusion, quiet, audience, deleteSegment, saveSegment } from "../src/lib/segments";
import { type Rule, day, hour, uid, draft, net, money } from "../src/lib/model";
import { assign, launch, processDue, transition } from "../src/lib/execution";
import { experiment, planPower, ratio, sequentialCheck, srmCheck, wilson } from "../src/lib/experiments";
import { attribute, attributeShares, report } from "../src/lib/analytics";
import { membership, permitted } from "../src/lib/permissions";
import { propose } from "../src/lib/copilot";
import { render, validBody, deleteDraft, deleteTemplate, saveDraft } from "../src/lib/templates";
import {
  check,
  enroll,
  saveJourney,
  deleteJourney,
  journeyTelemetry,
  diffJourneyVersions,
  triggered,
} from "../src/lib/journeys";
import { apply } from "../src/lib/actions";
import { health } from "../src/lib/insights";
import {
  escapeLikePattern,
  mapApiError,
  readResource,
  resolveMutation,
  verifyBearerSecret,
} from "../src/lib/api";
import { generate } from "../src/lib/ai";
import { parseSnapshot } from "../src/lib/storage";
import { autoLayoutSteps } from "../src/components/journeys/layout";
import {
  SCENARIO_PRESETS,
  applyScenarioPreset,
  type ScenarioId,
} from "../src/lib/scenarios";
import {
  DEFAULT_DATE_RANGE,
  buildAnalyticsQuery,
  parseAnalyticsParams,
} from "../src/lib/analytics-query";
const db = seed(),
  people = profiles(db),
  p = people.find((c) => c.open && !exclusion(db, c, "WhatsApp"))!,
  d = { ...draft(db.settings, uid()), name: "Test campaign" };
describe("audience policy", () => {
  it("uses AND and nested OR with a shared rule evaluator", () => {
    const r: Rule = {
      join: "AND",
      rules: [
        { field: "Marketing consent", op: "Contains", value: "WhatsApp" },
        {
          join: "OR",
          rules: [
            { field: "Cart value", op: "Greater than", value: "0" },
            { field: "Location", op: "Equals", value: "Unknown" },
          ],
        },
      ],
    };
    expect(matches(p, r, db)).toBe(true);
    expect(matches({ ...p, consent: [] }, r, db)).toBe(false);
    const a = audience(db, people, r, "WhatsApp", d);
    expect(
      a.eligible.length + Object.values(a.reasons).reduce((a, b) => a + b, 0),
    ).toBe(a.matching.length);
  });
  it.each([
    [{ consent: [] }, "Missing consent"],
    [{ suppressed: true }, "Suppression list"],
    [{ open: false }, "Purchased since abandonment"],
    [{ sent: Array(3).fill({ at: db.now }) }, "Frequency cap"],
  ] as const)("excludes %o once", (change, reason) =>
    expect(exclusion(db, { ...p, ...change } as typeof p, "WhatsApp", d)).toBe(
      reason,
    ),
  );
  it.each([
    [20, false],
    [21, true],
    [0, true],
    [8, true],
    [9, false],
  ] as const)("respects local boundary %d", (h, expected) =>
    expect(quiet(Date.UTC(2026, 1, 1, h - 5, 0), "Asia/Kolkata", 21, 9)).toBe(
      expected,
    ),
  );
  it("parses an objective and validates placeholders", () => {
    const proposal = propose(
      "Previous customers who abandoned carts worth more than 3000 rupees in the last seven days. 10% discount",
      db.settings,
    );
    const a = audience(db, people, proposal.rule, "WhatsApp", proposal);
    expect(a.eligible.length).toBeGreaterThan(0);
    expect(
      a.eligible.every(
        (c) =>
          c.count && c.cart!.gross > 300000 && db.now - c.cart!.at <= 7 * day,
      ),
    ).toBe(true);
    expect(render("{{first_name}}", p, db)).toBe(p.name.split(" ")[0]);
    expect(validBody("{{a.b()}}")).toBe(false);
  });
});
describe("execution", () => {
  it("keeps assignments stable and supports natural holdout sales", () => {
    const state = structuredClone(db);
    state.settings.baseline = 100;
    state.settings.delivery = 0;
    launch(state, d);
    processDue(state, 2000);
    const rows = state.recipients.filter((x) => x.campaign === d.id),
      control = rows.filter((r) => r.arm === "Control");
    expect(control.length).toBeGreaterThan(0);
    expect(rows.every((r) => assign(d, r.customer) === r.arm)).toBe(true);
    expect(new Set(rows.map((r) => r.customer)).size).toBe(rows.length);
    expect(
      control.every((r) =>
        state.orders.some((o) => o.customer === r.customer && o.at === db.now),
      ),
    ).toBe(true);
    const events = state.events.filter((e) => e.campaign === d.id);
    expect(
      events.some(
        (e) =>
          e.kind === "Clicked" ||
          control.some((r) => r.customer === e.customer),
      ),
    ).toBe(false);
    expect(processDue(state)).toBe(0);
    expect(() => launch(state, d)).toThrow();
  });
  it("rechecks consent after scheduling, pause, expired claim and resume", () => {
    const s = structuredClone(db);
    launch(s, { ...d, start: s.now + hour });
    expect(processDue(s)).toBe(0);
    transition(s, { campaign: d.id, status: "Paused" });
    s.now += hour;
    expect(processDue(s)).toBe(0);
    transition(s, { campaign: d.id, status: "Running" });
    const job = s.jobs[0];
    job.status = "Claimed";
    job.claim = s.now - hour;
    preference(s, { id: job.customer, channel: "WhatsApp", allowed: false });
    expect(processDue(s, 1)).toBe(1);
    expect(
      s.recipients.find(
        (r) => r.campaign === d.id && r.customer === job.customer,
      )?.reason,
    ).toBe("Opted out");
    expect(
      s.events.some((e) => e.campaign === d.id && e.customer === job.customer),
    ).toBe(false);
  });
  it("rejects loops and prevents a journey reminder after revocation", () => {
    const s = structuredClone(db),
      w = s.workflows[0],
      steps = structuredClone(w.versions[0]);
    steps[1].next = "1";
    expect(() => check(steps, s)).toThrow("Cycles");
    w.active = true;
    enroll(s, { workflow: w.id, customer: p.id });
    processDue(s);
    preference(s, { id: p.id, channel: "WhatsApp", allowed: false });
    s.now += 2 * hour;
    processDue(s);
    expect(s.enrollments[0].done).toBe(true);
    expect(s.enrollments[0].log.join()).toContain("Customer eligible? · No");
    expect(s.events).toHaveLength(db.events.length);
  });
});
describe("measurement", () => {
  it.each([
    ["First click", 0],
    ["Last click", 1],
  ] as const)("credits an order once for %s", (model, index) => {
    const s = structuredClone(db);
    s.settings.model = model;
    const o = {
      ...s.orders[0],
      gross: 10000,
      discount: 1000,
      refund: 500,
      at: s.now,
      cancelled: false,
    };
    s.orders = [
      o,
      { ...o, id: uid(), cancelled: true },
      { ...o, id: uid(), at: s.now - 14 * day },
    ];
    s.events = [2, 1].map((n) => ({
      id: uid(),
      customer: o.customer,
      at: o.at - n * day,
      campaign: uid(),
      kind: "Clicked",
    }));
    const credits = attribute(s);
    expect(credits.size).toBe(1);
    expect(credits.get(o.id)?.id).toBe(s.events[index].id);
    expect(net(o)).toBe(8500);
  });
  it("uses original assignment and subtracts messaging, AI and discounts once", () => {
    const s = structuredClone(db),
      c = { ...s.campaigns[1], start: s.now, aiCost: 100 };
    s.recipients = ["A", "A", "Control", "Control"].map((arm, i) => ({
      ...s.recipients[i],
      campaign: c.id,
      customer: String(i),
      arm: arm === "A" ? "A" : "Control",
      cost: i < 2 ? 50 : 0,
      at: s.now,
    }));
    s.orders = [
      {
        ...s.orders[0],
        at: s.now,
        customer: "0",
        cancelled: false,
        gross: 10000,
        refund: 1000,
        discount: 1000,
      },
    ];
    const r = experiment(s, c);
    expect(r.delta).toMatchObject({
      lift: 0.5,
      orders: 1,
      relative: null,
      revenue: 8000,
      profit: 3800,
      roi: 19,
    });
    expect(ratio(1, 0)).toBeNull();
    expect(wilson(0, 0)).toBeNull();
  });
});
it("denies unrelated workspaces and unauthorized roles", () => {
  expect(() => membership([{ workspace: "a" }], "b")).toThrow();
  expect(permitted("VIEWER", "draft", false)).toBe(false);
  expect(permitted("MARKETER", "launch", true)).toBe(false);
  expect(permitted("ADMIN", "launch", true)).toBe(true);
});
it("rejects inconsistent offers before any campaign jobs are created", () => {
  const state = structuredClone(db);
  expect(() =>
    launch(state, { ...d, discount: 10, b: "Enjoy 40% off" }),
  ).toThrow("advertises");
  expect(state.jobs).toHaveLength(0);
});
it("keeps simulated opt-outs after registration", () => {
  for (const c of people)
    if (c.history.some((h) => h.at < c.joined))
      throw Error("Invalid consent timeline");
});
it("credits delayed sales without inflating a later send cohort", () => {
  const s = structuredClone(db),
    r = s.recipients.find((r) => r.arm !== "Control")!,
    base = { customer: r.customer, campaign: r.campaign };
  s.events = [
    { ...base, id: uid(), at: s.now - 2 * day, kind: "Sent" },
    { ...base, id: uid(), at: s.now - 2 * day + hour, kind: "Clicked" },
  ];
  s.orders = [
    {
      ...s.orders[0],
      customer: r.customer,
      at: s.now,
      gross: 10000,
      discount: 1000,
      refund: 500,
      cancelled: false,
    },
  ];
  const period = report(s, profiles(s), {
    from: s.now - day,
    to: s.now + 1,
    campaign: r.campaign,
  });
  expect(period.attributed).toBe(8500);
  expect(period.conversion).toBeNull();
  expect(period.comparison[0].attributedContribution).toBe(4250);
});
it("exits after a simulated cart recovery before the follow-up", () => {
  const state = structuredClone(db),
    flow = state.workflows[0];
  flow.active = true;
  Object.assign(state.settings, {
    delivery: 100,
    read: 100,
    click: 100,
    purchase: 100,
    unsubscribe: 0,
  });
  enroll(state, { workflow: flow.id, customer: p.id });
  processDue(state);
  state.now += 2 * hour;
  processDue(state);
  state.now += day;
  processDue(state);
  expect(state.enrollments[0].log).toContain("Customer purchased? · Yes");
  expect(
    state.events.filter(
      (x) => x.customer === p.id && x.kind === "Sent" && x.at >= db.now,
    ),
  ).toHaveLength(1);
});

describe("phase 1 fixes and boundary cases", () => {
  it("handles Not equals and Not in on empty multi-value fields", () => {
    const emptyTags = { ...p, tags: [] };
    expect(
      matches(
        emptyTags,
        { field: "Customer tags", op: "Not equals", value: "VIP" },
        db,
      ),
    ).toBe(true);
    expect(
      matches(
        emptyTags,
        { field: "Customer tags", op: "Not in", value: "VIP, Wholesale" },
        db,
      ),
    ).toBe(true);
    expect(
      matches(
        emptyTags,
        { field: "Customer tags", op: "Equals", value: "VIP" },
        db,
      ),
    ).toBe(false);
    expect(
      matches(
        emptyTags,
        { field: "Customer tags", op: "Contains", value: "VIP" },
        db,
      ),
    ).toBe(false);
  });

  it("reuses one campaign per journey node across multiple enrolled customers", () => {
    const state = structuredClone(db);
    const flow = state.workflows[0];
    flow.active = true;
    Object.assign(state.settings, {
      delivery: 100,
      read: 0,
      click: 0,
      purchase: 0,
      baseline: 0,
      effect: 0,
      unsubscribe: 0,
    });
    const eligibleShoppers = profiles(state)
      .filter((c) => c.open && !exclusion(state, c, "WhatsApp"))
      .slice(0, 3);
    expect(eligibleShoppers).toHaveLength(3);
    const beforeCount = state.campaigns.length;
    for (const shopper of eligibleShoppers)
      enroll(state, { workflow: flow.id, customer: shopper.id });
    processDue(state);
    state.now += 2 * hour;
    processDue(state);
    expect(state.campaigns.length).toBe(beforeCount + 1);
    const nodeCampaign = state.campaigns[0];
    expect(
      state.recipients.filter((r) => r.campaign === nodeCampaign.id),
    ).toHaveLength(3);
  });

  it("respects per-node channel conditions and Send SMS in journeys", () => {
    const state = structuredClone(db);
    const shopper = profiles(state).find(
      (c) =>
        c.count > 0 &&
        c.consent.includes("Email") &&
        c.consent.includes("SMS"),
    )!;
    preference(state, { id: shopper.id, channel: "WhatsApp", allowed: false });
    const flowId = uid();
    saveJourney(state, {
      id: flowId,
      name: "SMS follow-up",
      active: true,
      steps: [
        {
          id: "t1",
          type: "Order completed",
          value: "",
          x: 0,
          y: 0,
          next: "c1",
          no: "",
        },
        {
          id: "c1",
          type: "Customer eligible?",
          value: "Email",
          x: 0,
          y: 100,
          next: "a1",
          no: "e1",
        },
        {
          id: "a1",
          type: "Send SMS",
          value: "Thanks {{first_name}}!",
          x: 0,
          y: 200,
          next: "e1",
          no: "",
        },
        {
          id: "e1",
          type: "Exit",
          value: "",
          x: 0,
          y: 300,
          next: "",
          no: "",
        },
      ],
    });
    enroll(state, { workflow: flowId, customer: shopper.id });
    processDue(state);
    expect(state.enrollments[0].log).toContain("Customer eligible? · Yes");
    expect(state.enrollments[0].log).toContain("Send SMS");
    expect(state.campaigns[0].channel).toBe("SMS");
  });

  it("does not mint duplicate workflow versions when toggling active state", () => {
    const state = structuredClone(db);
    const flow = state.workflows[0];
    const initialVersions = flow.versions.length;
    saveJourney(state, {
      id: flow.id,
      name: flow.name,
      active: true,
      steps: flow.versions.at(-1),
    });
    saveJourney(state, {
      id: flow.id,
      name: flow.name,
      active: false,
      steps: flow.versions.at(-1),
    });
    expect(
      state.workflows.find((w) => w.id === flow.id)?.versions.length,
    ).toBe(initialVersions);
    const modifiedSteps = structuredClone(flow.versions.at(-1)!);
    modifiedSteps[1].value = "4";
    saveJourney(state, {
      id: flow.id,
      name: flow.name,
      active: true,
      steps: modifiedSteps,
    });
    expect(
      state.workflows.find((w) => w.id === flow.id)?.versions.length,
    ).toBe(initialVersions + 1);
  });

  it("returns null break-even conversion when net margin or purchasers are non-positive", () => {
    const state = structuredClone(db),
      c = { ...state.campaigns[1], start: state.now, aiCost: 0 };
    state.settings.cogs = 100;
    state.recipients = ["A", "Control"].map((arm, i) => ({
      ...state.recipients[i],
      campaign: c.id,
      customer: String(i),
      arm: arm === "A" ? "A" : "Control",
      cost: i === 0 ? 80 : 0,
      at: state.now,
    }));
    state.orders = [
      {
        ...state.orders[0],
        at: state.now,
        customer: "0",
        cancelled: false,
        gross: 10000,
        refund: 0,
        discount: 0,
      },
    ];
    expect(experiment(state, c).delta?.breakEven).toBeNull();
    state.settings.cogs = 50;
    state.orders = [];
    expect(experiment(state, c).delta?.breakEven).toBeNull();
  });

  it("formats non-INR currencies with standard grouping, derives store discount prefix, and parses USD/Groq discounts", () => {
    expect(money(12345600, "USD")).toBe("$123,456");
    expect(money(12345600, "INR")).toBe("₹1,23,456");
    expect(
      render(
        "{{discount_code}}",
        p,
        { ...db, settings: { ...db.settings, name: "North Star" } },
        { ...d, discount: 15 },
      ),
    ).toBe("STAR15");
    expect(render("{{discount_code}}", p, db, { ...d, discount: 10 })).toBe(
      "KILN10",
    );
    const usdProposal = propose(
      "Email cart recovery above $250 in 7 days",
      db.settings,
    );
    expect(usdProposal.rule).toMatchObject({
      join: "AND",
      rules: expect.arrayContaining([
        { field: "Cart value", op: "Greater than", value: "250" },
      ]),
    });
    const groqProposal = propose("Offer a small cart discount", db.settings, {
      name: "Cart boost",
      objective: "Cart recovery",
      channel: "WhatsApp",
      conditions: [{ field: "Cart value", op: "Greater than", value: "100" }],
      a: "Hi {{first_name}}",
      b: "Hi {{first_name}}, take 12% off",
      cta: "Shop",
      discount: 12,
      hypothesis: "Discount lifts conversion",
      metric: "Conversion rate",
      guardrail: "Opt-out rate",
    });
    expect(groqProposal.discount).toBe(12);
  });

  it("flags customer engagement health states in priority order", () => {
    expect(health(db, { ...p, suppressed: true })[0]).toBe(
      "Opt-out or suppression",
    );
    expect(health(db, { ...p, week: db.settings.cap })[0]).toBe(
      "Frequency cap",
    );
    expect(
      health(db, { ...p, week: 0, month: 0, events: [], sent: [] })[0],
    ).toBe("Within limits");
  });
});

describe("phase 2 product capabilities", () => {
  it("plans experiment power, arm counts, MDE, and split warnings", () => {
    const balanced = planPower(2000, 10, 45, 3);
    expect(balanced.validSplit).toBe(true);
    expect(balanced.control).toBe(200);
    expect(balanced.a).toBe(900);
    expect(balanced.b).toBe(900);
    expect(balanced.mdeTreatmentVsControl).toBeGreaterThan(0);
    expect(balanced.mdeAvsB).toBeGreaterThan(0);
    expect(balanced.warnings).toHaveLength(0);

    const smallControl = planPower(500, 10, 45, 3);
    expect(smallControl.warnings.some((w) => w.includes("Control arm"))).toBe(
      true,
    );

    const invalid = planPower(500, 60, 45, 3);
    expect(invalid.validSplit).toBe(false);
    expect(invalid.mdeTreatmentVsControl).toBeNull();
  });

  it("detects Sample Ratio Mismatch and computes A vs. B and Welch RPC intervals", () => {
    const ok = srmCheck([100, 450, 450], [10, 45, 45]);
    expect(ok?.mismatch).toBe(false);
    expect(ok?.pValue).toBeCloseTo(1, 5);

    const skewed = srmCheck([20, 490, 490], [10, 45, 45]);
    expect(skewed?.mismatch).toBe(true);
    expect(skewed!.pValue).toBeLessThan(0.01);
    expect(srmCheck([2, 5, 5], [10, 45, 45])).toBeNull();

    const state = structuredClone(db);
    const c = { ...state.campaigns[1], start: state.now, aiCost: 0 };
    state.recipients = [
      ...Array.from({ length: 10 }, (_, i) => ({
        ...state.recipients[0],
        id: uid(),
        campaign: c.id,
        customer: `c-${i}`,
        arm: "Control" as const,
        cost: 0,
        at: state.now,
      })),
      ...Array.from({ length: 20 }, (_, i) => ({
        ...state.recipients[0],
        id: uid(),
        campaign: c.id,
        customer: `a-${i}`,
        arm: "A" as const,
        cost: 50,
        at: state.now,
      })),
      ...Array.from({ length: 20 }, (_, i) => ({
        ...state.recipients[0],
        id: uid(),
        campaign: c.id,
        customer: `b-${i}`,
        arm: "B" as const,
        cost: 50,
        at: state.now,
      })),
    ];
    state.orders = [
      {
        ...state.orders[0],
        id: uid(),
        at: state.now,
        customer: "b-0",
        cancelled: false,
        gross: 10000,
        discount: 0,
        refund: 0,
      },
      {
        ...state.orders[0],
        id: uid(),
        at: state.now,
        customer: "b-1",
        cancelled: false,
        gross: 12000,
        discount: 0,
        refund: 0,
      },
    ];
    const result = experiment(state, c);
    expect(result.ab).not.toBeNull();
    expect(result.ab!.lift).toBeCloseTo(0.1, 5);
    expect(result.ab!.rpcDelta).toBeCloseTo(1100, 5);
    expect(result.ab!.rpcLower).not.toBeNull();
    expect(result.ab!.rpcUpper).not.toBeNull();
    expect(result.arms[2].rpcCi).not.toBeNull();
  });

  it("defers quiet-hour campaign jobs until wake time when deferQuiet is enabled", () => {
    const state = structuredClone(db);
    state.settings.deferQuiet = true;
    // Schedule at 22:00 Asia/Kolkata (16:30 UTC), which is inside quiet hours (21:00–09:00 IST).
    const quietStart = Date.UTC(2026, 6, 1, 16, 30);
    const quietDraft = {
      ...d,
      id: uid(),
      experiment: false,
      start: quietStart,
      quiet: 21,
      wake: 9,
      rule: { field: "Location" as const, op: "Equals" as const, value: p.city },
    };
    // Schedule while db.now is during daytime, then advance to quietStart.
    launch(state, { ...quietDraft, start: state.now + hour });
    const job = state.jobs.find((j) => j.campaign === quietDraft.id)!;
    state.jobs = [job];
    job.due = quietStart;
    state.campaigns.find((c) => c.id === quietDraft.id)!.start = quietStart;
    state.recipients.find(
      (r) => r.campaign === quietDraft.id && r.customer === job.customer,
    )!.at = quietStart;
    state.now = quietStart;
    processDue(state, 1);
    expect(job.status).toBe("Pending");
    expect(job.due).toBeGreaterThan(quietStart);
    expect(job.attempts).toBe(0);

    state.now = job.due;
    processDue(state, 1);
    expect(job.status).toBe("Done");
    expect(
      state.events.some(
        (e) =>
          e.campaign === quietDraft.id &&
          e.customer === job.customer &&
          e.kind === "Sent",
      ),
    ).toBe(true);
  });

  it("updates and deduplicates customer tags via preference()", () => {
    const state = structuredClone(db);
    preference(state, {
      id: p.id,
      tags: ["VIP", "Back-in-stock", "VIP"],
    });
    expect(state.customers.find((c) => c.id === p.id)?.tags).toEqual([
      "VIP",
      "Back-in-stock",
    ]);
  });

  it("enforces safe deletion rules for segments, templates, drafts, and workflows", () => {
    const state = structuredClone(db);
    const segId = uid();
    saveSegment(state, {
      id: segId,
      name: "Temp segment",
      rule: { field: "Total orders", op: "Greater than", value: "0" },
    });
    const draftId = uid();
    saveDraft(state, {
      ...d,
      id: draftId,
      name: "Temp draft",
      segment: segId,
    });
    expect(() => deleteSegment(state, segId)).toThrow("referenced");
    deleteDraft(state, draftId);
    expect(state.campaigns.some((c) => c.id === draftId)).toBe(false);
    deleteSegment(state, segId);
    expect(state.segments.some((s) => s.id === segId)).toBe(false);

    const templateId = state.templates[0].id;
    deleteTemplate(state, templateId);
    expect(state.templates.some((t) => t.id === templateId)).toBe(false);

    const flow = state.workflows[0];
    flow.active = true;
    expect(() => deleteJourney(state, flow.id)).toThrow("Deactivate");
    flow.active = false;
    deleteJourney(state, flow.id);
    expect(state.workflows.some((w) => w.id === flow.id)).toBe(false);
  });
});

describe("phase 3 api, security, layout, and snapshot helpers", () => {
  it("verifies bearer secrets in constant time and escapes ILIKE wildcards", () => {
    expect(verifyBearerSecret("Bearer s3cr3t", "s3cr3t")).toBe(true);
    expect(verifyBearerSecret("Bearer wrong", "s3cr3t")).toBe(false);
    expect(verifyBearerSecret("s3cr3t", "s3cr3t")).toBe(false);
    expect(verifyBearerSecret(null, "s3cr3t")).toBe(false);
    expect(verifyBearerSecret("Bearer s3cr3t", undefined)).toBe(false);
    expect(escapeLikePattern("50%_off\\test")).toBe("50\\%\\_off\\\\test");
  });

  it("maps API errors to accurate HTTP status codes", () => {
    const zodErr = z.string().min(5).safeParse("x");
    expect(zodErr.success).toBe(false);
    if (!zodErr.success) {
      expect(mapApiError(zodErr.error)).toEqual({
        status: 400,
        message: "Invalid request data",
        log: false,
      });
    }
    expect(mapApiError(Error("Permission denied")).status).toBe(403);
    expect(
      mapApiError(Error("Record not found in this workspace")).status,
    ).toBe(404);
    expect(
      mapApiError(Error("Workspace changed. Reload and retry.")).status,
    ).toBe(409);
    expect(
      mapApiError(Error("Segment is referenced by an active or draft campaign"))
        .status,
    ).toBe(400);
    expect(mapApiError(Error("ECONNREFUSED"))).toMatchObject({
      status: 500,
      log: true,
    });
  });

  it("serves analytics sub-routes and resolves DELETE/transition mutations", async () => {
    const revenue = readResource(db, "analytics", "revenue", 0) as Record<
      string,
      unknown
    >;
    expect(revenue).toHaveProperty("trend");
    expect(revenue).toHaveProperty("revenue");
    expect(revenue).not.toHaveProperty("comparison");

    const segmentStats = readResource(db, "analytics", "segments", 0) as {
      id: string;
      customers: number;
    }[];
    expect(segmentStats.length).toBe(db.segments.length);
    expect(segmentStats[0]).toHaveProperty("customers");

    const del = await resolveMutation(
      "DELETE",
      "segments",
      db.segments[0].id,
      undefined,
      {},
      async () => db,
    );
    expect(del).toEqual({
      kind: "command",
      command: { type: "deleteSegment", input: db.segments[0].id },
    });

    const unconfirmed = await resolveMutation(
      "POST",
      "workspace",
      undefined,
      undefined,
      { type: "launch", confirm: false },
      async () => db,
    );
    expect(unconfirmed.kind).toBe("response");
    if (unconfirmed.kind === "response")
      expect(unconfirmed.response.status).toBe(400);

    const archive = await resolveMutation(
      "POST",
      "campaigns",
      db.campaigns[0].id,
      "archive",
      {},
      async () => db,
    );
    expect(archive).toEqual({
      kind: "command",
      command: {
        type: "transition",
        input: { campaign: db.campaigns[0].id, status: "Archived" },
      },
    });
  });

  it("auto-layouts branching journey steps into distinct vertical layers without overlap", () => {
    const laidOut = autoLayoutSteps(db.workflows[0].versions[0]);
    const triggerStep = laidOut[0];
    const exitStep = laidOut.at(-1)!;
    expect(triggerStep.y).toBe(0);
    expect(exitStep.y).toBeGreaterThan(triggerStep.y);
    const coords = new Set(laidOut.map((step) => `${step.x},${step.y}`));
    expect(coords.size).toBe(laidOut.length);
  });

  it("guards AI generation against disabled provider or PII and validates workspace snapshots", async () => {
    await expect(generate("campaign", "Recover carts")).rejects.toThrow(
      "Provider disabled",
    );
    const prevEnv = {
      DATA_MODE: process.env.DATA_MODE,
      AI_PROVIDER: process.env.AI_PROVIDER,
      GROQ_API_KEY: process.env.GROQ_API_KEY,
    };
    try {
      process.env.DATA_MODE = "postgres";
      process.env.AI_PROVIDER = "groq";
      process.env.GROQ_API_KEY = "test-key";
      await expect(
        generate("campaign", "Email user@example.com about cart"),
      ).rejects.toThrow("Remove contact details");
      await expect(
        generate("campaign", "Call +91 98765 43210 now"),
      ).rejects.toThrow("Remove contact details");
    } finally {
      if (prevEnv.DATA_MODE === undefined) delete process.env.DATA_MODE;
      else process.env.DATA_MODE = prevEnv.DATA_MODE;
      if (prevEnv.AI_PROVIDER === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prevEnv.AI_PROVIDER;
      if (prevEnv.GROQ_API_KEY === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = prevEnv.GROQ_API_KEY;
    }

    expect(parseSnapshot(db).workspace).toBe(db.workspace);
    expect(() => parseSnapshot({ invalid: true })).toThrow();
  });
});

describe("phase 5 scenario presets and analytics query sync", () => {
  it("applies every What-If scenario preset cleanly while preserving workspace identity", () => {
    const base = {
      ...db.settings,
      name: "Atelier North",
      brand: "Atelier North Goods",
      currency: "EUR" as const,
      zone: "Europe/Berlin",
      allow: ["WhatsApp", "Email"] as typeof db.settings.allow,
    };

    for (const preset of SCENARIO_PRESETS) {
      const updated = applyScenarioPreset(base, preset.id);
      expect(updated.name).toBe("Atelier North");
      expect(updated.brand).toBe("Atelier North Goods");
      expect(updated.currency).toBe("EUR");
      expect(updated.zone).toBe("Europe/Berlin");
      expect(updated.allow).toEqual(["WhatsApp", "Email"]);
      expect(updated.thresholds).toEqual(base.thresholds);
    }

    const fatigue = applyScenarioPreset(base, "high-fatigue");
    expect(fatigue.cap).toBe(2);
    expect(fatigue.unsubscribe).toBe(3.2);

    const tight = applyScenarioPreset(base, "tight-margin");
    expect(tight.cogs).toBe(72);
    expect(tight.cost.WhatsApp).toBe(120);
    expect(base.cost.WhatsApp).not.toBe(120);

    expect(() =>
      applyScenarioPreset(base, "nonexistent" as ScenarioId),
    ).toThrow("Unknown scenario preset");
  });

  it("parses, sanitizes, and round-trips Analytics URL query parameters", () => {
    const defaults = parseAnalyticsParams(
      new URLSearchParams("range=Invalid&from=bad-date&unknown=foo"),
      "2026-04-01",
      "2026-04-30",
    );
    expect(defaults).toEqual({
      range: DEFAULT_DATE_RANGE,
      start: "2026-04-01",
      end: "2026-04-30",
      filters: {},
    });
    expect(buildAnalyticsQuery("/dashboard/analytics", defaults)).toBe(
      "/dashboard/analytics",
    );

    const customUrl = buildAnalyticsQuery("/dashboard/analytics", {
      range: "Custom range",
      start: "2026-05-01",
      end: "2026-05-14",
      filters: {
        channel: "WhatsApp",
        variant: "B",
        campaign: "",
      },
    });
    expect(customUrl).toBe(
      "/dashboard/analytics?range=Custom+range&from=2026-05-01&to=2026-05-14&channel=WhatsApp&variant=B",
    );

    const parsed = parseAnalyticsParams(
      new URLSearchParams(customUrl.split("?")[1]),
      "2026-04-01",
      "2026-04-30",
    );
    expect(parsed).toEqual({
      range: "Custom range",
      start: "2026-05-01",
      end: "2026-05-14",
      filters: { channel: "WhatsApp", variant: "B" },
    });
  });
});

describe("phase 6 multi-touch, sequential peeking, journey telemetry, inventory, and historical segments", () => {
  it("splits multi-touch credit accurately for Linear and Time-decay attribution models", () => {
    const s = structuredClone(db);
    const c1 = s.campaigns[0];
    const c2 = s.campaigns[1];
    const cust = s.customers[0].id;
    const order = {
      id: uid(),
      customer: cust,
      product: s.products[0].id,
      at: s.now,
      gross: 10000,
      discount: 0,
      refund: 0,
      cancelled: false,
    };
    s.orders = [order];
    s.recipients = [
      {
        id: uid(),
        customer: cust,
        campaign: c1.id,
        arm: "A",
        at: s.now - 6 * day,
        cost: 10,
        reason: "",
        message: "m1",
      },
      {
        id: uid(),
        customer: cust,
        campaign: c2.id,
        arm: "A",
        at: s.now - hour,
        cost: 10,
        reason: "",
        message: "m2",
      },
    ];
    s.events = [
      { id: uid(), customer: cust, campaign: c1.id, at: s.now - 6 * day, kind: "Clicked" },
      { id: uid(), customer: cust, campaign: c2.id, at: s.now - hour, kind: "Clicked" },
    ];

    s.settings.model = "Linear";
    const linearShares = attributeShares(s).get(order.id)!;
    expect(linearShares).toHaveLength(2);
    expect(linearShares[0].weight).toBeCloseTo(0.5, 6);
    expect(linearShares[1].weight).toBeCloseTo(0.5, 6);
    const linearRep = report(s, profiles(s), { from: s.now - day, to: s.now + 1 });
    expect(linearRep.attributed).toBe(10000);
    expect(linearRep.comparison.find((r) => r.id === c1.id)?.revenue).toBe(5000);
    expect(linearRep.comparison.find((r) => r.id === c2.id)?.revenue).toBe(5000);

    s.settings.model = "Time-decay";
    const decayShares = attributeShares(s).get(order.id)!;
    expect(decayShares).toHaveLength(2);
    expect(decayShares[0].event.campaign).toBe(c2.id);
    expect(decayShares[0].weight).toBeGreaterThan(0.7);
    expect(decayShares[0].weight + decayShares[1].weight).toBeCloseTo(1, 6);
    const decayRep = report(s, profiles(s), { from: s.now - day, to: s.now + 1 });
    const recentRev = decayRep.comparison.find((r) => r.id === c2.id)!.revenue;
    const olderRev = decayRep.comparison.find((r) => r.id === c1.id)!.revenue;
    expect(recentRev).toBeGreaterThan(olderRev);
    expect(recentRev + olderRev).toBe(10000);
  });

  it("flags O'Brien–Fleming peeking risk on open windows and clears once closed", () => {
    const start = db.now - 1.4 * day; // 20% of a 7-day window -> OBF z ~ 4.38
    const peeking = sequentialCheck({
      treatmentPurchasers: 26,
      treatmentN: 200,
      controlPurchasers: 12,
      controlN: 200,
      start,
      windowDays: 7,
      now: db.now,
      campaignStatus: "Completed",
    })!;
    expect(peeking.isOpen).toBe(true);
    expect(peeking.naiveSignificant).toBe(true);
    expect(peeking.sequentialSignificant).toBe(false);
    expect(peeking.status).toBe("peeking-risk");
    expect(peeking.zBoundary).toBeGreaterThan(4);

    const earlyCross = sequentialCheck({
      treatmentPurchasers: 80,
      treatmentN: 200,
      controlPurchasers: 15,
      controlN: 200,
      start,
      windowDays: 7,
      now: db.now,
      campaignStatus: "Completed",
    })!;
    expect(earlyCross.sequentialSignificant).toBe(true);
    expect(earlyCross.status).toBe("early-stop-supported");

    const closed = sequentialCheck({
      treatmentPurchasers: 26,
      treatmentN: 200,
      controlPurchasers: 12,
      controlN: 200,
      start: db.now - 10 * day,
      windowDays: 7,
      now: db.now,
      campaignStatus: "Completed",
    })!;
    expect(closed.isOpen).toBe(false);
    expect(closed.informationFraction).toBe(1);
    expect(closed.zBoundary).toBeCloseTo(1.96, 2);
    expect(closed.status).toBe("closed");
  });

  it("computes per-node journey telemetry and structural version diffs", () => {
    const state = structuredClone(db);
    const flow = state.workflows[0];
    flow.active = true;
    Object.assign(state.settings, {
      delivery: 100,
      read: 100,
      click: 100,
      purchase: 100,
      unsubscribe: 0,
    });
    const shoppers = profiles(state)
      .filter((c) => c.open && !exclusion(state, c, "WhatsApp"))
      .slice(0, 2);
    expect(shoppers).toHaveLength(2);
    enroll(state, { workflow: flow.id, customer: shoppers[0].id });
    enroll(state, { workflow: flow.id, customer: shoppers[1].id });
    processDue(state);
    // Revoke consent for the second shopper before the 2h wait elapses.
    preference(state, {
      id: shoppers[1].id,
      channel: "WhatsApp",
      allowed: false,
    });
    state.now += 2 * hour;
    processDue(state);

    const tele = journeyTelemetry(state, flow, 1);
    const triggerStep = flow.versions[0][0];
    const eligibleStep = flow.versions[0].find(
      (step) => step.type === "Customer eligible?",
    )!;
    const sendStep = flow.versions[0].find(
      (step) => step.type === "Send WhatsApp",
    )!;
    expect(tele[triggerStep.id].entered).toBe(2);
    expect(tele[eligibleStep.id].yes).toBe(1);
    expect(tele[eligibleStep.id].no).toBe(1);
    expect(tele[sendStep.id].sent).toBe(1);
    expect(tele[sendStep.id].delivered).toBe(1);
    expect(tele[sendStep.id].converted).toBe(1);

    const v1 = structuredClone(flow.versions[0]);
    const v2 = structuredClone(v1);
    v2[1].value = "4"; // modified
    v2[2].x += 50; // moved only
    const removed = v2.pop()!; // removed Exit
    const added = {
      id: "new-node",
      type: "Send SMS",
      value: "Hi {{first_name}}",
      x: 100,
      y: 200,
      next: "",
      no: "",
    };
    v2.push(added);

    const diff = diffJourneyVersions(v1, v2);
    expect(diff.added.map((s) => s.id)).toEqual(["new-node"]);
    expect(diff.removed.map((s) => s.id)).toEqual([removed.id]);
    expect(diff.modified).toHaveLength(1);
    expect(diff.modified[0].changes).toEqual([
      { field: "value", before: "2", after: "4" },
    ]);
    expect(diff.movedCount).toBe(1);
  });

  it("tracks synthetic stockout/restock events, SKU back-in-stock triggers, and same-SKU cart recovery", () => {
    const state = structuredClone(db);
    const sku = state.products[0];
    const otherSku = state.products[1];
    const shopper = state.customers[0];

    state.carts = [
      {
        id: uid(),
        customer: shopper.id,
        product: sku.id,
        at: state.now - 2 * day,
        gross: sku.price,
      },
    ];
    state.orders = [
      // Purchase of a different SKU should NOT count as recovering `sku`'s cart.
      {
        id: uid(),
        customer: shopper.id,
        product: otherSku.id,
        at: state.now - day,
        gross: otherSku.price,
        discount: 0,
        refund: 0,
        cancelled: false,
      },
    ];

    apply(state, "inventory", { product: sku.id, stock: 0 });
    expect(sku.stock).toBe(0);
    expect(state.inventoryEvents?.[0].kind).toBe("Stockout");

    const triggerStep = {
      id: "t1",
      type: "Product back in stock",
      value: sku.id,
      x: 0,
      y: 0,
      next: "",
      no: "",
    };
    const shopperProfile = profiles(state).find((c) => c.id === shopper.id)!;
    expect(triggered(state, shopperProfile, triggerStep)).toBe(false);

    apply(state, "inventory", { product: sku.id, stock: 25 });
    expect(sku.stock).toBe(25);
    expect(sku.restockedAt).toBe(state.now);
    expect(state.inventoryEvents?.[0].kind).toBe("Restock");
    expect(triggered(state, shopperProfile, triggerStep)).toBe(true);
    expect(
      triggered(state, shopperProfile, { ...triggerStep, value: "*" }),
    ).toBe(true);

    const beforeRecovery = report(state, profiles(state), {
      from: state.now - 7 * day,
      to: state.now + 1,
    });
    const skuRowBefore = beforeRecovery.skuRecovery.find(
      (r) => r.id === sku.id,
    )!;
    expect(skuRowBefore.abandonedCarts).toBe(1);
    expect(skuRowBefore.recoveredCarts).toBe(0);

    state.orders.push({
      id: uid(),
      customer: shopper.id,
      product: sku.id,
      at: state.now,
      gross: sku.price,
      discount: 0,
      refund: 0,
      cancelled: false,
    });
    const afterRecovery = report(state, profiles(state), {
      from: state.now - 7 * day,
      to: state.now + 1,
    });
    const skuRowAfter = afterRecovery.skuRecovery.find(
      (r) => r.id === sku.id,
    )!;
    expect(skuRowAfter.recoveredCarts).toBe(1);
    expect(skuRowAfter.recoveredRevenue).toBe(sku.price);
    expect(skuRowAfter.recoveryRate).toBe(1);
  });

  it("evaluates historical segment membership as of the requested period end", () => {
    const state = structuredClone(db);
    const shopper = state.customers[0];
    const cutoff = state.now - 15 * day;
    shopper.joined = state.now - 60 * day;
    // Only order happened AFTER cutoff, so at `cutoff` the shopper was a "New customer" (0 orders).
    state.orders = [
      {
        id: uid(),
        customer: shopper.id,
        product: state.products[0].id,
        at: state.now - 2 * day,
        gross: 50000,
        discount: 0,
        refund: 0,
        cancelled: false,
      },
    ];
    state.customers = [shopper];
    const newCustomersSeg = state.segments.find(
      (seg) => seg.name === "New customers",
    )!;
    const currentPeople = profiles(state);

    const historicalRep = report(state, currentPeople, {
      from: cutoff - 10 * day,
      to: cutoff + 1,
      segment: newCustomersSeg.id,
      segmentMode: "historical",
    });
    expect(historicalRep.segmentAsOf).toBe(cutoff);
    expect(historicalRep.segmentMembers).toBe(1);

    const currentModeRep = report(state, currentPeople, {
      from: cutoff - 10 * day,
      to: cutoff + 1,
      segment: newCustomersSeg.id,
      segmentMode: "current",
    });
    expect(currentModeRep.segmentAsOf).toBeNull();
    expect(currentModeRep.segmentMembers).toBe(0);
  });
});
