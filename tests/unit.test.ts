import { describe, it, expect } from "vitest";
import { seed } from "../src/lib/seed";
import { profiles, preference } from "../src/lib/customers";
import { matches, exclusion, quiet, audience } from "../src/lib/segments";
import { type Rule, day, hour, uid, draft, net, money } from "../src/lib/model";
import { assign, launch, processDue, transition } from "../src/lib/execution";
import { experiment, ratio, wilson } from "../src/lib/experiments";
import { attribute, report } from "../src/lib/analytics";
import { membership, permitted } from "../src/lib/permissions";
import { propose } from "../src/lib/copilot";
import { render, validBody } from "../src/lib/templates";
import { check, enroll, saveJourney } from "../src/lib/journeys";
import { health } from "../src/lib/insights";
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
