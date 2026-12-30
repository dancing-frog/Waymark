import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  channels,
  day,
  find,
  rule,
  type Store,
} from "./model";
import { profiles } from "./customers";
import { audience, matches, validate } from "./segments";
import { report } from "./analytics";
import { experiment, outcomes } from "./experiments";
import { check } from "./journeys";
import type { Command } from "./db/repository";

const PAGE_SIZE = 25;

const DELETE_COMMAND_MAP: Record<string, string> = {
  segments: "deleteSegment",
  templates: "deleteTemplate",
  campaigns: "deleteDraft",
  workflows: "deleteWorkflow",
};

const WRITE_COMMAND_MAP: Record<string, string> = {
  customers: "customer",
  segments: "segment",
  campaigns: "draft",
  templates: "template",
  workflows: "workflow",
  experiments: "draft",
};

const TRANSITION_STATUS_MAP: Record<string, string> = {
  pause: "Paused",
  resume: "Running",
  cancel: "Cancelled",
  archive: "Archived",
};

const DOMAIN_CLIENT_ERROR_PATTERNS = [
  "Only drafts can be edited",
  "Only draft campaigns can be deleted",
  "Draft already has scheduled execution records",
  "Segment is referenced",
  "Deactivate a journey before deleting",
  "Journeys with enrollment history cannot be deleted",
  "Review allocation or RFM thresholds",
  "Choose a future date",
  "No eligible customers",
  "Invalid campaign transition",
  "Invalid message variables",
  "Unknown variable or invalid syntax",
  "Check template variables",
  "Maximum discount is",
  "Use positive allocations",
  "Use exactly one trigger",
  "Cycles are not allowed",
  "Configure ",
  "Choose WhatsApp, Email, or SMS",
  "Enter an ISO date",
  "Invalid threshold",
  "Choose A or B",
  "Connect all outputs",
  "Remove duplicate or unreachable nodes",
  "Activate a workflow first",
  "No new matching customers",
  "Use at most five nested groups",
  "Choose a valid comparison",
  "Enter a value for ",
  "Enter a positive number of days",
  "Use a date like",
  "Expected a number",
  "Discount variables require",
  "The message advertises",
  "Unknown operation",
  "Remove contact details",
  "Provider disabled",
  "Rate limited",
  "Generation failed",
];

function digestSha256(value: string) {
  return createHash("sha256").update(value).digest();
}

export function verifyBearerSecret(
  authorizationHeader: string | null,
  expectedSecret: string | undefined,
) {
  if (!authorizationHeader || !expectedSecret) return false;
  const expected = `Bearer ${expectedSecret}`;
  return timingSafeEqual(
    digestSha256(authorizationHeader),
    digestSha256(expected),
  );
}

export function escapeLikePattern(raw: string) {
  return raw.replace(/[\\%_]/g, "\\$&");
}

export function readResource(
  state: Store,
  resource: string,
  key: string | undefined,
  page: number,
) {
  const index = outcomes(state);
  if (resource === "analytics") {
    const from = state.now - 30 * day;
    const to = state.now + 1;
    const people = profiles(state);
    if (key === "segments") {
      return state.segments.map((seg) => {
        const list = people.filter((p) => matches(p, seg.rule, state));
        return {
          id: seg.id,
          name: seg.name,
          customers: list.length,
          orders: list.reduce(
            (n, p) =>
              n +
              p.orders.filter(
                (o) => !o.cancelled && o.at >= from && o.at < to,
              ).length,
            0,
          ),
        };
      });
    }
    const { events, ...summary } = report(state, people, { from, to });
    if (key === "revenue") {
      return {
        trend: summary.trend,
        revenue: summary.revenue,
        attributed: summary.attributed,
        incremental: summary.incremental,
        profit: summary.profit,
        investment: summary.investment,
        roi: summary.roi,
      };
    }
    return { ...summary, eventCount: events.length };
  }
  if (resource === "experiments") {
    const campaigns = state.campaigns.filter((c) => c.experiment);
    return key
      ? experiment(state, find(campaigns, key), index)
      : campaigns
          .slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE)
          .map((c) => ({ id: c.id, ...experiment(state, c, index) }));
  }
  const rows =
    state[
      z
        .enum(["customers", "segments", "campaigns", "workflows", "templates"])
        .parse(resource)
    ];
  return key
    ? (rows.find((x) => x.id === key) ?? null)
    : rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
}

