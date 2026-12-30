import { simulation, enqueue, simulatePurchase } from "./messaging";
import { stepJourney } from "./journeys";
import { z } from "zod";
import {
  id,
  type Store,
  type Draft,
  type Job,
  type Arm,
  hash,
  find,
  hour,
  uid,
  day,
} from "./model";
import { profiles, type Profile } from "./customers";
import { audience, exclusion, matches, quiet } from "./segments";
import { checkOffer, render, saveDraft } from "./templates";
const DEFAULT_JOB_BATCH_SIZE = 50;
const DEFAULT_MAX_JOB_ATTEMPTS = 3;
const CLAIM_EXPIRY_MS = hour / 4;
const MAX_ADVANCE_HOURS = 2160;

export function assign(d: Draft, customer: string): Arm {
  const p = hash(d.id + customer) * 100;
  return !d.experiment
    ? "A"
    : p < d.control
      ? "Control"
      : p < d.control + d.split
        ? "A"
        : "B";
}
export function launch(db: Store, input: unknown) {
  const c = saveDraft(db, input);
  checkOffer(c);
  if (c.start && c.start < db.now)
    throw Error("Choose a future date or clear the schedule");
  c.start = c.start || db.now;
  const { eligible } = audience(db, profiles(db), c.rule, c.channel, c);
  if (!eligible.length)
    throw Error("No eligible customers. Review your audience and quiet hours.");
  c.approved = true;
  c.status = c.start > db.now ? "Scheduled" : "Running";
  for (const p of eligible) {
    const key = c.id + p.id;
    if (db.recipients.some((r) => r.campaign === c.id && r.customer === p.id))
      continue;
    db.recipients.push({
      id: uid(),
      campaign: c.id,
      customer: p.id,
      arm: assign(c, p.id),
      at: c.start,
      cost: 0,
      reason: "Scheduled",
      message: "",
    });
    enqueue(db, { key, customer: p.id, campaign: c.id, due: c.start });
  }
  if (c.status === "Running") processDue(db);
}
export function transition(db: Store, input: unknown) {
  const { campaign, status } = z
      .object({
        campaign: id,
        status: z.enum(["Paused", "Running", "Cancelled", "Archived"]),
      })
      .parse(input),
    c = find(db.campaigns, campaign);
  const allowed = {
    Paused: ["Running", "Scheduled"],
    Running: ["Paused"],
    Cancelled: ["Paused", "Running", "Scheduled", "Draft"],
    Archived: ["Completed", "Cancelled"],
  };
  if (!allowed[status].includes(c.status))
    throw Error("Invalid campaign transition");
  c.status = status === "Running" && c.start > db.now ? "Scheduled" : status;
  if (status === "Cancelled") {
    for (const j of db.jobs)
      if (j.campaign === campaign && ["Pending", "Claimed"].includes(j.status))
        j.status = "Cancelled";
    db.recipients
      .filter((r) => r.campaign === campaign && r.reason === "Scheduled")
      .forEach((r) => (r.reason = "Cancelled"));
  }
}
function nextNonQuietTime(at: number, db: Store, c: Draft) {
  const s = db.settings;
  for (let offset = 1; offset <= 24; offset++) {
    const candidate = at + offset * hour;
    if (
      !quiet(candidate, s.zone, s.quiet, s.wake) &&
      !quiet(candidate, c.zone, c.quiet, c.wake)
    )
      return candidate;
  }
  return null;
}

function dispatch(db: Store, j: Job, p: Profile): boolean {
  const c = find(db.campaigns, j.campaign!),
    r = db.recipients.find((r) => r.campaign === c.id && r.customer === p.id);
  if (!r || r.reason !== "Scheduled" || !c.approved || c.status !== "Running")
    return false;
  const s = db.settings,
    key = db.seed + c.id + p.id;
  if (db.now >= r.at + c.window * day) {
    r.reason = "Window closed";
    return false;
  }
  const reason =
    exclusion(db, p, c.channel, c) ||
    (!matches(p, c.rule, db)
      ? "Audience changed"
      : c.discount > s.discount
        ? "Discount limit"
        : "");
  if (reason === "Quiet hours" && s.deferQuiet) {
    const nextDue = nextNonQuietTime(db.now, db, c);
    if (nextDue !== null && nextDue < r.at + c.window * day) {
      j.due = nextDue;
      return true;
    }
  }
  r.reason = reason;
  const { clicked, delivered } =
    r.arm === "Control" || r.reason
      ? { clicked: false, delivered: false }
      : simulation.send(
          db,
          r,
          c.channel,
          render((r.arm === "A" ? c.a : c.b) + "\n" + c.cta, p, db, c),
        );
  const offer = !c.experiment || r.arm === "B" ? c.discount : 0;
  simulatePurchase(db, p, r, { delivered, clicked }, key, offer);
  return false;
}
export function processDue(
  db: Store,
  limit = DEFAULT_JOB_BATCH_SIZE,
  maxAttempts = DEFAULT_MAX_JOB_ATTEMPTS,
) {
  if (db.paused) return 0;
  const active = db.campaigns.filter(
    (c) =>
      c.approved &&
      ["Running", "Scheduled"].includes(c.status) &&
      c.start <= db.now,
  );
  const ready = new Set(active.map((c) => c.id));
  for (const c of active) c.status = "Running";
  for (const j of db.jobs)
    if (j.status === "Claimed" && (j.claim ?? 0) <= db.now - CLAIM_EXPIRY_MS)
      j.status = j.attempts >= maxAttempts ? "Failed" : "Pending";
  const jobs = db.jobs
    .filter(
      (j) =>
        j.status === "Pending" &&
        j.due <= db.now &&
        ((j.workflow &&
          db.workflows.some((w) => w.id === j.workflow && w.active)) ||
          (j.campaign && ready.has(j.campaign))),
    )
    .sort((a, b) => a.due - b.due)
    .slice(0, limit);
  const seen = new Set<string>();
  let people = new Map(profiles(db).map((c) => [c.id, c]));
  for (const j of jobs) {
    if (seen.has(j.customer)) {
      people = new Map(profiles(db).map((c) => [c.id, c]));
      seen.clear();
    }
    seen.add(j.customer);
    j.claim = db.now;
    j.status = "Claimed";
    j.attempts++;
    try {
      const p = people.get(j.customer);
      if (!p) throw Error("Customer unavailable");
      if (j.workflow) {
        stepJourney(db, j, p);
        j.completed = db.now;
        j.status = "Done";
      } else {
        const deferred = dispatch(db, j, p);
        if (deferred) {
          j.status = "Pending";
          j.claim = undefined;
          j.attempts = Math.max(0, j.attempts - 1);
        } else {
          j.completed = db.now;
          j.status = "Done";
        }
      }
    } catch (e) {
      j.error = e instanceof Error ? e.message : "Job failed";
      j.status = j.attempts >= maxAttempts ? "Failed" : "Pending";
      j.due = db.now + hour;
    }
  }
  for (const c of active)
    if (
      !db.jobs.some(
        (j) => j.campaign === c.id && ["Pending", "Claimed"].includes(j.status),
      )
    )
      c.status = "Completed";
  return jobs.length;
}
export function simulate(db: Store, input: unknown) {
  const { hours, paused } = z
    .object({
      hours: z.number().int().min(0).max(MAX_ADVANCE_HOURS).default(0),
      paused: z.boolean().optional(),
    })
    .parse(input ?? {});
  if (paused !== undefined) db.paused = paused;
  if (db.paused) return;
  if (!hours) {
    processDue(db);
    return;
  }
  // Visit scheduled instants in order so a large time jump does not skip waits or send during a different hour.
  const target = db.now + hours * hour;
  let remaining = DEFAULT_JOB_BATCH_SIZE;
  while (remaining > 0) {
    const next = db.jobs.reduce((min, j) => {
      if (j.status !== "Pending" || j.due > target) return min;
      const active = j.campaign
        ? db.campaigns.some(
            (c) =>
              c.id === j.campaign &&
              ["Scheduled", "Running"].includes(c.status),
          )
        : db.workflows.some((w) => w.id === j.workflow && w.active);
      return active ? Math.min(min, Math.max(db.now, j.due)) : min;
    }, Infinity);
    if (!Number.isFinite(next)) break;
    db.now = next;
    const count = processDue(db, remaining);
    if (!count) break;
    remaining -= count;
  }
  db.now = target;
}