export function mapApiError(err: unknown): {
  status: number;
  message: string;
  log: boolean;
} {
  if (err instanceof z.ZodError) {
    return { status: 400, message: "Invalid request data", log: false };
  }
  if (err instanceof Error) {
    if (["Workspace access denied", "Permission denied"].includes(err.message))
      return { status: 403, message: err.message, log: false };
    if (
      [
        "Record not found in this workspace",
        "Workspace not found",
      ].includes(err.message)
    )
      return { status: 404, message: err.message, log: false };
    if (
      [
        "Workspace changed. Reload and retry.",
        "Conflicting record identifier",
      ].includes(err.message)
    )
      return { status: 409, message: err.message, log: false };
    if (
      DOMAIN_CLIENT_ERROR_PATTERNS.some((prefix) =>
        err.message.startsWith(prefix),
      )
    )
      return { status: 400, message: err.message, log: false };
  }
  return {
    status: 500,
    message:
      "Operation failed. Check input, workspace revision and service configuration.",
    log: true,
  };
}

export type ResolvedMutation =
  | { kind: "response"; response: Response }
  | { kind: "command"; command: Command };

export async function resolveMutation(
  method: string,
  resource: string,
  key: string | undefined,
  action: string | undefined,
  body: Record<string, unknown>,
  loadState: () => Promise<Store>,
): Promise<ResolvedMutation> {
  if (method === "DELETE") {
    const type = DELETE_COMMAND_MAP[resource];
    if (!type || !key) {
      return {
        kind: "response",
        response: Response.json({ error: "Unknown operation" }, { status: 404 }),
      };
    }
    return { kind: "command", command: { type, input: key } };
  }

  if (resource === "workspace") {
    if (body.type === "launch" && body.confirm !== true) {
      return {
        kind: "response",
        response: Response.json(
          { error: "Confirmation required" },
          { status: 400 },
        ),
      };
    }
    return {
      kind: "command",
      command: z
        .object({
          type: z.string(),
          revision: z.number().int(),
          input: z.unknown(),
        })
        .parse(body),
    };
  }

  if (resource === "segments" && key === "preview") {
    const state = await loadState();
    const parsedRule = rule.parse(body.rule);
    validate(parsedRule);
    const preview = audience(
      state,
      profiles(state),
      parsedRule,
      z.enum(channels).parse(body.channel),
    );
    return {
      kind: "response",
      response: Response.json({
        matching: preview.matching.length,
        eligible: preview.eligible.length,
        reasons: preview.reasons,
        cost: preview.cost,
      }),
    };
  }

  if (resource === "workflows" && action === "validate" && key) {
    const state = await loadState();
    check(find(state.workflows, key).versions.at(-1)!, state);
    return { kind: "response", response: Response.json({ valid: true }) };
  }

  if (resource === "workflows" && action === "simulate" && key) {
    return {
      kind: "command",
      command: {
        type: "enroll",
        input: { workflow: key, customer: body.customer },
      },
    };
  }

  if (resource === "simulation" && key && ["run", "advance"].includes(key)) {
    return { kind: "command", command: { type: "simulate", input: body } };
  }

  if (resource === "campaigns" && key && action) {
    if (["launch", "schedule"].includes(action)) {
      if (body.confirm !== true) {
        return {
          kind: "response",
          response: Response.json(
            { error: "Confirmation required" },
            { status: 400 },
          ),
        };
      }
      const state = await loadState();
      return {
        kind: "command",
        command: {
          type: "launch",
          input: find(state.campaigns, key),
          revision: state.revision,
        },
      };
    }
    const status = TRANSITION_STATUS_MAP[action];
    if (!status) {
      return {
        kind: "response",
        response: Response.json({ error: "Unknown operation" }, { status: 404 }),
      };
    }
    return {
      kind: "command",
      command: { type: "transition", input: { campaign: key, status } },
    };
  }

  const type = WRITE_COMMAND_MAP[resource];
  if (!type) {
    return {
      kind: "response",
      response: Response.json({ error: "Unknown operation" }, { status: 404 }),
    };
  }
  return {
    kind: "command",
    command: {
      type,
      input: { ...body, id: key ?? body.id ?? crypto.randomUUID() },
    },
  };
}
